// Generates the climate maps (README §8): public/maps/{ardennes,tobruk,narvik}/map.json.
// Run: node scripts/gen-maps.mjs
//
// All three share Normandy's frame: a 1.5 km combat zone between the two camps (friendly north at
// z = +700, enemy south at z = -700), each side's airbase 2 km behind its camp, four capture
// points, a town of enterable buildings on the main road (x = 0 … or by the harbour).
//   Ardennes Winter — snow, dense pine forest, log bunkers and foxholes, the Ourthe and its bridge.
//   Tobruk Coast    — desert scrub, a harbour town on the sea, a stone fort, an escarpment.
//   Narvik Fjord    — a fjord along the west edge, snow-capped mountains to the east, pine woods.
//   Eastern Front Steppe — open grassland and wheat for long-range tank fights: shelterbelts,
//                          a kolkhoz, a grain elevator, an anti-tank ditch, burial mounds.
//   France 1940 Countryside — a canal with a lock and bridges, poplar-lined roads, a château
//                          in its walled park, a watermill, orchards.
import { writeFileSync, mkdirSync } from "node:fs";

const r2 = (v) => Math.round(v * 100) / 100;
const face = (x, z, tx = 0, tz = 0) => Math.round(Math.atan2(-(tx - x), -(tz - z)) * 1000) / 1000;

/** Polyline points every `step` m with a half-width, for "is this near the road/river" tests. */
const sample = (lines, step) =>
  lines.flatMap((r) => {
    const out = [];
    for (let i = 0; i + 1 < r.points.length; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
      for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, r.width / 2]);
    }
    return out;
  });
const near = (pts) => (x, z, m) => pts.some(([px, pz, h]) => Math.abs(px - x) < h + m && Math.abs(pz - z) < h + m && Math.hypot(px - x, pz - z) < h + m);

const hash = (x, z) => {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
};
const noise = (x, z) => {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

/** A coast (sea at x < coastX(z)) wobbling around x0. */
function makeCoast(x0, amp, name, extra = {}) {
  const coast = [];
  for (let z = -3200; z <= 3200; z += 400) coast.push([Math.round(x0 + amp * Math.sin(z / 650) + amp * 0.45 * Math.sin(z / 230)), z]);
  const coastX = (z) => {
    for (let i = 0; i + 1 < coast.length; i++) {
      const [ax, az] = coast[i];
      const [bx, bz] = coast[i + 1];
      if (z >= az && z <= bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
    }
    return coast[0][0];
  };
  const sea = {
    name,
    coast,
    shelfDepthM: 11,
    shelfM: 260,
    maxDepthM: 42,
    docks: [
      { team: 0, x: Math.round(coastX(900)), z: 900, yaw: Math.PI / 2 },
      { team: 1, x: Math.round(coastX(-900)), z: -900, yaw: Math.PI / 2 },
    ],
    ...extra,
  };
  return { sea, coastX, atSea: (x, z, m = 0) => x < coastX(z) + 75 + m };
}

/**
 * Lays out one map from a spec: roads, places and their fortifications (spec.build), woods,
 * bushes, then the shared frame (camps, airbases, vehicles, planes).
 */
function generate(spec) {
  let seed = spec.seed;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const objects = [];
  const box = (x, z, w, h, d, color, extra = {}) => {
    const o = { type: "box", pos: [r2(x), extra.y ?? 0, r2(z)], size: [r2(w), r2(h), r2(d)], color, ...extra };
    delete o.y;
    objects.push(o);
  };
  const trees = [];
  const bushes = [];
  const nearRoad = near(sample(spec.roads, 6));
  const nearRiver = near(sample(spec.rivers ?? [], 12));
  const TOWN = spec.town;
  const inTown = (x, z, m) => Math.abs(x - TOWN.x) < TOWN.halfWidth + m && Math.abs(z - TOWN.z) < TOWN.halfLength + m;
  const camps = [
    { team: 0, x: 0, z: 700, yaw: 0, label: "Friendly camp", route: [[0, 640], [0, 600]] },
    { team: 1, x: 0, z: -700, yaw: Math.PI, label: "Enemy camp", route: [[0, -640], [0, -600]] },
  ];
  const nearCamp = (x, z, m) => camps.some((c) => Math.abs(x - c.x) < 110 + m && Math.abs(z - c.z) < 90 + m) || Math.hypot(x + 40, z - 726) < 30 + m || Math.hypot(x - 40, z + 726) < 30 + m;
  const hills = spec.mountains;
  const onHill = (x, z, m) => hills.some((h) => Math.hypot(x - h.x, z - h.z) < h.r + m);
  const places = spec.objectives;
  const nearPlace = (x, z, m) => places.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 14 + m);
  const atSea = spec.atSea ?? (() => false);
  const clear = (x, z, m) => nearRoad(x, z, m + 3) || nearRiver(x, z, m + 6) || inTown(x, z, m) || nearCamp(x, z, m) || nearPlace(x, z, m) || atSea(x, z, m);

  // Building blocks shared by the maps' fortifications.
  const ctx = {
    clear,
    rnd,
    box,
    trees,
    bushes,
    /** A roofless ruin: four walls, a doorway front or back. */
    ruin(cx, cz, w, d, h, color, door = "front") {
      const t = 0.5;
      const gap = 2;
      const wall = (x, z, ww, dd) => box(x, z, ww, h, dd, color, { cover: true });
      const withDoor = (z) => {
        const seg = (w - gap) / 2;
        wall(cx - gap / 2 - seg / 2, z, seg, t);
        wall(cx + gap / 2 + seg / 2, z, seg, t);
        box(cx, z, gap, 0.8, t, color, { atTop: h });
      };
      if (door === "front") withDoor(cz + d / 2);
      else wall(cx, cz + d / 2, w, t);
      if (door === "back") withDoor(cz - d / 2);
      else wall(cx, cz - d / 2, w, t);
      wall(cx - w / 2, cz, t, d);
      wall(cx + w / 2, cz, t, d);
    },
    /** A ring of sandbags (or logs) open towards `yaw`'s back, ~4.4 m across. */
    nest(x, z, yaw, color, h = 1.05) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      // Local: front is -z (yaw 0 faces -Z).
      const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
      const [fx, fz] = at(0, -2);
      box(fx, fz, 4.4, h, 0.9, color, { cover: true, rotY: r2(yaw) });
      for (const sx of [-1, 1]) {
        const [px, pz] = at(sx * 2.1, -0.2);
        box(px, pz, 0.9, h, 3.4, color, { cover: true, rotY: r2(yaw + sx * 0.3) });
      }
    },
    /** A straight parapet of sandbags (or a log wall) from a to b, broken into 4 m pieces. */
    wall(ax, az, bx, bz, h, color, gapEvery = 0) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 4));
      const yaw = Math.atan2(bx - ax, bz - az);
      for (let i = 0; i < n; i++) {
        if (gapEvery && i % gapEvery === gapEvery - 1) continue;
        const t = (i + 0.5) / n;
        box(ax + (bx - ax) * t, az + (bz - az) * t, 0.9, h, len / n + 0.1, color, { cover: true, rotY: r2(yaw) });
      }
    },
  };
  spec.build(ctx);

  // Woods and scrub.
  const woodiness = (x, z) => noise(x / spec.woodScale, z / spec.woodScale) * 0.65 + noise(x / 110 + 30, z / 110) * 0.35;
  const airfield = (x, z) => Math.abs(x) < 170 && Math.abs(Math.abs(z) - 2000) < 560;
  const inZone = (x, z) => Math.abs(x) < 780 && Math.abs(z) < 780;
  const W = spec.woods;
  for (let i = 0; i < W.tries && trees.length < W.max; i++) {
    const x = Math.round((rnd() - 0.5) * 5600);
    const z = Math.round((rnd() - 0.5) * 5600);
    const w = woodiness(x, z) + (inZone(x, z) ? -W.zoneThin : 0.08);
    if (w < W.threshold || rnd() > (w - W.threshold + 0.05) * 2.2) continue;
    if (airfield(x, z) || clear(x, z, 6) || onHill(x, z, 0)) continue;
    trees.push({ x, z, r: W.r[0] + Math.round(rnd() * (W.r[1] - W.r[0])), h: W.h[0] + Math.round(rnd() * (W.h[1] - W.h[0])), k: rnd() < W.conifer ? 1 : 0 });
  }
  const B = spec.scrub;
  for (let i = 0; i < B.tries && bushes.length < B.max; i++) {
    const x = Math.round((rnd() - 0.5) * 5000);
    const z = Math.round((rnd() - 0.5) * 5000);
    const w = woodiness(x, z);
    if (rnd() > B.base + Math.max(0, 0.6 - Math.abs(w - 0.55) * 3)) continue;
    if (airfield(x, z) || nearRoad(x, z, 3) || nearRiver(x, z, 2) || inTown(x, z, 0) || nearCamp(x, z, 0) || atSea(x, z, 4) || onHill(x, z, -20)) continue;
    bushes.push([x, z, r2(B.r[0] + rnd() * (B.r[1] - B.r[0]))]);
  }

  const map = {
    id: spec.id,
    name: spec.name,
    climate: spec.climate,
    size: 6000,
    groundColor: spec.groundColor,
    spawn: { pos: [-5, 0, 694], yaw: 0 },
    defaultDropZone: spec.dropZone,
    objects,
    dummies: [],
    vehicles: [
      { team: 0, pos: [-4, 0, 745], yaw: 0 },
      { team: 0, ai: true, index: 1, pos: [4, 0, 745], yaw: 0, post: [3, 150], postYaw: 0 },
      { team: 1, index: 3, pos: [-4, 0, -745], yaw: Math.PI, post: [-3, -150], postYaw: Math.PI },
      { team: 1, index: 1, pos: [4, 0, -745], yaw: Math.PI, post: [4, -260], postYaw: Math.PI },
      { team: 1, index: 0, pos: [-4, 0, -731], yaw: Math.PI, post: [-4, -380], postYaw: Math.PI },
      { team: 0, ai: true, tankette: true, pos: [-4, 0, 732], yaw: 0, post: [-3, 300], postYaw: 0 },
      { team: 1, tankette: true, pos: [-14, 0, -745], yaw: Math.PI, post: [3, -300], postYaw: Math.PI },
      { team: 0, ai: true, aa: true, pos: [12, 0, 745], yaw: 0, post: [-28, 700], postYaw: 0 },
      { team: 0, ai: true, aa: true, pos: [45, 0, 2210], yaw: 0, post: [45, 2210], postYaw: 0 },
      { team: 1, aa: true, pos: [12, 0, -745], yaw: Math.PI, post: [30, -695], postYaw: Math.PI },
      { team: 1, aa: true, pos: [-45, 0, -2210], yaw: Math.PI, post: [-45, -2210], postYaw: Math.PI },
    ],
    airstrip: {
      runway: { x: 0, z: 2000, length: 900, width: 32, yaw: 0 },
      pad: { x: 0, z: 2510, radius: 40 },
      planeSpawn: { pos: [0, 0, 2510], yaw: 0 },
      pilotSpawn: { pos: [6, 0, 2514], yaw: 0 },
    },
    airbases: [
      {
        team: 0,
        runway: { x: 0, z: 2000, length: 900, width: 32, yaw: 0 },
        start: [0, 2420],
        heading: 0,
        dumps: [{ x: -70, z: 2310, kind: "fuel" }, { x: 70, z: 2310, kind: "ammo" }, { x: -70, z: 2070, kind: "ammo" }, { x: 70, z: 2070, kind: "fuel" }],
      },
      {
        team: 1,
        runway: { x: 0, z: -2000, length: 900, width: 32, yaw: 0 },
        pad: { x: 0, z: -2465, radius: 40 },
        start: [0, -2400],
        heading: Math.PI,
        dumps: [{ x: -70, z: -2340, kind: "fuel" }, { x: 70, z: -2340, kind: "ammo" }, { x: -70, z: -2100, kind: "ammo" }, { x: 70, z: -2100, kind: "fuel" }],
      },
    ],
    trees,
    bushes,
    mountains: hills,
    sniperNests: spec.sniperNests.map(([x, z, label]) => ({ x, z, yaw: face(x, z), label })),
    water: [],
    ...(spec.sea ? { sea: spec.sea } : {}),
    rivers: spec.rivers ?? [],
    crossings: spec.crossings ?? [],
    roads: spec.roads,
    noDrop: [{ x: 0, z: -650, r: 220, label: "Enemy camp" }],
    town: TOWN,
    camps,
    objectives: places.map(({ id, name, x, z, r }) => ({ id, name, x, z, r })),
    npcs: spec.npcs,
    enemyDrops: [{ from: [0, -2600], dz: spec.dropZone }, { from: [-2000, -1600], dz: [-220, 480] }],
    targetPlanes: [
      { centre: [0, 320, -350], radius: 450 },
      { centre: [150, 520, -700], radius: 650 },
    ],
  };
  mkdirSync(new URL(`../public/maps/${spec.id}/`, import.meta.url), { recursive: true });
  writeFileSync(new URL(`../public/maps/${spec.id}/map.json`, import.meta.url), JSON.stringify(map));
  console.log(`${spec.id}: objects ${objects.length}, trees ${trees.length}, bushes ${bushes.length}`);
}

const SANDBAG = "#a89a72";
const LOGS = "#5b4632";
const STONE = "#d2c4a0";

// ── Ardennes Winter ───────────────────────────────────────────────────────────────────────────
// A snowbound crossroads village in the forest. Foxhole lines and log bunkers along the tree
// line, a sawmill, and the bridge over the Ourthe to the east.
{
  const VILLAGE = { x: 0, z: 0 };
  const SAWMILL = { x: -380, z: 240 };
  const BRIDGE = { x: 420, z: -40 };
  const FOXHOLES = { x: -320, z: -280 };
  generate({
    id: "ardennes",
    name: "Ardennes Winter",
    climate: "winter",
    seed: 1216,
    groundColor: "#dfe4e8",
    dropZone: [160, 420],
    town: { x: VILLAGE.x, z: VILLAGE.z, seed: 41, name: "Sainte-Odile", halfLength: 70, halfWidth: 80 },
    roads: [
      { width: 9, points: [[0, 760], [0, 400], [0, 120], [0, -120], [0, -400], [0, -760]] },
      { width: 7, points: [[0, -20], [160, -30], [300, -40], [420, -40], [560, -30], [900, -10]] },
      { width: 6, points: [[0, 240], [-180, 244], [-380, 240], [-600, 230], [-900, 220]] },
      { width: 5, points: [[-380, 240], [-370, 0], [-330, -280], [-300, -500], [-280, -760]] },
    ],
    rivers: [
      {
        name: "Ourthe",
        width: 18,
        depth: 2,
        points: [[460, -3000], [440, -1500], [400, -700], [430, -300], [420, -40], [440, 260], [410, 600], [450, 1500], [430, 3000]],
      },
    ],
    crossings: [
      { x: 420, z: -40, r: 9, kind: "bridge", yaw: Math.PI / 2 },
      { x: 432, z: 420, r: 14, kind: "ford" },
    ],
    mountains: [
      { x: -660, z: 560, r: 170, h: 55, seed: 3, label: "Hill 510" },
      { x: 660, z: -560, r: 170, h: 55, seed: 5, label: "Hill 476" },
    ],
    objectives: [
      { id: "A", name: "Sawmill", x: SAWMILL.x, z: SAWMILL.z, r: 30 },
      { id: "B", name: "Village crossroads", x: VILLAGE.x, z: VILLAGE.z, r: 32 },
      { id: "C", name: "Ourthe bridge", x: BRIDGE.x, z: BRIDGE.z, r: 30 },
      { id: "D", name: "Foxhole line", x: FOXHOLES.x, z: FOXHOLES.z, r: 34 },
    ],
    woodScale: 300,
    // DESIGN-NOTE: the Ardennes is forest first: a low threshold and mostly conifers; the combat
    // zone is thinned less than Normandy so fights happen among the trees.
    woods: { tries: 140000, max: 13000, threshold: 0.4, zoneThin: 0.05, conifer: 0.85, r: [2, 4], h: [11, 20] },
    scrub: { tries: 12000, max: 4000, base: 0.12, r: [0.7, 1.6] },
    build: ({ box, ruin, nest, wall, rnd, trees }) => {
      // Sawmill: the mill shed, log stacks, a timber yard fence.
      ruin(SAWMILL.x - 14, SAWMILL.z - 10, 18, 10, 5, "#6b5642", "front");
      for (let k = 0; k < 6; k++) box(SAWMILL.x + 8 + (k % 3) * 3.2, SAWMILL.z + 6 + Math.floor(k / 3) * 4.5, 2.8, 1.4, 4, "#7a5a3a", { cover: true });
      box(SAWMILL.x + 18, SAWMILL.z - 12, 6, 0.8, 1.2, "#6e6a62", { cover: true, label: "Sawmill" });
      wall(SAWMILL.x - 32, SAWMILL.z + 26, SAWMILL.x + 30, SAWMILL.z + 26, 1.2, LOGS, 4);
      // Foxhole line: log-covered dugouts and fighting holes facing north, along the tree line.
      for (let k = -4; k <= 4; k++) nest(FOXHOLES.x + k * 14, FOXHOLES.z + (k % 2) * 4, 0, k % 3 === 0 ? LOGS : SANDBAG, 0.9);
      for (const k of [-2, 2]) {
        const x = FOXHOLES.x + k * 14;
        box(x, FOXHOLES.z - 6, 7, 1.6, 0.8, LOGS, { cover: true });
        box(x - 3.2, FOXHOLES.z - 9, 0.8, 1.6, 6, LOGS, { cover: true });
        box(x + 3.2, FOXHOLES.z - 9, 0.8, 1.6, 6, LOGS, { cover: true });
        box(x, FOXHOLES.z - 9, 7.6, 0.6, 7, LOGS, { atTop: 1.6, ...(k === 2 ? { label: "Foxhole line" } : {}) });
      }
      // The same on the friendly side, south of the sawmill.
      for (let k = -3; k <= 3; k++) nest(-200 + k * 15, 330, Math.PI, SANDBAG, 0.9);
      // Bridge posts.
      for (const sx of [-1, 1]) {
        const bx = BRIDGE.x + sx * 26;
        nest(bx, BRIDGE.z + 10, sx < 0 ? -Math.PI / 2 : Math.PI / 2, SANDBAG);
        nest(bx, BRIDGE.z - 10, sx < 0 ? -Math.PI / 2 : Math.PI / 2, SANDBAG);
      }
      box(BRIDGE.x - 30, BRIDGE.z + 16, 0.3, 2.4, 0.3, "#d8d2c0", { label: "Pont de l'Ourthe" });
      // Felled trees across the forest tracks (cover), wrecked lorries.
      for (let i = 0; i < 26; i++) {
        const x = (rnd() - 0.5) * 1300;
        const z = (rnd() - 0.5) * 1100;
        if (Math.abs(x) < 120 && Math.abs(z) < 110) continue;
        box(x, z, 0.8, 0.8, 9 + rnd() * 5, "#4e3b29", { cover: true, rotY: r2(rnd() * Math.PI) });
      }
      box(30, 170, 2.2, 1.6, 4.5, "#4f4a3e", { cover: true, rotY: 0.4 });
      box(-24, -190, 2.2, 1.6, 4.5, "#4f4a3e", { cover: true, rotY: -0.3 });
      // Pine stands right around the sawmill.
      for (let i = 0; i < 40; i++) {
        const a = rnd() * Math.PI * 2;
        const d = 50 + rnd() * 60;
        trees.push({ x: Math.round(SAWMILL.x + Math.cos(a) * d), z: Math.round(SAWMILL.z + Math.sin(a) * d), r: 2 + Math.round(rnd() * 2), h: 13 + Math.round(rnd() * 6), k: 1 });
      }
    },
    sniperNests: [
      [-660, 560, "Hill 510 — summit"],
      [-580, 500, "Hill 510 — south slope"],
      [-480, 120, "Forest edge (low)"],
      [260, 320, "Fir plantation (low)"],
    ],
    npcs: [
      { team: 1, x: 660, z: -560, yaw: face(660, -560), count: 1, role: "sniper" },
      { team: 1, x: 580, z: -500, yaw: face(580, -500), count: 1, role: "sniper" },
      { team: 1, x: -20, z: -200, yaw: Math.PI, count: 4 },
      { team: 1, x: 24, z: -230, yaw: Math.PI, count: 4 },
      { team: 1, x: FOXHOLES.x, z: FOXHOLES.z, yaw: 0, count: 4, role: "heavy" },
      { team: 1, x: BRIDGE.x + 30, z: BRIDGE.z, yaw: -Math.PI / 2, count: 3 },
      { team: 1, x: -150, z: -330, yaw: Math.PI, count: 2 },
      { team: 0, x: -40, z: 110, yaw: 0, count: 3 },
      { team: 0, x: 30, z: 150, yaw: 0, count: 3 },
      { team: 0, x: SAWMILL.x, z: SAWMILL.z + 30, yaw: 0, count: 3 },
      { team: 0, x: -200, z: 334, yaw: 0, count: 2, role: "heavy" },
    ],
  });
}

// ── Tobruk Coast ──────────────────────────────────────────────────────────────────────────────
// Desert along the Mediterranean: the harbour town on the coast to the west, a stone fort on the
// plateau, a supply dump in a wadi and the escarpment to the east.
{
  const { sea, coastX, atSea } = makeCoast(-1150, 40, "Mediterranean");
  const TOWN = { x: Math.round(coastX(0) + 330), z: 0 };
  const FORT = { x: 260, z: 230 };
  const DUMP = { x: -160, z: -300 };
  const RIDGE = { x: 320, z: -270 };
  generate({
    id: "tobruk",
    name: "Tobruk Coast",
    climate: "desert",
    seed: 1941,
    groundColor: "#c9ad7a",
    dropZone: [120, 420],
    sea,
    atSea,
    town: { x: TOWN.x, z: TOWN.z, seed: 77, name: "Marsa Bardia", halfLength: 72, halfWidth: 70 },
    roads: [
      { width: 9, points: [[0, 760], [0, 400], [0, 120], [0, -120], [0, -400], [0, -760]] },
      // The coast road through the harbour town.
      { width: 8, points: [[TOWN.x, 900], [TOWN.x + 10, 400], [TOWN.x, 0], [TOWN.x - 10, -400], [TOWN.x, -900]] },
      { width: 7, points: [[TOWN.x, 0], [-500, 10], [-250, 0], [0, 0], [FORT.x, 120], [FORT.x, FORT.z]] },
      { width: 6, points: [[0, -300], [DUMP.x, DUMP.z], [-420, -320]] },
    ],
    mountains: [
      // The escarpment: a chain of low, wide ridges east of the road.
      { x: 600, z: -320, r: 220, h: 40, seed: 11, label: "Escarpment" },
      { x: 700, z: 60, r: 200, h: 34, seed: 13 },
      { x: 640, z: 420, r: 190, h: 38, seed: 17, label: "Ras el Medauar" },
    ],
    objectives: [
      { id: "A", name: "Fort Pilastrino", x: FORT.x, z: FORT.z, r: 34 },
      { id: "B", name: "Harbour town", x: TOWN.x, z: TOWN.z, r: 34 },
      { id: "C", name: "Supply dump", x: DUMP.x, z: DUMP.z, r: 30 },
      { id: "D", name: "Ridge post", x: RIDGE.x, z: RIDGE.z, r: 30 },
    ],
    woodScale: 260,
    woods: { tries: 20000, max: 420, threshold: 0.72, zoneThin: 0.02, conifer: 0, r: [2, 3], h: [6, 10] },
    scrub: { tries: 20000, max: 6000, base: 0.22, r: [0.5, 1.2] },
    build: ({ box, ruin, nest, wall, rnd, trees }) => {
      // The fort: a square of thick stone walls with gateways north and south, corner towers.
      const S = 26;
      for (const sz of [-1, 1]) {
        box(FORT.x - S / 2 - 3, FORT.z + sz * S, S - 6, 3.4, 1.4, STONE, { cover: true });
        box(FORT.x + S / 2 + 3, FORT.z + sz * S, S - 6, 3.4, 1.4, STONE, { cover: true });
      }
      for (const sx of [-1, 1]) box(FORT.x + sx * S, FORT.z, 1.4, 3.4, S * 2, STONE, { cover: true });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(FORT.x + sx * S, FORT.z + sz * S, 5, 5, 5, "#dccfac", { cover: true });
      ruin(FORT.x - 10, FORT.z - 8, 12, 9, 3.4, "#d8cbab", "front");
      box(FORT.x + 8, FORT.z + 6, 1.8, 1, 1.8, "#8e8676", { cover: true, label: "Fort Pilastrino" });
      // The harbour: a stone mole into the sea and a sunken freighter by it.
      const qx = coastX(TOWN.z);
      for (let k = 0; k < 14; k++) box(qx + 60 - k * 9, TOWN.z - 70, 9.2, 1.6, 8, "#9c988d", { cover: true });
      box(qx - 60, TOWN.z - 95, 9, 5, 46, "#3f3d3a", { cover: true, rotY: 0.25, label: "Harbour" });
      for (let k = 0; k < 5; k++) nest(qx + 90 + k * 12, TOWN.z + 95, Math.PI / 2, SANDBAG);
      // Supply dump: fuel drums and crates under sandbag walls.
      for (let i = 0; i < 18; i++) box(DUMP.x - 18 + (i % 6) * 6.5, DUMP.z - 8 + Math.floor(i / 6) * 8, 2.4, 1.1 + (i % 3) * 0.3, 1.6, i % 2 ? "#6b6a4a" : "#7d6a48", { cover: true });
      wall(DUMP.x - 30, DUMP.z - 22, DUMP.x + 30, DUMP.z - 22, 1.2, SANDBAG, 5);
      wall(DUMP.x - 30, DUMP.z + 22, DUMP.x + 30, DUMP.z + 22, 1.2, SANDBAG, 5);
      box(DUMP.x, DUMP.z, 2.2, 1.6, 4.5, "#5e5640", { cover: true, label: "Supply dump" });
      // Ridge post below the escarpment: sandbag rings, an 88-style gun pit (a ring with no gun).
      for (const [dx, dz] of [[-14, -8], [0, 10], [16, -6]]) nest(RIDGE.x + dx, RIDGE.z + dz, 0, SANDBAG);
      box(RIDGE.x, RIDGE.z - 20, 9, 1.2, 1.2, SANDBAG, { cover: true, label: "Ridge post" });
      // Burnt-out vehicles and rock outcrops in the open.
      for (let i = 0; i < 22; i++) {
        const x = (rnd() - 0.5) * 1300;
        const z = (rnd() - 0.5) * 1200;
        if (Math.abs(x) < 15 || (Math.abs(x - TOWN.x) < 90 && Math.abs(z) < 90)) continue;
        if (i % 3 === 0) box(x, z, 2.3, 1.7, 4.8, "#4a4339", { cover: true, rotY: r2(rnd() * 3) });
        else box(x, z, 2 + rnd() * 3, 0.8 + rnd() * 1.2, 2 + rnd() * 3, "#a48b62", { cover: true, rotY: r2(rnd() * 3) });
      }
      // Date palms in the town gardens.
      for (let i = 0; i < 24; i++) trees.push({ x: Math.round(TOWN.x + 90 + rnd() * 40), z: Math.round(TOWN.z - 70 + rnd() * 140), r: 2, h: 8 + Math.round(rnd() * 3), k: 0 });
    },
    sniperNests: [
      [640, 420, "Ras el Medauar — summit"],
      [560, 360, "Ras el Medauar — west slope"],
      [-260, 140, "Wadi edge (low)"],
      [Math.round(coastX(0) + 300), 100, "Harbour rooftops (low)"],
    ],
    npcs: [
      { team: 1, x: 600, z: -320, yaw: face(600, -320), count: 1, role: "sniper" },
      { team: 1, x: 520, z: -240, yaw: face(520, -240), count: 1, role: "sniper" },
      { team: 1, x: -20, z: -200, yaw: Math.PI, count: 4 },
      { team: 1, x: DUMP.x, z: DUMP.z - 30, yaw: Math.PI, count: 4 },
      { team: 1, x: RIDGE.x, z: RIDGE.z, yaw: 0, count: 3, role: "heavy" },
      { team: 1, x: TOWN.x + 20, z: -120, yaw: Math.PI, count: 3 },
      { team: 1, x: 150, z: -330, yaw: Math.PI, count: 2 },
      { team: 0, x: FORT.x, z: FORT.z + 40, yaw: 0, count: 3 },
      { team: 0, x: -40, z: 110, yaw: 0, count: 3 },
      { team: 0, x: TOWN.x + 20, z: 130, yaw: 0, count: 3 },
      { team: 0, x: 30, z: 150, yaw: 0, count: 2, role: "heavy" },
    ],
  });
}

// ── Narvik Fjord ──────────────────────────────────────────────────────────────────────────────
// A fishing town on the fjord, a railway yard, a timber church on a knoll and a farm; pine woods
// climb into snow-capped mountains east of the line. Both navies fight in the fjord.
{
  const { sea, coastX, atSea } = makeCoast(-1000, 55, "Ofotfjord", { maxDepthM: 60 });
  const TOWN = { x: 0, z: 0 };
  const QUAY = { x: Math.round(coastX(-200) + 110), z: -200 };
  const RAIL = { x: 320, z: 160 };
  const FARM = { x: -300, z: 300 };
  const KNOLL = { x: 300, z: -300 };
  generate({
    id: "narvik",
    name: "Narvik Fjord",
    climate: "nordic",
    seed: 1940,
    groundColor: "#4f5c38",
    dropZone: [150, 420],
    sea,
    atSea,
    town: { x: TOWN.x, z: TOWN.z, seed: 59, name: "Ankenes", halfLength: 66, halfWidth: 76 },
    roads: [
      { width: 9, points: [[0, 760], [0, 400], [0, 120], [0, -120], [0, -400], [0, -760]] },
      { width: 7, points: [[0, -10], [-300, -60], [-600, -160], [QUAY.x, QUAY.z]] },
      { width: 6, points: [[0, 300], [FARM.x, FARM.z], [-600, 320]] },
      // The ore railway along the foot of the mountains (drawn as a road).
      { width: 5, points: [[RAIL.x, 900], [RAIL.x + 10, 500], [RAIL.x, RAIL.z], [RAIL.x - 10, -200], [RAIL.x, -900]] },
      { width: 6, points: [[0, 160], [RAIL.x, RAIL.z]] },
      { width: 6, points: [[0, -300], [KNOLL.x, KNOLL.z]] },
    ],
    mountains: [
      { x: 1050, z: -420, r: 420, h: 230, seed: 21, label: "Kuberget" },
      { x: 1150, z: 420, r: 400, h: 200, seed: 23, label: "Fagernesfjellet" },
      { x: 760, z: 980, r: 260, h: 120, seed: 27 },
      { x: 760, z: -1050, r: 260, h: 110, seed: 29 },
    ],
    objectives: [
      { id: "A", name: "Farm", x: FARM.x, z: FARM.z, r: 32 },
      { id: "B", name: "Railway yard", x: RAIL.x, z: RAIL.z, r: 32 },
      { id: "C", name: "Fishing quay", x: QUAY.x, z: QUAY.z, r: 32 },
      { id: "D", name: "Church knoll", x: KNOLL.x, z: KNOLL.z, r: 30 },
    ],
    woodScale: 340,
    woods: { tries: 90000, max: 9000, threshold: 0.48, zoneThin: 0.1, conifer: 0.75, r: [2, 4], h: [10, 18] },
    scrub: { tries: 16000, max: 6000, base: 0.18, r: [0.7, 1.5] },
    build: ({ box, ruin, nest, wall, rnd }) => {
      // Railway yard: lines of wagons, a station shed, an engine shed.
      for (let k = 0; k < 8; k++) box(RAIL.x - 8, RAIL.z - 60 + k * 11, 2.8, 2.6, 10, k % 2 ? "#5a3e2e" : "#4b4038", { cover: true });
      for (let k = 0; k < 5; k++) box(RAIL.x + 8, RAIL.z - 30 + k * 11, 2.8, 2.2, 10, "#3f3a34", { cover: true });
      ruin(RAIL.x - 30, RAIL.z + 10, 12, 18, 4.5, "#8e3a2e", "front");
      box(RAIL.x + 26, RAIL.z - 4, 10, 5.5, 16, "#5e5a52", { cover: true, label: "Railway yard" });
      // Fishing quay: timber wharf, sheds, boats hauled out.
      box(QUAY.x - 70, QUAY.z, 50, 1.4, 12, "#6b5440", { cover: true, label: "Fishing quay" });
      ruin(QUAY.x - 10, QUAY.z - 22, 10, 8, 3.6, "#9a3b2c", "back");
      ruin(QUAY.x - 10, QUAY.z + 22, 10, 8, 3.6, "#d8d2bf", "front");
      for (let k = 0; k < 4; k++) box(QUAY.x + 10 + k * 6, QUAY.z + 6 * (k % 2 ? 1 : -1), 2, 1.3, 7, "#3f4a55", { cover: true, rotY: 0.3 });
      // Farm: red barn, white house, stone walls.
      ruin(FARM.x + 16, FARM.z - 10, 18, 11, 5, "#8e2f25", "front");
      ruin(FARM.x - 18, FARM.z + 10, 11, 8, 4.5, "#e4e0d4", "back");
      wall(FARM.x - 40, FARM.z - 34, FARM.x + 40, FARM.z - 34, 1.2, "#8a857a", 5);
      box(FARM.x, FARM.z + 2, 1.8, 0.9, 1.8, "#7d7468", { cover: true, label: "Farm" });
      // Church knoll: a white timber church, gravestones, a sandbagged post.
      ruin(KNOLL.x, KNOLL.z, 10, 16, 5.5, "#ece8dc", "front");
      box(KNOLL.x, KNOLL.z - 10, 3.4, 11, 3.4, "#ece8dc", { cover: true, label: "Church knoll" });
      for (let i = 0; i < 18; i++) box(KNOLL.x - 20 + (i % 6) * 3.2, KNOLL.z + 14 + Math.floor(i / 6) * 3, 0.5, 0.8, 0.15, "#8a8a86");
      for (const [dx, dz, yaw] of [[-22, -18, 0], [22, -18, 0], [0, -30, 0]]) nest(KNOLL.x + dx, KNOLL.z + dz, yaw, SANDBAG);
      // Friendly positions south of the farm.
      for (let k = -3; k <= 3; k++) nest(-120 + k * 15, 330, Math.PI, SANDBAG, 0.9);
      // Boulders strewn below the mountains.
      for (let i = 0; i < 40; i++) {
        const x = 450 + rnd() * 300;
        const z = (rnd() - 0.5) * 1400;
        box(x, z, 1.5 + rnd() * 3, 1 + rnd() * 1.8, 1.5 + rnd() * 3, "#77736a", { cover: true, rotY: r2(rnd() * 3) });
      }
    },
    sniperNests: [
      [760, -330, "Kuberget — lower slope"],
      [800, 380, "Fagernesfjellet — lower slope"],
      [-480, 140, "Fjord shore (low)"],
      [200, 330, "Rail cutting (low)"],
    ],
    npcs: [
      { team: 1, x: 760, z: -330, yaw: face(760, -330), count: 1, role: "sniper" },
      { team: 1, x: 700, z: -200, yaw: face(700, -200), count: 1, role: "sniper" },
      { team: 1, x: -20, z: -200, yaw: Math.PI, count: 4 },
      { team: 1, x: KNOLL.x, z: KNOLL.z - 30, yaw: 0, count: 3, role: "heavy" },
      { team: 1, x: QUAY.x + 20, z: QUAY.z, yaw: Math.PI, count: 4 },
      { team: 1, x: RAIL.x, z: RAIL.z - 90, yaw: Math.PI, count: 3 },
      { team: 1, x: 150, z: -330, yaw: Math.PI, count: 2 },
      { team: 0, x: FARM.x, z: FARM.z + 30, yaw: 0, count: 3 },
      { team: 0, x: -40, z: 110, yaw: 0, count: 3 },
      { team: 0, x: RAIL.x, z: RAIL.z + 90, yaw: 0, count: 3 },
      { team: 0, x: -120, z: 334, yaw: 0, count: 2, role: "heavy" },
    ],
  });
}

/** A row of trees along a line, every `step` m, skipping roads, places and camps. */
function treeRow(ctx, ax, az, bx, bz, step, tree) {
  const n = Math.floor(Math.hypot(bx - ax, bz - az) / step);
  for (let i = 0; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n + (ctx.rnd() - 0.5) * 1.5;
    const z = az + ((bz - az) * i) / n + (ctx.rnd() - 0.5) * 1.5;
    if (ctx.clear(x, z, 3)) continue;
    ctx.trees.push({ x: Math.round(x), z: Math.round(z), ...tree(ctx.rnd) });
  }
}

// ── Eastern Front Steppe ──────────────────────────────────────────────────────────────────────
// Rolling grassland and wheat where tanks fight at long range. Shelterbelts of birch and poplar
// cross the fields (the only cover for a hull), an anti-tank ditch with dragon's teeth guards the
// kolkhoz, the grain elevator watches everything, and burial mounds (kurgans) give the snipers
// their hills.
{
  const KOLKHOZ = { x: 0, z: 0 };
  const ELEVATOR = { x: 360, z: 220 };
  const DITCH = { x: -300, z: -230 };
  const HALT = { x: 380, z: -300 };
  generate({
    id: "steppe",
    name: "Eastern Front Steppe",
    climate: "steppe",
    seed: 1943,
    groundColor: "#8f8c4e",
    dropZone: [160, 420],
    town: { x: KOLKHOZ.x, z: KOLKHOZ.z, seed: 88, name: "Krasny Oktyabr", halfLength: 60, halfWidth: 70 },
    roads: [
      { width: 9, points: [[0, 760], [0, 400], [0, 120], [0, -120], [0, -400], [0, -760]] },
      { width: 7, points: [[-900, 10], [-400, 0], [0, 0], [ELEVATOR.x, 40], [ELEVATOR.x, ELEVATOR.z], [900, 260]] },
      // The railway (drawn as a road) through the halt.
      { width: 5, points: [[HALT.x - 20, 900], [HALT.x - 10, 300], [HALT.x, HALT.z], [HALT.x + 10, -900]] },
      { width: 6, points: [[0, -230], [DITCH.x, DITCH.z], [-700, -240]] },
    ],
    rivers: [
      { name: "Mius", width: 14, depth: 1.8, points: [[-640, -3000], [-600, -1500], [-560, -700], [-620, -100], [-580, 400], [-640, 900], [-600, 1500], [-630, 3000]] },
    ],
    crossings: [
      { x: -620, z: -100, r: 8, kind: "bridge", yaw: Math.PI / 2 },
      { x: -580, z: 400, r: 14, kind: "ford" },
    ],
    mountains: [
      // Kurgans: low, round burial mounds, and a long rise.
      { x: -640, z: 620, r: 110, h: 22, seed: 31, label: "Kurgan 1" },
      { x: 640, z: -620, r: 110, h: 22, seed: 33, label: "Kurgan 2" },
      { x: 760, z: 520, r: 220, h: 30, seed: 35, label: "Saur rise" },
    ],
    objectives: [
      { id: "A", name: "Grain elevator", x: ELEVATOR.x, z: ELEVATOR.z, r: 32 },
      { id: "B", name: "Kolkhoz", x: KOLKHOZ.x, z: KOLKHOZ.z, r: 32 },
      { id: "C", name: "Railway halt", x: HALT.x, z: HALT.z, r: 30 },
      { id: "D", name: "Tank ditch", x: DITCH.x, z: DITCH.z, r: 34 },
    ],
    woodScale: 420,
    // DESIGN-NOTE: the steppe is open on purpose: few woods; the shelterbelts (rows) are the cover.
    woods: { tries: 20000, max: 900, threshold: 0.7, zoneThin: 0.1, conifer: 0, r: [3, 4], h: [9, 14] },
    scrub: { tries: 30000, max: 9000, base: 0.3, r: [1, 2.2] },
    build: (ctx) => {
      const { box, ruin, nest, wall, rnd } = ctx;
      // Grain elevator: a tall concrete block with bins, a loading shed.
      box(ELEVATOR.x + 14, ELEVATOR.z - 6, 12, 26, 10, "#c9c2ae", { cover: true, label: "Grain elevator" });
      for (let k = 0; k < 3; k++) box(ELEVATOR.x + 6 + k * 6, ELEVATOR.z + 8, 5, 18, 5, "#bdb6a2", { cover: true });
      ruin(ELEVATOR.x - 14, ELEVATOR.z - 4, 14, 9, 4, "#8e7d62", "front");
      // Railway halt: a platform, a wooden station, wagons on the siding.
      box(HALT.x - 8, HALT.z, 3, 0.9, 40, "#8a857a", { cover: true });
      ruin(HALT.x - 18, HALT.z, 8, 12, 3.6, "#6f8a6a", "front");
      for (let k = 0; k < 4; k++) box(HALT.x + 8, HALT.z - 30 + k * 13, 2.8, 2.6, 11, "#5a3e2e", { cover: true });
      box(HALT.x + 18, HALT.z + 10, 1, 1, 1, "#6e6a62", { label: "Railway halt" });
      // Anti-tank ditch: two earth banks with a trench between, dragon's teeth in front (north).
      wall(DITCH.x - 160, DITCH.z - 4, DITCH.x + 120, DITCH.z - 4, 1.4, "#6e5f3e", 12);
      wall(DITCH.x - 160, DITCH.z + 4, DITCH.x + 120, DITCH.z + 4, 0.9, "#6e5f3e", 12);
      for (let x = DITCH.x - 150; x < DITCH.x + 110; x += 5) if ((x - DITCH.x) % 60 !== 0) box(x, DITCH.z + 16 + ((x / 5) % 2) * 3, 1.2, 1.1, 1.2, "#9c988d", { cover: true, rotY: 0.785 });
      for (const k of [-2, 0, 2]) nest(DITCH.x + k * 40, DITCH.z - 14, 0, "#7d7048");
      box(DITCH.x + 10, DITCH.z - 22, 1, 1, 1, "#6e6a62", { label: "Tank ditch" });
      // Haystacks and burnt-out tanks out in the open.
      for (let i = 0; i < 40; i++) {
        const x = (rnd() - 0.5) * 1400;
        const z = (rnd() - 0.5) * 1300;
        if (ctx.clear(x, z, 4)) continue;
        if (i % 4 === 0) box(x, z, 3.2, 2.2, 6.2, "#3d3a33", { cover: true, rotY: r2(rnd() * 3) });
        else box(x, z, 3 + rnd(), 2.6, 3 + rnd(), "#c2a65a", { cover: true, rotY: r2(rnd() * 3) });
      }
      // Shelterbelts: tree rows along field edges, east-west every ~260 m, with gaps for tracks.
      for (const z of [-520, -380, -120, 140, 400, 560]) {
        for (let x0 = -900; x0 < 900; x0 += 240) treeRow(ctx, x0, z + (rnd() - 0.5) * 20, x0 + 170, z + (rnd() - 0.5) * 20, 7, (r) => ({ r: 3, h: 11 + Math.round(r() * 5), k: 0 }));
      }
    },
    sniperNests: [
      [-640, 620, "Kurgan 1 — top"],
      [760, 520, "Saur rise — crest"],
      [ELEVATOR.x - 30, ELEVATOR.z + 40, "Elevator yard (low)"],
      [-200, 260, "Shelterbelt (low)"],
    ],
    npcs: [
      { team: 1, x: 640, z: -620, yaw: face(640, -620), count: 1, role: "sniper" },
      { team: 1, x: 560, z: -560, yaw: face(560, -560), count: 1, role: "sniper" },
      { team: 1, x: -20, z: -200, yaw: Math.PI, count: 4 },
      { team: 1, x: DITCH.x, z: DITCH.z - 14, yaw: 0, count: 4, role: "heavy" },
      { team: 1, x: HALT.x, z: HALT.z - 40, yaw: Math.PI, count: 3 },
      { team: 1, x: 150, z: -330, yaw: Math.PI, count: 2 },
      { team: 0, x: ELEVATOR.x, z: ELEVATOR.z + 40, yaw: 0, count: 3 },
      { team: 0, x: -40, z: 110, yaw: 0, count: 3 },
      { team: 0, x: 30, z: 150, yaw: 0, count: 3 },
      { team: 0, x: -200, z: 300, yaw: 0, count: 2, role: "heavy" },
    ],
  });
}

// ── France 1940 Countryside ───────────────────────────────────────────────────────────────────
// Early summer on the Aisne: a canal with a lock and two bridges, roads lined with poplars, a
// château in its walled park, a watermill, orchards around the village.
{
  const VILLAGE = { x: 0, z: 0 };
  const CHATEAU = { x: -360, z: 260 };
  const LOCK = { x: 330, z: 30 };
  const MILL = { x: -330, z: -280 };
  const canal = [[350, -3000], [340, -1500], [335, -700], [330, -300], [330, 30], [332, 400], [338, 900], [345, 1500], [350, 3000]];
  generate({
    id: "france",
    name: "France 1940 Countryside",
    climate: "temperate",
    seed: 1940,
    groundColor: "#5d7040",
    dropZone: [150, 420],
    town: { x: VILLAGE.x, z: VILLAGE.z, seed: 17, name: "Vailly-sur-Aisne", halfLength: 68, halfWidth: 78 },
    roads: [
      { width: 9, points: [[0, 760], [0, 400], [0, 120], [0, -120], [0, -400], [0, -760]] },
      { width: 7, points: [[-900, 10], [-500, 6], [0, 0], [LOCK.x - 40, 20], [LOCK.x + 60, 40], [900, 60]] },
      { width: 6, points: [[0, 260], [CHATEAU.x + 60, 260], [CHATEAU.x, CHATEAU.z]] },
      { width: 6, points: [[0, -280], [MILL.x, MILL.z], [-700, -300]] },
      // Towpath along the canal.
      { width: 4, points: canal.map(([x, z]) => [x - 16, z]) },
    ],
    rivers: [{ name: "Canal latéral à l'Aisne", width: 16, depth: 2.4, points: canal }],
    crossings: [
      { x: LOCK.x, z: 30, r: 8, kind: "bridge", yaw: Math.PI / 2 },
      { x: 336, z: -420, r: 8, kind: "bridge", yaw: Math.PI / 2 },
      { x: 340, z: 520, r: 8, kind: "bridge", yaw: Math.PI / 2 },
    ],
    mountains: [
      { x: -660, z: 600, r: 160, h: 48, seed: 41, label: "Chemin des Dames" },
      { x: 680, z: -580, r: 160, h: 46, seed: 43, label: "Mont Sapin" },
    ],
    objectives: [
      { id: "A", name: "Château", x: CHATEAU.x, z: CHATEAU.z, r: 34 },
      { id: "B", name: "Village square", x: VILLAGE.x, z: VILLAGE.z, r: 32 },
      { id: "C", name: "Canal lock", x: LOCK.x - 30, z: LOCK.z, r: 30 },
      { id: "D", name: "Watermill", x: MILL.x, z: MILL.z, r: 30 },
    ],
    woodScale: 360,
    woods: { tries: 60000, max: 6500, threshold: 0.52, zoneThin: 0.12, conifer: 0.1, r: [3, 5], h: [10, 17] },
    scrub: { tries: 20000, max: 8000, base: 0.2, r: [0.8, 1.8] },
    build: (ctx) => {
      const { box, ruin, nest, wall, rnd, trees } = ctx;
      // Château: the house, two wings, a walled park with a gate on the drive.
      ruin(CHATEAU.x, CHATEAU.z - 10, 30, 12, 9, "#d9d0bb", "front");
      ruin(CHATEAU.x - 20, CHATEAU.z + 4, 10, 16, 7, "#d9d0bb", "front");
      ruin(CHATEAU.x + 20, CHATEAU.z + 4, 10, 16, 7, "#d9d0bb", "front");
      box(CHATEAU.x, CHATEAU.z + 14, 2, 1, 2, "#8e8676", { cover: true, label: "Château" });
      wall(CHATEAU.x - 70, CHATEAU.z + 60, CHATEAU.x - 6, CHATEAU.z + 60, 2.2, "#b5ab95");
      wall(CHATEAU.x + 6, CHATEAU.z + 60, CHATEAU.x + 70, CHATEAU.z + 60, 2.2, "#b5ab95");
      wall(CHATEAU.x - 70, CHATEAU.z - 60, CHATEAU.x + 70, CHATEAU.z - 60, 2.2, "#b5ab95", 9);
      wall(CHATEAU.x - 70, CHATEAU.z - 60, CHATEAU.x - 70, CHATEAU.z + 60, 2.2, "#b5ab95", 9);
      wall(CHATEAU.x + 70, CHATEAU.z - 60, CHATEAU.x + 70, CHATEAU.z + 60, 2.2, "#b5ab95", 9);
      // Clipped trees in the park.
      for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) trees.push({ x: CHATEAU.x + sx * 50, z: CHATEAU.z - 45 + i * 16, r: 3, h: 10, k: 0 });
      // Canal lock: the lock chamber walls, the keeper's house, sandbags at the bridge.
      box(LOCK.x, LOCK.z + 30, 22, 1.4, 1.2, "#8a857a", { cover: true });
      box(LOCK.x, LOCK.z - 30, 22, 1.4, 1.2, "#8a857a", { cover: true });
      ruin(LOCK.x - 34, LOCK.z + 22, 9, 8, 4, "#cfc6b0", "back");
      for (const dz of [-12, 12]) nest(LOCK.x - 28, LOCK.z + dz, Math.PI / 2 * -1, "#a89a72");
      box(LOCK.x - 40, LOCK.z - 14, 1, 1, 1, "#6e6a62", { label: "Canal lock" });
      // Watermill on a mill race (a pond), barn, orchard.
      ruin(MILL.x + 10, MILL.z - 8, 14, 10, 6, "#a8a08e", "front");
      ruin(MILL.x - 16, MILL.z + 12, 12, 8, 4.5, "#8a6e4e", "back");
      box(MILL.x + 19, MILL.z - 8, 0.8, 5, 5, "#4e3b29", { label: "Watermill" });
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) trees.push({ x: MILL.x - 90 + i * 11 + Math.round(rnd() * 2), z: MILL.z + 30 + j * 11, r: 3, h: 6 + Math.round(rnd() * 2), k: 0 });
      // Poplar-lined roads: tall, narrow trees in rows along both sides.
      const poplar = (r) => ({ r: 2, h: 18 + Math.round(r() * 5), k: 1 });
      for (const sx of [-1, 1]) {
        treeRow(ctx, sx * 13, 120, sx * 13, 640, 12, poplar);
        treeRow(ctx, sx * 13, -120, sx * 13, -640, 12, poplar);
        treeRow(ctx, -900, 8 + sx * 13, -120, 8 + sx * 13, 12, poplar);
      }
      // Field walls and hay in the open; a column of abandoned civilian carts on the road.
      for (let i = 0; i < 30; i++) {
        const x = (rnd() - 0.5) * 1300;
        const z = (rnd() - 0.5) * 1200;
        if (ctx.clear(x, z, 4)) continue;
        if (i % 3 === 0) box(x, z, 2.2, 1.6, 4.2, "#4f4a3e", { cover: true, rotY: r2(rnd() * 3) });
        else box(x, z, 1.6, 1.2, 1.2, "#c2a65a", { cover: true });
      }
    },
    sniperNests: [
      [-660, 600, "Chemin des Dames — crest"],
      [-580, 540, "Chemin des Dames — south slope"],
      [CHATEAU.x - 60, CHATEAU.z - 40, "Château park wall (low)"],
      [260, 300, "Canal towpath (low)"],
    ],
    npcs: [
      { team: 1, x: 680, z: -580, yaw: face(680, -580), count: 1, role: "sniper" },
      { team: 1, x: 600, z: -520, yaw: face(600, -520), count: 1, role: "sniper" },
      { team: 1, x: -20, z: -200, yaw: Math.PI, count: 4 },
      { team: 1, x: 24, z: -230, yaw: Math.PI, count: 4 },
      { team: 1, x: MILL.x, z: MILL.z - 30, yaw: Math.PI, count: 3 },
      { team: 1, x: LOCK.x + 30, z: LOCK.z - 60, yaw: Math.PI, count: 3, role: "heavy" },
      { team: 1, x: 150, z: -330, yaw: Math.PI, count: 2 },
      { team: 0, x: CHATEAU.x, z: CHATEAU.z + 70, yaw: 0, count: 3 },
      { team: 0, x: -40, z: 110, yaw: 0, count: 3 },
      { team: 0, x: LOCK.x - 40, z: LOCK.z + 80, yaw: 0, count: 3 },
      { team: 0, x: 30, z: 150, yaw: 0, count: 2, role: "heavy" },
    ],
  });
}
