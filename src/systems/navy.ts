import * as THREE from "three";
import { seaDistance } from "../maps/water";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";
import { boatOf, boatsOf, type BoatKind } from "../data/boats";
import type { NationId } from "../data/nations";
import type { Effects } from "../render/effects";
import { JETTY_DECK_Y, JETTY_LENGTH_M } from "../render/sea";
import type { SeaData } from "../maps/water";
import { Boat, emptyBoatIntent, type BoatIntent } from "./boat";
import type { Combat } from "./combat";
import type { Soldier } from "./infantry";
import { headingDir, hullDistance, hullOverlap, leadYaw, wrapAngle } from "./naval";

interface Torpedo {
  by: Boat;
  pos: THREE.Vector3;
  yaw: number;
  run: number;
  wakeT: number;
}

interface Charge {
  by: Boat;
  pos: THREE.Vector3;
  burst: number;
}

interface Captain {
  wp: THREE.Vector3 | null;
  target: Boat | null;
  scan: number;
  evadeT: number;
  /** Where the AI thinks a submerged sub is (sonar contact). */
  contact: THREE.Vector3 | null;
  /** Destroyers: what they're shelling ashore, and when to look again. */
  shore: Damageable | null;
  shoreScan: number;
  /** Beach assault: a landing craft's run in (form up offshore, run in, unload, back off). */
  landing?: { beach: THREE.Vector3; phase: "form" | "run" | "unload" | "leave"; t: number };
}

/** Torpedo boats and destroyers carry sonar and depth charges. */
const hunts = (b: Boat) => b.def.kind === "patrol" || b.def.kind === "destroyer";

interface FleetSlot {
  team: number;
  kind: BoatKind;
  boat: Boat | null;
  respawnIn: number;
  /** A boat left tied up at the jetty for anyone to take (not crewed by the AI). */
  spare: boolean;
  index: number;
  /** Which class of boat (an id from that nation's roster), so a fleet is a mix of classes. */
  model?: string;
}

/**
 * The navy (user request: boats and submarines): each side keeps torpedo boats and a submarine
 * at sea under AI captains, and a torpedo boat and a landing craft tied up at its jetty for
 * players. Runs the torpedoes and depth charges, keeps hulls from passing through each other,
 * and replaces lost boats after a while.
 */
export class Navy {
  readonly boats: Boat[] = [];
  private torpedoes: Torpedo[] = [];
  private charges: Charge[] = [];
  private captains = new Map<Boat, Captain>();
  /** Deck gunners (every boat has them, captained by the AI or not). */
  private mgCrews = new Map<Boat, { mgTarget: Damageable | null; mgScan: number }>();
  private slots: FleetSlot[] = [];
  private unloadQueue: { boat: Boat; at: number }[] = [];
  /** Recent depth-charge bursts (subs that hear them go deep). */
  private recentBursts: { pos: THREE.Vector3; t: number }[] = [];
  /** Landing craft done with their run: taken away (back to the transports). */
  private retire = new Set<Boat>();
  feed: (text: string) => void = () => {};
  /** Boats sunk, for the feed / kill credit. */
  onSunk?: (b: Boat, attackerId: number) => void;
  /** A soldier got off a boat (ashore, on the jetty, or overboard). */
  onDisembark?: (s: Soldier, b: Boat) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    readonly sea: SeaData,
    private nations: [NationId, NationId],
    /** Where each side's fleet starts at sea (x, z), instead of far out off its dock. */
    private stations: [[number, number] | null, [number, number] | null] = [null, null],
  ) {
    const N = BALANCE.naval;
    for (const team of [0, 1]) {
      let i = 0;
      // The enemy's fleet is the bigger one (user request: more enemy boats); each fleet cycles
      // through its nation's classes (Elco and Higgins PTs, Gato and Balao, S-boot and R-boot…).
      const extra = team === 1 ? N.enemyExtra : { patrol: 0, submarine: 0, destroyer: 0 };
      const add = (kind: "patrol" | "submarine" | "destroyer", n: number) => {
        const classes = boatsOf(this.nations[team], kind);
        for (let k = 0; k < n; k++) this.slots.push({ team, kind, boat: null, respawnIn: 0, spare: false, index: i++, model: classes.length ? classes[k % classes.length].id : undefined });
      };
      add("patrol", N.aiPatrolBoats + extra.patrol);
      add("submarine", N.aiSubmarines + extra.submarine);
      add("destroyer", N.aiDestroyers + extra.destroyer);
      this.slots.push({ team, kind: "patrol", boat: null, respawnIn: 0, spare: true, index: 0 });
      this.slots.push({ team, kind: "landing", boat: null, respawnIn: 0, spare: true, index: 1 });
    }
    for (const s of this.slots) this.fillSlot(s);
  }

  dock(team: number) {
    return this.sea.docks?.find((d) => d.team === team) ?? this.sea.docks?.[0] ?? { team, x: this.sea.coast[0][0], z: 0, yaw: Math.PI / 2 };
  }

  /** Where boats tie up at the jetty (alternating sides near its end). */
  berth(team: number, slot: number): { pos: THREE.Vector3; yaw: number } {
    const d = this.dock(team);
    const f = headingDir(d.yaw);
    const right = { x: Math.cos(d.yaw), z: -Math.sin(d.yaw) };
    const side = slot % 2 === 0 ? 1 : -1;
    const along = JETTY_LENGTH_M - 18 + Math.floor(slot / 2) * 14;
    return { pos: new THREE.Vector3(d.x + f.x * along + right.x * side * 7, 0, d.z + f.z * along + right.z * side * 7), yaw: d.yaw };
  }

  /**
   * Far out at sea off a side's dock (user request: boats start far away), heading in. AI
   * fleets come in from there; replacements too.
   */
  offshore(team: number, k: number): { pos: THREE.Vector3; yaw: number } {
    if (team === 1 && k % 2 === 1) {
      // Half the enemy fleet is already on its coast patrol off the battle when it starts.
      const F = BALANCE.naval.enemyCoastPatrol;
      const z = ((k * 0.37) % 1) * 2 * F.spanM - F.spanM;
      return { pos: new THREE.Vector3(seaDistance(this.sea, 0, z) - F.offshoreM - (k % 3) * 120, 0, z), yaw: Math.PI };
    }
    const st = this.stations[team];
    if (st) {
      // A given station (beach assault): ships spread in two lines, bows toward the coast.
      const yaw = Math.atan2(-(this.sea.coast[0][0] - st[0]), 0);
      // Two lines of six, then another line further out for bigger fleets.
      return { pos: new THREE.Vector3(st[0] - (k % 2) * 90 - Math.floor(k / 6) * 200, 0, st[1] + ((k % 6) - 2.5) * 80), yaw };
    }
    const d = this.dock(team);
    const f = headingDir(d.yaw);
    const r = { x: Math.cos(d.yaw), z: -Math.sin(d.yaw) };
    const out = BALANCE.naval.startOffshoreM + (k % 3) * 70;
    const side = ((k % 5) - 2) * 70;
    return { pos: new THREE.Vector3(d.x + f.x * out + r.x * side, 0, d.z + f.z * out + r.z * side), yaw: d.yaw + Math.PI };
  }

  private spawn(team: number, kind: BoatKind, at: { pos: THREE.Vector3; yaw: number }, id?: string): Boat {
    const b = new Boat(this.world, this.combat, this.effects, boatOf(this.nations[team], kind, id), team, at.pos, at.yaw);
    b.onEvent = (_b, t) => {
      if (this.isPlayerBoat(b)) this.feed(t);
    };
    b.onDestroyed = (bb, attacker) => this.onSunk?.(bb, attacker);
    b.onTorpedo = (bb, from, yaw) => this.torpedoes.push({ by: bb, pos: from.clone().setY(-BALANCE.naval.torpedoRunDepthM), yaw, run: 0, wakeT: 0 });
    b.onDepthCharge = (bb, at, burst) => {
      this.charges.push({ by: bb, pos: at.clone().setY(0), burst });
      this.effects.splash(at, 0.8);
    };
    this.boats.push(b);
    return b;
  }

  private fillSlot(s: FleetSlot) {
    const at = s.spare ? this.berth(s.team, s.index) : this.offshore(s.team, s.index);
    s.boat = this.spawn(s.team, s.kind, at, s.model);
    if (!s.spare) this.captains.set(s.boat, this.newCaptain());
  }

  private newCaptain(): Captain {
    return { wp: null, target: null, scan: Math.random(), evadeT: 0, contact: null, shore: null, shoreScan: Math.random() * 2 };
  }

  // ── Beach assault ─────────────────────────────────────────────────────

  /** A landing craft forming up at `start` for troops; `launch` sends it in to `beach`. */
  spawnLandingRun(team: number, start: THREE.Vector3, beach: THREE.Vector3, model?: string): Boat {
    const yaw = Math.atan2(-(beach.x - start.x), -(beach.z - start.z));
    const b = this.spawn(team, "landing", { pos: start, yaw }, model);
    const c = this.newCaptain();
    c.landing = { beach: beach.clone(), phase: "form", t: 0 };
    this.captains.set(b, c);
    return b;
  }

  /** A beached craft's tank drives off down the ramp onto the sand. */
  private putTankAshore(b: Boat) {
    const t = b.cargo;
    b.cargo = null;
    if (!t) return;
    if (!t.alive) {
      t.carrier = null;
      return;
    }
    const f = b.forward(new THREE.Vector3());
    t.landAt(b.pos.clone().addScaledVector(f, b.def.lengthM / 2 + t.dims.hull[2] / 2 + 2), b.yaw);
    setTimeout(() => (b.rampOpen = false), 3000);
  }

  launch(b: Boat) {
    const l = this.captains.get(b)?.landing;
    if (l?.phase === "form") l.phase = "run";
  }

  private landingRun(b: Boat, c: Captain, dt: number, now: number, i: BoatIntent): BoatIntent {
    const l = c.landing!;
    l.t += dt;
    if (l.phase === "run") {
      this.steer(b, l.beach, i, 1);
      if (b.beached) {
        l.phase = "unload";
        l.t = 0;
        this.unload(b, now, true);
      }
    } else if (l.phase === "unload") {
      i.throttle = 0.3; // keep her pushed onto the sand
      if (b.cargo) {
        b.rampOpen = true;
        if (l.t > 1.5) this.putTankAshore(b);
      } else if (b.passengers.length === 0 && l.t > 2) {
        l.phase = "leave";
        l.t = 0;
      } else if (l.t > 20) this.unload(b, now, true);
    } else if (l.phase === "leave") {
      i.throttle = -1;
      if (l.t > BALANCE.beachAssault.leaveSec) this.retire.add(b);
    }
    return i;
  }

  // ── Player ────────────────────────────────────────────────────────────

  /** The boat this soldier is aboard. */
  boatOf(s: Soldier): Boat | null {
    return s.vehicle instanceof Boat ? s.vehicle : null;
  }
  private playerRef: Soldier | null = null;
  private isPlayerBoat(b: Boat) {
    return !!this.playerRef && b.aboard().includes(this.playerRef);
  }

  /**
   * Deploy option "Navy": a fresh boat of the chosen kind for the player — tied up at the jetty
   * (torpedo boat, landing craft), or out at sea off the dock (submarine). The squad rides along.
   */
  deployPlayer(kind: BoatKind, team: number, player: Soldier, squad: readonly Soldier[], id?: string): Boat {
    for (const m of squad) {
      const b = this.boatOf(m);
      if (b) b.unboard(m);
    }
    const at = this.offshore(team, kind === "destroyer" ? 9 : kind === "submarine" ? 7 : kind === "landing" ? 6 : 8);
    const b = this.spawn(team, kind, at, id);
    b.board(player, true);
    for (const m of squad) if (m !== player && m.isAlive()) b.board(m, false);
    this.playerRef = player;
    this.feed(
      kind === "submarine"
        ? `Captain of the ${b.def.name} — W forward, S back, A/D steer, C dive, Space surface, R torpedo, LMB deck gun (surfaced)`
        : kind === "destroyer"
          ? `Captain of the ${b.def.name} — W forward, S back, A/D steer, LMB main guns (turrets that bear fire in turn), R torpedo, G depth charge`
          : kind === "landing"
          ? `At the helm of the ${b.def.name} with ${b.passengers.length} men — run her onto the beach and press G to drop the ramp`
          : `Captain of the ${b.def.name} — W forward, S back, A/D steer, R torpedo, G depth charge, LMB ${b.def.gun?.name ?? "gun"}`,
    );
    return b;
  }

  /** E: get aboard a friendly boat alongside (the helm if free), or get off the one you're on. */
  toggleBoard(s: Soldier): boolean {
    this.playerRef = s;
    const mine = this.boatOf(s);
    if (mine) {
      this.disembark(s, mine);
      return true;
    }
    if (s.vehicle) return false;
    let best: Boat | null = null;
    let bestD: number = BALANCE.naval.boardRadiusM;
    for (const b of this.boats) {
      if (!b.alive || b.team !== s.team || b.deep) continue;
      const d = hullDistance(b.pos, b.yaw, b.def.lengthM, b.def.beamM, s.position);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) return false;
    // The AI captain hands over the helm.
    const helm = !best.captain;
    this.captains.delete(best);
    for (const sl of this.slots) if (sl.boat === best) sl.boat = null;
    best.board(s, helm);
    this.feed(helm ? `At the helm of the ${best.def.name}` : `Aboard the ${best.def.name}`);
    return true;
  }

  private disembark(s: Soldier, b: Boat) {
    b.unboard(s);
    const f = b.forward(new THREE.Vector3());
    const right = new THREE.Vector3(Math.cos(b.yaw), 0, -Math.sin(b.yaw));
    const jetty = this.nearJetty(b);
    let at: THREE.Vector3;
    if (b.beached) at = b.pos.clone().addScaledVector(f, b.def.lengthM / 2 + 2.5).setY(0.3);
    else if (jetty) at = jetty;
    else at = b.pos.clone().addScaledVector(right, b.def.beamM / 2 + 2).setY(0.2);
    s.setVehicle(null, at, b.yaw);
    this.onDisembark?.(s, b);
    this.feed(b.beached ? "Ashore!" : jetty ? "On the jetty" : "Over the side — swim for it");
  }

  /** A point on the jetty deck beside the boat, if it's alongside one. */
  private nearJetty(b: Boat): THREE.Vector3 | null {
    for (const d of this.sea.docks ?? []) {
      const f = headingDir(d.yaw);
      const along = Math.max(0, Math.min(JETTY_LENGTH_M, (b.pos.x - d.x) * f.x + (b.pos.z - d.z) * f.z));
      const p = new THREE.Vector3(d.x + f.x * along, JETTY_DECK_Y + 0.05, d.z + f.z * along);
      if (Math.hypot(p.x - b.pos.x, p.z - b.pos.z) < b.def.beamM / 2 + 6) return p;
    }
    return null;
  }

  /** G on a landing craft: down ramp and everyone out (beached or at the jetty). */
  unload(b: Boat, now: number, quiet = false) {
    if (b.def.kind !== "landing") return false;
    if (quiet) {
      if (!b.passengers.length || this.unloadQueue.some((u) => u.boat === b)) return true;
      b.rampOpen = true;
      b.passengers.forEach((_s, k) => this.unloadQueue.push({ boat: b, at: now + 0.8 + k * 0.45 }));
      if (this.isPlayerBoat(b)) this.feed("Ramp down — go, go, go!");
      return true;
    }
    if (!b.beached && !this.nearJetty(b)) {
      this.feed("Run her onto the beach first (or come alongside the jetty)");
      return true;
    }
    if (b.passengers.length === 0) {
      this.feed("No troops aboard");
      return true;
    }
    b.rampOpen = true;
    b.passengers.forEach((_s, i) => this.unloadQueue.push({ boat: b, at: now + 0.8 + i * 0.45 }));
    this.feed(b.beached ? "Ramp down — go, go, go!" : "Ramp down — out onto the jetty");
    return true;
  }

  private updateUnload(now: number) {
    for (let i = this.unloadQueue.length - 1; i >= 0; i--) {
      const u = this.unloadQueue[i];
      if (u.at > now) continue;
      this.unloadQueue.splice(i, 1);
      const b = u.boat;
      const s = b.passengers[0];
      if (!s || !b.alive) continue;
      b.unboard(s);
      const f = b.forward(new THREE.Vector3());
      const right = new THREE.Vector3(Math.cos(b.yaw), 0, -Math.sin(b.yaw));
      const jetty = this.nearJetty(b);
      const at = b.beached
        ? b.pos.clone().addScaledVector(f, b.def.lengthM / 2 + 3 + Math.random() * 4).addScaledVector(right, (Math.random() - 0.5) * 4).setY(0.3)
        : jetty ?? b.pos.clone().addScaledVector(right, b.def.beamM / 2 + 2).setY(0.2);
      s.setVehicle(null, at, b.yaw);
      this.onDisembark?.(s, b);
      if (b.passengers.length === 0) setTimeout(() => (b.rampOpen = false), 4000);
    }
  }

  // ── Tick ──────────────────────────────────────────────────────────────

  tick(dt: number, now: number, player: Soldier, playerIntent: BoatIntent | null) {
    this.playerRef = player;
    for (const b of this.boats) {
      let intent: BoatIntent;
      if (b.captain === player && playerIntent) intent = playerIntent;
      else if (b.alive && (this.captains.has(b) || (b.captain && b.captain !== player && b.captain.isAlive()))) {
        let c = this.captains.get(b);
        if (!c) this.captains.set(b, (c = this.newCaptain()));
        intent = this.captainIntent(b, c, dt, now);
      } else {
        intent = emptyBoatIntent();
        intent.dive = b.isSub && !b.captain ? 1 : 0;
      }
      b.update(dt, intent);
      if (b.alive) this.gunners(b, dt);
    }
    this.updateTorpedoes(dt);
    this.updateCharges(dt, now);
    this.collide(dt);
    this.updateUnload(now);
    this.recentBursts = this.recentBursts.filter((x) => now - x.t < 20);
    // Sunk boats go; fleet slots refill after a while.
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const b = this.boats[i];
      if (this.retire.has(b)) {
        this.retire.delete(b);
        for (const s of [...b.aboard()]) b.unboard(s);
        if (b.cargo) b.cargo.carrier = null;
        b.cargo = null;
      } else if (!b.sunk) continue;
      this.boats.splice(i, 1);
      this.captains.delete(b);
      this.mgCrews.delete(b);
      b.dispose();
    }
    for (const s of this.slots) {
      if (s.boat && (s.boat.alive || !this.boats.includes(s.boat)) && s.boat.alive) continue;
      if (s.boat && !s.boat.alive) {
        s.boat = null;
        s.respawnIn = BALANCE.naval.aiRespawnSec;
      }
      if (!s.boat) {
        s.respawnIn -= dt;
        if (s.respawnIn <= 0) this.fillSlot(s);
      }
    }
  }

  /** What an enemy can make out of this boat: a deep submarine only by sonar. */
  private visibleTo(b: Boat, from: Boat, dist: number): boolean {
    const N = BALANCE.naval;
    if (!b.submerged) return dist < N.engageRangeM;
    if (!b.deep) return dist < N.periscopeSpotM;
    return hunts(from) && dist < N.sonarRangeM && (Math.abs(b.speed) > 1 || dist < 150);
  }

  private captainIntent(b: Boat, c: Captain, dt: number, now: number): BoatIntent {
    const N = BALANCE.naval;
    const i = emptyBoatIntent();
    if (c.landing) return this.landingRun(b, c, dt, now, i);
    c.scan -= dt;
    if (c.scan <= 0) {
      c.scan = 1;
      c.target = null;
      let best = Infinity;
      for (const o of this.boats) {
        if (o.team === b.team || !o.alive) continue;
        const d = o.pos.distanceTo(b.pos);
        if (!this.visibleTo(o, b, d)) continue;
        // Submarines go after surface ships; landing craft don't look for fights.
        if (b.isSub && o.isSub && o.submerged) continue;
        if (b.def.kind === "landing") continue;
        // Warships first: a landing craft only when nothing else is about.
        const score = o.def.kind === "landing" ? d * 2.5 : d;
        if (score < best) {
          best = score;
          c.target = o;
        }
      }
      if (c.target?.submerged) c.contact = c.target.pos.clone();
    }
    const t = c.target?.alive ? c.target : null;

    if (b.isSub) {
      // Depth: periscope depth to hunt, deep to run; heard depth charges or badly hurt: go deep and slip away.
      const hurt = b.health.hull / b.def.health < 0.5;
      if (this.recentBursts.some((x) => x.pos.distanceTo(b.pos) < 120 && now - x.t < 2)) c.evadeT = 35;
      // A sub hunter closing in: go deep before it gets overhead.
      const hunter = this.boats.some((o) => o.alive && o.team !== b.team && hunts(o) && o.def.depthCharges > 0 && o.pos.distanceTo(b.pos) < N.subEvadeHunterM);
      if (hunter) c.evadeT = Math.max(c.evadeT, 12);
      c.evadeT -= dt;
      const want = c.evadeT > 0 || hurt ? (b.def.maxDepthM ?? 40) - 2 : N.periscopeDepthM;
      i.dive = b.keel < want - 0.5 ? -1 : b.keel > want + 0.5 ? 1 : 0;
      if (c.evadeT > 0 && t) {
        // Away from the threat at full speed.
        const away = b.pos.clone().multiplyScalar(2).sub(t.pos);
        this.steer(b, away, i, 1);
        return i;
      }
    }

    if (!t) {
      if (b.def.kind === "destroyer" && this.bombard(b, c, dt, i)) return i;
      if (!c.wp || Math.hypot(c.wp.x - b.pos.x, c.wp.z - b.pos.z) < 60) c.wp = this.patrolPoint(b);
      this.steer(b, c.wp, i, b.isSub ? 0.6 : 0.55);
      return i;
    }
    const dist = Math.hypot(t.pos.x - b.pos.x, t.pos.z - b.pos.z);
    if (t.submerged && hunts(b) && b.depthCharges > 0) {
      // Sonar hunt (at periscope depth too: the guns and torpedoes can't reach a sub under water): run over the contact and roll charges set a little above it.
      const at = c.contact ?? t.pos;
      this.steer(b, at, i, 1);
      if (hullDistance(at, 0, 1, 1, b.pos) < 30) {
        i.depthCharge = true;
        i.chargeDepth = Math.max(8, t.keel - 2);
      }
      return i;
    }
    // Torpedo run: point at the lead and fire when lined up.
    const vel = t.velocity(new THREE.Vector3());
    const lead = leadYaw(b.pos, t.pos, vel, N.torpedoSpeedMs);
    const torpedoTarget = t.def.kind === "landing" ? false : !t.submerged ? true : !t.deep;
    if (b.torpedoes > 0 && lead !== null && dist < N.torpedoAttackRangeM && dist > N.torpedoArmM * 2 && torpedoTarget && !b.deep) {
      const err = wrapAngle(lead - b.yaw);
      const aim = b.pos.clone().add(new THREE.Vector3(-Math.sin(lead) * 100, 0, -Math.cos(lead) * 100));
      this.steer(b, aim, i, b.isSub ? 0.5 : 0.9);
      if (Math.abs(err) < 0.05 && !this.friendlyInLine(b, lead, dist + 100, 15)) i.torpedo = true;
    } else if (b.isSub) {
      // Out of torpedoes: break off.
      if (!c.wp || Math.hypot(c.wp.x - b.pos.x, c.wp.z - b.pos.z) < 60) c.wp = this.patrolPoint(b);
      this.steer(b, c.wp, i, 0.6);
    } else {
      // Gun run: close in, then circle at gun range.
      const stand = b.def.kind === "destroyer" ? 550 : 360;
      if (dist > stand) this.steer(b, t.pos, i, 1);
      else {
        const toT = Math.atan2(-(t.pos.x - b.pos.x), -(t.pos.z - b.pos.z));
        const circle = toT + Math.PI / 2;
        this.steer(b, b.pos.clone().add(new THREE.Vector3(-Math.sin(circle) * 80, 0, -Math.cos(circle) * 80)), i, b.def.kind === "destroyer" ? 0.6 : 0.8);
      }
    }
    if (!t.deep && dist < (b.def.kind === "destroyer" ? N.engageRangeM : N.gunRangeM) && !b.submerged) {
      const mv = b.def.gun?.muzzleVelocity ?? 800;
      const tof = dist / mv;
      const aim = t.aimPoint(new THREE.Vector3()).addScaledVector(vel, tof);
      aim.y += 0.5 * 9.81 * BALANCE.tank.shellGravityMult * tof * tof;
      i.gunDir = aim.sub(b.pos.clone().setY(b.def.freeboardM + 1)).normalize();
      i.fireGun = !this.friendlyInLine(b, Math.atan2(-i.gunDir.x, -i.gunDir.z), dist * 0.9, 6);
    }
    return i;
  }

  /**
   * Friendly fire is on: is one of our own boats in the way along `yaw` within `range`? AI
   * captains hold fire rather than torpedo or shell their own side.
   */
  private friendlyInLine(b: Boat, yaw: number, range: number, clearM: number): boolean {
    const f = headingDir(yaw);
    for (const o of this.boats) {
      if (o === b || !o.alive || o.team !== b.team || o.deep) continue;
      const dx = o.pos.x - b.pos.x;
      const dz = o.pos.z - b.pos.z;
      const along = dx * f.x + dz * f.z;
      if (along < -o.def.lengthM / 2 || along > range) continue;
      if (Math.abs(dx * f.z - dz * f.x) < o.def.lengthM / 2 + clearM) return true;
    }
    return false;
  }

  /**
   * Destroyers with nothing to fight at sea: shell enemies ashore they can see (tanks and guns
   * first, then infantry), cruising slowly off the coast. Returns false when there's nothing.
   */
  private bombard(b: Boat, c: Captain, dt: number, i: BoatIntent): boolean {
    const N = BALANCE.naval;
    c.shoreScan -= dt;
    if (c.shoreScan <= 0 || (c.shore && !c.shore.isAlive())) {
      c.shoreScan = N.shoreRetargetSec;
      c.shore = null;
      let best = Infinity;
      const eye = b.pos.clone().setY(b.def.freeboardM + 9);
      const p = new THREE.Vector3();
      for (const d of this.world.allDamageables()) {
        if (d.team === b.team || !d.isAlive() || d instanceof Boat || d.isAircraft) continue;
        d.centre(p);
        if (this.world.waterDepth(p.x, p.z) > 0.5) continue; // swimmers and boats aren't shore targets
        const dist = p.distanceTo(eye);
        if (dist > N.shoreBombardRangeM) continue;
        const score = dist * (d.isVehicle ? 0.5 : 1);
        if (score > best) continue;
        if (this.world.raycast(eye, p.clone().sub(eye).normalize(), dist - 2, GROUPS.cameraQuery)) continue;
        // Not where our own men are close enough to be caught by the shell.
        if (this.friendsNear(b.team, p, (b.def.gun?.splashRadiusM ?? 6) * 2.5)) continue;
        best = score;
        c.shore = d;
      }
    }
    let t = c.shore?.isAlive() ? c.shore : null;
    if (t && this.friendsNear(b.team, t.centre(new THREE.Vector3()), (b.def.gun?.splashRadiusM ?? 6) * 2.5)) t = c.shore = null;
    if (!t) return false;
    // Steam slowly broadside-on to the target, keeping off the shallows.
    const p = t.centre(new THREE.Vector3());
    const toT = Math.atan2(-(p.x - b.pos.x), -(p.z - b.pos.z));
    const along = toT + Math.PI / 2;
    this.steer(b, b.pos.clone().add(new THREE.Vector3(-Math.sin(along) * 120, 0, -Math.cos(along) * 120)), i, 0.35);
    const dist = Math.hypot(p.x - b.pos.x, p.z - b.pos.z);
    const mv = b.def.gun?.muzzleVelocity ?? 800;
    const tof = dist / mv;
    p.y += 0.5 * 9.81 * BALANCE.tank.shellGravityMult * tof * tof;
    i.gunDir = p.sub(b.pos.clone().setY(b.def.freeboardM + 1.5)).normalize();
    // Over the landing craft's heads only when they're well clear of the line.
    i.fireGun = !this.friendlyInLine(b, Math.atan2(-i.gunDir.x, -i.gunDir.z), dist - 60, 8);
    return true;
  }

  private friendsNear(team: number, at: THREE.Vector3, r: number): boolean {
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) if (d.team === team && d.isAlive() && !(d instanceof Boat) && d.centre(c).distanceTo(at) < r) return true;
    return false;
  }

  /** Rudder and telegraph toward a point, turning away from shallows ahead. */
  private steer(b: Boat, to: THREE.Vector3, i: BoatIntent, throttle: number) {
    const want = Math.atan2(-(to.x - b.pos.x), -(to.z - b.pos.z));
    let err = wrapAngle(want - b.yaw);
    // Shallows ahead: turn toward whichever side is deeper.
    const look = Math.max(60, Math.abs(b.speed) * 8 + b.def.lengthM);
    const probe = (a: number) => {
      const y = b.yaw + a;
      return this.world.waterDepth(b.pos.x - Math.sin(y) * look, b.pos.z - Math.cos(y) * look);
    };
    const need = b.keel + 1.5;
    if (b.def.kind !== "landing" && probe(0) < need) {
      err = probe(0.6) > probe(-0.6) ? 1 : -1;
      throttle = Math.min(throttle, 0.4);
    }
    i.rudder = THREE.MathUtils.clamp(-err * 2, -1, 1);
    i.throttle = Math.abs(err) > 1.2 ? throttle * 0.5 : throttle;
  }

  private patrolPoint(b: Boat): THREE.Vector3 {
    const N = BALANCE.naval;
    // Patrols range around a station between the coast and where the fleets start.
    const d0 = this.dock(b.team);
    const f0 = headingDir(d0.yaw);
    const home = new THREE.Vector3(d0.x + f0.x * N.patrolStationM, 0, d0.z + f0.z * N.patrolStationM);
    // With a given station (beach assault), halfway between it and the dock's.
    const st = this.stations[b.team];
    if (st) home.set((home.x + st[0]) / 2, 0, (home.z + st[1]) / 2);
    // Enemy surface ships mostly patrol the coast off the battle (user request: enemy ships you
    // actually see), close enough to be seen from the beach and to shell what's ashore.
    // DESIGN-NOTE: every map puts the front around z = 0, between the two camps.
    const F = N.enemyCoastPatrol;
    if (b.team === 1 && !b.isSub && Math.random() < F.share) {
      const z = (Math.random() * 2 - 1) * F.spanM;
      const out = F.offshoreM * (0.7 + Math.random() * 0.6);
      for (let k = 0; k < 8; k++) {
        const p = new THREE.Vector3(seaDistance(this.sea, 0, z) - out - k * 60, 0, z);
        if (this.world.waterDepth(p.x, p.z) > b.keel + 3) return p;
      }
    }
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * N.patrolRadiusM;
      const p = new THREE.Vector3(home.x + Math.cos(a) * r, 0, home.z + Math.sin(a) * r);
      if (Math.abs(p.z) > 2700 || p.x < -2900) continue;
      if (this.world.waterDepth(p.x, p.z) > b.keel + (b.isSub ? 12 : 3)) return p;
    }
    return home;
  }

  /** Deck machine guns: AI gunners on every boat engage the nearest enemy in reach (aircraft too). */
  private gunners(b: Boat, dt: number) {
    if (!b.def.mgs) return;
    let c = this.mgCrews.get(b);
    if (!c) this.mgCrews.set(b, (c = { mgTarget: null, mgScan: Math.random() }));
    c.mgScan -= dt;
    if (c.mgScan <= 0) {
      c.mgScan = 0.7;
      c.mgTarget = null;
      let best: number = 550;
      const eye = b.pos.clone().setY(b.def.freeboardM + 1.5);
      for (const d of this.world.allDamageables()) {
        if (d.team === b.team || !d.isAlive() || d === b) continue;
        if (d instanceof Boat && d.deep) continue;
        const p = d.centre(new THREE.Vector3());
        const dist = p.distanceTo(eye);
        if (dist > best) continue;
        if (!(d as Damageable).isAircraft && this.world.raycast(eye, p.clone().sub(eye).normalize(), dist - 1.5, GROUPS.cameraQuery)) continue;
        // Friendly fire is on: not through our own men.
        const first = this.world.raycast(eye, p.clone().sub(eye).normalize(), dist, GROUPS.bulletQuery, { owner: b });
        if (first?.hitbox && first.hitbox.owner !== d && first.hitbox.owner.team === b.team) continue;
        best = dist;
        c.mgTarget = d;
      }
    }
    const t = c.mgTarget?.isAlive() ? c.mgTarget : null;
    b.fireMgs(dt, t ? (t.aimPoint ? t.aimPoint(new THREE.Vector3()) : t.centre(new THREE.Vector3())) : null);
  }

  private updateTorpedoes(dt: number) {
    const N = BALANCE.naval;
    for (let k = this.torpedoes.length - 1; k >= 0; k--) {
      const tp = this.torpedoes[k];
      const step = N.torpedoSpeedMs * dt;
      tp.pos.x += -Math.sin(tp.yaw) * step;
      tp.pos.z += -Math.cos(tp.yaw) * step;
      tp.run += step;
      tp.wakeT -= dt;
      if (tp.wakeT <= 0) {
        tp.wakeT = 0.1;
        this.effects.wake(tp.pos.clone().setY(0), 0.7);
      }
      let boom = false;
      if (this.world.waterDepth(tp.pos.x, tp.pos.z) < 1.5) boom = true;
      if (!boom && tp.run > N.torpedoArmM) {
        for (const b of this.boats) {
          if (!b.alive || b === tp.by) continue;
          // Runs over a submarine whose hull top is deeper than the torpedo, and under a
          // flat-bottomed landing craft (set for ships, it runs deeper than one draws).
          if (b.isSub && b.keel - b.def.beamM > N.torpedoRunDepthM) continue;
          if (b.def.kind === "landing") continue;
          if (hullDistance(b.pos, b.yaw, b.def.lengthM, b.def.beamM, tp.pos) < 0.8) {
            boom = true;
            break;
          }
        }
      }
      if (boom) {
        this.combat.blast(tp.by, tp.pos.clone(), N.torpedoRadiusM, N.torpedoDamage, "Torpedo");
        this.torpedoes.splice(k, 1);
      } else if (tp.run > N.torpedoRangeM) this.torpedoes.splice(k, 1);
    }
  }

  private updateCharges(dt: number, now: number) {
    const N = BALANCE.naval;
    for (let k = this.charges.length - 1; k >= 0; k--) {
      const ch = this.charges[k];
      ch.pos.y -= N.depthChargeSinkMs * dt;
      const floor = -this.world.waterDepth(ch.pos.x, ch.pos.z);
      if (ch.pos.y <= -ch.burst || ch.pos.y <= floor) {
        this.combat.blast(ch.by, ch.pos.clone(), N.depthChargeRadiusM, N.depthChargeDamage, "Depth charge");
        this.recentBursts.push({ pos: ch.pos.clone(), t: now });
        this.charges.splice(k, 1);
      }
    }
  }

  /** Hulls push apart; hitting another boat at speed hurts both. */
  private collide(dt: number) {
    const N = BALANCE.naval;
    const list = this.boats.filter((b) => b.alive);
    for (let a = 0; a < list.length; a++)
      for (let c = a + 1; c < list.length; c++) {
        const A = list[a];
        const B = list[c];
        // A submerged submarine passes under surface boats.
        if (A.submerged !== B.submerged || (A.submerged && Math.abs(A.keel - B.keel) > 6)) continue;
        if (Math.hypot(A.pos.x - B.pos.x, A.pos.z - B.pos.z) > (A.def.lengthM + B.def.lengthM) / 2 + 2) continue;
        const ov = hullOverlap({ c: A.pos, yaw: A.yaw, L: A.def.lengthM, B: A.def.beamM }, { c: B.pos, yaw: B.yaw, L: B.def.lengthM, B: B.def.beamM });
        if (ov <= 0) continue;
        const n = new THREE.Vector3(B.pos.x - A.pos.x, 0, B.pos.z - A.pos.z);
        if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
        n.normalize();
        const closing = A.velocity(new THREE.Vector3()).sub(B.velocity(new THREE.Vector3())).dot(n);
        // Lighter boats get shoved further.
        const wa = B.def.lengthM / (A.def.lengthM + B.def.lengthM);
        A.pos.addScaledVector(n, -ov * wa);
        B.pos.addScaledVector(n, ov * (1 - wa));
        // DESIGN-NOTE: damage goes by the closing speed the real boats would have had (boats run
        // several times faster than life, BALANCE.naval.speedMult), or landing craft forming up
        // side by side at ten times speed would stave each other in on a nudge.
        const real = closing / Math.max(N.speedMult[A.def.kind], N.speedMult[B.def.kind]);
        if (real > 2) {
          const dmg = real * 3.6 * N.rammingDamagePerKmh;
          A.applyExplosion(dmg * (B.def.lengthM / A.def.lengthM) * 0.5, B.id);
          B.applyExplosion(dmg * (A.def.lengthM / B.def.lengthM) * 0.5, A.id);
          A.speed *= 0.4;
          B.speed *= 0.4;
          this.effects.splash(A.pos.clone().add(B.pos).multiplyScalar(0.5), 1.5);
          if (this.isPlayerBoat(A) || this.isPlayerBoat(B)) this.feed(`Collision with the ${this.isPlayerBoat(A) ? B.def.name : A.def.name}!`);
        }
      }
    void dt;
  }

  /** HUD for the soldier's boat. */
  hud(s: Soldier) {
    const b = this.boatOf(s);
    if (!b) return null;
    return b.hud(b.captain === s ? "captain" : "passenger");
  }

  dispose() {
    for (const b of this.boats) b.dispose();
    this.boats.length = 0;
    this.torpedoes.length = 0;
    this.charges.length = 0;
  }
}
