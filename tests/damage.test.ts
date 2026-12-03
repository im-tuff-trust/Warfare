import { describe, expect, it } from "vitest";
import {
  applyInfantryHit,
  applyRawDamage,
  createHealth,
  extraSpreadFromWounds,
  healFraction,
  speedMultiplierFromWounds,
  tickHealthEffects,
} from "../src/systems/damage";
import { BALANCE } from "../src/config/balance";

describe("infantry hit zones", () => {
  it("headshots are an instant kill", () => {
    const h = createHealth(200);
    const r = applyInfantryHit(h, "head", 1);
    expect(r.killed).toBe(true);
    expect(r.headshot).toBe(true);
    expect(h.alive).toBe(false);
  });
  it("torso takes base damage, limbs less", () => {
    const t = createHealth(100);
    applyInfantryHit(t, "torso", 40);
    expect(t.health).toBe(60);
    const a = createHealth(100);
    applyInfantryHit(a, "arm", 40);
    expect(a.health).toBeCloseTo(100 - 40 * BALANCE.damage.zoneMultiplier.arm);
  });
  it("leg hits slow and arm hits add sway, then wear off", () => {
    const h = createHealth(100);
    applyInfantryHit(h, "leg", 10);
    applyInfantryHit(h, "arm", 10);
    expect(speedMultiplierFromWounds(h)).toBe(BALANCE.infantry.legHitSpeedMult);
    expect(extraSpreadFromWounds(h)).toBeGreaterThan(0);
    tickHealthEffects(h, 100);
    expect(speedMultiplierFromWounds(h)).toBe(1);
    expect(extraSpreadFromWounds(h)).toBe(0);
  });
  it("dead targets take no further damage", () => {
    const h = createHealth(10);
    applyInfantryHit(h, "torso", 50);
    expect(applyInfantryHit(h, "torso", 50).damage).toBe(0);
    expect(applyRawDamage(h, 50)).toBe(false);
  });
});

describe("medkit", () => {
  it("heals a fraction of max health without overhealing", () => {
    const h = createHealth(100);
    applyInfantryHit(h, "torso", 80);
    healFraction(h, 0.5);
    expect(h.health).toBe(70);
    healFraction(h, 0.5);
    expect(h.health).toBe(100);
  });
});
