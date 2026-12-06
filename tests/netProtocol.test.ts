import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { pack, unpack } from "../src/net/hostBridge";
import { newRoomCode, vec } from "../src/net/protocol";

describe("multiplayer protocol", () => {
  it("room codes are five readable characters", () => {
    for (let i = 0; i < 50; i++) expect(newRoomCode()).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
  });

  it("vectors survive the trip through JSON", () => {
    const v = new THREE.Vector3(1.234, -5.678, 9.1011);
    const back = unpack(JSON.parse(JSON.stringify(pack(v)))) as THREE.Vector3;
    expect(back).toBeInstanceOf(THREE.Vector3);
    expect(back.x).toBeCloseTo(1.23, 2);
    expect(back.z).toBeCloseTo(9.1, 2);
    expect(unpack(pack(3))).toBe(3);
    expect(vec(v)).toEqual([1.23, -5.68, 9.1]);
  });
});
