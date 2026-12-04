import type { NationId } from "./nations";
import { AIR_ROCKETS, type AirGunDef, type PlaneDef, type PlaneRole, type RocketDef } from "./planes";

/**
 * Hangar items (README §5.2). Hardpoint items hang under the wings and fuselage. Internal
 * fittings (armour plate, gunsight) need no hardpoint.
 * DESIGN-NOTE: README lists armour as a hardpoint category; we make armour and the gunsight
 * internal so fighters with 2 hardpoints can still carry ordnance with them.
 */

export type PlaneItemCategory = "guns" | "rockets" | "bombs" | "armor" | "utility";

export const PLANE_ITEM_CATEGORY_NAMES: Record<PlaneItemCategory, string> = {
  guns: "Machine guns & cannons",
  rockets: "Rockets",
  bombs: "Bombs",
  armor: "Armour",
  utility: "Utility",
};

export type PlaneItemEffect =
  | { kind: "bombs"; kg: number; count: number }
  | { kind: "rockets"; count: number; antiTank?: boolean }
  | { kind: "gunPod"; size: "hmg" | "cannon" | "at"; count: number; ammo: number }
  | { kind: "armor"; part: "pilot" | "engine"; mm: number }
  | { kind: "dropTank"; fuelMult: number }
  | { kind: "gunsight" }
  | { kind: "smokeMarker"; count: number };

export interface PlaneItemDef {
  id: string;
  name: string;
  category: PlaneItemCategory;
  description: string;
  weightKg: number;
  /** Hardpoints used: 0 for internal fittings. */
  hardpoints: number;
  /** How many of this item one plane may carry (bombs and rockets: one per hardpoint). */
  maxCount: number;
  roles?: PlaneRole[];
  /** Needs at least this many hardpoints on the airframe (heavy stores on small fighters). */
  minHardpoints?: number;
  effect: PlaneItemEffect;
}

const LB_NATIONS: NationId[] = ["uk", "usa"];

/** DESIGN-NOTE: bombs are simulated in kg; UK/US planes show the nearest imperial size. */
export function bombLabel(kg: number, nation: NationId): string {
  if (!LB_NATIONS.includes(nation)) return `${kg} kg`;
  const lb: Record<number, number> = { 50: 100, 100: 250, 250: 500, 500: 1000 };
  return `${lb[kg] ?? Math.round(kg * 2.2)} lb`;
}

const g = (name: string, caliberMm: number, rpm: number, damage: number, penetrationMm: number, muzzleVelocity: number): AirGunDef => ({
  name,
  caliberMm,
  rpm,
  damage,
  penetrationMm,
  muzzleVelocity,
});

/** Each nation's pod guns: heavy MG, 20 mm cannon, and the big anti-tank cannon. */
const POD_GUNS: Record<NationId, Record<"hmg" | "cannon" | "at", AirGunDef>> = {
  germany: { hmg: g("MG 131", 13, 900, 14, 18, 750), cannon: g("MG 151/20", 20, 700, 34, 25, 800), at: g("BK 3,7", 37, 160, 120, 58, 860) },
  ussr: { hmg: g("UBS", 12.7, 1000, 15, 20, 860), cannon: g("ShVAK", 20, 750, 32, 24, 800), at: g("NS-37", 37, 250, 110, 50, 890) },
  uk: { hmg: g(".50 Browning", 12.7, 800, 16, 22, 870), cannon: g("Hispano Mk II", 20, 650, 38, 28, 880), at: g("Vickers S 40 mm", 40, 100, 140, 60, 570) },
  france: { hmg: g("MAC 34", 7.5, 1200, 8, 9, 830), cannon: g("HS.404", 20, 700, 36, 26, 880), at: g("HS.37 mm", 37, 170, 110, 48, 800) },
  usa: { hmg: g(".50 M2 Browning", 12.7, 800, 16, 22, 870), cannon: g("M2 20 mm", 20, 650, 36, 26, 850), at: g("M4 37 mm", 37, 150, 115, 45, 610) },
};

export function podGun(nation: NationId, size: "hmg" | "cannon" | "at"): AirGunDef {
  return POD_GUNS[nation][size];
}

const NATION_ROCKET: Record<NationId, RocketDef> = {
  germany: AIR_ROCKETS.wgr,
  ussr: AIR_ROCKETS.rs82,
  uk: AIR_ROCKETS.rp3,
  france: AIR_ROCKETS.fr,
  usa: AIR_ROCKETS.m8,
};

/** Heavier anti-tank rocket tubes ("bazookas" — README §5.2). */
const AT_ROCKET: Record<NationId, RocketDef> = {
  germany: { name: "Panzerschreck tubes", penetrationMm: 130, damage: 120, splashRadiusM: 2.5, speed: 280 },
  ussr: { name: "RBS-132", penetrationMm: 110, damage: 140, splashRadiusM: 3, speed: 330 },
  uk: { name: "RP-3 25 lb AP", penetrationMm: 120, damage: 110, splashRadiusM: 2.5, speed: 400 },
  france: { name: "AT rockets", penetrationMm: 100, damage: 110, splashRadiusM: 2.5, speed: 300 },
  usa: { name: "M10 bazooka tubes", penetrationMm: 110, damage: 120, splashRadiusM: 2.5, speed: 300 },
};

export function rocketFor(nation: NationId, antiTank = false): RocketDef {
  return (antiTank ? AT_ROCKET : NATION_ROCKET)[nation];
}

export const PLANE_ITEMS: PlaneItemDef[] = [
  // Guns
  { id: "pod_hmg", name: "Wing gun pods", category: "guns", description: "2 extra heavy machine guns", weightKg: 90, hardpoints: 1, maxCount: 1, effect: { kind: "gunPod", size: "hmg", count: 2, ammo: 250 } },
  { id: "pod_cannon", name: "20 mm cannon pods", category: "guns", description: "2 underwing 20 mm cannons", weightKg: 190, hardpoints: 1, maxCount: 1, effect: { kind: "gunPod", size: "cannon", count: 2, ammo: 120 } },
  { id: "pod_at", name: "Anti-tank cannons", category: "guns", description: "2 heavy 37–40 mm cannons that pierce tank roofs and sides", weightKg: 520, hardpoints: 2, maxCount: 1, roles: ["attacker"], effect: { kind: "gunPod", size: "at", count: 2, ammo: 12 } },
  // Rockets
  { id: "rockets_2", name: "Rocket rails ×2", category: "rockets", description: "2 unguided rockets", weightKg: 70, hardpoints: 1, maxCount: 3, effect: { kind: "rockets", count: 2 } },
  { id: "rockets_4", name: "Rocket rails ×4", category: "rockets", description: "4 unguided rockets", weightKg: 140, hardpoints: 1, maxCount: 3, roles: ["attacker"], effect: { kind: "rockets", count: 4 } },
  { id: "rockets_at", name: "AT rocket tubes ×2", category: "rockets", description: "2 anti-tank rockets: deep penetration, small blast", weightKg: 90, hardpoints: 1, maxCount: 2, effect: { kind: "rockets", count: 2, antiTank: true } },
  // Bombs
  { id: "bomb_50", name: "Light bomb", category: "bombs", description: "1 light bomb", weightKg: 50, hardpoints: 1, maxCount: 6, effect: { kind: "bombs", kg: 50, count: 1 } },
  { id: "bomb_100", name: "Medium bomb", category: "bombs", description: "1 medium bomb", weightKg: 100, hardpoints: 1, maxCount: 6, effect: { kind: "bombs", kg: 100, count: 1 } },
  { id: "bomb_250", name: "Heavy bomb", category: "bombs", description: "1 heavy bomb", weightKg: 250, hardpoints: 1, maxCount: 4, effect: { kind: "bombs", kg: 250, count: 1 } },
  { id: "bomb_500", name: "Very heavy bomb", category: "bombs", description: "1 very heavy bomb — wrecks tanks nearby", weightKg: 500, hardpoints: 1, maxCount: 2, minHardpoints: 3, effect: { kind: "bombs", kg: 500, count: 1 } },
  { id: "rack_50", name: "Light bomb rack", category: "bombs", description: "4 light bombs on one rack", weightKg: 220, hardpoints: 1, maxCount: 2, roles: ["attacker"], effect: { kind: "bombs", kg: 50, count: 4 } },
  { id: "rack_100", name: "Medium bomb rack", category: "bombs", description: "4 medium bombs on one rack", weightKg: 430, hardpoints: 1, maxCount: 2, roles: ["attacker"], effect: { kind: "bombs", kg: 100, count: 4 } },
  // Armour (internal)
  { id: "armor_cockpit", name: "Cockpit armour plate", category: "armor", description: "+10 mm around the pilot", weightKg: 70, hardpoints: 0, maxCount: 1, effect: { kind: "armor", part: "pilot", mm: 10 } },
  { id: "armor_engine", name: "Engine armour", category: "armor", description: "+8 mm around the engine and radiator", weightKg: 110, hardpoints: 0, maxCount: 1, effect: { kind: "armor", part: "engine", mm: 8 } },
  // Utility
  { id: "drop_tank", name: "Drop tank", category: "utility", description: "+60% fuel, adds drag", weightKg: 160, hardpoints: 1, maxCount: 1, effect: { kind: "dropTank", fuelMult: 1.6 } },
  { id: "gunsight", name: "Gyro gunsight", category: "utility", description: "Shows a lead marker on enemy aircraft", weightKg: 12, hardpoints: 0, maxCount: 1, effect: { kind: "gunsight" } },
  { id: "smoke_marker", name: "Smoke markers", category: "utility", description: "2 coloured smoke canisters to mark ground targets (X)", weightKg: 20, hardpoints: 0, maxCount: 1, effect: { kind: "smokeMarker", count: 2 } },
];

const BY_ID = new Map(PLANE_ITEMS.map((m) => [m.id, m]));

export function findPlaneItem(id: string): PlaneItemDef | undefined {
  return BY_ID.get(id);
}

/** Whether an item can be fitted to this plane at all. */
export function itemFits(item: PlaneItemDef, def: PlaneDef): boolean {
  if (!def.playable || def.hardpoints === 0) return false;
  if (item.roles && !item.roles.includes(def.role)) return false;
  if (item.minHardpoints && def.hardpoints < item.minHardpoints) return false;
  return item.hardpoints <= def.hardpoints;
}
