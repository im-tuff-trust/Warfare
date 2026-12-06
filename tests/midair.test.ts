import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { collisionLoser, sweptContacts, type Flier } from "../src/systems/midair";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const flier = (before: THREE.Vector3, pos: THREE.Vector3, reach = 3.7, rammer = false): Flier => ({ before, pos, reach, rammer });

describe("mid-air collisions", () => {
  it("catches head-on fighters that pass through each other within one tick", () => {
    // 150 m/s each at 60 Hz: they swap sides between ticks without ever being close at a tick.
    const a = flier(V(0, 500, -2), V(0, 500, 2.5));
    const b = flier(V(0.5, 500, 2), V(0.5, 500, -2.5));
    expect(sweptContacts([a, b])).toEqual([[0, 1]]);
  });

  it("ignores aircraft that pass well clear", () => {
    const a = flier(V(0, 500, -2), V(0, 500, 2.5));
    const b = flier(V(0, 520, 2), V(0, 520, -2.5));
    const c = flier(V(400, 500, 0), V(402, 500, 0));
    expect(sweptContacts([a, b, c])).toEqual([]);
  });

  it("exactly one goes down: the slower, or a coin flip at equal speed", () => {
    expect(collisionLoser(80, 140, false, false, 0.85, 1.7)).toBe(0);
    expect(collisionLoser(140, 80, false, false, 0.85, 1.7)).toBe(1);
    // A ramming plane always wins against anything that isn't one, however slow it is.
    expect(collisionLoser(125, 140, true, false, 0.85, 1.7)).toBe(1);
    expect(collisionLoser(40, 160, true, false, 0.85, 1.7)).toBe(1);
    expect(collisionLoser(160, 40, false, true, 0.85, 1.7)).toBe(0);
    // Two rammers: the slower loses (each counted with the same edge).
    expect(collisionLoser(80, 140, true, true, 0.85, 1.7)).toBe(0);
    expect(collisionLoser(100, 100.5, false, false, 0.85, 1.7, () => 0.2)).toBe(0);
    expect(collisionLoser(100, 100.5, false, false, 0.85, 1.7, () => 0.8)).toBe(1);
  });
});
