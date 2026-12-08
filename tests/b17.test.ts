import { describe, expect, it } from "vitest";
import { getPlane, planesOf } from "../src/data/planes";

describe("B-17 Flying Fortress", () => {
  const b17 = getPlane("us_b17g");

  it("is a playable American heavy bomber", () => {
    expect(b17.role).toBe("bomber");
    expect(planesOf("usa", true).some((p) => p.id === "us_b17g")).toBe(true);
    expect(b17.fourEngine).toBe(true);
  });

  it("has a five-man crew: the pilot and four gunners, one in the ball turret", () => {
    expect(b17.crew).toBe(5);
    const turrets = b17.turrets ?? [];
    expect(turrets).toHaveLength(4);
    const ball = turrets.find((t) => t.id === "ball");
    expect(ball).toBeDefined();
    // The ball turret covers everything below the plane.
    expect(ball!.pitch[0]).toBeLessThanOrEqual(-89);
    expect(ball!.yaw[1] - ball!.yaw[0]).toBe(360);
  });

  it("carries 50 bombs in its bay", () => {
    expect(b17.bombBay?.count).toBe(50);
  });

  it("is bigger than every other aircraft", () => {
    for (const p of planesOf("usa").concat(planesOf("germany"), planesOf("uk"), planesOf("ussr"), planesOf("france"))) {
      if (p.id !== b17.id) expect(b17.wingspanM).toBeGreaterThan(p.wingspanM);
    }
  });
});
