import { describe, expect, it } from "vitest";
import { aiFireModes, resolveLoadout } from "../src/data/roles";

describe("aiFireModes", () => {
  it("gives each role its signature weapon", () => {
    const m = aiFireModes();
    const heavies = [m("heavy"), m("heavy"), m("heavy"), m("heavy")];
    expect(heavies).toEqual(["auto", "auto", "semi", "auto"]);
    expect([m("light"), m("light")]).toEqual(["auto", "auto"]);
    expect([m("recon"), m("sniper")]).toEqual(["semi", "semi"]);
    expect([m("regular"), m("regular")]).toEqual(["auto", "semi"]);
  });

  it("German machine gunners mostly carry the MG 42, light troops the MP 40", () => {
    const m = aiFireModes();
    const heavy = Array.from({ length: 6 }, () => resolveLoadout("germany", "heavy", m("heavy")).primary);
    expect(heavy.filter((w) => w === "de_mg42")).toHaveLength(4);
    expect(resolveLoadout("germany", "light", m("light")).primary).toBe("de_mp40");
  });
});
