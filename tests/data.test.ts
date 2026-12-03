import { describe, expect, it } from "vitest";
import { NATIONS, NATION_IDS } from "../src/data/nations";
import { ROLES, ROLE_IDS, resolveLoadout } from "../src/data/roles";
import { WEAPONS, hasWeapon, getWeapon } from "../src/data/weapons";

describe("data validation", () => {
  it("weapon ids are unique", () => {
    const ids = WEAPONS.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every nation fills all required weapon slots with weapons of that nation", () => {
    for (const id of NATION_IDS) {
      const n = NATIONS[id];
      expect(n.id).toBe(id);
      for (const [slot, wid] of Object.entries(n.weapons)) {
        if (wid === undefined) continue;
        expect(hasWeapon(wid), `${id}.${slot} → ${wid}`).toBe(true);
        expect(getWeapon(wid).nation).toBe(id);
      }
      expect(getWeapon(n.weapons.pistol).class).toBe("pistol");
      expect(getWeapon(n.weapons.lmg).fireMode).toBe("auto");
      expect(getWeapon(n.weapons.smg).fireMode).toBe("auto");
      expect(getWeapon(n.weapons.semiRifle).fireMode).toBe("semi");
      expect(getWeapon(n.weapons.antiTank).class).toBe("anti_tank");
    }
  });

  it("every nation/role/fire-mode combination resolves to real weapons", () => {
    for (const nation of NATION_IDS)
      for (const role of ROLE_IDS)
        for (const mode of ["semi", "auto"] as const) {
          const l = resolveLoadout(nation, role, mode);
          expect(hasWeapon(l.primary)).toBe(true);
          expect(getWeapon(l.primary).fireMode).toBe(mode);
          if (l.secondary) expect(hasWeapon(l.secondary)).toBe(true);
          expect(hasWeapon(l.pistol)).toBe(true);
        }
  });

  it("heavy semi carries an anti-tank secondary", () => {
    for (const nation of NATION_IDS) {
      const l = resolveLoadout(nation, "heavy", "semi");
      expect(getWeapon(l.secondary!).class).toBe("anti_tank");
    }
  });

  it("weapon stats are sane", () => {
    for (const w of WEAPONS) {
      expect(w.damage, w.id).toBeGreaterThan(0);
      expect(w.rpm, w.id).toBeGreaterThan(0);
      expect(w.magazine, w.id).toBeGreaterThan(0);
      expect(w.reloadSec, w.id).toBeGreaterThan(0);
      expect(w.spreadAimDeg, w.id).toBeLessThanOrEqual(w.spreadHipDeg);
      if (w.projectile === "rocket") expect(w.splashRadiusM, w.id).toBeGreaterThan(0);
    }
  });

  it("roles are well formed", () => {
    for (const id of ROLE_IDS) {
      expect(ROLES[id].id).toBe(id);
      expect(ROLES[id].health).toBeGreaterThan(0);
    }
    expect(ROLES.recon.spotRangeMult).toBe(1.5);
  });

  it("nation markings are military only", () => {
    const allowed = ["balkenkreuz", "red_star", "roundel", "tricolour_roundel", "white_star"];
    for (const id of NATION_IDS) expect(allowed).toContain(NATIONS[id].marking);
  });
});
