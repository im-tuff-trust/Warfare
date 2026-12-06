/** Pure helpers for boats, torpedoes and depth charges (unit-tested). */

export interface XZ {
  x: number;
  z: number;
}

/** Unit vector a hull points along for heading `yaw` (forward is -Z at yaw 0). */
export function headingDir(yaw: number): XZ {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/**
 * Horizontal distance from point p to a hull: a segment along the heading through the hull's
 * centre, `lengthM` long, minus half the beam (0 when touching).
 */
export function hullDistance(centre: XZ, yaw: number, lengthM: number, beamM: number, p: XZ): number {
  const f = headingDir(yaw);
  const dx = p.x - centre.x;
  const dz = p.z - centre.z;
  const along = Math.max(-lengthM / 2, Math.min(lengthM / 2, dx * f.x + dz * f.z));
  const ex = dx - f.x * along;
  const ez = dz - f.z * along;
  return Math.max(0, Math.hypot(ex, ez) - beamM / 2);
}

/**
 * Where to aim a straight-running weapon (torpedo) of speed `speed` at a target moving with
 * velocity `vel`: returns the heading (yaw) to fire on, or null if it can't catch it.
 */
export function leadYaw(from: XZ, target: XZ, vel: XZ, speed: number): number | null {
  const rx = target.x - from.x;
  const rz = target.z - from.z;
  const a = vel.x * vel.x + vel.z * vel.z - speed * speed;
  const b = 2 * (rx * vel.x + rz * vel.z);
  const c = rx * rx + rz * rz;
  let t: number;
  if (Math.abs(a) < 1e-6) {
    if (Math.abs(b) < 1e-6) return null;
    t = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    const t1 = (-b - s) / (2 * a);
    const t2 = (-b + s) / (2 * a);
    t = Math.min(t1, t2) > 0 ? Math.min(t1, t2) : Math.max(t1, t2);
  }
  if (!(t > 0)) return null;
  const ax = rx + vel.x * t;
  const az = rz + vel.z * t;
  return Math.atan2(-ax, -az);
}

/** Wrap an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Two hulls overlapping (sideways push-apart): returns how deep they overlap (m), 0 if clear. */
export function hullOverlap(a: { c: XZ; yaw: number; L: number; B: number }, b: { c: XZ; yaw: number; L: number; B: number }): number {
  // Sample b's centreline and take its closest approach to a's hull.
  let best = Infinity;
  const f = headingDir(b.yaw);
  for (let k = -2; k <= 2; k++) {
    const p = { x: b.c.x + (f.x * b.L * k) / 4, z: b.c.z + (f.z * b.L * k) / 4 };
    best = Math.min(best, hullDistance(a.c, a.yaw, a.L, a.B, p) - b.B / 2);
  }
  return best < 0 ? -best : 0;
}
