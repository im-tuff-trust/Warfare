import { describe, expect, it } from "vitest";
import { NATION_IDS } from "../src/data/nations";
import { TANKS, defaultTank, getTank, shellStats, tankDims, tanksOf } from "../src/data/tanks";
import { BALANCE } from "../src/config/balance";
import { armorFacing, ballisticDropAngle, facingThickness, roundPenetrationAt } from "../src/systems/ballistics";

describe("tank data", () => {
  it("ids are unique and resolve", () => {
    const ids = TANKS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(getTank(id).id).toBe(id);
  });

  it("every nation has tanks and a turreted default tank", () => {
    for (const n of NATION_IDS) {
      expect(tanksOf(n).length).toBeGreaterThanOrEqual(4);
      const d = defaultTank(n);
      expect(d.nation).toBe(n);
      expect(d.casemateTraverseDeg).toBeUndefined();
    }
  });

  it("README roster is present", () => {
    for (const id of ["de_tiger1", "de_panther_g", "su_is2", "uk_churchill7", "fr_b1bis", "us_m26", "us_m10"]) expect(() => getTank(id)).not.toThrow();
  });

  it("stats are sane and module slots follow class", () => {
    const slots = { light: 3, medium: 4, heavy: 5, td: 4 };
    for (const t of TANKS) {
      expect(t.moduleSlots, t.id).toBe(slots[t.class]);
      expect(t.crew.some((c) => c.role === "commander"), t.id).toBe(true);
      expect(t.crew.some((c) => c.role === "driver"), t.id).toBe(true);
      expect(t.hasRadio, t.id).toBe(t.crew.some((c) => c.role === "radio") || t.hasRadio);
      expect(t.mainGun.penetrationMm, t.id).toBeGreaterThan(0);
      expect(t.armor.hull.front, t.id).toBeGreaterThanOrEqual(t.armor.hull.rear);
      const d = tankDims(t);
      expect(d.hull.every((v) => v > 0)).toBe(true);
      for (const c of t.crew) for (const v of c.position) expect(Math.abs(v), t.id).toBeLessThanOrEqual(0.8);
    }
  });

  it("shell types trade penetration for blast", () => {
    const g = getTank("us_m4a3").mainGun;
    const ap = shellStats(g, "AP", BALANCE.tank);
    const he = shellStats(g, "HE", BALANCE.tank);
    const apcr = shellStats(g, "APCR", BALANCE.tank);
    expect(he.penetrationMm).toBeLessThan(ap.penetrationMm);
    expect(he.splashRadiusM).toBeGreaterThan(0);
    expect(apcr.penetrationMm).toBeGreaterThan(ap.penetrationMm);
    expect(apcr.muzzleVelocity).toBeGreaterThan(ap.muzzleVelocity);
  });
});

describe("armour resolution helpers", () => {
  it("picks the facing from the local normal", () => {
    expect(armorFacing({ x: 0, y: 0, z: -1 })).toBe("front");
    expect(armorFacing({ x: 0, y: 0, z: 1 })).toBe("rear");
    expect(armorFacing({ x: 1, y: 0.1, z: 0.2 })).toBe("side");
    expect(armorFacing({ x: 0, y: 1, z: 0 })).toBe("top");
  });
  it("roof armour is half the side armour", () => {
    expect(facingThickness({ front: 100, side: 80, rear: 80 }, "top")).toBe(40);
  });
  it("HEAT keeps penetration at range; APCR falls off faster than AP", () => {
    expect(roundPenetrationAt(100, 1000, true)).toBe(100);
    expect(roundPenetrationAt(100, 800, false, 0.04)).toBeLessThan(roundPenetrationAt(100, 800, false));
  });
  it("drop angle grows with range and shrinks with velocity", () => {
    expect(ballisticDropAngle(1000, 600)).toBeGreaterThan(ballisticDropAngle(500, 600));
    expect(ballisticDropAngle(1000, 900)).toBeLessThan(ballisticDropAngle(1000, 600));
    expect(ballisticDropAngle(0, 600)).toBe(0);
  });
});
