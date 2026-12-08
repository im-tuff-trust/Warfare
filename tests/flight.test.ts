import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { NATION_IDS } from "../src/data/nations";
import { PLANES, bombStats, defaultPlane, planesOf } from "../src/data/planes";
import { NO_MODS, attitude, createFlightState, forwardOf, liftFraction, mouseAimControls, stepFlight, type FlightParams } from "../src/systems/flight";

const P: FlightParams = { topSpeed: 180, stallSpeed: 45, pitchRate: 1, rollRate: 2.4, yawRate: 0.4, climbRate: 18, fuelSec: 900, gearHeight: 1.6, gravity: 9.81 };
const idle = { pitch: 0, roll: 0, yaw: 0, throttle: 0 };
const run = (s: ReturnType<typeof createFlightState>, sec: number, c = idle, mods = NO_MODS) => {
  const events = [];
  for (let t = 0; t < sec; t += 1 / 60) events.push(stepFlight(s, c, P, mods, 1 / 60));
  return events;
};

describe("plane data", () => {
  it("every nation has playable planes and a transport", () => {
    for (const n of NATION_IDS) {
      expect(planesOf(n, true).length).toBeGreaterThanOrEqual(2);
      expect(planesOf(n).some((p) => p.role === "transport")).toBe(true);
      expect(defaultPlane(n).playable).toBe(true);
    }
    const ids = PLANES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PLANES) {
      expect(p.stallKmh).toBeLessThan(p.topSpeedKmh);
      // Bombers have no forward guns; their gunners man turrets instead.
      if (p.playable) expect(p.guns.length + (p.turrets?.length ?? 0)).toBeGreaterThan(0);
    }
  });

  it("bigger bombs blast wider", () => {
    expect(bombStats(500).splashRadiusM).toBeGreaterThan(bombStats(50).splashRadiusM);
  });
});

describe("flight model", () => {
  it("lift fraction is 1 at stall speed and above", () => {
    expect(liftFraction(45, 45)).toBe(1);
    expect(liftFraction(90, 45)).toBe(1);
    expect(liftFraction(0, 45)).toBe(0);
  });

  it("accelerates down the runway and takes off when pulled up", () => {
    const s = createFlightState({ x: 0, y: 0, z: 0 }, 0, P);
    run(s, 4, { ...idle, throttle: 1 });
    expect(s.onGround).toBe(true);
    const ev = run(s, 25, { ...idle, pitch: 0.6 });
    expect(ev.some((e) => e.liftoff)).toBe(true);
    expect(s.pos.y).toBeGreaterThan(P.gearHeight + 5);
  });

  it("cruises level near top speed at full throttle", () => {
    const s = createFlightState({ x: 0, y: 1000, z: 0 }, 0, P, true, 150);
    s.throttle = 1;
    run(s, 30);
    expect(s.speed).toBeGreaterThan(P.topSpeed * 0.85);
    expect(s.speed).toBeLessThan(P.topSpeed * 1.1);
  });

  it("stalls and sinks when too slow", () => {
    const s = createFlightState({ x: 0, y: 1000, z: 0 }, 0, P, true, 20);
    s.throttle = 0;
    run(s, 4);
    expect(s.pos.y).toBeLessThan(990);
    expect(attitude(s.quat).pitch).toBeLessThan(0);
  });

  it("burns fuel and glides when it runs out", () => {
    const s = createFlightState({ x: 0, y: 1500, z: 0 }, 0, { ...P, fuelSec: 2 }, true, 150);
    s.throttle = 1;
    run(s, 3);
    expect(s.fuel).toBe(0);
    expect(s.engineOn).toBe(false);
  });

  it("gentle touchdown with the gear down is a landing; gear up is a belly landing; steep is a crash", () => {
    const land = (gear: boolean, pitch: number, speed: number) => {
      const s = createFlightState({ x: 0, y: 4, z: 0 }, 0, P, true, speed);
      s.gearDown = gear;
      s.quat.setFromEuler(new THREE.Euler(pitch, 0, 0, "YXZ"));
      s.throttle = 0.3;
      return run(s, 3).find((e) => e.touchdown)?.touchdown?.kind;
    };
    expect(land(true, -0.03, 55)).toBe("landed");
    expect(land(false, -0.03, 55)).toBe("belly");
    expect(land(true, -0.6, 150)).toBe("crash");
  });

  it("mouse aim turns toward the target", () => {
    const s = createFlightState({ x: 0, y: 1000, z: 0 }, 0, P, true, 140);
    s.throttle = 0.9;
    const target = new THREE.Vector3(1, 0, 0); // due right (east); the plane starts heading -Z
    for (let t = 0; t < 12; t += 1 / 60) stepFlight(s, { ...mouseAimControls(s.quat, target), throttle: 0 }, P, NO_MODS, 1 / 60);
    expect(forwardOf(s.quat).dot(target)).toBeGreaterThan(0.9);
  });
});
