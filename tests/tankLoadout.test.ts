import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { NATION_IDS } from "../src/data/nations";
import { DEFAULT_MODULES, TANK_MODULES, getModule } from "../src/data/tankModules";
import { TANKS, getTank } from "../src/data/tanks";
import { applyModules, moduleFits, sanitizeLoadout } from "../src/systems/tankLoadout";

const K = { ...BALANCE.modules, ...BALANCE.tank, ...BALANCE.tankDamage };
const sherman = getTank("us_m4a3");
const stug = getTank("de_stug3g");

describe("module data", () => {
  it("has unique ids and valid restrictions", () => {
    const ids = TANK_MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of TANK_MODULES) {
      for (const n of m.nations ?? []) expect(NATION_IDS).toContain(n);
      for (const t of m.tanks ?? []) expect(TANKS.some((d) => d.id === t)).toBe(true);
    }
    for (const id of DEFAULT_MODULES) expect(getModule(id)).toBeDefined();
  });

  it("every tank can fill all its slots", () => {
    for (const t of TANKS) expect(TANK_MODULES.filter((m) => moduleFits(m, t)).length).toBeGreaterThanOrEqual(t.moduleSlots);
  });

  it("slots follow the class (light 3, medium 4, heavy 5)", () => {
    expect(getTank("us_m24").moduleSlots).toBe(3);
    expect(sherman.moduleSlots).toBe(4);
    expect(getTank("de_tiger1").moduleSlots).toBe(5);
  });
});

describe("sanitizeLoadout", () => {
  it("drops unknown, unfit, duplicate and excess modules", () => {
    expect(sanitizeLoadout(["nope", "arm_skirts", "util_smoke", "util_smoke"], sherman)).toEqual(["util_smoke"]);
    expect(sanitizeLoadout(["rk_rails"], stug)).toEqual([]);
    const five = ["util_smoke", "util_optics", "util_radio", "util_extinguisher", "util_spare_parts"];
    expect(sanitizeLoadout(five, sherman)).toHaveLength(4);
  });

  it("keeps one module per exclusive group", () => {
    expect(sanitizeLoadout(["gun_long", "gun_short"], sherman)).toEqual(["gun_long"]);
    expect(sanitizeLoadout(["rk_rails", "rk_calliope"], sherman)).toEqual(["rk_rails"]);
  });
});

describe("applyModules", () => {
  it("leaves a tank unchanged with no modules", () => {
    const s = applyModules(sherman, [], K);
    expect(s.def.topSpeedKmh).toBeCloseTo(sherman.topSpeedKmh);
    expect(s.def.armor).toEqual(sherman.armor);
    expect(s.accelMult).toBe(1);
    expect(s.ammo.AP + 1 + s.ammo.HE + s.ammo.APCR).toBe(sherman.mainGun.ammo);
  });

  it("armour modules add thickness and weight slows the tank", () => {
    const s = applyModules(sherman, ["arm_concrete", "arm_sandbags"], K);
    expect(s.def.armor.hull.front).toBe(sherman.armor.hull.front + 55);
    expect(s.def.armor.hull.side).toBe(sherman.armor.hull.side + 15);
    expect(s.addedWeightTonnes).toBeCloseTo(4.6);
    expect(s.def.topSpeedKmh).toBeLessThan(sherman.topSpeedKmh);
    expect(s.accelMult).toBeLessThan(1);
    // The base data is not modified.
    expect(getTank("us_m4a3").armor.hull.front).toBe(sherman.armor.hull.front);
  });

  it("gun variants and ammo modules", () => {
    const long = applyModules(sherman, ["gun_long", "gun_ammo_racks"], K);
    expect(long.def.mainGun.penetrationMm).toBe(Math.round(sherman.mainGun.penetrationMm * 1.15));
    expect(long.def.mainGun.reloadSec).toBeCloseTo(sherman.mainGun.reloadSec * 1.1);
    expect(long.def.mainGun.ammo).toBe(Math.round(sherman.mainGun.ammo * 1.35));
    const he = applyModules(sherman, ["gun_mix_he"], K);
    expect(he.ammo.APCR).toBe(0);
    expect(he.ammo.HE).toBeGreaterThan(applyModules(sherman, [], K).ammo.HE);
  });

  it("weapons and utility", () => {
    const s = applyModules(sherman, ["mg_pintle", "rk_calliope", "util_optics", "util_spare_parts"], K);
    expect(s.pintleMg).toBe(true);
    expect(s.rockets?.count).toBe(20);
    expect(s.gunnerZoom[1]).toBeCloseTo(BALANCE.tank.gunnerZoom[1] * 1.5);
    expect(s.repairKits).toBe(K.defaultRepairKits + 2);
    expect(s.visuals).toContain("calliope");
  });

  it("an extra hull MG on a tank without a radio operator", () => {
    const r35 = getTank("fr_r35");
    expect(applyModules(r35, [], K).hullMg).toBe(false);
    const s = applyModules(r35, ["mg_hull"], K);
    expect(s.hullMg).toBe(true);
    expect(s.hullMgNeedsRadio).toBe(false);
  });
});
