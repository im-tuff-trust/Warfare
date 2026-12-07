import { describe, expect, it } from "vitest";
import { dopplerFactor } from "../src/audio/audio";

describe("engine Doppler", () => {
  it("is neutral for a source at constant range", () => {
    expect(dopplerFactor(0)).toBe(1);
  });
  it("raises the pitch closing and lowers it opening", () => {
    // A fighter at 100 m/s: 343 / 243 ≈ 1.41 closing, 343 / 443 ≈ 0.77 opening.
    expect(dopplerFactor(-100)).toBeCloseTo(343 / 243, 3);
    expect(dopplerFactor(100)).toBeCloseTo(343 / 443, 3);
  });
  it("clamps fast fly-bys and scales with strength", () => {
    expect(dopplerFactor(-300, 1, 1.45)).toBe(1.45);
    expect(dopplerFactor(1000, 1, 1.45)).toBeCloseTo(1 / 1.45, 6);
    expect(dopplerFactor(-100, 0)).toBe(1);
  });
});
