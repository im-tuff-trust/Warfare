import type { NationId } from "./nations";
import type { TankClass } from "./tanks";

/** Garage module categories (README §4.2). */
export type ModuleCategory = "armor" | "mg" | "rockets" | "gun" | "utility";

export type ArmorPartId = "hull" | "turret";
export type ArmorFacingId = "front" | "side" | "rear";

/** Placeholder shapes the tank model adds for installed modules. */
export type ModuleVisual =
  | "trackLinks"
  | "sandbags"
  | "spacedPlates"
  | "skirts"
  | "concrete"
  | "pintle"
  | "coaxUpgrade"
  | "hullMg"
  | "rocketRails"
  | "calliope"
  | "schreckMount"
  | "longBarrel"
  | "shortBarrel"
  | "ammoRacks"
  | "smoke"
  | "optics"
  | "radio"
  | "extinguisher"
  | "spareParts";

export interface RocketSpec {
  name: string;
  count: number;
  penetrationMm: number;
  damage: number;
  speed: number;
  splashRadiusM: number;
  /** Seconds between launches. */
  intervalSec: number;
  /** Shaped-charge warhead: penetration doesn't fall with range. */
  heat: boolean;
  /** Spread cone, degrees. */
  spreadDeg: number;
}

/** What a module changes. Every field is optional; `applyModules` combines them. */
export interface ModuleEffects {
  armorAdd?: { part: ArmorPartId; facing: ArmorFacingId; mm: number }[];
  pintleMg?: boolean;
  coaxUpgrade?: boolean;
  extraHullMg?: boolean;
  rockets?: RocketSpec;
  gun?: { penetrationMult?: number; reloadMult?: number; velocityMult?: number; caliberSplashMult?: number; gunLengthMult?: number };
  ammoMult?: number;
  /** Fraction of the ammo load that is HE (default BALANCE.tank.heFraction). */
  heFraction?: number;
  apcrRoundsAdd?: number;
  smokeCharges?: number;
  zoomMaxMult?: number;
  minimapRangeMult?: number;
  spotRangeMult?: number;
  extinguishers?: number;
  repairKits?: number;
}

export interface ModuleDef {
  id: string;
  name: string;
  category: ModuleCategory;
  description: string;
  weightTonnes: number;
  effects: ModuleEffects;
  visual: ModuleVisual;
  /** Only these nations can fit it (default: everyone). */
  nations?: NationId[];
  /** Only these classes can fit it (default: every class). */
  classes?: TankClass[];
  /** Only these tanks (by id) can fit it. */
  tanks?: string[];
  /** Not on casemate tank destroyers (no rotating turret to mount it on). */
  turretOnly?: boolean;
}

const rocket = (r: Partial<RocketSpec> & Pick<RocketSpec, "name" | "count">): RocketSpec => ({
  penetrationMm: 150,
  damage: 90,
  speed: 120,
  splashRadiusM: 2.5,
  intervalSec: 0.6,
  heat: true,
  spreadDeg: 0.8,
  ...r,
});

export const TANK_MODULES: ModuleDef[] = [
  // ── Armor ────────────────────────────────────────────────────────────
  {
    id: "arm_track_links",
    name: "Spare track links",
    category: "armor",
    description: "Track sections hung on the glacis and turret front. +20 mm hull front, +10 mm turret front.",
    weightTonnes: 0.8,
    visual: "trackLinks",
    effects: { armorAdd: [{ part: "hull", facing: "front", mm: 20 }, { part: "turret", facing: "front", mm: 10 }] },
  },
  {
    id: "arm_sandbags",
    name: "Sandbags",
    category: "armor",
    description: "Sandbags piled on the hull front and sides. +15 mm hull front and sides.",
    weightTonnes: 1.6,
    visual: "sandbags",
    nations: ["usa", "uk", "ussr", "france"],
    effects: { armorAdd: [{ part: "hull", facing: "front", mm: 15 }, { part: "hull", facing: "side", mm: 15 }] },
  },
  {
    id: "arm_spaced_plates",
    name: "Spaced armour plates",
    category: "armor",
    description: "Bolted-on plates around the turret. +25 mm turret sides, +15 mm turret front.",
    weightTonnes: 1.4,
    visual: "spacedPlates",
    turretOnly: true,
    effects: { armorAdd: [{ part: "turret", facing: "side", mm: 25 }, { part: "turret", facing: "front", mm: 15 }] },
  },
  {
    id: "arm_skirts",
    name: "Side skirts (Schürzen)",
    category: "armor",
    description: "Thin plates over the running gear: stop rifles and detonate rockets early. +25 mm hull sides.",
    weightTonnes: 1.0,
    visual: "skirts",
    nations: ["germany"],
    effects: { armorAdd: [{ part: "hull", facing: "side", mm: 25 }] },
  },
  {
    id: "arm_concrete",
    name: "Concrete on the hull",
    category: "armor",
    description: "A layer of concrete poured on the front plate. +40 mm hull front. Very heavy.",
    weightTonnes: 3.0,
    visual: "concrete",
    nations: ["germany", "usa"],
    effects: { armorAdd: [{ part: "hull", facing: "front", mm: 40 }] },
  },

  // ── Machine guns ─────────────────────────────────────────────────────
  {
    id: "mg_pintle",
    name: "Pintle MG",
    category: "mg",
    description: "Commander's machine gun on the hatch. Fires where you look (RMB) — only with the hatch open.",
    weightTonnes: 0.05,
    visual: "pintle",
    effects: { pintleMg: true },
  },
  {
    id: "mg_coax_upgrade",
    name: "Coaxial MG upgrade",
    category: "mg",
    description: "Bigger belts and a faster feed: 250-round belts, +50% ammunition, +20% rate of fire.",
    weightTonnes: 0.05,
    visual: "coaxUpgrade",
    effects: { coaxUpgrade: true },
  },
  {
    id: "mg_hull",
    name: "Extra hull MG",
    category: "mg",
    description: "A ball-mounted hull MG (or more belts for an existing one). Fires with the coax inside its arc.",
    weightTonnes: 0.1,
    visual: "hullMg",
    effects: { extraHullMg: true },
  },

  // ── Rockets ──────────────────────────────────────────────────────────
  {
    id: "rk_rails",
    name: "Rocket rails",
    category: "rockets",
    description: "Four side-mounted rockets fired from the gunner's position (R).",
    weightTonnes: 0.4,
    visual: "rocketRails",
    turretOnly: true,
    effects: { rockets: rocket({ name: "Rocket rails", count: 4, penetrationMm: 140, damage: 90 }) },
  },
  {
    id: "rk_calliope",
    name: "T34 Calliope rack",
    category: "rockets",
    description: "A 20-tube rack of 4.5 in HE rockets over the turret. Area saturation, poor against armour.",
    weightTonnes: 1.8,
    visual: "calliope",
    nations: ["usa"],
    classes: ["medium", "heavy"],
    turretOnly: true,
    effects: {
      rockets: rocket({ name: "Calliope", count: 20, penetrationMm: 40, damage: 110, splashRadiusM: 6, speed: 110, intervalSec: 0.25, heat: false, spreadDeg: 2.2 }),
    },
  },
  {
    id: "rk_schreck",
    name: "Panzerschreck mount",
    category: "rockets",
    description: "Twin Panzerschreck tubes on the turret: two powerful anti-tank rockets.",
    weightTonnes: 0.3,
    visual: "schreckMount",
    nations: ["germany"],
    turretOnly: true,
    effects: { rockets: rocket({ name: "Panzerschreck", count: 2, penetrationMm: 210, damage: 120, speed: 110, intervalSec: 1.2 }) },
  },

  // ── Main gun ─────────────────────────────────────────────────────────
  {
    id: "gun_long",
    name: "Long-barrel variant",
    category: "gun",
    description: "Longer barrel: +15% penetration and velocity, +10% reload time.",
    weightTonnes: 0.5,
    visual: "longBarrel",
    effects: { gun: { penetrationMult: 1.15, velocityMult: 1.1, reloadMult: 1.1, gunLengthMult: 1.25 } },
  },
  {
    id: "gun_short",
    name: "Short-barrel variant",
    category: "gun",
    description: "Short barrel: −20% penetration, −15% reload time, bigger HE burst.",
    weightTonnes: -0.3,
    visual: "shortBarrel",
    effects: { gun: { penetrationMult: 0.8, velocityMult: 0.85, reloadMult: 0.85, caliberSplashMult: 1.3, gunLengthMult: 0.7 } },
  },
  {
    id: "gun_ammo_racks",
    name: "Extra ammo racks",
    category: "gun",
    description: "+35% main gun rounds.",
    weightTonnes: 0.6,
    visual: "ammoRacks",
    effects: { ammoMult: 1.35 },
  },
  {
    id: "gun_mix_ap",
    name: "Anti-tank ammo mix",
    category: "gun",
    description: "Mostly AP: 15% HE, +4 APCR.",
    weightTonnes: 0,
    visual: "ammoRacks",
    effects: { heFraction: 0.15, apcrRoundsAdd: 4 },
  },
  {
    id: "gun_mix_he",
    name: "Infantry support ammo mix",
    category: "gun",
    description: "Mostly HE: 60% HE, no APCR.",
    weightTonnes: 0,
    visual: "ammoRacks",
    effects: { heFraction: 0.6, apcrRoundsAdd: -100 },
  },

  // ── Utility ──────────────────────────────────────────────────────────
  {
    id: "util_smoke",
    name: "Smoke dischargers",
    category: "utility",
    description: "Three salvos of smoke that block sight in front of the tank (G).",
    weightTonnes: 0.1,
    visual: "smoke",
    effects: { smokeCharges: 3 },
  },
  {
    id: "util_optics",
    name: "Improved optics",
    category: "utility",
    description: "Gunner sight zooms to ×1.5 the normal maximum; +15% spotting.",
    weightTonnes: 0.05,
    visual: "optics",
    effects: { zoomMaxMult: 1.5, spotRangeMult: 1.15 },
  },
  {
    id: "util_radio",
    name: "Improved radio",
    category: "utility",
    description: "Minimap range +50%, team spotting range +25%.",
    weightTonnes: 0.1,
    visual: "radio",
    effects: { minimapRangeMult: 1.5, spotRangeMult: 1.25 },
  },
  {
    id: "util_extinguisher",
    name: "Fire extinguisher",
    category: "utility",
    description: "Two extinguishers: press F to put out a fire.",
    weightTonnes: 0.05,
    visual: "extinguisher",
    effects: { extinguishers: 2 },
  },
  {
    id: "util_spare_parts",
    name: "Spare parts kit",
    category: "utility",
    description: "Two field repairs (hold F, 15 s): tracks, engine, turret ring, breech.",
    weightTonnes: 0.3,
    visual: "spareParts",
    effects: { repairKits: 2 },
  },
];

const BY_ID = new Map(TANK_MODULES.map((m) => [m.id, m]));

export function getModule(id: string): ModuleDef | undefined {
  return BY_ID.get(id);
}

/** Loadout a tank gets before the player customises it. */
export const DEFAULT_MODULES: readonly string[] = ["util_spare_parts", "util_extinguisher"];

export const MODULE_CATEGORY_NAMES: Record<ModuleCategory, string> = {
  armor: "Armour",
  mg: "Machine guns",
  rockets: "Rockets",
  gun: "Main gun",
  utility: "Utility",
};
