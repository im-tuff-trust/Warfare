import { describe, expect, it } from "vitest";
import { getWeapon } from "../src/data/weapons";
import { createWeaponState, startReload, updateWeapon } from "../src/systems/weaponState";

const DT = 1 / 60;

function run(s: ReturnType<typeof createWeaponState>, seconds: number, trigger: (t: number) => boolean) {
  let shots = 0;
  for (let t = 0; t < seconds; t += DT) shots += updateWeapon(s, DT, trigger(t));
  return shots;
}

describe("weapon state", () => {
  it("semi-auto fires once per trigger pull", () => {
    const s = createWeaponState(getWeapon("us_m1_garand"));
    expect(run(s, 1, () => true)).toBe(1);
  });
  it("semi-auto remembers a pull made during cooldown", () => {
    const s = createWeaponState(getWeapon("us_m1_garand")); // 300 rpm = 0.2 s
    expect(updateWeapon(s, DT, true)).toBe(1);
    updateWeapon(s, DT, false);
    updateWeapon(s, DT, true); // pulled early, during cooldown
    let shots = 0;
    for (let i = 0; i < 20; i++) shots += updateWeapon(s, DT, false);
    expect(shots).toBe(1);
  });
  it("automatic fires at its cyclic rate", () => {
    const s = createWeaponState(getWeapon("de_mp40")); // 550 rpm, 32 rounds
    const shots = run(s, 2, () => true);
    expect(shots).toBeGreaterThanOrEqual(17);
    expect(shots).toBeLessThanOrEqual(19);
  });
  it("high cyclic rates still fire multiple rounds in a long step", () => {
    const s = createWeaponState(getWeapon("de_mg42")); // 1200 rpm
    expect(updateWeapon(s, 0.1, true)).toBeGreaterThan(1);
  });
  it("stops at an empty magazine and reloads from reserve", () => {
    const def = getWeapon("us_m1_garand");
    const s = createWeaponState(def);
    let shots = 0;
    for (let i = 0; i < 40; i++) {
      shots += updateWeapon(s, 0.25, true);
      updateWeapon(s, 0.01, false);
    }
    expect(shots).toBeGreaterThanOrEqual(def.magazine);
    // Drain everything except the reload path.
    const t = createWeaponState(def);
    t.mag = 0;
    expect(startReload(t)).toBe(true);
    updateWeapon(t, def.reloadSec + 0.01, false);
    expect(t.mag).toBe(def.magazine);
    expect(t.reserve).toBe(def.magazine * def.reserveMags - def.magazine);
  });
  it("cannot fire while reloading", () => {
    const s = createWeaponState(getWeapon("us_thompson"));
    s.mag = 5;
    startReload(s);
    expect(updateWeapon(s, DT, true)).toBe(0);
  });
});
