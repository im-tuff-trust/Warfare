import type { NationId } from "./nations";

/**
 * Boats and submarines (user request; README §14 had naval units out of scope for v1).
 * Three kinds per nation:
 *  - patrol: a fast motor torpedo boat — torpedoes, an autocannon, machine guns, depth charges;
 *  - landing: a landing craft carrying a squad to the beach (bow ramp), one machine gun;
 *  - submarine: surfaces, runs at periscope depth or dives deep; torpedoes and a deck gun;
 *  - destroyer (user request): a 110-130 m warship — several main-gun turrets, a torpedo
 *    launcher, depth-charge racks and sonar for sub hunting, and AA guns; it shells the shore.
 * DESIGN-NOTE: the numbers are scaled for a 1.6 km wide stretch of sea — real torpedo ranges
 * and submarine endurance would never matter here, and loadouts are trimmed (a Gato carried 24
 * torpedoes; here 8) so a fight lasts more than one salvo.
 */
export type BoatKind = "patrol" | "landing" | "submarine" | "destroyer";

export interface BoatGunDef {
  name: string;
  caliberMm: number;
  /** Shell or bullet damage, splash radius (0 for bullets), rate of fire. */
  damage: number;
  splashRadiusM: number;
  rpm: number;
  muzzleVelocity: number;
  penetrationMm: number;
  /** Rounds before a pause to reload. */
  magazine: number;
  reloadSec: number;
}

export interface BoatDef {
  id: string;
  nation: NationId;
  name: string;
  kind: BoatKind;
  lengthM: number;
  beamM: number;
  /** Hull below the waterline (m) — it runs aground in water shallower than this. */
  draftM: number;
  /** Deck height above the waterline. */
  freeboardM: number;
  maxSpeedKmh: number;
  /** Submarines only: top speed under water, and the deepest it may go (m, keel). */
  submergedKmh?: number;
  maxDepthM?: number;
  /** Rad/s at full speed. */
  turnRate: number;
  health: number;
  /** Troops it carries besides the crew (landing craft: the squad). */
  passengers: number;
  torpedoes: number;
  depthCharges: number;
  /** Machine-gun mounts (AI gunners; the nation's LMG). */
  mgs: number;
  /** The captain's gun: autocannon (patrol boats), deck gun (submarines). */
  gun: BoatGunDef | null;
  /** Destroyers: main-gun turrets (they fire in turn, so `gun.rpm` is the ship's total), funnels. */
  turrets?: number;
  funnels?: number;
  /** Hull paint. */
  color: number;
}

const oerlikon: BoatGunDef = { name: "20 mm Oerlikon", caliberMm: 20, damage: 55, splashRadiusM: 1.2, rpm: 450, muzzleVelocity: 830, penetrationMm: 25, magazine: 60, reloadSec: 4 };
const flak38: BoatGunDef = { name: "2 cm Flak 38", caliberMm: 20, damage: 55, splashRadiusM: 1.2, rpm: 420, muzzleVelocity: 900, penetrationMm: 25, magazine: 40, reloadSec: 4 };
const shvak: BoatGunDef = { name: "20 mm ShVAK", caliberMm: 20, damage: 50, splashRadiusM: 1.1, rpm: 700, muzzleVelocity: 790, penetrationMm: 22, magazine: 60, reloadSec: 4 };
const hotchkiss25: BoatGunDef = { name: "25 mm Hotchkiss", caliberMm: 25, damage: 65, splashRadiusM: 1.4, rpm: 250, muzzleVelocity: 900, penetrationMm: 30, magazine: 15, reloadSec: 3 };
const deck = (name: string, caliberMm: number, rpm: number): BoatGunDef => ({
  name,
  caliberMm,
  damage: 60 + caliberMm * 1.6,
  splashRadiusM: 2 + caliberMm / 25,
  rpm,
  muzzleVelocity: 700,
  penetrationMm: caliberMm * 0.9,
  magazine: 12,
  reloadSec: 6,
});

/**
 * A destroyer's main battery, `turrets` guns firing in turn.
 * DESIGN-NOTE: damage and splash are well under a real 5-inch HE shell's so a destroyer
 * doesn't erase a torpedo boat in one hit; range is capped by the AI ranges in BALANCE.naval.
 */
const main = (name: string, caliberMm: number, rpmPerGun: number, turrets: number): BoatGunDef => ({
  name,
  caliberMm,
  damage: 150 + caliberMm * 1.8,
  splashRadiusM: 3 + caliberMm / 30,
  rpm: rpmPerGun * turrets,
  muzzleVelocity: 800,
  penetrationMm: caliberMm * 0.85,
  magazine: turrets * 6,
  reloadSec: 5,
});

export const BOATS: BoatDef[] = [
  // ── Motor torpedo boats ──
  { id: "us_pt", nation: "usa", name: "PT boat (Elco 80 ft)", kind: "patrol", lengthM: 24.4, beamM: 6.3, draftM: 1.6, freeboardM: 1.4, maxSpeedKmh: 75, turnRate: 0.42, health: 900, passengers: 0, torpedoes: 4, depthCharges: 4, mgs: 2, gun: oerlikon, color: 0x5a6a5e },
  { id: "de_sboot", nation: "germany", name: "S-boot (S-100 class)", kind: "patrol", lengthM: 32.8, beamM: 5.3, draftM: 1.7, freeboardM: 1.6, maxSpeedKmh: 80, turnRate: 0.36, health: 1050, passengers: 0, torpedoes: 4, depthCharges: 6, mgs: 2, gun: flak38, color: 0x8a8f92 },
  { id: "uk_mtb", nation: "uk", name: "Vosper 73 ft MTB", kind: "patrol", lengthM: 22.3, beamM: 5.9, draftM: 1.5, freeboardM: 1.3, maxSpeedKmh: 70, turnRate: 0.44, health: 850, passengers: 0, torpedoes: 2, depthCharges: 4, mgs: 2, gun: oerlikon, color: 0x7d8790 },
  { id: "su_g5", nation: "ussr", name: "G-5 torpedo cutter", kind: "patrol", lengthM: 19, beamM: 3.4, draftM: 1.2, freeboardM: 1.1, maxSpeedKmh: 90, turnRate: 0.5, health: 650, passengers: 0, torpedoes: 2, depthCharges: 2, mgs: 2, gun: shvak, color: 0x6e7a6c },
  { id: "fr_vtb", nation: "france", name: "VTB 41 torpedo boat", kind: "patrol", lengthM: 26, beamM: 4.8, draftM: 1.5, freeboardM: 1.3, maxSpeedKmh: 72, turnRate: 0.4, health: 850, passengers: 0, torpedoes: 2, depthCharges: 4, mgs: 2, gun: hotchkiss25, color: 0x7f8a94 },
  { id: "us_pt_higgins", nation: "usa", name: "PT boat (Higgins 78 ft)", kind: "patrol", lengthM: 23.8, beamM: 6.1, draftM: 1.6, freeboardM: 1.4, maxSpeedKmh: 74, turnRate: 0.46, health: 880, passengers: 0, torpedoes: 4, depthCharges: 2, mgs: 2, gun: deck("40 mm Bofors", 40, 120), color: 0x4f5c52 },
  { id: "de_rboot", nation: "germany", name: "R-boot (R-41 class)", kind: "patrol", lengthM: 37.8, beamM: 5.8, draftM: 1.4, freeboardM: 1.6, maxSpeedKmh: 37, turnRate: 0.34, health: 1250, passengers: 0, torpedoes: 0, depthCharges: 10, mgs: 3, gun: deck("3.7 cm Flak", 37, 140), color: 0x7f8589 },
  { id: "uk_mgb", nation: "uk", name: "Fairmile D (MGB/MTB)", kind: "patrol", lengthM: 35, beamM: 6.3, draftM: 1.6, freeboardM: 1.6, maxSpeedKmh: 54, turnRate: 0.34, health: 1200, passengers: 0, torpedoes: 2, depthCharges: 4, mgs: 3, gun: deck("6-pdr QF", 57, 40), color: 0x6c767e },
  { id: "su_d3", nation: "ussr", name: "D-3 torpedo boat", kind: "patrol", lengthM: 21.6, beamM: 3.9, draftM: 1.3, freeboardM: 1.2, maxSpeedKmh: 60, turnRate: 0.45, health: 760, passengers: 0, torpedoes: 2, depthCharges: 4, mgs: 2, gun: shvak, color: 0x657165 },
  // ── Landing craft ──
  { id: "us_lcvp", nation: "usa", name: "LCVP (Higgins boat)", kind: "landing", lengthM: 11, beamM: 3.3, draftM: 0.9, freeboardM: 1.6, maxSpeedKmh: 22, turnRate: 0.6, health: 520, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 2, gun: null, color: 0x5c6650 },
  { id: "uk_lca", nation: "uk", name: "LCA (Landing Craft, Assault)", kind: "landing", lengthM: 12.6, beamM: 3, draftM: 0.8, freeboardM: 1.5, maxSpeedKmh: 19, turnRate: 0.55, health: 600, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 1, gun: null, color: 0x6a7378 },
  { id: "de_sturmboot", nation: "germany", name: "Pionierlandungsboot 39", kind: "landing", lengthM: 15, beamM: 4.3, draftM: 1, freeboardM: 1.6, maxSpeedKmh: 20, turnRate: 0.5, health: 640, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 1, gun: null, color: 0x7b7f78 },
  { id: "su_tender", nation: "ussr", name: "Assault landing tender", kind: "landing", lengthM: 12, beamM: 3.4, draftM: 0.9, freeboardM: 1.5, maxSpeedKmh: 18, turnRate: 0.55, health: 560, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 1, gun: null, color: 0x5f6a55 },
  { id: "fr_lcvp", nation: "france", name: "LCVP (Free French)", kind: "landing", lengthM: 11, beamM: 3.3, draftM: 0.9, freeboardM: 1.6, maxSpeedKmh: 22, turnRate: 0.6, health: 520, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 2, gun: null, color: 0x66705e },
  { id: "us_lcm", nation: "usa", name: "LCM(3) (tank lighter)", kind: "landing", lengthM: 15.2, beamM: 4.3, draftM: 1.2, freeboardM: 1.8, maxSpeedKmh: 17, turnRate: 0.45, health: 900, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 2, gun: null, color: 0x56604c },
  { id: "uk_lcs", nation: "uk", name: "LCS(M) (support craft)", kind: "landing", lengthM: 12.6, beamM: 3.1, draftM: 0.8, freeboardM: 1.5, maxSpeedKmh: 20, turnRate: 0.55, health: 640, passengers: 12, torpedoes: 0, depthCharges: 0, mgs: 2, gun: oerlikon, color: 0x667075 },
  // ── Submarines ──
  { id: "us_gato", nation: "usa", name: "Gato-class submarine", kind: "submarine", lengthM: 95, beamM: 8.3, draftM: 5.2, freeboardM: 2.2, maxSpeedKmh: 38, submergedKmh: 16, maxDepthM: 45, turnRate: 0.11, health: 3200, passengers: 0, torpedoes: 8, depthCharges: 0, mgs: 1, gun: deck("3\"/50 deck gun", 76, 15), color: 0x3c4146 },
  { id: "de_type7", nation: "germany", name: "Type VII C U-boat", kind: "submarine", lengthM: 67, beamM: 6.2, draftM: 4.7, freeboardM: 2, maxSpeedKmh: 33, submergedKmh: 14, maxDepthM: 45, turnRate: 0.14, health: 2600, passengers: 0, torpedoes: 8, depthCharges: 0, mgs: 1, gun: deck("8.8 cm SK C/35", 88, 15), color: 0x6c7276 },
  { id: "uk_sclass", nation: "uk", name: "S-class submarine", kind: "submarine", lengthM: 66, beamM: 7.2, draftM: 4.5, freeboardM: 2, maxSpeedKmh: 27, submergedKmh: 16, maxDepthM: 45, turnRate: 0.15, health: 2500, passengers: 0, torpedoes: 8, depthCharges: 0, mgs: 1, gun: deck("3-inch deck gun", 76, 15), color: 0x4a5158 },
  { id: "su_shch", nation: "ussr", name: "Shchuka-class submarine", kind: "submarine", lengthM: 58, beamM: 6.2, draftM: 4, freeboardM: 1.9, maxSpeedKmh: 22, submergedKmh: 15, maxDepthM: 40, turnRate: 0.16, health: 2300, passengers: 0, torpedoes: 8, depthCharges: 0, mgs: 1, gun: deck("45 mm 21-K", 45, 25), color: 0x515a54 },
  { id: "fr_minerve", nation: "france", name: "Minerve-class submarine", kind: "submarine", lengthM: 68, beamM: 5.6, draftM: 4, freeboardM: 2, maxSpeedKmh: 26, submergedKmh: 16, maxDepthM: 40, turnRate: 0.15, health: 2400, passengers: 0, torpedoes: 8, depthCharges: 0, mgs: 1, gun: deck("75 mm deck gun", 75, 15), color: 0x4e565c },
  { id: "us_balao", nation: "usa", name: "Balao-class submarine", kind: "submarine", lengthM: 95, beamM: 8.3, draftM: 5.2, freeboardM: 2.2, maxSpeedKmh: 37, submergedKmh: 16, maxDepthM: 50, turnRate: 0.11, health: 3500, passengers: 0, torpedoes: 10, depthCharges: 0, mgs: 2, gun: deck("5\"/25 deck gun", 127, 12), color: 0x33383d },
  { id: "de_type9", nation: "germany", name: "Type IX C U-boat", kind: "submarine", lengthM: 76.8, beamM: 6.8, draftM: 4.7, freeboardM: 2.1, maxSpeedKmh: 34, submergedKmh: 13, maxDepthM: 45, turnRate: 0.12, health: 2900, passengers: 0, torpedoes: 10, depthCharges: 0, mgs: 1, gun: deck("10.5 cm SK C/32", 105, 12), color: 0x666c70 },
  { id: "uk_tclass", nation: "uk", name: "T-class submarine", kind: "submarine", lengthM: 84, beamM: 7.8, draftM: 4.5, freeboardM: 2.1, maxSpeedKmh: 28, submergedKmh: 16, maxDepthM: 45, turnRate: 0.12, health: 3000, passengers: 0, torpedoes: 10, depthCharges: 0, mgs: 1, gun: deck("4-inch QF Mk XII", 102, 12), color: 0x464d54 },
  { id: "su_sclass", nation: "ussr", name: "S-class submarine (Srednyaya)", kind: "submarine", lengthM: 77.7, beamM: 6.4, draftM: 4, freeboardM: 2, maxSpeedKmh: 36, submergedKmh: 16, maxDepthM: 45, turnRate: 0.13, health: 2700, passengers: 0, torpedoes: 8, depthCharges: 0, mgs: 1, gun: deck("100 mm B-24", 100, 12), color: 0x4d5650 },
  { id: "fr_redoutable", nation: "france", name: "Redoutable-class submarine", kind: "submarine", lengthM: 92.3, beamM: 8.1, draftM: 4.7, freeboardM: 2.2, maxSpeedKmh: 32, submergedKmh: 18, maxDepthM: 45, turnRate: 0.11, health: 3100, passengers: 0, torpedoes: 11, depthCharges: 0, mgs: 1, gun: deck("100 mm deck gun", 100, 12), color: 0x4a5258 },
  // ── Destroyers ──
  { id: "us_fletcher", nation: "usa", name: "Fletcher-class destroyer", kind: "destroyer", lengthM: 114.8, beamM: 12, draftM: 4.2, freeboardM: 4.6, maxSpeedKmh: 65, turnRate: 0.085, health: 6400, passengers: 0, torpedoes: 10, depthCharges: 14, mgs: 4, gun: main('5"/38 Mk 12', 127, 12, 5), turrets: 5, funnels: 2, color: 0x6b7680 },
  { id: "de_z1936", nation: "germany", name: "Type 1936 destroyer", kind: "destroyer", lengthM: 125, beamM: 11.8, draftM: 4.5, freeboardM: 5, maxSpeedKmh: 66, turnRate: 0.08, health: 6800, passengers: 0, torpedoes: 8, depthCharges: 12, mgs: 4, gun: main("15 cm TbtsK C/36", 150, 7, 4), turrets: 4, funnels: 2, color: 0x8e9599 },
  { id: "uk_tribal", nation: "uk", name: "Tribal-class destroyer", kind: "destroyer", lengthM: 115, beamM: 11.1, draftM: 4, freeboardM: 4.5, maxSpeedKmh: 66, turnRate: 0.085, health: 6200, passengers: 0, torpedoes: 4, depthCharges: 14, mgs: 4, gun: main("4.7-inch QF Mk XII", 120, 10, 4), turrets: 4, funnels: 2, color: 0x7a8590 },
  { id: "su_gnevny", nation: "ussr", name: "Gnevny-class destroyer", kind: "destroyer", lengthM: 112.8, beamM: 10.2, draftM: 4, freeboardM: 4.3, maxSpeedKmh: 70, turnRate: 0.09, health: 5800, passengers: 0, torpedoes: 6, depthCharges: 12, mgs: 4, gun: main("130 mm B-13", 130, 8, 4), turrets: 4, funnels: 2, color: 0x6d7771 },
  { id: "fr_fantasque", nation: "france", name: "Le Fantasque-class destroyer", kind: "destroyer", lengthM: 132.4, beamM: 12.3, draftM: 4.5, freeboardM: 5, maxSpeedKmh: 74, turnRate: 0.075, health: 6600, passengers: 0, torpedoes: 9, depthCharges: 12, mgs: 4, gun: main("138 mm Mle 1929", 138, 8, 5), turrets: 5, funnels: 2, color: 0x7d878e },
  { id: "us_gleaves", nation: "usa", name: "Gleaves-class destroyer", kind: "destroyer", lengthM: 106, beamM: 11, draftM: 4.1, freeboardM: 4.4, maxSpeedKmh: 68, turnRate: 0.09, health: 5800, passengers: 0, torpedoes: 5, depthCharges: 14, mgs: 4, gun: main('5"/38 Mk 12', 127, 12, 4), turrets: 4, funnels: 2, color: 0x5f6a74 },
  { id: "de_z1934", nation: "germany", name: "Type 1934A destroyer", kind: "destroyer", lengthM: 119, beamM: 11.3, draftM: 4.2, freeboardM: 4.8, maxSpeedKmh: 70, turnRate: 0.085, health: 6000, passengers: 0, torpedoes: 8, depthCharges: 12, mgs: 4, gun: main("12.7 cm SK C/34", 127, 10, 5), turrets: 5, funnels: 2, color: 0x868d91 },
  { id: "uk_jclass", nation: "uk", name: "J-class destroyer", kind: "destroyer", lengthM: 108.7, beamM: 10.9, draftM: 4.1, freeboardM: 4.4, maxSpeedKmh: 66, turnRate: 0.09, health: 5800, passengers: 0, torpedoes: 10, depthCharges: 14, mgs: 4, gun: main("4.7-inch QF Mk XII", 120, 10, 3), turrets: 3, funnels: 1, color: 0x737e88 },
  { id: "su_storozhevoy", nation: "ussr", name: "Storozhevoy-class destroyer", kind: "destroyer", lengthM: 112.5, beamM: 10.2, draftM: 4.1, freeboardM: 4.3, maxSpeedKmh: 74, turnRate: 0.09, health: 5900, passengers: 0, torpedoes: 6, depthCharges: 12, mgs: 4, gun: main("130 mm B-13", 130, 8, 4), turrets: 4, funnels: 1, color: 0x68726c },
  { id: "fr_lehardi", nation: "france", name: "Le Hardi-class destroyer", kind: "destroyer", lengthM: 117.2, beamM: 11.1, draftM: 4.2, freeboardM: 4.6, maxSpeedKmh: 68, turnRate: 0.085, health: 6000, passengers: 0, torpedoes: 7, depthCharges: 12, mgs: 4, gun: main("130 mm Mle 1935", 130, 8, 3), turrets: 3, funnels: 1, color: 0x77828a },
];

/** The nation's boat of this kind: the one picked (by id) if it fits, else their first. */
export function boatOf(nation: NationId, kind: BoatKind, id?: string): BoatDef {
  return (
    BOATS.find((b) => b.nation === nation && b.kind === kind && b.id === id) ??
    BOATS.find((b) => b.nation === nation && b.kind === kind) ??
    BOATS.find((b) => b.kind === kind)!
  );
}

export function boatsOf(nation: NationId, kind: BoatKind): BoatDef[] {
  return BOATS.filter((b) => b.nation === nation && b.kind === kind);
}

export const BOAT_KIND_NAMES: Record<BoatKind, string> = { patrol: "Torpedo boat", landing: "Landing craft", submarine: "Submarine", destroyer: "Destroyer" };
