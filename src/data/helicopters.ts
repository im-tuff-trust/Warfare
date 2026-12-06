import type { NationId } from "./nations";

/**
 * Helicopters (deploy option and the rescue call).
 * DESIGN-NOTE: anachronistic. The war's real helicopters (Fa 223 Drache, Sikorsky R-4/R-5,
 * Fl 282) were tiny, unarmed and rare. These are "what if" utility helicopters with a crew of
 * three (pilot, co-pilot on the nose gun, door gunner) and room for a squad, loosely styled after
 * each nation's prototypes. Kept data-driven so they can be cut or replaced.
 */
export interface HeliDef {
  id: string;
  nation: NationId;
  name: string;
  /** Visual style: single main rotor + tail rotor, or side-by-side twin rotors (Fa 223). */
  layout: "single" | "twin";
  maxSpeedKmh: number;
  /** m/s up at full collective. */
  climbMs: number;
  /** Rad/s yaw rate. */
  yawRate: number;
  /** Hit points of the airframe; rotor and tail have their own (BALANCE.heli). */
  health: number;
  passengers: number;
  rotorR: number;
  lengthM: number;
  /** Paint (nation colours, different per helicopter). */
  color: number;
  /** Nose gun the co-pilot fires (nation slot). */
  noseGun: "lmg" | "smg";
}

export const HELICOPTERS: HeliDef[] = [
  { id: "de_fa223", nation: "germany", name: "Fa 223 Drache", layout: "twin", maxSpeedKmh: 175, climbMs: 6, yawRate: 0.9, health: 520, passengers: 5, rotorR: 6, lengthM: 12.2, color: 0x5d6350, noseGun: "lmg" },
  { id: "us_r5", nation: "usa", name: "Sikorsky R-5 \"Dragonfly\" (armed)", layout: "single", maxSpeedKmh: 170, climbMs: 6.5, yawRate: 1.1, health: 480, passengers: 5, rotorR: 7.3, lengthM: 13.7, color: 0x4b5320, noseGun: "lmg" },
  { id: "uk_hoverfly", nation: "uk", name: "Hoverfly III", layout: "single", maxSpeedKmh: 160, climbMs: 6, yawRate: 1.1, health: 460, passengers: 5, rotorR: 7, lengthM: 13, color: 0x4e4c34, noseGun: "lmg" },
  { id: "su_omega", nation: "ussr", name: "Bratukhin Omega II", layout: "twin", maxSpeedKmh: 165, climbMs: 5.5, yawRate: 0.9, health: 540, passengers: 5, rotorR: 5.5, lengthM: 11, color: 0x4f5a32, noseGun: "lmg" },
  { id: "fr_se3101", nation: "france", name: "SE.3101 Libération", layout: "single", maxSpeedKmh: 155, climbMs: 6, yawRate: 1.2, health: 440, passengers: 5, rotorR: 6.5, lengthM: 12, color: 0x6b6a45, noseGun: "lmg" },
  // A second type each (user request: more helicopters) — lighter and quicker, or bigger.
  { id: "de_fl282", nation: "germany", name: "Fl 282 Kolibri (armed)", layout: "single", maxSpeedKmh: 185, climbMs: 7.5, yawRate: 1.35, health: 380, passengers: 5, rotorR: 6, lengthM: 9.5, color: 0x6c7276, noseGun: "smg" },
  { id: "us_r6", nation: "usa", name: "Sikorsky R-6 Hoverfly II (armed)", layout: "single", maxSpeedKmh: 190, climbMs: 7, yawRate: 1.25, health: 420, passengers: 5, rotorR: 7.6, lengthM: 11.5, color: 0x5a5f3c, noseGun: "lmg" },
  { id: "uk_w9", nation: "uk", name: "Cierva W.9 (armed)", layout: "single", maxSpeedKmh: 180, climbMs: 6.5, yawRate: 1.2, health: 440, passengers: 5, rotorR: 7, lengthM: 12, color: 0x5c6264, noseGun: "lmg" },
  { id: "su_g4", nation: "ussr", name: "Bratukhin G-4", layout: "twin", maxSpeedKmh: 180, climbMs: 6.5, yawRate: 1, health: 560, passengers: 5, rotorR: 5.8, lengthM: 11.5, color: 0x6f7c82, noseGun: "lmg" },
  { id: "fr_se3000", nation: "france", name: "SNCASE SE.3000", layout: "twin", maxSpeedKmh: 170, climbMs: 5.5, yawRate: 0.95, health: 560, passengers: 5, rotorR: 6, lengthM: 12.5, color: 0x5f6c75, noseGun: "lmg" },
];

/** The nation's helicopter: the one picked (by id) if it's theirs, else their first. */
export function heliOf(nation: NationId, id?: string): HeliDef {
  return HELICOPTERS.find((h) => h.nation === nation && h.id === id) ?? HELICOPTERS.find((h) => h.nation === nation) ?? HELICOPTERS[0];
}

export function helisOf(nation: NationId): HeliDef[] {
  return HELICOPTERS.filter((h) => h.nation === nation);
}
