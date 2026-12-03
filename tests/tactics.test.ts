import { describe, expect, it } from "vitest";
import {
  COVER_SPACING,
  angleDiff,
  coverSpotFor,
  findCover,
  wedgeSlotPosition,
  wheelSector,
  worldToLocalMove,
  yawTo,
  type CoverBox,
} from "../src/ai/tactics";

const box = (x: number, z: number, halfX = 1, halfZ = 0.4, height = 1): CoverBox => ({ x, z, halfX, halfZ, height });

describe("cover", () => {
  it("puts the spot on the far side of the box from the threat", () => {
    // Threat to the north (-Z): spot must be south (+Z) of the box.
    const s = coverSpotFor(box(0, 0), { x: 0, z: -1 });
    expect(s.x).toBeCloseTo(0);
    expect(s.z).toBeGreaterThan(0.4);
  });

  it("picks the nearest suitable cover within range", () => {
    const boxes = [box(0, -5), box(0, -12), box(30, 0)];
    const s = findCover({ x: 0, z: 0 }, { x: 0, z: -1 }, boxes, 15);
    expect(s).not.toBeNull();
    // Behind the first box: its edge (-4.6) plus the 0.6 m standoff.
    expect(s!.z).toBeCloseTo(-4.0);
  });

  it("ignores cover that is too low or too far", () => {
    expect(findCover({ x: 0, z: 0 }, { x: 0, z: -1 }, [box(0, -5, 1, 0.4, 0.3)], 15)).toBeNull();
    expect(findCover({ x: 0, z: 0 }, { x: 0, z: -1 }, [box(0, -40)], 15)).toBeNull();
  });

  it("skips spots already taken by squadmates", () => {
    const boxes = [box(0, -5), box(6, -5)];
    const first = findCover({ x: 0, z: 0 }, { x: 0, z: -1 }, boxes, 15)!;
    const second = findCover({ x: 0, z: 0 }, { x: 0, z: -1 }, boxes, 15, [first])!;
    expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeGreaterThanOrEqual(COVER_SPACING);
  });
});

describe("formation", () => {
  it("wedge slots sit behind the leader", () => {
    // Leader facing -Z (yaw 0): "behind" is +Z.
    for (let i = 0; i < 5; i++) expect(wedgeSlotPosition({ x: 0, z: 0 }, 0, i).z).toBeGreaterThan(0);
    // Facing +X (yaw = -PI/2): behind is -X.
    expect(wedgeSlotPosition({ x: 0, z: 0 }, -Math.PI / 2, 4).x).toBeLessThan(0);
  });
});

describe("angles & steering", () => {
  it("yawTo matches the camera convention (0 = -Z)", () => {
    expect(yawTo({ x: 0, z: 0 }, { x: 0, z: -10 })).toBeCloseTo(0);
    expect(yawTo({ x: 0, z: 0 }, { x: 10, z: 0 })).toBeCloseTo(-Math.PI / 2);
  });
  it("angleDiff wraps", () => {
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(-0.2);
  });
  it("world move converts to local axes", () => {
    const m = worldToLocalMove({ x: 0, z: -1 }, 0);
    expect(m.moveZ).toBeCloseTo(1);
    expect(m.moveX).toBeCloseTo(0);
    const r = worldToLocalMove({ x: 1, z: 0 }, 0);
    expect(r.moveX).toBeCloseTo(1);
  });
});

describe("radial wheel", () => {
  it("returns -1 inside the dead zone", () => {
    expect(wheelSector(3, 3, 5)).toBe(-1);
  });
  it("sector 0 is up and indices go clockwise", () => {
    expect(wheelSector(0, -100, 4)).toBe(0);
    expect(wheelSector(100, 0, 4)).toBe(1);
    expect(wheelSector(0, 100, 4)).toBe(2);
    expect(wheelSector(-100, 0, 4)).toBe(3);
  });
});
