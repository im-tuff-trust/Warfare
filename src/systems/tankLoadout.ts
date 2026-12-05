import { getModule, type ModuleDef, type ModuleVisual, type RocketSpec } from "../data/tankModules";
import type { TankDef } from "../data/tanks";

/**
 * Garage loadouts (README §4.2). Pure logic: validate a list of module ids for a tank and fold the
 * modules into an effective TankDef plus the extras the base data has no field for.
 */

export interface LoadoutTunables {
  weightSpeedExponent: number;
  weightAccelExponent: number;
  heFraction: number;
  apcrRounds: number;
  gunnerZoom: readonly [number, number];
  defaultExtinguishers: number;
  defaultRepairKits: number;
}

export interface TankLoadoutSpec {
  /** The tank with armour, main gun and top speed changed by its modules. Mass is unchanged (it sizes the model). */
  def: TankDef;
  modules: ModuleDef[];
  addedWeightTonnes: number;
  /** Multiplier on acceleration (heavier = slower to pick up speed). */
  accelMult: number;
  ammo: { AP: number; HE: number; APCR: number };
  coaxUpgrade: boolean;
  /** Hull MG present (a radio operator's, or an extra module one). */
  hullMg: boolean;
  /** Extra hull MG module on a tank with no radio operator: manned by the driver. */
  hullMgNeedsRadio: boolean;
  hullMgReserveMult: number;
  pintleMg: boolean;
  rockets: RocketSpec | null;
  smokeCharges: number;
  gunnerZoom: [number, number];
  minimapRangeMult: number;
  spotRangeMult: number;
  extinguishers: number;
  repairKits: number;
  gunLengthMult: number;
  heSplashMult: number;
  visuals: ModuleVisual[];
}

/** Whether a module can be fitted to this tank at all. */
export function moduleFits(m: ModuleDef, def: TankDef): boolean {
  if (m.nations && !m.nations.includes(def.nation)) return false;
  if (m.classes && !m.classes.includes(def.class)) return false;
  if (m.tanks && !m.tanks.includes(def.id)) return false;
  if (m.turretOnly && def.casemateTraverseDeg !== undefined) return false;
  return true;
}

/**
 * Clean up a saved loadout: unknown or unfit modules are dropped, duplicates removed, only one
 * module per exclusive group (one gun variant, one ammo mix, one rocket system), and the list is
 * cut to the tank's slot count.
 */
export function sanitizeLoadout(ids: readonly unknown[], def: TankDef): string[] {
  const out: string[] = [];
  const groups = new Set<string>();
  for (const id of ids) {
    if (typeof id !== "string" || out.includes(id)) continue;
    const m = getModule(id);
    if (!m || !moduleFits(m, def)) continue;
    const group = exclusiveGroup(m);
    if (group) {
      if (groups.has(group)) continue;
      groups.add(group);
    }
    out.push(id);
    if (out.length >= def.moduleSlots) break;
  }
  return out;
}

/** Modules that can't be combined with others of the same group. */
export function exclusiveGroup(m: ModuleDef): string | null {
  if (m.effects.rockets) return "rockets";
  if (m.effects.gun) return "barrel";
  if (m.effects.heFraction !== undefined) return "ammoMix";
  return null;
}

export function applyModules(base: TankDef, ids: readonly string[], k: LoadoutTunables): TankLoadoutSpec {
  const modules = sanitizeLoadout(ids, base).map((id) => getModule(id)!);
  const armor = {
    hull: { ...base.armor.hull },
    turret: { ...base.armor.turret },
  };
  let weight = 0;
  let penMult = 1;
  let reloadMult = 1;
  let velMult = 1;
  let splashMult = 1;
  let gunLengthMult = 1;
  let ammoMult = 1;
  // SPAAGs carry mostly flak.
  let heFraction = base.aa ? 0.85 : k.heFraction;
  let apcrAdd = 0;
  let zoomMaxMult = 1;
  let minimapRangeMult = 1;
  let spotRangeMult = 1;
  let extinguishers = k.defaultExtinguishers;
  let repairKits = k.defaultRepairKits;
  let smokeCharges = 0;
  let pintle = false;
  let coaxUpgrade = false;
  let extraHullMg = false;
  let rockets: RocketSpec | null = null;

  for (const m of modules) {
    const e = m.effects;
    weight += m.weightTonnes;
    for (const a of e.armorAdd ?? []) armor[a.part][a.facing] += a.mm;
    if (e.gun) {
      penMult *= e.gun.penetrationMult ?? 1;
      reloadMult *= e.gun.reloadMult ?? 1;
      velMult *= e.gun.velocityMult ?? 1;
      splashMult *= e.gun.caliberSplashMult ?? 1;
      gunLengthMult *= e.gun.gunLengthMult ?? 1;
    }
    ammoMult *= e.ammoMult ?? 1;
    if (e.heFraction !== undefined) heFraction = e.heFraction;
    apcrAdd += e.apcrRoundsAdd ?? 0;
    zoomMaxMult *= e.zoomMaxMult ?? 1;
    minimapRangeMult *= e.minimapRangeMult ?? 1;
    spotRangeMult *= e.spotRangeMult ?? 1;
    extinguishers += e.extinguishers ?? 0;
    repairKits += e.repairKits ?? 0;
    smokeCharges += e.smokeCharges ?? 0;
    pintle ||= !!e.pintleMg;
    coaxUpgrade ||= !!e.coaxUpgrade;
    extraHullMg ||= !!e.extraHullMg;
    if (e.rockets) rockets = e.rockets;
  }

  const massRatio = base.massTonnes / Math.max(1, base.massTonnes + weight);
  const def: TankDef = {
    ...base,
    armor,
    mainGun: {
      ...base.mainGun,
      penetrationMm: Math.round(base.mainGun.penetrationMm * penMult),
      reloadSec: base.mainGun.reloadSec * reloadMult,
      muzzleVelocity: base.mainGun.muzzleVelocity * velMult,
      ammo: Math.round(base.mainGun.ammo * ammoMult),
    },
    topSpeedKmh: base.topSpeedKmh * Math.pow(massRatio, k.weightSpeedExponent),
  };

  // Ammo split: APCR first (capped by the base rule), then HE, the rest AP. One AP starts loaded.
  const total = def.mainGun.ammo;
  const apcr = Math.max(0, Math.min(Math.floor(total * 0.25), Math.min(k.apcrRounds, Math.floor(total * 0.1)) + apcrAdd));
  const he = Math.round(total * heFraction);
  const ap = Math.max(1, total - he - apcr);

  return {
    def,
    modules,
    addedWeightTonnes: weight,
    accelMult: Math.pow(massRatio, k.weightAccelExponent),
    ammo: { AP: ap - 1, HE: he, APCR: apcr },
    coaxUpgrade,
    hullMg: base.hasRadio || extraHullMg,
    hullMgNeedsRadio: base.hasRadio,
    hullMgReserveMult: base.hasRadio && extraHullMg ? 2 : 1,
    pintleMg: pintle,
    rockets,
    smokeCharges,
    gunnerZoom: [k.gunnerZoom[0], k.gunnerZoom[1] * zoomMaxMult],
    minimapRangeMult,
    spotRangeMult,
    extinguishers,
    repairKits,
    gunLengthMult,
    heSplashMult: splashMult,
    visuals: modules.map((m) => m.visual),
  };
}
