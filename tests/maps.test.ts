import { describe, expect, it } from "vitest";
import { MAPS } from "../src/data/maps";
import { CLIMATES } from "../src/data/climates";
import { terrainHeight, type MountainData } from "../src/maps/mountain";
import { seaDistance, type SeaData } from "../src/maps/water";

interface Place {
  x: number;
  z: number;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const FILES = import.meta.glob<any>("../public/maps/*/map.json", { eager: true, import: "default" });
const load = (id: string) => FILES[`../public/maps/${id}/map.json`];

describe.each(MAPS.map((m) => m.id))("map %s", (id) => {
  const map = load(id);
  const hills: MountainData[] = map.mountains ?? [];
  const sea: SeaData | undefined = map.sea;

  it("has a known climate and four objectives", () => {
    expect(map.id).toBe(id);
    if (map.climate) expect(Object.keys(CLIMATES)).toContain(map.climate);
    expect(map.objectives.length).toBe(4);
  });

  it("keeps camps, objectives and the town on flat dry ground", () => {
    const places: Place[] = [...map.camps, ...map.objectives, ...(map.town ? [map.town] : [])];
    for (const p of places) {
      expect(terrainHeight(hills, p.x, p.z), `${JSON.stringify(p)} on a hill`).toBeLessThan(0.5);
      if (sea) expect(seaDistance(sea, p.x, p.z), `${JSON.stringify(p)} at sea`).toBeLessThan(-60);
    }
  });

  it("puts each side's dock on the coast", () => {
    if (!sea) return;
    for (const d of sea.docks ?? []) expect(Math.abs(seaDistance(sea, d.x, d.z))).toBeLessThan(5);
  });

  it("keeps the airfields clear of hills and trees", () => {
    for (const a of map.airbases ?? []) {
      const r = a.runway;
      for (let t = -0.5; t <= 0.5; t += 0.05) expect(terrainHeight(hills, r.x, r.z + t * r.length)).toBe(0);
      expect(map.trees.some((tr: Place) => Math.abs(tr.x - r.x) < r.width && Math.abs(tr.z - r.z) < r.length / 2)).toBe(false);
    }
  });
});
