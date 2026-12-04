import { describe, expect, it } from "vitest";
import { WaterMap } from "../src/maps/water";
import { sanitizePaint } from "../src/data/paint";

describe("WaterMap", () => {
  const w = new WaterMap(
    [{ points: [[-200, 0], [0, 0], [200, 0]], width: 20, depth: 2 }],
    [{ x: 0, z: 300, r: 40 }],
    [
      { x: 0, z: 0, r: 8, kind: "bridge" },
      { x: 100, z: 0, r: 10, kind: "ford" },
    ],
  );
  it("is deepest mid-stream and dry beyond the banks", () => {
    expect(w.depth(-100, 0)).toBeCloseTo(2, 1);
    expect(w.depth(-100, 5)).toBeGreaterThan(0.5);
    expect(w.depth(-100, 5)).toBeLessThan(2);
    expect(w.depth(-100, 11)).toBe(0);
  });
  it("bridges are dry and fords shallow", () => {
    expect(w.depth(0, 0)).toBe(0);
    expect(w.depth(100, 0)).toBeLessThanOrEqual(0.5);
  });
  it("ponds count as water", () => {
    expect(w.depth(0, 300)).toBeGreaterThan(1.5);
    expect(w.depth(0, 345)).toBe(0);
  });
});

describe("sanitizePaint", () => {
  it("drops bad strokes and clamps sizes", () => {
    const p = sanitizePaint({ base: 0x123456, strokes: [{ tool: "spray", color: 0xff0000, size: 9, cell: 3, pts: [0.1, 0.2] }, { tool: "laser", color: 1, size: 1, cell: 1, pts: [0, 0] }] });
    expect(p?.strokes).toHaveLength(1);
    expect(p?.strokes[0].size).toBeLessThanOrEqual(0.9);
    expect(p?.base).toBe(0x123456);
  });
});
