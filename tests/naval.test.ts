import { describe, expect, it } from "vitest";
import { BOATS, boatOf } from "../src/data/boats";
import { NATION_IDS } from "../src/data/nations";
import { seaDepth, seaDistance, WaterMap, type SeaData } from "../src/maps/water";
import { headingDir, hullDistance, hullOverlap, leadYaw, wrapAngle } from "../src/systems/naval";

const sea: SeaData = { coast: [[-1300, -3000], [-1300, 3000]], shelfDepthM: 11, shelfM: 260, maxDepthM: 42 };

describe("sea", () => {
  it("is dry inland, shallow off the beach, deep offshore", () => {
    expect(seaDistance(sea, -1200, 0)).toBeLessThan(0);
    expect(seaDepth(sea, -1200, 0)).toBe(0);
    expect(seaDepth(sea, -1320, 0)).toBeCloseTo(11 * (20 / 260), 5);
    expect(seaDepth(sea, -1560, 0)).toBeCloseTo(11, 5);
    expect(seaDepth(sea, -2900, 0)).toBe(42);
  });

  it("counts as water for soldiers and boats", () => {
    const w = new WaterMap([], [], [], sea);
    expect(w.depth(-1000, 500)).toBe(0);
    expect(w.depth(-1700, 500)).toBeGreaterThan(15);
    expect(w.clearance(-1000, 0)).toBeCloseTo(300, 5);
  });
});

describe("naval maths", () => {
  it("measures distance to a hull along its length", () => {
    // A 60 m hull heading north (-Z) at the origin, 6 m beam.
    expect(hullDistance({ x: 0, z: 0 }, 0, 60, 6, { x: 0, z: -25 })).toBe(0);
    expect(hullDistance({ x: 0, z: 0 }, 0, 60, 6, { x: 10, z: 20 })).toBeCloseTo(7, 5);
    expect(hullDistance({ x: 0, z: 0 }, 0, 60, 6, { x: 0, z: -40 })).toBeCloseTo(7, 5);
  });

  it("leads a moving target", () => {
    // Target 500 m north, crossing east at 10 m/s; torpedo 22 m/s must aim east of north.
    const y = leadYaw({ x: 0, z: 0 }, { x: 0, z: -500 }, { x: 10, z: 0 }, 22)!;
    const d = headingDir(y);
    expect(d.x).toBeGreaterThan(0.2);
    expect(d.z).toBeLessThan(0);
    // Can't catch a target running away faster than the torpedo.
    expect(leadYaw({ x: 0, z: 0 }, { x: 0, z: -500 }, { x: 0, z: -30 }, 22)).toBeNull();
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 5);
  });

  it("detects overlapping hulls", () => {
    const a = { c: { x: 0, z: 0 }, yaw: 0, L: 30, B: 6 };
    expect(hullOverlap(a, { c: { x: 4, z: 0 }, yaw: 0, L: 30, B: 6 })).toBeGreaterThan(1);
    expect(hullOverlap(a, { c: { x: 20, z: 0 }, yaw: 0, L: 30, B: 6 })).toBe(0);
  });

  it("every nation has each kind of boat", () => {
    for (const n of NATION_IDS) for (const k of ["patrol", "landing", "submarine"] as const) expect(boatOf(n, k).nation).toBe(n);
    for (const b of BOATS) if (b.kind === "submarine") expect(b.submergedKmh && b.maxDepthM).toBeTruthy();
  });
});
