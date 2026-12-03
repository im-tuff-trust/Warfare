/**
 * Pure squad-tactics helpers (no Three.js / Rapier), unit tested in tests/tactics.test.ts.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export interface CoverBox {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
}

export interface CoverSpot extends Vec2 {
  height: number;
}

export type OrderType = "takeCover" | "hold" | "fire" | "follow" | "rush";

export const ORDER_TYPES: readonly OrderType[] = ["takeCover", "hold", "fire", "follow", "rush"];

export const ORDER_LABELS: Record<OrderType, string> = {
  takeCover: "Take Cover",
  hold: "Hold Position",
  fire: "Fire",
  follow: "Follow",
  rush: "Rush",
};

/** Minimum height for an object to count as cover. */
export const MIN_COVER_HEIGHT = 0.8;
/** How far from the cover edge a soldier stands. */
export const COVER_STANDOFF = 0.6;
/** Two soldiers never take cover closer than this to each other. */
export const COVER_SPACING = 1.2;

/**
 * Wedge formation slots behind/beside the leader, in leader-local space
 * (right = +x, back = +z), metres. Slot i is for the i-th AI member.
 */
export const WEDGE_SLOTS: readonly Vec2[] = [
  { x: -2.5, z: 2.5 },
  { x: 2.5, z: 2.5 },
  { x: -5, z: 5 },
  { x: 5, z: 5 },
  { x: 0, z: 6.5 },
];

/** World position of a wedge slot around a leader facing `yaw` (0 = -Z). */
export function wedgeSlotPosition(leader: Vec2, yaw: number, slot: number): Vec2 {
  const s = WEDGE_SLOTS[slot % WEDGE_SLOTS.length];
  // Leader basis: forward = (-sin, -cos), right = (cos, -sin); back = -forward.
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const bx = Math.sin(yaw);
  const bz = Math.cos(yaw);
  return { x: leader.x + rx * s.x + bx * s.z, z: leader.z + rz * s.x + bz * s.z };
}

function normalize(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.z);
  return l > 1e-6 ? { x: v.x / l, z: v.z / l } : { x: 0, z: -1 };
}

/**
 * The spot behind an axis-aligned cover box as seen from a threat direction.
 * `threatDir` points from the soldier toward the threat.
 */
export function coverSpotFor(box: CoverBox, threatDir: Vec2): CoverSpot {
  const away = normalize({ x: -threatDir.x, z: -threatDir.z });
  const tx = Math.abs(away.x) > 1e-6 ? box.halfX / Math.abs(away.x) : Infinity;
  const tz = Math.abs(away.z) > 1e-6 ? box.halfZ / Math.abs(away.z) : Infinity;
  const t = Math.min(tx, tz) + COVER_STANDOFF;
  return { x: box.x + away.x * t, z: box.z + away.z * t, height: box.height };
}

/**
 * Find the nearest cover spot within `maxDist` that puts a cover box between the soldier and the
 * threat, avoiding spots other squad members already use.
 */
export function findCover(
  pos: Vec2,
  threatDir: Vec2,
  boxes: readonly CoverBox[],
  maxDist: number,
  occupied: readonly Vec2[] = [],
): CoverSpot | null {
  const dir = normalize(threatDir);
  let best: CoverSpot | null = null;
  let bestScore = Infinity;
  for (const box of boxes) {
    if (box.height < MIN_COVER_HEIGHT) continue;
    // Skip boxes that are much wider than a soldier needs only if the spot is far; every box gets
    // its spot directly behind its centre relative to the threat.
    const spot = coverSpotFor(box, dir);
    const d = Math.hypot(spot.x - pos.x, spot.z - pos.z);
    if (d > maxDist) continue;
    if (occupied.some((o) => Math.hypot(o.x - spot.x, o.z - spot.z) < COVER_SPACING)) continue;
    // Prefer spots that don't require running toward the threat.
    const towardThreat = (spot.x - pos.x) * dir.x + (spot.z - pos.z) * dir.z;
    const score = d + Math.max(0, towardThreat) * 0.75;
    if (score < bestScore) {
      bestScore = score;
      best = spot;
    }
  }
  return best;
}

/** Signed smallest difference between two angles (radians), in [-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Yaw (0 = -Z, counter-clockwise positive, as used by the camera rig) that faces from `a` to `b`. */
export function yawTo(a: Vec2, b: Vec2): number {
  return Math.atan2(-(b.x - a.x), -(b.z - a.z));
}

/** Convert a world-space move direction into the soldier's local intent axes for a facing yaw. */
export function worldToLocalMove(dir: Vec2, yaw: number): { moveX: number; moveZ: number } {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  return { moveZ: dir.x * fx + dir.z * fz, moveX: dir.x * rx + dir.z * rz };
}

/** Pick a radial-wheel sector from an accumulated mouse vector; -1 if inside the dead zone. */
export function wheelSector(dx: number, dy: number, count: number, deadZone = 30): number {
  if (Math.hypot(dx, dy) < deadZone || count <= 0) return -1;
  // Sector 0 is straight up, increasing clockwise.
  const ang = Math.atan2(dx, -dy); // 0 = up, +PI/2 = right
  const norm = (ang + Math.PI * 2) % (Math.PI * 2);
  const size = (Math.PI * 2) / count;
  return Math.floor((norm + size / 2) / size) % count;
}
