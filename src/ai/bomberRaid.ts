import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { World } from "../core/World";
import type { NationId } from "../data/nations";
import { planesOf, type PlaneDef } from "../data/planes";
import type { Effects } from "../render/effects";
import type { Combat } from "../systems/combat";
import { attitude, mouseAimControls } from "../systems/flight";
import { Plane, emptyPlaneIntent, type PlaneIntent } from "../systems/plane";
import { PlaneBrain } from "./planeAI";

/**
 * Bomber raids (user request: bomber formations with escorts). Every few minutes each side sends
 * a formation of bombers (B-17s for the Americans; the heaviest bomb-carriers the others have)
 * from behind its lines to the other side's supply dumps. The leader flies straight and level;
 * the wingmen hold their places in a V off his wing. Each bomber works out where its bombs would
 * land and lets them go as that point crosses the target, then the formation turns for home.
 * A fighter escort weaves round the formation and goes after enemy fighters that come near it,
 * and the bombers' own gunners fight back.
 */
type Phase = "inbound" | "home";

interface Raid {
  team: number;
  bombers: Plane[];
  escorts: { plane: Plane; brain: PlaneBrain; patrol: { centre: THREE.Vector3; radius: number } }[];
  target: THREE.Vector3;
  home: THREE.Vector3;
  phase: Phase;
  bailed: Set<Plane>;
  /** Enemy fighters sent after this formation (bomber escort mission). */
  interceptors: { plane: Plane; brain: PlaneBrain; patrol: { centre: THREE.Vector3; radius: number } }[];
  /** Bombs each bomber set off with. */
  startBombs: Map<Plane, number>;
}

/** The plane a nation sends on a raid: a real bomber, else a twin-engined bomb carrier. */
export function raidBomber(nation: NationId): PlaneDef | undefined {
  const all = planesOf(nation);
  return all.find((d) => d.role === "bomber") ?? all.find((d) => d.twinEngine && d.role === "attacker") ?? all.find((d) => d.role === "attacker");
}

export class BomberRaids {
  private raids: Raid[] = [];
  private next: [number, number];
  /** Wrecks waiting to be cleared. */
  private wrecks: { p: Plane; t: number }[] = [];

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    private nations: [NationId, NationId],
    /** The other side's targets (alive dumps' centres) for a team, and its home base. */
    private targetsFor: (team: number) => THREE.Vector3[],
    private homeOf: (team: number) => THREE.Vector3,
    private hooks: { onShotDown?: (p: Plane, by: number, cause: string) => void; onBail?: (p: Plane) => void; onRaid?: (team: number, def: PlaneDef) => void },
  ) {
    const R = BALANCE.raid;
    this.next = [R.firstSec, R.firstSec + R.intervalSec / 2];
  }

  /** Which sides launch raids on their own timer (missions take over a side's raids). */
  readonly auto: [boolean, boolean] = [true, true];

  /** All planes flying in raids (for the HUD markers and multiplayer). */
  planes(): Plane[] {
    return this.raids.flatMap((r) => [...r.bombers, ...r.escorts.map((e) => e.plane), ...r.interceptors.map((e) => e.plane)]);
  }

  /** A side's formation in the air: bombers alive of how many, bombs gone, turned for home. */
  status(team: number): { alive: number; total: number; dropped: boolean; home: boolean } | null {
    const r = this.raids.find((x) => x.team === team);
    if (!r) return null;
    return {
      alive: r.bombers.filter((b) => b.alive && !b.lost).length,
      total: r.bombers.length,
      dropped: r.bombers.some((b) => b.bombs.length < (r.startBombs.get(b) ?? 0)),
      home: r.phase === "home",
    };
  }

  /**
   * Flying in a side's formation in slot `k` (the player's own bomber joining it): the point to
   * steer for and the throttle that keeps station, or null with no formation.
   */
  formationSteer(team: number, k: number, pos: THREE.Vector3, throttle: number): { aim: THREE.Vector3; throttle: number } | null {
    const R = BALANCE.raid;
    const leader = this.leader(team);
    if (!leader) return null;
    const lh = attitude(leader.state.quat).heading;
    const lfwd = new THREE.Vector3(-Math.sin(lh), 0, -Math.cos(lh));
    const lright = new THREE.Vector3(-lfwd.z, 0, lfwd.x);
    const side = k % 2 === 1 ? 1 : -1;
    const rank = Math.ceil(k / 2);
    const slot = leader.state.pos.clone().addScaledVector(lright, side * rank * R.slotOutM).addScaledVector(lfwd, -rank * R.slotBackM);
    const along = slot.clone().sub(pos).dot(lfwd);
    const want = THREE.MathUtils.clamp(0.8 + along * 0.01, 0.55, 1);
    return { aim: slot.addScaledVector(lfwd, 220), throttle: throttle < want - 0.02 ? 1 : throttle > want + 0.02 ? -1 : 0 };
  }

  /** How many bombers a side's formation set off with (the next free slot). */
  size(team: number): number {
    return this.raids.find((x) => x.team === team)?.bombers.length ?? 0;
  }

  /** The lead bomber of a side's formation (markers, the escort's HUD). */
  leader(team: number): Plane | null {
    return this.raids.find((x) => x.team === team)?.bombers.find((b) => b.alive && !b.lost) ?? null;
  }

  /** Send `count` of the other side's fighters at a side's formation, from ahead of it. */
  intercept(team: number, count: number): number {
    const r = this.raids.find((x) => x.team === team);
    const leader = r?.bombers.find((b) => b.alive && !b.lost);
    if (!r || !leader) return 0;
    const enemy = 1 - team;
    const fighters = planesOf(this.nations[enemy], true).filter((d) => d.role === "fighter" && !d.rammer);
    if (!fighters.length) return 0;
    const lp = leader.state.pos;
    const ahead = r.target.clone().sub(lp).setY(0).normalize();
    for (let k = 0; k < count; k++) {
      const fd = fighters[k % fighters.length];
      const pos = lp.clone().addScaledVector(ahead, 1500).add(new THREE.Vector3((k - count / 2) * 90, 150 + k * 20, 0));
      const heading = Math.atan2(ahead.x, ahead.z);
      const p = new Plane(this.world, this.combat, this.effects, fd, enemy, pos, heading, fd.defaultItems, true);
      p.aiPilot = true;
      p.state.throttle = 1;
      p.onDestroyed = (pl, by, cause) => this.hooks.onShotDown?.(pl, by, cause);
      const patrol = { centre: lp.clone(), radius: 220 };
      const brain = new PlaneBrain(p, this.world, patrol);
      brain.escort = true;
      r.interceptors.push({ plane: p, brain, patrol });
    }
    return count;
  }

  update(dt: number) {
    const R = BALANCE.raid;
    for (const team of [0, 1]) {
      this.next[team] -= dt;
      if (this.next[team] <= 0) {
        this.next[team] = R.intervalSec;
        if (this.auto[team] && !this.raids.some((r) => r.team === team)) this.launch(team);
      }
    }
    for (let i = this.raids.length - 1; i >= 0; i--) {
      const r = this.raids[i];
      this.fly(r, dt);
      const all = [...r.bombers, ...r.escorts.map((e) => e.plane), ...r.interceptors.map((e) => e.plane)];
      const leader = r.bombers.find((b) => b.alive && !b.lost);
      // Home (or nobody left flying): the survivors land out of sight.
      if (!leader || (r.phase === "home" && leader.state.pos.distanceTo(r.home) < 400)) {
        for (const p of all) {
          if (p.alive) p.dispose();
          else this.wrecks.push({ p, t: 25 });
        }
        this.raids.splice(i, 1);
      }
    }
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.p.update(dt, emptyPlaneIntent());
      w.t -= dt;
      if (w.t <= 0) {
        w.p.dispose();
        this.wrecks.splice(i, 1);
      }
    }
  }

  /** Launch a raid now (also for tests and missions). */
  launch(team: number, target?: THREE.Vector3): boolean {
    const R = BALANCE.raid;
    const nation = this.nations[team];
    const def = raidBomber(nation);
    const t = target ?? this.targetsFor(team)[0];
    if (!def || !t) return false;
    const base = this.homeOf(team);
    const away = new THREE.Vector3(0, 0, Math.sign(base.z - t.z) || 1);
    const home = base.clone().addScaledVector(away, R.startBackM).setY(R.altM);
    const start = home.clone();
    const heading = Math.atan2(-(t.x - start.x), -(t.z - start.z));
    const fwd = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const raid: Raid = { team, bombers: [], escorts: [], target: t.clone().setY(0), home, phase: "inbound", bailed: new Set(), interceptors: [], startBombs: new Map() };
    for (let k = 0; k < R.bombers; k++) {
      const side = k === 0 ? 0 : k % 2 === 1 ? 1 : -1;
      const rank = Math.ceil(k / 2);
      const pos = start.clone().addScaledVector(right, side * rank * R.slotOutM).addScaledVector(fwd, -rank * R.slotBackM);
      const p = new Plane(this.world, this.combat, this.effects, def, team, pos, heading, def.defaultItems, true);
      p.aiPilot = true;
      p.state.throttle = 0.8;
      p.onDestroyed = (pl, by, cause) => this.hooks.onShotDown?.(pl, by, cause);
      raid.bombers.push(p);
      raid.startBombs.set(p, p.bombs.length);
    }
    const fighters = planesOf(nation, true).filter((d) => d.role === "fighter" && !d.rammer);
    for (let k = 0; k < R.escorts && fighters.length; k++) {
      const fd = fighters[k % fighters.length];
      const pos = start.clone().addScaledVector(right, (k % 2 ? 1 : -1) * 140).add(new THREE.Vector3(0, 80, 0));
      const p = new Plane(this.world, this.combat, this.effects, fd, team, pos, heading, fd.defaultItems, true);
      p.aiPilot = true;
      p.onDestroyed = (pl, by, cause) => this.hooks.onShotDown?.(pl, by, cause);
      const patrol = { centre: pos.clone(), radius: 260 };
      const brain = new PlaneBrain(p, this.world, patrol);
      brain.escort = true;
      raid.escorts.push({ plane: p, brain, patrol });
    }
    this.raids.push(raid);
    this.hooks.onRaid?.(team, def);
    return true;
  }

  private fly(r: Raid, dt: number) {
    const R = BALANCE.raid;
    const g = -BALANCE.physics.gravity;
    const leader = r.bombers.find((b) => b.alive && !b.lost);
    for (const b of r.bombers) {
      if (b.alive && b.lost && !r.bailed.has(b)) {
        r.bailed.add(b);
        this.hooks.onBail?.(b);
      }
    }
    if (!leader) {
      for (const b of r.bombers) b.update(dt, emptyPlaneIntent());
      for (const e of [...r.escorts, ...r.interceptors]) e.plane.update(dt, e.plane.alive ? e.brain.update(dt) : emptyPlaneIntent());
      return;
    }
    const lp = leader.state.pos;
    const goal = r.phase === "inbound" ? r.target : r.home;
    // Past the target, or the bays empty: turn for home.
    if (r.phase === "inbound") {
      const flat = new THREE.Vector3(r.target.x - lp.x, 0, r.target.z - lp.z);
      const fwd = new THREE.Vector3(leader.velocity.x, 0, leader.velocity.z).normalize();
      const dropped = r.bombers.some((b) => b.bombs.length < (r.startBombs.get(b) ?? Infinity));
      // Over and past it once the bombs have gone (no circling back over the flak).
      if ((flat.dot(fwd) < -250 && flat.length() > 250) || (dropped && flat.dot(fwd) < 0) || r.bombers.every((b) => !b.alive || b.bombs.length === 0)) r.phase = "home";
    }
    const lh = attitude(leader.state.quat).heading;
    const lfwd = new THREE.Vector3(-Math.sin(lh), 0, -Math.cos(lh));
    const lright = new THREE.Vector3(-lfwd.z, 0, lfwd.x);
    r.bombers.forEach((b, k) => {
      if (!b.alive) {
        b.update(dt, emptyPlaneIntent());
        return;
      }
      const i: PlaneIntent = emptyPlaneIntent();
      let aim: THREE.Vector3;
      if (b === leader) {
        aim = goal.clone().setY(R.altM).sub(lp);
        i.throttle = b.state.throttle < 0.78 ? 1 : b.state.throttle > 0.84 ? -1 : 0;
      } else {
        const side = k % 2 === 1 ? 1 : -1;
        const rank = Math.ceil(k / 2);
        const slot = lp.clone().addScaledVector(lright, side * rank * R.slotOutM).addScaledVector(lfwd, -rank * R.slotBackM);
        aim = slot.clone().addScaledVector(lfwd, 220).sub(b.state.pos);
        const along = slot.clone().sub(b.state.pos).dot(lfwd);
        const want = THREE.MathUtils.clamp(0.8 + along * 0.01, 0.55, 1);
        i.throttle = b.state.throttle < want - 0.02 ? 1 : b.state.throttle > want + 0.02 ? -1 : 0;
      }
      const c = mouseAimControls(b.state.quat, aim);
      i.pitch = c.pitch;
      i.roll = c.roll;
      i.yaw = c.yaw;
      // Bombs away when this aircraft's bombs would land on the target.
      if (r.phase === "inbound" && b.bombs.length > 0) {
        const v = b.velocity;
        const h = b.state.pos.y;
        const tFall = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * g * h))) / g;
        const hit = new THREE.Vector3(b.state.pos.x + v.x * tFall, 0, b.state.pos.z + v.z * tFall);
        // A stick: from just short of the target to just past it, whatever the wingman's offset.
        const off = hit.sub(r.target);
        const along = off.dot(lfwd);
        const lateral = Math.abs(off.dot(lright));
        if (Math.abs(along) < R.stickM / 2 && lateral < R.lateralM) i.dropBomb = true;
      }
      b.update(dt, i);
    });
    // Escorts circle the formation and peel off after fighters that come close.
    for (const e of r.escorts) {
      e.patrol.centre.copy(lp).add(new THREE.Vector3(0, 70, 0)).addScaledVector(lfwd, 150);
      e.plane.update(dt, e.plane.alive && !e.plane.lost ? e.brain.update(dt) : emptyPlaneIntent());
    }
    // Interceptors close on the bombers and stay on them.
    for (const e of r.interceptors) {
      e.patrol.centre.copy(lp);
      e.plane.update(dt, e.plane.alive && !e.plane.lost ? e.brain.update(dt) : emptyPlaneIntent());
    }
  }
}
