import type { TimeOfDay, WeatherId } from "../data/weather";
/**
 * Multiplayer wire protocol (team PvP + AI over peer-to-peer WebRTC).
 *
 * One browser hosts: it runs the whole simulation (AI, physics, damage, objectives) with each
 * remote player as an avatar soldier on their side. Clients move their own soldier locally (so
 * controls feel instant), send its state and their shots to the host, and draw everything else
 * from the host's snapshots. Hits, deaths, captures and tickets are decided by the host only.
 */
import type { MapId } from "../data/maps";
import type { NationId } from "../data/nations";
import type { Difficulty } from "../core/store";
import type { WeaponClass } from "../data/weapons";

export const STANCES = ["stand", "crouch", "prone"] as const;
export const WEAPON_CLASSES: readonly WeaponClass[] = ["rifle", "carbine", "smg", "assault_rifle", "lmg", "anti_tank", "pistol"];

export type Vec3 = [number, number, number];

export interface LobbyPlayer {
  /** Peer id (the host's is the room id). */
  id: string;
  name: string;
  team: 0 | 1;
  vote: MapId | null;
  host: boolean;
  /** The soldier they play (their squad's first slot). */
  role: string;
  fireMode: "semi" | "auto";
}

export interface LobbyState {
  players: LobbyPlayer[];
  /** Side 0 is the host's nation, side 1 the enemy nation the host picked. */
  nations: [NationId, NationId];
  difficulty: Difficulty;
}

/** What a client sends to the host. */
export type ClientMsg =
  | { t: "hello"; name: string; role: string; fireMode: "semi" | "auto" }
  | { t: "team"; team: 0 | 1 }
  | { t: "vote"; map: MapId }
  | { t: "ready" }
  | { t: "state"; s: AvatarState }
  | { t: "fire"; o: Vec3; d: Vec3; m: Vec3 }
  | { t: "chat"; text: string };

/** The client's own soldier, as it reports it. */
export interface AvatarState {
  p: Vec3;
  yaw: number;
  pitch: number;
  stance: "stand" | "crouch" | "prone";
  vx: number;
  vz: number;
  vy: number;
  grounded: boolean;
  sprint: boolean;
  aim: boolean;
  reload: boolean;
  weapon: number;
}

export interface StartInfo {
  map: MapId;
  nations: [NationId, NationId];
  difficulty: Difficulty;
  team: 0 | 1;
  role: string;
  fireMode: "semi" | "auto";
  /** The host's weather and hour (clear day when missing: an older host). */
  weather?: WeatherId;
  timeOfDay?: TimeOfDay;
}

/** Static facts about an entity, sent once before it first appears in a snapshot. */
export type EntitySpec =
  | { id: number; k: "s"; nation: NationId; role: string; team: number; label: string }
  | { id: number; k: "t"; def: string; nation: NationId; team: number }
  | { id: number; k: "p"; def: string; nation: NationId; team: number }
  | { id: number; k: "h"; def: string; nation: NationId; team: number }
  | { id: number; k: "n"; def: string; nation: NationId; team: number };

/**
 * One snapshot. Arrays keep it compact:
 * s: soldiers [id, x, y, z, yaw, pitch, stance(0 stand/1 crouch/2 prone), vx, vz, flags, weaponClass]
 *    flags: 1 alive · 2 aiming · 4 grounded · 8 sprinting · 16 hidden (in a vehicle) · 32 chute open · 64 reloading
 * k: tanks    [id, x, y, z, qx, qy, qz, qw, turretYaw, gunPitch, hatch, alive]
 * a: aircraft [id, x, y, z, qx, qy, qz, qw, alive, throttle]
 * h: helis    [id, x, y, z, yaw, alive, rotor]
 * n: boats    [id, x, y, z, yaw, pitch, roll, alive, ramp, gunYaw, gunPitch, periscope]
 */
export interface Snapshot {
  t: "snap";
  time: number;
  s: number[][];
  k: number[][];
  a: number[][];
  h: number[][];
  /** Boats and submarines (maps with a sea). */
  n?: number[][];
  b: BattleSnap | null;
}

export interface BattleSnap {
  tickets: [number, number];
  timeLeft: number;
  /** [owner, control, present0, present1] per point. */
  points: [number, number, number, number][];
}

/** What the host sends to clients. */
export type HostMsg =
  | { t: "lobby"; lobby: LobbyState; you: string }
  | { t: "start"; info: StartInfo }
  | { t: "spec"; list: EntitySpec[] }
  | Snapshot
  | { t: "fx"; list: [string, unknown[]][] }
  | { t: "sfx"; list: [string, Vec3, number][] }
  | { t: "you"; hp: number; max: number; alive: boolean; respawnIn: number; teleport?: Vec3; yaw?: number }
  | { t: "feed"; text: string }
  /** A town house came down (index into the map's houses); dust and noise come as fx/sfx. */
  | { t: "house"; i: number }
  | { t: "end"; winner: 0 | 1 | -1; reason: string }
  | { t: "kicked"; reason: string };

export const ROOM_PREFIX = "ca44-";

/** Short room codes people can read out: no 0/O or 1/I. */
export function newRoomCode(rand = Math.random): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += A[Math.floor(rand() * A.length)];
  return s;
}

export const r2 = (v: number) => Math.round(v * 100) / 100;
export const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const vec = (v: { x: number; y: number; z: number }): Vec3 => [r2(v.x), r2(v.y), r2(v.z)];
