import * as THREE from "three";
import { audio } from "../audio/audio";
import { BALANCE } from "../config/balance";
import type { World } from "../core/World";
import { NATIONS, type NationId } from "../data/nations";
import type { Effects } from "../render/effects";
import type { Combat } from "../systems/combat";
import type { Boat } from "../systems/boat";
import type { Helicopter } from "../systems/helicopter";
import { Soldier } from "../systems/infantry";
import type { Battle, BattleEvent } from "../systems/objectives";
import type { Plane } from "../systems/plane";
import type { Tank } from "../systems/tank";
import type { RoleId } from "../data/roles";
import { net } from "./session";
import { STANCES, WEAPON_CLASSES, r2, r3, vec, type AvatarState, type ClientMsg, type EntitySpec, type LobbyPlayer, type Snapshot, type Vec3 } from "./protocol";

/** What the host's Game exposes to the bridge. */
export interface HostView {
  world: World;
  combat: Combat;
  effects: Effects;
  battle: Battle;
  nations: [NationId, NationId];
  /** Every soldier in the simulation (AI, the host's squad), not the avatars. */
  soldiers(): Soldier[];
  tanks(): Tank[];
  planes(): Plane[];
  helis(): Helicopter[];
  /** Boats and submarines (maps with a sea). */
  boats?(): Boat[];
  /** A spawn point at a side's camp and the way it faces. */
  campSpawn(team: 0 | 1, i: number): { pos: THREE.Vector3; yaw: number };
  /** Whether that side still gets reinforcements (the chain of command). */
  canReinforce(team: 0 | 1): boolean;
  /** A new avatar joined the side (hook it into kill stats etc.). */
  onAvatar?(s: Soldier): void;
}

interface Remote {
  player: LobbyPlayer;
  avatar: Soldier | null;
  respawnIn: number;
  known: Set<number>;
  spawnNo: number;
  lastYou: number;
}

const FX = ["tracer", "fireTracer", "impact", "explosion", "spark", "penetration", "dust", "muzzleBlast", "burn", "flames", "smokeCloud", "flakBurst", "muzzleFlash", "splash", "wake", "exhaust", "shellPath"] as const;

/**
 * Host side of a multiplayer battle: an avatar soldier for each remote player, driven by what
 * their client reports; shots resolved here; snapshots, effects and sounds streamed out at 20 Hz.
 */
export class HostBridge {
  private remotes = new Map<string, Remote>();
  /** Effects and sounds to mirror, each with the client that already made it itself (if any). */
  private fxQueue: { m: [string, unknown[]]; skip: string | null }[] = [];
  private sfxQueue: { m: [string, Vec3, number]; skip: string | null }[] = [];
  private restore: (() => void)[] = [];
  private sendTimer = 0;
  /** Suppress effect capture while replaying a client's own shot (they drew it already). */
  /** While a client's own shot is replayed: that client drew it already. */
  private shooter: string | null = null;

  constructor(private view: HostView) {
    net.onClientMsg = (from, m) => this.onMsg(from, m);
    net.onClientLeft = (id) => this.drop(id);
    for (const p of net.remotePlayers()) this.remotes.set(p.id, { player: p, avatar: null, respawnIn: 0, known: new Set(), spawnNo: 0, lastYou: 0 });
    this.capture();
  }

  /** Mirror every visual effect and sound the host makes to the clients. */
  private capture() {
    const fx = this.view.effects as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of FX) {
      const orig = fx[name];
      if (typeof orig !== "function") continue;
      fx[name] = (...args: unknown[]) => {
        this.fxQueue.push({ m: [name, args.map(pack)], skip: this.shooter });
        return orig.apply(fx, args);
      };
      this.restore.push(() => (fx[name] = orig));
    }
    const origPlay = audio.play.bind(audio);
    audio.play = ((kind: Parameters<typeof audio.play>[0], pos: THREE.Vector3, size = 1) => {
      this.sfxQueue.push({ m: [kind, [r2(pos.x), r2(pos.y), r2(pos.z)], size], skip: this.shooter });
      return origPlay(kind, pos, size);
    }) as typeof audio.play;
    this.restore.push(() => (audio.play = origPlay));
  }

  /** Everyone's avatars (alive or not) — they count for objectives and the chain of command. */
  avatars(team?: number): Soldier[] {
    const out: Soldier[] = [];
    for (const r of this.remotes.values()) if (r.avatar && (team === undefined || r.avatar.team === team)) out.push(r.avatar);
    return out;
  }

  isAvatar(s: Soldier) {
    for (const r of this.remotes.values()) if (r.avatar === s) return true;
    return false;
  }

  private spawn(r: Remote) {
    const team = r.player.team;
    const { pos, yaw } = this.view.campSpawn(team, 20 + r.spawnNo++ * 3);
    r.avatar?.dispose();
    const s = new Soldier(this.view.world, this.view.combat, {
      nation: this.view.nations[team],
      role: r.player.role as RoleId,
      fireMode: r.player.fireMode,
      team,
      position: pos,
      yaw,
      label: r.player.name,
    });
    r.avatar = s;
    this.view.onAvatar?.(s);
    net.sendTo(r.player.id, { t: "you", hp: s.health.health, max: s.health.maxHealth, alive: true, respawnIn: 0, teleport: vec(pos), yaw });
  }

  private drop(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    r.avatar?.dispose();
    this.remotes.delete(id);
  }

  private onMsg(from: string, m: ClientMsg) {
    const r = this.remotes.get(from);
    if (!r) return;
    if (m.t === "ready") {
      if (!r.avatar) this.spawn(r);
    } else if (m.t === "state") {
      if (r.avatar?.isAlive()) r.avatar.applyRemote(m.s as AvatarState);
    } else if (m.t === "fire") {
      if (!r.avatar) return;
      this.shooter = from;
      r.avatar.fireRemote(new THREE.Vector3(...m.o), new THREE.Vector3(...m.d), new THREE.Vector3(...m.m));
      this.shooter = null;
    }
  }

  tick(dt: number) {
    for (const r of this.remotes.values()) {
      const a = r.avatar;
      if (!a) continue;
      a.tickRemote(dt);
      if (!a.isAlive()) {
        if (r.respawnIn <= 0) r.respawnIn = this.view.canReinforce(r.player.team) ? BALANCE.battle.respawnDelaySec : Infinity;
        r.respawnIn -= dt;
        if (r.respawnIn <= 0 && Number.isFinite(r.respawnIn)) {
          r.respawnIn = 0;
          this.spawn(r);
        }
      }
      // Health for their HUD, four times a second.
      r.lastYou -= dt;
      if (r.lastYou <= 0) {
        r.lastYou = 0.25;
        net.sendTo(r.player.id, { t: "you", hp: Math.max(0, a.health.health), max: a.health.maxHealth, alive: a.isAlive(), respawnIn: a.isAlive() ? 0 : Math.max(0, r.respawnIn) });
      }
    }
    this.sendTimer -= dt;
    if (this.sendTimer > 0) return;
    this.sendTimer = 1 / 20;
    this.sendAll();
  }

  private sendAll() {
    if (!this.remotes.size) {
      this.fxQueue.length = this.sfxQueue.length = 0;
      return;
    }
    const v = this.view;
    const soldiers = [...v.soldiers(), ...this.avatars()];
    const specs: EntitySpec[] = [];
    const sRows: number[][] = [];
    const sOwner: Soldier[] = [];
    for (const s of soldiers) {
      sOwner.push(s);
      const an = s.model.anim;
      const flags =
        (s.isAlive() ? 1 : 0) | (s.aiming ? 2 : 0) | (an.grounded ? 4 : 0) | (s.sprinting ? 8 : 0) | (s.vehicle || !s.model.root.visible ? 16 : 0) | (s.chute === "open" ? 32 : 0) | (s.weapon.reloading ? 64 : 0);
      const wc = WEAPON_CLASSES.indexOf(s.weapon.def.class);
      sRows.push([s.id, r2(s.position.x), r2(s.position.y), r2(s.position.z), r3(s.yaw), r3(s.pitch), STANCES.indexOf(s.stance), r2(an.velX), r2(an.velZ), flags, wc]);
      specs.push({ id: s.id, k: "s", nation: s.nation.id, role: s.role.id, team: s.team, label: s.label });
    }
    const k: number[][] = [];
    for (const t of v.tanks()) {
      const q = t.model.root.quaternion;
      k.push([t.id, r2(t.position.x), r2(t.position.y), r2(t.position.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w), r3(t.turretYaw), r3(t.gunPitch), r2(t.model.hatchAmount), t.alive ? 1 : 0]);
      specs.push({ id: t.id, k: "t", def: t.def.id, nation: t.nation.id, team: t.team });
    }
    const a: number[][] = [];
    for (const p of v.planes()) {
      const st = p.state;
      a.push([p.id, r2(st.pos.x), r2(st.pos.y), r2(st.pos.z), r3(st.quat.x), r3(st.quat.y), r3(st.quat.z), r3(st.quat.w), p.alive ? 1 : 0, r2(st.throttle)]);
      specs.push({ id: p.id, k: "p", def: p.def.id, nation: p.nation.id, team: p.team });
    }
    const h: number[][] = [];
    for (const x of v.helis()) {
      h.push([x.id, r2(x.pos.x), r2(x.pos.y), r2(x.pos.z), r3(x.yaw), x.alive ? 1 : 0, r2(x.rotor)]);
      specs.push({ id: x.id, k: "h", def: x.def.id, nation: x.nation.id, team: x.team });
    }
    const n: number[][] = [];
    for (const x of v.boats?.() ?? []) {
      const m = x.model;
      n.push([x.id, r2(m.root.position.x), r2(m.root.position.y), r2(m.root.position.z), r3(x.yaw), r3(m.body.rotation.x), r3(m.body.rotation.z), x.alive ? 1 : 0, r2(x.ramp), r3(m.gunMount.rotation.y), r3(m.gunBarrel.rotation.x), m.periscope.visible ? 1 : 0]);
      specs.push({ id: x.id, k: "n", def: x.def.id, nation: x.nation.id, team: x.team });
    }
    const B = v.battle;
    const snapBase: Omit<Snapshot, "s"> = {
      t: "snap",
      time: r2(v.world.time),
      k,
      a,
      h,
      n,
      b: B.points.length
        ? { tickets: [Math.ceil(B.tickets[0]), Math.ceil(B.tickets[1])], timeLeft: Math.round(B.timeLeft), points: B.points.map((p) => [p.owner, r3(p.control), p.present[0], p.present[1]]) }
        : null,
    };
    const fx = this.fxQueue.splice(0);
    const sfx = this.sfxQueue.splice(0);
    for (const r of this.remotes.values()) {
      const id = r.player.id;
      const fresh = specs.filter((sp) => !r.known.has(sp.id) && sp.id !== r.avatar?.id);
      if (fresh.length) {
        for (const sp of fresh) r.known.add(sp.id);
        net.sendTo(id, { t: "spec", list: fresh });
      }
      // Their own soldier is drawn by their own browser.
      const rows = sRows.filter((_row, i) => sOwner[i] !== r.avatar);
      net.sendTo(id, { ...snapBase, s: rows });
      const myFx = fx.filter((e) => e.skip !== id).map((e) => e.m);
      const mySfx = sfx.filter((e) => e.skip !== id).map((e) => e.m);
      if (myFx.length) net.sendTo(id, { t: "fx", list: myFx });
      if (mySfx.length) net.sendTo(id, { t: "sfx", list: mySfx });
    }
  }

  /** Objective events, phrased for each player's side. */
  battleEvent(e: BattleEvent) {
    for (const r of this.remotes.values()) {
      const mine = (t: number) => t === r.player.team;
      let text: string | null = null;
      if (e.kind === "captured") text = `${mine(e.team) ? "We captured" : "The enemy captured"} ${e.point.id} · ${e.point.name}`;
      else if (e.kind === "neutralised") text = `${e.point.id} · ${e.point.name} ${mine(e.from) ? "lost — the enemy is taking it" : "neutralised"}`;
      else if (e.kind === "tickets-low") text = mine(e.team) ? "Our reinforcements are running low!" : "The enemy is running short of reinforcements";
      if (text) net.sendTo(r.player.id, { t: "feed", text });
    }
  }

  /** A town house came down: clients knock down theirs. */
  houseDown(i: number) {
    for (const r of this.remotes.values()) net.sendTo(r.player.id, { t: "house", i });
  }

  /** The battle is decided. */
  end(winner: 0 | 1, reason: string) {
    const name = (t: 0 | 1) => NATIONS[this.view.nations[t]].adjective;
    for (const r of this.remotes.values()) net.sendTo(r.player.id, { t: "end", winner, reason: `${name(winner)} victory — ${reason}` });
  }

  dispose() {
    for (const fn of this.restore) fn();
    this.restore = [];
    for (const r of this.remotes.values()) r.avatar?.dispose();
    this.remotes.clear();
    net.onClientMsg = net.onClientLeft = undefined;
  }
}

/** Vectors travel as {v: [x, y, z]}; everything else as is. */
export function pack(a: unknown): unknown {
  if (a && typeof a === "object" && "isVector3" in a) {
    const v = a as THREE.Vector3;
    return { v: [r2(v.x), r2(v.y), r2(v.z)] };
  }
  return a;
}

export function unpack(a: unknown): unknown {
  if (a && typeof a === "object" && "v" in a) {
    const [x, y, z] = (a as { v: Vec3 }).v;
    return new THREE.Vector3(x, y, z);
  }
  return a;
}
