import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import type { Damageable, World } from "../src/core/World";
import { TIMES, TIMES_OF_DAY, WEATHER, WEATHER_IDS } from "../src/data/weather";
import type { Effects } from "../src/render/effects";
import type { Combat } from "../src/systems/combat";
import { FireSupport } from "../src/systems/support";

function rig() {
  const blasts: THREE.Vector3[] = [];
  const smokes: THREE.Vector3[] = [];
  const world = { terrainHeight: () => 0, addSmoke: (p: THREE.Vector3) => smokes.push(p.clone()) } as unknown as World;
  const combat = { blast: (_s: Damageable, at: THREE.Vector3) => blasts.push(at.clone()) } as unknown as Combat;
  const effects = { dust: () => {}, smokeCloud: () => {} } as unknown as Effects;
  let strikes = 0;
  const fs = new FireSupport(world, combat, effects, () => (strikes++, true));
  const me = { team: 0, id: 1 } as unknown as Damageable;
  return { fs, me, blasts, smokes, strikes: () => strikes };
}

describe("fire support by radio", () => {
  const here = new THREE.Vector3(0, 0, 0);
  const there = new THREE.Vector3(0, 0, -400);

  it("drops an artillery barrage round the target after the delay, and counts down the uses", () => {
    const { fs, me, blasts } = rig();
    const r = fs.call(me, here, there, [here], true, "artillery");
    expect(r.ok).toBe(true);
    expect(fs.left.artillery).toBe(BALANCE.support.artilleryUses - 1);
    fs.update(BALANCE.support.delaySec - 0.5);
    expect(blasts.length).toBe(0);
    for (let t = 0; t < 12; t += 0.1) fs.update(0.1);
    expect(blasts.length).toBe(BALANCE.support.artilleryRounds);
    for (const b of blasts) expect(Math.hypot(b.x - there.x, b.z - there.z)).toBeLessThanOrEqual(BALANCE.support.artilleryScatterM + 0.01);
  });

  it("lays smoke that blocks sight, and calls bombers for an air strike", () => {
    const { fs, me, smokes, strikes } = rig();
    expect(fs.call(me, here, there, [], true, "smoke").ok).toBe(true);
    for (let t = 0; t < 15; t += 0.1) fs.update(0.1);
    expect(smokes.length).toBe(BALANCE.support.smokeRounds);
    expect(fs.call(me, here, there, [], true, "airstrike").ok).toBe(true);
    expect(strikes()).toBe(1);
    expect(fs.call(me, here, there, [], true, "airstrike")).toEqual({ ok: false, reason: "none-left" });
  });

  it("refuses danger close, out of range, and with the general dead", () => {
    const { fs, me } = rig();
    expect(fs.call(me, here, there, [there.clone().add(new THREE.Vector3(10, 0, 0))], true, "artillery")).toEqual({ ok: false, reason: "danger-close" });
    expect(fs.call(me, here, new THREE.Vector3(0, 0, -5000), [], true, "artillery")).toEqual({ ok: false, reason: "too-far" });
    expect(fs.call(me, here, there, [], false, "artillery")).toEqual({ ok: false, reason: "no-hq" });
    expect(fs.left.artillery).toBe(BALANCE.support.artilleryUses);
  });

  it("cycles through the kinds", () => {
    const { fs } = rig();
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      seen.add(fs.selected);
      fs.cycle();
    }
    expect(seen.size).toBe(3);
  });
});

describe("weather and time of day", () => {
  it("every option is defined, and bad weather and darkness cut how far men see", () => {
    for (const w of WEATHER_IDS) expect(WEATHER[w].visibility).toBeGreaterThan(0);
    for (const t of TIMES) expect(TIMES_OF_DAY[t].visibility).toBeGreaterThan(0);
    expect(WEATHER.fog.visibility).toBeLessThan(WEATHER.clear.visibility);
    expect(TIMES_OF_DAY.night.visibility).toBeLessThan(TIMES_OF_DAY.day.visibility);
    expect(TIMES_OF_DAY.night.flares).toBe(true);
  });
});
