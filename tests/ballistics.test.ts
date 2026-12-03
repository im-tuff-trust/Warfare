import { describe, expect, it } from "vitest";
import {
  damageAtDistance,
  effectiveArmor,
  impactAngleDeg,
  isRicochet,
  penetrationAtDistance,
  randomInCone,
  resolvePenetration,
  splashDamage,
} from "../src/systems/ballistics";
import { BALANCE } from "../src/config/balance";

describe("damage falloff", () => {
  it("is full damage inside effective range", () => {
    expect(damageAtDistance(50, 0, 100)).toBe(50);
    expect(damageAtDistance(50, 100, 100)).toBe(50);
  });
  it("falls to the floor at twice effective range and stays there", () => {
    const floor = 50 * BALANCE.weapons.minDamageFractionAtTwiceRange;
    expect(damageAtDistance(50, 200, 100)).toBeCloseTo(floor);
    expect(damageAtDistance(50, 500, 100)).toBeCloseTo(floor);
    expect(damageAtDistance(50, 150, 100)).toBeCloseTo((50 + floor) / 2);
  });
});

describe("armour", () => {
  it("effective armour is thickness / cos(angle)", () => {
    expect(effectiveArmor(100, 0)).toBeCloseTo(100);
    expect(effectiveArmor(100, 60)).toBeCloseTo(200);
  });
  it("ricochets above the threshold angle", () => {
    expect(isRicochet(BALANCE.ballistics.ricochetAngleDeg - 1)).toBe(false);
    expect(isRicochet(BALANCE.ballistics.ricochetAngleDeg + 1)).toBe(true);
  });
  it("penetration drops with distance but never below the floor", () => {
    expect(penetrationAtDistance(100, 0)).toBe(100);
    expect(penetrationAtDistance(100, 1000)).toBeLessThan(100);
    expect(penetrationAtDistance(100, 1e6)).toBeCloseTo(100 * BALANCE.ballistics.penetrationMinFraction);
  });
  it("resolves penetrate / block / ricochet", () => {
    expect(resolvePenetration(150, 0, 100, 0).outcome).toBe("penetrated");
    expect(resolvePenetration(80, 0, 100, 0).outcome).toBe("blocked");
    expect(resolvePenetration(150, 0, 100, 60).outcome).toBe("blocked"); // 200 mm effective
    expect(resolvePenetration(500, 0, 10, 80).outcome).toBe("ricochet");
  });
  it("computes impact angle against a normal", () => {
    expect(impactAngleDeg({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 })).toBeCloseTo(0);
    expect(impactAngleDeg({ x: 1, y: 0, z: -1 }, { x: 0, y: 0, z: 1 })).toBeCloseTo(45);
  });
});

describe("spread cone", () => {
  it("stays inside the cone and is unit length", () => {
    const dir = { x: 0, y: 0, z: -1 };
    for (let i = 0; i < 500; i++) {
      const v = randomInCone(dir, 5);
      expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(1, 5);
      const ang = (Math.acos(-v.z) * 180) / Math.PI;
      expect(ang).toBeLessThanOrEqual(5 + 1e-6);
    }
  });
  it("returns the direction unchanged with zero spread", () => {
    expect(randomInCone({ x: 0, y: 1, z: 0 }, 0)).toEqual({ x: 0, y: 1, z: 0 });
  });
});

describe("splash", () => {
  it("is full at centre and zero at radius", () => {
    expect(splashDamage(100, 0, 4)).toBe(100);
    expect(splashDamage(100, 2, 4)).toBe(50);
    expect(splashDamage(100, 4, 4)).toBe(0);
  });
});
