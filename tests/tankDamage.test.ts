import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { getTank, tankDims } from "../src/data/tanks";
import {
  allCrewOut,
  applyDamage,
  componentOf,
  createDamageState,
  exitDistance,
  crewOf,
  levelOf,
  needsRepair,
  nextCommander,
  partSpheres,
  repairComponents,
  segmentDistance,
  tankModifiers,
  traceShell,
  type TraceParams,
} from "../src/systems/tankDamage";

const K = BALANCE.tankDamage;
const pz4 = getTank("de_pz4h");
const dims = tankDims(pz4);
const hullY = 0.42 * (dims.hull[1] / 1.25) + dims.hull[1] / 2;
const mods = (s = createDamageState(pz4, K), def = pz4, replaced = false) => tankModifiers(s, def, K, replaced);

const shot = (over: Partial<TraceParams> = {}): TraceParams => ({
  damage: 60,
  length: 3,
  spallRadius: 0.45,
  spallFraction: 0.45,
  crewDirectMult: 2.2,
  componentDirectMult: 1.6,
  ...over,
});

describe("damage state", () => {
  it("has one entry per crew seat and per component", () => {
    const s = createDamageState(pz4, K);
    expect(s.crew.map((c) => c.role)).toEqual(pz4.crew.map((c) => c.role));
    expect(s.components.map((c) => c.id)).toContain("turretRing");
    expect(s.onFire).toBe(false);
  });

  it("casemate vehicles have no turret ring", () => {
    const s = createDamageState(getTank("de_stug3g"), K);
    expect(componentOf(s, "turretRing")).toBeUndefined();
  });

  it("maps health to green / yellow / red / black", () => {
    expect(levelOf(100, 100)).toBe("ok");
    expect(levelOf(50, 100)).toBe("damaged");
    expect(levelOf(20, 100)).toBe("critical");
    expect(levelOf(0, 100)).toBe("out");
  });
});

describe("geometry", () => {
  it("measures distance from a point to a segment", () => {
    const r = segmentDistance({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 10, { x: 1, y: 0, z: -4 });
    expect(r.dist).toBeCloseTo(1);
    expect(r.t).toBeCloseTo(4);
    // Beyond the end clamps to the end point.
    expect(segmentDistance({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 2, { x: 0, y: 0, z: -5 }).dist).toBeCloseTo(3);
  });

  it("turret crew rotate with the turret, hull crew don't", () => {
    const a = partSpheres(pz4, dims, hullY, 0);
    const b = partSpheres(pz4, dims, hullY, Math.PI);
    const seat = (parts: typeof a, role: string) => parts.find((p) => p.key.kind === "crew" && pz4.crew[p.key.index].role === role)!.centre;
    const g0 = seat(a, "gunner");
    const g1 = seat(b, "gunner");
    expect(g1.x).toBeCloseTo(-g0.x);
    expect(g1.z - dims.turretZ).toBeCloseTo(-(g0.z - dims.turretZ));
    expect(seat(b, "driver")).toEqual(seat(a, "driver"));
  });
});

describe("shell trace", () => {
  const parts = partSpheres(pz4, dims, hullY, 0);
  const driver = parts.find((p) => p.key.kind === "crew" && pz4.crew[p.key.index].role === "driver")!;

  it("a shell through the driver's seat hits the driver directly", () => {
    const entry = { x: driver.centre.x, y: driver.centre.y, z: -dims.hull[2] / 2 };
    const hits = traceShell(parts, entry, { x: 0, y: 0, z: 1 }, shot());
    const d = hits.find((h) => h.key.kind === "crew" && pz4.crew[h.key.index].role === "driver");
    expect(d?.direct).toBe(true);
    expect(d?.damage).toBeCloseTo(60 * 2.2);
  });

  it("a short trace stops before reaching the engine", () => {
    const entry = { x: 0, y: hullY, z: -dims.hull[2] / 2 };
    const short = traceShell(parts, entry, { x: 0, y: 0, z: 1 }, shot({ length: 1 }));
    expect(short.some((h) => h.key.kind === "component" && h.key.id === "engine")).toBe(false);
    const long = traceShell(parts, entry, { x: 0, y: 0, z: 1 }, shot({ length: 8 }));
    expect(long.some((h) => h.key.kind === "component" && h.key.id === "engine")).toBe(true);
  });

  it("skips crew the shell cannot reach", () => {
    const entry = { x: driver.centre.x, y: driver.centre.y, z: -dims.hull[2] / 2 };
    const i = pz4.crew.findIndex((c) => c.role === "driver");
    const hits = traceShell(parts, entry, { x: 0, y: 0, z: 1 }, shot({ skipCrew: [i] }));
    expect(hits.some((h) => h.key.kind === "crew" && h.key.index === i)).toBe(false);
  });

  it("HE bursts inside and damages everything nearby", () => {
    const entry = { x: -dims.hull[0] / 2, y: hullY, z: 0 };
    const hits = traceShell(parts, entry, { x: 1, y: 0, z: 0 }, shot({ burst: { radius: 1.8 } }));
    expect(hits.length).toBeGreaterThan(1);
  });

  it("each part is hit at most once (tracks are several spheres)", () => {
    const entry = { x: -dims.hull[0] / 2 - 0.1, y: hullY - dims.hull[1] * 0.25, z: -dims.hull[2] / 2 };
    const hits = traceShell(parts, entry, { x: 0, y: 0, z: 1 }, shot({ length: 10 }));
    expect(hits.filter((h) => h.key.kind === "component" && h.key.id === "trackL")).toHaveLength(1);
  });
});

describe("applying damage", () => {
  it("knocks out crew and components and names them", () => {
    const s = createDamageState(pz4, K);
    const loader = pz4.crew.findIndex((c) => c.role === "loader");
    const out = applyDamage(s, [
      { key: { kind: "crew", index: loader }, damage: 150, direct: true },
      { key: { kind: "component", id: "breech" }, damage: 40, direct: false },
    ]);
    expect(out.knockedOut).toEqual(["Loader"]);
    expect(componentOf(s, "breech")!.health).toBe(60);
  });

  it("routes commander damage to the occupying soldier", () => {
    const s = createDamageState(pz4, K);
    const cmd = pz4.crew.findIndex((c) => c.role === "commander");
    let taken = 0;
    const out = applyDamage(s, [{ key: { kind: "crew", index: cmd }, damage: 30, direct: true }], (d) => {
      taken += d;
      return true;
    });
    expect(taken).toBe(30);
    expect(out.knockedOut).toEqual(["Commander"]);
    expect(crewOf(s, "commander")!.health).toBe(0);
  });

  it("the tank is out when every crewman is", () => {
    const s = createDamageState(pz4, K);
    for (const c of s.crew) c.health = 0;
    expect(allCrewOut(s)).toBe(true);
  });
});

describe("effects (README §4.4)", () => {
  const kill = (role: string, s = createDamageState(pz4, K)) => {
    s.crew.find((c) => c.role === role)!.health = 0;
    return s;
  };
  const wreck = (id: string, s = createDamageState(pz4, K)) => {
    s.components.find((c) => c.id === id)!.health = 0;
    return s;
  };

  it("an intact tank has no penalties", () => {
    const m = mods();
    expect(m).toMatchObject({ speedMult: 1, immobile: false, traverseMult: 1, reloadMult: 1, canFireMain: true, minimap: true, hullMg: true });
  });

  it("gunner out: traverse 40%, sway, less zoom", () => {
    const m = mods(kill("gunner"));
    expect(m.traverseMult).toBeCloseTo(0.4);
    expect(m.swayDeg).toBeGreaterThan(0);
    expect(m.zoomMult).toBeLessThan(1);
  });

  it("loader out: reload ×2.5", () => {
    expect(mods(kill("loader")).reloadMult).toBe(2.5);
  });

  it("driver out: 30% speed; driver and radio operator out: immobile", () => {
    const m = mods(kill("driver"));
    expect(m.speedMult).toBeCloseTo(0.3);
    expect(m.immobile).toBe(false);
    expect(mods(kill("radio", kill("driver"))).immobile).toBe(true);
  });

  it("radio operator out: minimap and hull MG lost", () => {
    const m = mods(kill("radio"));
    expect(m.minimap).toBe(false);
    expect(m.hullMg).toBe(false);
  });

  it("a tank without a radio operator keeps its minimap but can't replace the driver", () => {
    const r35 = getTank("fr_r35");
    expect(mods(createDamageState(r35, K), r35).minimap).toBe(true);
    const s = createDamageState(r35, K);
    s.crew.find((c) => c.role === "driver")!.health = 0;
    expect(mods(s, r35).immobile).toBe(true);
  });

  it("tracks, engine, turret ring and breech", () => {
    expect(mods(wreck("trackL")).immobile).toBe(true);
    expect(mods(wreck("engine")).immobile).toBe(true);
    expect(mods(wreck("turretRing")).turretJammed).toBe(true);
    expect(mods(wreck("breech")).canFireMain).toBe(false);
    const s = createDamageState(pz4, K);
    componentOf(s, "engine")!.health = 50;
    expect(mods(s).speedMult).toBeCloseTo(K.engineDamagedSpeedMult);
  });

  it("a replaced commander means buttoned-up only", () => {
    expect(mods(undefined, pz4, true).buttonedOnly).toBe(true);
  });

  it("repair kits bring wrecked parts back to working order", () => {
    const s = wreck("trackR", wreck("breech"));
    expect(needsRepair(s, K)).toBe(true);
    expect(repairComponents(s, K).sort()).toEqual(["breech", "trackR"]);
    expect(needsRepair(s, K)).toBe(false);
    expect(mods(s).immobile).toBe(false);
  });

  it("the least critical crewman takes command first", () => {
    const s = createDamageState(pz4, K);
    expect(s.crew[nextCommander(s)].role).toBe("radio");
    s.crew.find((c) => c.role === "radio")!.health = 0;
    expect(s.crew[nextCommander(s)].role).toBe("loader");
    for (const c of s.crew) if (c.role !== "commander") c.absent = true;
    expect(nextCommander(s)).toBe(-1);
  });
});

describe("exitDistance", () => {
  it("finds where a ray leaves the hull box", () => {
    const min = { x: -1.5, y: 0, z: -3 };
    const max = { x: 1.5, y: 2, z: 3 };
    expect(exitDistance(min, max, { x: -1.5, y: 1, z: 0 }, { x: 1, y: 0, z: 0 })).toBeCloseTo(3);
    const d = Math.SQRT1_2;
    expect(exitDistance(min, max, { x: 0, y: 1, z: -3 }, { x: d, y: 0, z: d })).toBeCloseTo(1.5 / d);
  });
});
