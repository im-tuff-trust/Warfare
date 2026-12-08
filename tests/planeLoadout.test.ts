import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { NATION_IDS } from "../src/data/nations";
import { findPlaneItem, PLANE_ITEMS } from "../src/data/planeItems";
import { getPlane, PLANES, planesOf } from "../src/data/planes";
import { applyPlaneItems, canAddItem, hardpointsUsed, sanitizePlaneLoadout } from "../src/systems/planeLoadout";

const T = BALANCE.planeItems;

describe("aircraft roster & hangar data", () => {
  it("has unique plane and item ids", () => {
    expect(new Set(PLANES.map((p) => p.id)).size).toBe(PLANES.length);
    expect(new Set(PLANE_ITEMS.map((i) => i.id)).size).toBe(PLANE_ITEMS.length);
  });

  it("gives every nation a playable fighter, an attacker and an AI transport", () => {
    for (const n of NATION_IDS) {
      const list = planesOf(n);
      expect(list.some((p) => p.role === "fighter" && p.playable), n).toBe(true);
      expect(list.some((p) => p.role === "attacker" && p.playable), n).toBe(true);
      expect(list.some((p) => p.role === "transport" && !p.playable), n).toBe(true);
    }
  });

  it("has standard loadouts that are valid and fit the hardpoints", () => {
    for (const p of PLANES) {
      for (const id of p.defaultItems) expect(findPlaneItem(id), `${p.id}: ${id}`).toBeDefined();
      expect(sanitizePlaneLoadout(p.defaultItems, p), p.id).toEqual(p.defaultItems);
      expect(hardpointsUsed(p.defaultItems)).toBeLessThanOrEqual(p.hardpoints);
    }
  });

  it("gives fighters and rammers 2–3 hardpoints and attackers 4–6 (README §5.2)", () => {
    // Heavy bombers carry their bombs inside (a bomb bay), not on hardpoints.
    for (const p of PLANES.filter((x) => x.playable && !x.bombBay)) {
      const [lo, hi] = p.role === "fighter" || p.role === "rammer" ? [2, 3] : [4, 6];
      expect(p.hardpoints, p.id).toBeGreaterThanOrEqual(lo);
      expect(p.hardpoints, p.id).toBeLessThanOrEqual(hi);
    }
  });
});

describe("plane loadouts", () => {
  const spit = getPlane("uk_spitfire9"); // fighter, 2 hardpoints
  const il2 = getPlane("su_il2"); // attacker, 6 hardpoints

  it("drops unknown, unfit and excess items", () => {
    expect(sanitizePlaneLoadout(["nope", "bomb_250", 5, "bomb_250", "bomb_250"], spit)).toEqual(["bomb_250", "bomb_250"]);
    // Attacker-only items and heavy bombs on a 2-hardpoint fighter.
    expect(sanitizePlaneLoadout(["rockets_4", "pod_at", "bomb_500", "rack_50"], spit)).toEqual([]);
    // Internal fittings take no hardpoint.
    expect(sanitizePlaneLoadout(["bomb_250", "bomb_250", "armor_cockpit", "gunsight"], spit)).toHaveLength(4);
    // Per-item limits.
    expect(sanitizePlaneLoadout(["gunsight", "gunsight"], spit)).toEqual(["gunsight"]);
  });

  it("refuses an item once the hardpoints are full", () => {
    expect(canAddItem(["bomb_250"], spit, "rockets_2")).toBe(true);
    expect(canAddItem(["bomb_250", "rockets_2"], spit, "bomb_50")).toBe(false);
    expect(canAddItem(["bomb_250", "rockets_2"], spit, "armor_engine")).toBe(true);
    expect(canAddItem(["pod_at", "pod_at"].slice(0, 1), il2, "pod_at")).toBe(false);
  });

  it("builds the payload with the nation's rockets and bomb counts", () => {
    const s = applyPlaneItems(il2, ["rockets_4", "rack_100", "bomb_250"], T);
    expect(s.payload).toEqual([
      { kind: "rocket", rocket: expect.objectContaining({ name: "RS-82" }), count: 4 },
      { kind: "bomb", kg: 100, count: 4 },
      { kind: "bomb", kg: 250, count: 1 },
    ]);
    expect(s.hardpointsUsed).toBe(3);
  });

  it("adds pod guns, merging with wing guns of the same type", () => {
    const p51 = getPlane("us_p51d"); // 6× .50 M2
    const s = applyPlaneItems(p51, ["pod_hmg"], T);
    expect(s.def.guns).toHaveLength(1);
    expect(s.def.guns[0].count).toBe(8);
    const c = applyPlaneItems(p51, ["pod_cannon"], T);
    expect(c.def.guns.map((g) => g.gun.caliberMm)).toEqual([12.7, 20]);
    expect(c.visuals.pods).toEqual(["cannon"]);
    // The base data is not mutated.
    expect(p51.guns[0].count).toBe(6);
  });

  it("makes fixed weight cost speed, climb and turn; ordnance only counts when loaded", () => {
    const bare = applyPlaneItems(il2, [], T);
    expect(bare.def.topSpeedKmh).toBeCloseTo(il2.topSpeedKmh);
    const armoured = applyPlaneItems(il2, ["armor_cockpit", "armor_engine", "pod_at"], T);
    expect(armoured.def.topSpeedKmh).toBeLessThan(il2.topSpeedKmh);
    expect(armoured.def.climbMps).toBeLessThan(il2.climbMps);
    expect(armoured.def.rollRateDeg).toBeLessThan(il2.rollRateDeg);
    expect(armoured.pilotArmorMm).toBe(il2.armorMm + 10);
    expect(armoured.engineArmorMm).toBe(il2.armorMm + 8);
    const bombed = applyPlaneItems(il2, ["rack_100", "rack_100"], T);
    expect(bombed.def.topSpeedKmh).toBeCloseTo(il2.topSpeedKmh);
    expect(bombed.loaded.climbMps).toBeLessThan(il2.climbMps);
  });

  it("drop tank adds fuel; gunsight and smoke markers are flagged", () => {
    const s = applyPlaneItems(spit, ["drop_tank", "gunsight", "smoke_marker"], T);
    expect(s.def.fuelMinutes).toBeCloseTo(spit.fuelMinutes * 1.6);
    expect(s.gunsight).toBe(true);
    expect(s.smokeMarkers).toBe(2);
    expect(s.visuals.dropTank).toBe(true);
  });
});
