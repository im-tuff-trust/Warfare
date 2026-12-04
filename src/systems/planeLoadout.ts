import { findPlaneItem, itemFits, podGun, rocketFor, type PlaneItemDef } from "../data/planeItems";
import type { GunGroup, PayloadItem, PlaneDef } from "../data/planes";

/**
 * Hangar loadouts (README §5.2). Pure logic: validate a list of item ids for a plane and fold
 * them into an effective PlaneDef plus the payload and extras.
 *
 * Fixed items (gun pods, armour, drop tank) are permanent weight and are folded into the plane's
 * speed, climb and turn rates here. Bombs and rockets are not: the flight model carries their
 * weight and drag live, so the plane gets lighter as it drops them.
 */

export interface PlaneLoadoutTunables {
  /** Top speed scales with (base mass / loaded mass) ^ this. */
  speedExponent: number;
  climbExponent: number;
  turnExponent: number;
}

export type PodVisual = "hmg" | "cannon" | "at";

export interface PlaneLoadoutSpec {
  /** The plane with pod guns added and performance lowered by fixed weight. Mass is unchanged (it sizes the model). */
  def: PlaneDef;
  items: PlaneItemDef[];
  payload: PayloadItem[];
  hardpointsUsed: number;
  fixedWeightKg: number;
  payloadWeightKg: number;
  pilotArmorMm: number;
  engineArmorMm: number;
  gunsight: boolean;
  smokeMarkers: number;
  /** Fully loaded, before dropping anything: for the Hangar's numbers. */
  loaded: { topSpeedKmh: number; climbMps: number; rollRateDeg: number; pitchRateDeg: number };
  visuals: { pods: PodVisual[]; dropTank: boolean };
}

export function hardpointsUsed(ids: readonly string[]): number {
  return ids.reduce((n, id) => n + (findPlaneItem(id)?.hardpoints ?? 0), 0);
}

/** Whether one more of this item fits on the current loadout. */
export function canAddItem(ids: readonly string[], def: PlaneDef, itemId: string): boolean {
  const item = findPlaneItem(itemId);
  if (!item || !itemFits(item, def)) return false;
  if (ids.filter((x) => x === itemId).length >= item.maxCount) return false;
  return hardpointsUsed(ids) + item.hardpoints <= def.hardpoints;
}

/**
 * Clean up a saved loadout: unknown or unfit items are dropped, per-item limits applied, and
 * items that no longer fit on the hardpoints are cut (in order).
 */
export function sanitizePlaneLoadout(ids: readonly unknown[], def: PlaneDef): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (typeof id === "string" && canAddItem(out, def, id)) out.push(id);
  }
  return out;
}

export function applyPlaneItems(base: PlaneDef, ids: readonly string[], t: PlaneLoadoutTunables): PlaneLoadoutSpec {
  const items = sanitizePlaneLoadout(ids, base).map((id) => findPlaneItem(id)!);
  const guns: GunGroup[] = base.guns.map((g) => ({ ...g }));
  const payload: PayloadItem[] = [];
  let fixedWeightKg = 0;
  let payloadWeightKg = 0;
  let pilotArmorMm = base.armorMm;
  let engineArmorMm = base.armorMm;
  let fuelMult = 1;
  let gunsight = false;
  let smokeMarkers = 0;
  const pods: PodVisual[] = [];
  let dropTank = false;

  for (const it of items) {
    const e = it.effect;
    switch (e.kind) {
      case "bombs":
        payload.push({ kind: "bomb", kg: e.kg, count: e.count });
        payloadWeightKg += it.weightKg;
        break;
      case "rockets":
        payload.push({ kind: "rocket", rocket: rocketFor(base.nation, e.antiTank), count: e.count });
        payloadWeightKg += it.weightKg;
        break;
      case "gunPod": {
        const gun = podGun(base.nation, e.size);
        const same = guns.find((g) => g.gun.name === gun.name);
        // DESIGN-NOTE: pod guns of the same type as the wing guns join that group (one trigger, one
        // ammo counter) with their own ammo averaged in.
        if (same) {
          const total = same.count + e.count;
          same.ammo = Math.round((same.ammo * same.count + e.ammo * e.count) / total);
          same.count = total;
        } else guns.push({ gun, count: e.count, ammo: e.ammo });
        fixedWeightKg += it.weightKg;
        pods.push(e.size);
        break;
      }
      case "armor":
        if (e.part === "pilot") pilotArmorMm += e.mm;
        else engineArmorMm += e.mm;
        fixedWeightKg += it.weightKg;
        break;
      case "dropTank":
        fuelMult *= e.fuelMult;
        fixedWeightKg += it.weightKg;
        dropTank = true;
        break;
      case "gunsight":
        gunsight = true;
        fixedWeightKg += it.weightKg;
        break;
      case "smokeMarker":
        smokeMarkers += e.count;
        fixedWeightKg += it.weightKg;
        break;
    }
  }

  const perf = (extraKg: number) => {
    const r = base.massKg / (base.massKg + extraKg);
    return {
      topSpeedKmh: base.topSpeedKmh * r ** t.speedExponent,
      climbMps: base.climbMps * r ** t.climbExponent,
      rollRateDeg: base.rollRateDeg * r ** t.turnExponent,
      pitchRateDeg: base.pitchRateDeg * r ** t.turnExponent,
    };
  };
  const fixed = perf(fixedWeightKg);
  const def: PlaneDef = {
    ...base,
    guns,
    ...fixed,
    fuelMinutes: base.fuelMinutes * fuelMult,
    armorMm: Math.max(pilotArmorMm, engineArmorMm),
  };
  return {
    def,
    items,
    payload,
    hardpointsUsed: items.reduce((n, it) => n + it.hardpoints, 0),
    fixedWeightKg,
    payloadWeightKg,
    pilotArmorMm,
    engineArmorMm,
    gunsight,
    smokeMarkers,
    loaded: perf(fixedWeightKg + payloadWeightKg),
    visuals: { pods, dropTank },
  };
}
