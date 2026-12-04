import { describe, expect, it } from "vitest";
import { checkDropZone, compassDirection } from "../src/systems/dropZone";

const map = { size: 2000, noDrop: [{ x: 0, z: -400, r: 200, label: "Enemy armour" }] };

describe("drop zones", () => {
  it("accepts open ground", () => {
    expect(checkDropZone(map, 100, 200, 100)).toEqual({ ok: true });
  });

  it("refuses enemy objectives and the map edge", () => {
    const r = checkDropZone(map, 50, -350, 100);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Enemy armour");
    expect(checkDropZone(map, 950, 0, 100).ok).toBe(false);
    expect(checkDropZone(map, 0, -950, 100).ok).toBe(false);
  });
});

describe("compass", () => {
  it("names the eight directions with -Z as north", () => {
    expect(compassDirection(0, 0, 0, -100)).toBe("north");
    expect(compassDirection(0, 0, 100, 0)).toBe("east");
    expect(compassDirection(0, 0, 0, 100)).toBe("south");
    expect(compassDirection(0, 0, -100, 0)).toBe("west");
    expect(compassDirection(0, 0, 100, -100)).toBe("north-east");
    expect(compassDirection(0, 0, -100, 100)).toBe("south-west");
  });
});
