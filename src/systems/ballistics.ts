import { BALANCE } from "../config/balance";

/**
 * Pure ballistics maths. No Three.js / Rapier dependencies so it can be unit tested.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const DEG = Math.PI / 180;

/** Bullet damage after range falloff. Full damage up to effective range, linear down to a floor at 2× range. */
export function damageAtDistance(baseDamage: number, distanceM: number, effectiveRangeM: number): number {
  if (distanceM <= effectiveRangeM) return baseDamage;
  const minFrac = BALANCE.weapons.minDamageFractionAtTwiceRange;
  const t = Math.min(1, (distanceM - effectiveRangeM) / effectiveRangeM);
  return baseDamage * (1 - t * (1 - minFrac));
}

/** Line-of-sight armour thickness: thickness / cos(impact angle from the plate normal). */
export function effectiveArmor(thicknessMm: number, impactAngleDeg: number): number {
  const a = Math.min(Math.abs(impactAngleDeg), 89.9);
  return thicknessMm / Math.cos(a * DEG);
}

export function isRicochet(impactAngleDeg: number): boolean {
  return Math.abs(impactAngleDeg) > BALANCE.ballistics.ricochetAngleDeg;
}

/** Shell penetration after distance loss. */
export function penetrationAtDistance(basePenMm: number, distanceM: number): number {
  const { penetrationLossPer100m, penetrationMinFraction } = BALANCE.ballistics;
  const frac = Math.max(penetrationMinFraction, 1 - (distanceM / 100) * penetrationLossPer100m);
  return basePenMm * frac;
}

export type PenetrationOutcome = "ricochet" | "penetrated" | "blocked";

export interface PenetrationResult {
  outcome: PenetrationOutcome;
  effectiveArmorMm: number;
  penetrationMm: number;
}

export function resolvePenetration(
  basePenMm: number,
  distanceM: number,
  armorMm: number,
  impactAngleDeg: number,
): PenetrationResult {
  const pen = penetrationAtDistance(basePenMm, distanceM);
  const eff = effectiveArmor(armorMm, impactAngleDeg);
  if (isRicochet(impactAngleDeg)) return { outcome: "ricochet", effectiveArmorMm: eff, penetrationMm: pen };
  return { outcome: pen >= eff ? "penetrated" : "blocked", effectiveArmorMm: eff, penetrationMm: pen };
}

/** Angle in degrees between an incoming direction and a surface normal (0 = head-on). */
export function impactAngleDeg(dir: Vec3, normal: Vec3): number {
  const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
  const nl = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const dot = -(dir.x * normal.x + dir.y * normal.y + dir.z * normal.z) / (dl * nl);
  return Math.acos(Math.max(-1, Math.min(1, dot))) / DEG;
}

/**
 * Random unit vector inside a cone of half-angle `halfAngleDeg` around `dir` (assumed normalized).
 * `rng` returns [0,1).
 */
export function randomInCone(dir: Vec3, halfAngleDeg: number, rng: () => number = Math.random): Vec3 {
  if (halfAngleDeg <= 0) return { ...dir };
  const half = halfAngleDeg * DEG;
  // Uniform on the spherical cap.
  const cosMax = Math.cos(half);
  const cosT = 1 - rng() * (1 - cosMax);
  const sinT = Math.sqrt(1 - cosT * cosT);
  const phi = rng() * Math.PI * 2;
  // Orthonormal basis around dir.
  const up = Math.abs(dir.y) < 0.99 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  let ux = up.y * dir.z - up.z * dir.y;
  let uy = up.z * dir.x - up.x * dir.z;
  let uz = up.x * dir.y - up.y * dir.x;
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = dir.y * uz - dir.z * uy;
  const vy = dir.z * ux - dir.x * uz;
  const vz = dir.x * uy - dir.y * ux;
  const a = sinT * Math.cos(phi);
  const b = sinT * Math.sin(phi);
  return {
    x: dir.x * cosT + ux * a + vx * b,
    y: dir.y * cosT + uy * a + vy * b,
    z: dir.z * cosT + uz * a + vz * b,
  };
}

/** Splash damage falloff: full at centre, zero at radius. */
export function splashDamage(baseDamage: number, distanceM: number, radiusM: number): number {
  if (distanceM >= radiusM) return 0;
  return baseDamage * (1 - distanceM / radiusM);
}

export type Facing = "front" | "side" | "rear" | "top";

/**
 * Which armour facing a hit landed on, from the surface normal in the part's local frame
 * (-Z = front, +Y = up). Box geometry means the dominant axis decides.
 */
export function armorFacing(localNormal: Vec3): Facing {
  const ax = Math.abs(localNormal.x);
  const ay = Math.abs(localNormal.y);
  const az = Math.abs(localNormal.z);
  if (ay >= ax && ay >= az) return localNormal.y > 0 ? "top" : "side";
  if (ax >= az) return "side";
  return localNormal.z < 0 ? "front" : "rear";
}

/** Armour thickness for a facing. Roof/belly armour is taken as half the side armour. */
export function facingThickness(armor: { front: number; side: number; rear: number }, facing: Facing): number {
  return facing === "top" ? armor.side * 0.5 : armor[facing];
}

/** Penetration of a round at range, including HEAT (no loss) and APCR (extra loss). */
export function roundPenetrationAt(basePenMm: number, distanceM: number, heat: boolean, extraLossPer100m = 0): number {
  if (heat) return basePenMm;
  const pen = penetrationAtDistance(basePenMm, distanceM);
  if (extraLossPer100m <= 0) return pen;
  const minFrac = BALANCE.ballistics.penetrationMinFraction;
  return Math.max(basePenMm * minFrac * 0.8, pen * (1 - (distanceM / 100) * extraLossPer100m));
}

/** Gun elevation needed to hit a target at `distanceM` (flat-fire approximation), radians. */
export function ballisticDropAngle(distanceM: number, velocity: number, gravity = 9.81): number {
  const s = (gravity * distanceM) / (velocity * velocity);
  return s >= 1 ? Math.PI / 4 : 0.5 * Math.asin(s);
}
