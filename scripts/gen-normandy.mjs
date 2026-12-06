// Generates public/maps/normandy/map.json (README §8, v1 map "Normandy Bocage").
// Run: node scripts/gen-normandy.mjs
//
// A 1.5 km × 1.5 km combat zone of hedgerowed fields between the two camps (friendly north at
// z = +700, enemy south at z = -700), each side's airstrip 2 km behind its camp. The village of
// Saint-Martin with its church sits in the middle on the main road; a crossroads to the
// north-west, a farmhouse to the south-west and the bridge over the Vire to the east are the
// four capture points. The main road (x = 0) and the lanes are kept open: they are the tank
// routes. Hedgerows have gates and gaps so infantry can work through the fields.
import { writeFileSync, mkdirSync } from "node:fs";

let seed = 1944;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const r2 = (v) => Math.round(v * 100) / 100;

const objects = [];
const box = (x, z, w, h, d, color, extra = {}) => objects.push({ type: "box", pos: [r2(x), 0, r2(z)], size: [r2(w), r2(h), r2(d)], color, ...extra });
const trees = [];
const bushes = [];

// ── Roads ─────────────────────────────────────────────────────────────────────────────────────
const roads = [
  // Main road: friendly camp → Saint-Martin → enemy camp.
  { width: 9, points: [[0, 760], [0, 400], [0, 120], [0, -120], [0, -400], [0, -760]] },
  // Village road east to the bridge over the Vire and on.
  { width: 7, points: [[0, 0], [150, 4], [300, -6], [430, 0], [560, 10], [900, 30]] },
  // Village road west to the farm lane.
  { width: 6, points: [[0, 0], [-180, 6], [-360, 0], [-600, -10], [-900, -20]] },
  // The farm lane north-south through the crossroads and past the farmhouse.
  { width: 6, points: [[-360, 760], [-362, 500], [-360, 260], [-358, 0], [-360, -260], [-364, -500], [-360, -760]] },
  // The crossroads' east-west road, back to the main road.
  { width: 6, points: [[-900, 262], [-600, 258], [-360, 260], [-180, 262], [0, 260]] },
  // Mirror lane in the south-west for the enemy, to the farmhouse.
  { width: 6, points: [[0, -260], [-180, -262], [-360, -260], [-650, -258]] },
];
const roadPts = roads.flatMap((r) => {
  const out = [];
  for (let i = 0; i + 1 < r.points.length; i++) {
    const [ax, az] = r.points[i];
    const [bx, bz] = r.points[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 6);
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, r.width / 2]);
  }
  return out;
});
const nearRoad = (x, z, m) => roadPts.some(([px, pz, h]) => Math.abs(px - x) < h + m && Math.abs(pz - z) < h + m && Math.hypot(px - x, pz - z) < h + m);

// ── The Vire ──────────────────────────────────────────────────────────────────────────────────
const rivers = [
  {
    name: "Vire",
    width: 20,
    depth: 2.2,
    points: [[520, -3000], [470, -1500], [450, -800], [480, -420], [440, -200], [430, 0], [470, 240], [450, 520], [500, 900], [470, 1500], [520, 3000]],
  },
];
const crossings = [
  { x: 430, z: 0, r: 9, kind: "bridge", yaw: Math.PI / 2 },
  { x: 480, z: -420, r: 8, kind: "bridge", yaw: Math.PI / 2 },
  { x: 452, z: 470, r: 14, kind: "ford" },
];
const riverPts = rivers.flatMap((r) => {
  const out = [];
  for (let i = 0; i + 1 < r.points.length; i++) {
    const [ax, az] = r.points[i];
    const [bx, bz] = r.points[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 12);
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, r.width / 2]);
  }
  return out;
});
const nearRiver = (x, z, m) => riverPts.some(([px, pz, h]) => Math.abs(px - x) < h + m && Math.abs(pz - z) < h + m && Math.hypot(px - x, pz - z) < h + m);

// ── Places ────────────────────────────────────────────────────────────────────────────────────
const VILLAGE = { x: 0, z: 0, hl: 62, hw: 78 };
const CROSSROADS = { x: -360, z: 260 };
const FARM = { x: -360, z: -260 };
const BRIDGE = { x: 430, z: 0 };
const camps = [
  { team: 0, x: 0, z: 700, yaw: 0, label: "Friendly camp" },
  { team: 1, x: 0, z: -700, yaw: Math.PI, label: "Enemy camp" },
];
const hills = [
  { x: -640, z: 560, r: 150, h: 45, seed: 8, label: "Hill 30" },
  { x: 640, z: -560, r: 150, h: 45, seed: 9, label: "Hill 31" },
];
const inVillage = (x, z, m) => Math.abs(x - VILLAGE.x) < VILLAGE.hw + m && Math.abs(z - VILLAGE.z) < VILLAGE.hl + m;
const nearCamp = (x, z, m) => camps.some((c) => Math.abs(x - c.x) < 110 + m && Math.abs(z - c.z) < 90 + m) || Math.hypot(x + 40, z - 726) < 30 + m || Math.hypot(x - 40, z + 726) < 30 + m;
const onHill = (x, z, m) => hills.some((h) => Math.hypot(x - h.x, z - h.z) < h.r + m);
const nearPlace = (x, z, p, m) => Math.hypot(x - p.x, z - p.z) < m;
const clear = (x, z, m) =>
  nearRoad(x, z, m + 3) || nearRiver(x, z, m + 6) || inVillage(x, z, m) || nearCamp(x, z, m) || onHill(x, z, m) ||
  nearPlace(x, z, CROSSROADS, 34 + m) || nearPlace(x, z, FARM, 46 + m) || nearPlace(x, z, BRIDGE, 30 + m);

// ── Bocage: fields enclosed by hedgerows ──────────────────────────────────────────────────────
// Field boundaries on a jittered grid; each boundary is a line of hedge banks (cover, solid) with
// a gate and random gaps, bushes along it and the odd tree growing out of it.
const HEDGE = "#3f5a2c";
const ZONE = 760;
const lines = (from, to) => {
  const out = [from];
  let v = from;
  while (v < to - 140) {
    v += 95 + rnd() * 55;
    out.push(Math.round(v));
  }
  out.push(to);
  return out;
};
const xs = lines(-ZONE, ZONE);
const zs = lines(-ZONE + 120, ZONE - 120);
const hedgeRun = (ax, az, bx, bz) => {
  const len = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / len;
  const dz = (bz - az) / len;
  const SEG = 9;
  const n = Math.floor(len / SEG);
  const gate = Math.floor(rnd() * n);
  for (let i = 0; i < n; i++) {
    const cx = ax + dx * (i + 0.5) * SEG;
    const cz = az + dz * (i + 0.5) * SEG;
    if (i === gate || rnd() < 0.16) continue; // the gate, and gaps worn through
    if (clear(cx, cz, 2)) continue;
    const along = SEG + 0.4;
    const h = 1.9 + rnd() * 0.7;
    const alongX = Math.abs(dx) > 0.5;
    box(cx, cz, alongX ? along : 1.8, h, alongX ? 1.8 : along, HEDGE, { cover: true });
    // Bushes on top and either side, and an oak or ash now and then.
    for (let k = 0; k < 2; k++) {
      const t = (rnd() - 0.5) * SEG;
      const side = (rnd() - 0.5) * 2.2;
      bushes.push([r2(cx + dx * t - dz * side), r2(cz + dz * t + dx * side), r2(1.2 + rnd() * 1.1)]);
    }
    if (rnd() < 0.12) trees.push({ x: Math.round(cx), z: Math.round(cz), r: 3 + Math.round(rnd() * 2), h: 10 + Math.round(rnd() * 7), k: 0 });
  }
};
for (const x of xs) for (let j = 0; j + 1 < zs.length; j++) hedgeRun(x + (rnd() - 0.5) * 12, zs[j], x + (rnd() - 0.5) * 12, zs[j + 1]);
for (const z of zs) for (let i = 0; i + 1 < xs.length; i++) hedgeRun(xs[i], z + (rnd() - 0.5) * 12, xs[i + 1], z + (rnd() - 0.5) * 12);
// Hedges lining the main road (with field gates) on both sides, outside the village.
for (const sx of [-1, 1])
  for (let z = -640; z < 640; z += 9) {
    if (Math.abs(z) < VILLAGE.hl + 20 || Math.abs(z - 260) < 20 || Math.abs(z + 260) < 20 || rnd() < 0.2) continue;
    box(sx * 11, z + 4.5, 1.6, 1.9 + rnd() * 0.6, 9.4, HEDGE, { cover: true });
    bushes.push([sx * (11 + (rnd() - 0.5) * 1.5), z + rnd() * 9, r2(1.2 + rnd())]);
  }

// ── The farmhouse (capture point) ─────────────────────────────────────────────────────────────
// Stone house, barn and walled yard, with a gap for the lane.
function ruin(cx, cz, w, d, h, color, door = "front") {
  const t = 0.5;
  const gap = 2;
  const wall = (x, z, ww, dd) => box(x, z, ww, h, dd, color, { cover: true });
  const withDoor = (z, sign) => {
    const seg = (w - gap) / 2;
    wall(cx - gap / 2 - seg / 2, z, seg, t);
    wall(cx + gap / 2 + seg / 2, z, seg, t);
    box(cx, z, gap, 0.8, t, color, { atTop: h });
    void sign;
  };
  if (door === "front") withDoor(cz + d / 2, 1);
  else wall(cx, cz + d / 2, w, t);
  if (door === "back") withDoor(cz - d / 2, -1);
  else wall(cx, cz - d / 2, w, t);
  wall(cx - w / 2, cz, t, d);
  wall(cx + w / 2, cz, t, d);
}
ruin(FARM.x - 22, FARM.z - 12, 14, 10, 4.2, "#a8a08e", "front");
ruin(FARM.x + 20, FARM.z - 14, 18, 12, 5.0, "#8a6e4e", "front");
ruin(FARM.x - 18, FARM.z + 18, 8, 7, 3.0, "#9c9283", "back");
// Yard wall with the lane gap.
for (let x = -40; x <= 40; x += 4) if (Math.abs(x) > 6) box(FARM.x + x, FARM.z + 34, 4, 1.3, 0.6, "#8e8676", { cover: true });
for (let x = -40; x <= 40; x += 4) if (Math.abs(x) > 6) box(FARM.x + x, FARM.z - 34, 4, 1.3, 0.6, "#8e8676", { cover: true });
// Hay bales, carts, a well.
for (const [x, z] of [[8, 12], [11, 14], [-6, 26], [28, 18], [30, 22]]) box(FARM.x + x, FARM.z + z, 1.6, 1.2, 1.2, "#c2a65a", { cover: true });
box(FARM.x - 4, FARM.z - 2, 1.8, 0.9, 1.8, "#7d7468", { cover: true, label: "Farmhouse" });
// Orchard behind the farm.
for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) trees.push({ x: FARM.x - 90 + i * 12 + Math.round(rnd() * 3), z: FARM.z - 10 + j * 12, r: 3, h: 6 + Math.round(rnd() * 2), k: 0 });

// ── The crossroads (capture point) ────────────────────────────────────────────────────────────
// A wayside cross, a bombed-out cottage on one corner, a stone wall and sandbags on another.
box(CROSSROADS.x + 7, CROSSROADS.z + 7, 0.3, 3.2, 0.3, "#d8d2c0", { label: "Crossroads" });
box(CROSSROADS.x + 7, CROSSROADS.z + 7, 1.4, 0.25, 0.3, "#d8d2c0", { atTop: 2.6 });
ruin(CROSSROADS.x - 20, CROSSROADS.z - 18, 10, 8, 3.2, "#a39a88", "back");
for (let k = 0; k < 6; k++) box(CROSSROADS.x + 12 + k * 3, CROSSROADS.z - 14, 3, 1.1, 0.7, "#8e8676", { cover: true });
for (let k = 0; k < 4; k++) box(CROSSROADS.x - 14 - k * 2.6, CROSSROADS.z + 13, 2.4, 0.9, 0.8, "#8f8463", { cover: true });
box(CROSSROADS.x + 16, CROSSROADS.z + 18, 2.2, 1.6, 4.5, "#4f4a3e", { cover: true }); // wrecked lorry

// ── The bridge (capture point): sandbag posts at both ends. ───────────────────────────────────
for (const sx of [-1, 1]) {
  const bx = BRIDGE.x + sx * 26;
  for (let k = -1; k <= 1; k += 2) box(bx, BRIDGE.z + k * 9, 0.8, 1.0, 4, "#8f8463", { cover: true });
  box(bx + sx * 4, BRIDGE.z + 12, 3, 1.0, 0.8, "#8f8463", { cover: true });
  box(bx + sx * 4, BRIDGE.z - 12, 3, 1.0, 0.8, "#8f8463", { cover: true });
}
box(BRIDGE.x - 30, BRIDGE.z + 16, 0.3, 2.4, 0.3, "#d8d2c0", { label: "Pont de la Vire" });

// ── The Channel: sea along the west edge, a beach, a dock for each side ───────────────────────
const coast = [];
for (let z = -3200; z <= 3200; z += 400) coast.push([Math.round(-1300 + 45 * Math.sin(z / 650) + 20 * Math.sin(z / 230)), z]);
const coastX = (z) => {
  for (let i = 0; i + 1 < coast.length; i++) {
    const [ax, az] = coast[i];
    const [bx, bz] = coast[i + 1];
    if (z >= az && z <= bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
  }
  return coast[0][0];
};
/** Sea or beach (sand runs 70 m inland). */
const atSea = (x, z, m = 0) => x < coastX(z) + 75 + m;
const sea = {
  name: "La Manche",
  coast,
  shelfDepthM: 11,
  shelfM: 260,
  maxDepthM: 42,
  docks: [
    { team: 0, x: Math.round(coastX(900)), z: 900, yaw: Math.PI / 2 },
    { team: 1, x: Math.round(coastX(-900)), z: -900, yaw: Math.PI / 2 },
  ],
};

// ── The Atlantic Wall (user request: Normandy is a beach assault) ─────────────────────────────
// The attackers come ashore in landing craft along the lanes; the defenders (Germany) hold a
// line of concrete bunkers, machine-gun nests and sandbagged trenches on the dunes behind the
// sand, with steel hedgehogs on the beach. Everything is built from boxes (colliders + cover).
// DESIGN-NOTE: the beach front runs z = -480…480 (the stretch facing the bocage zone); the two
// docks at z = ±900 stay outside it.
const CONCRETE = "#9c988d";
const SANDBAG = "#a89a72";
const STEEL = "#3b3a37";
const DUNE = (z) => coastX(z) + 92;
const fortObjects = [];
const fbox = (x, z, w, h, d, color, extra = {}) => {
  const o = { type: "box", pos: [r2(x), extra.y ?? 0, r2(z)], size: [r2(w), r2(h), r2(d)], color, cover: true, ...extra };
  delete o.y;
  fortObjects.push(o);
};
/** A pillbox facing the sea (-x): a firing slit 1.0–1.75 m up, a doorway in the back wall. */
const bunker = (z, label) => {
  const x = DUNE(z) + 4;
  const W = 0.8; // wall thickness
  const hx = 2.8, hz = 3.6; // half outer size
  fbox(x - hx + W / 2, z, W, 1.0, hz * 2, CONCRETE); // front wall under the slit
  fbox(x - hx + W / 2, z, W, 0.55, hz * 2, CONCRETE, { atTop: 2.3 }); // over the slit
  fbox(x - hx + W / 2, z - hz + 0.6, W, 1.3, 1.2, CONCRETE, { y: 1.0 }); // slit ends
  fbox(x - hx + W / 2, z + hz - 0.6, W, 1.3, 1.2, CONCRETE, { y: 1.0 });
  fbox(x, z - hz + W / 2, hx * 2, 2.3, W, CONCRETE); // side walls
  fbox(x, z + hz - W / 2, hx * 2, 2.3, W, CONCRETE);
  fbox(x + hx - W / 2, z - 1.9, W, 2.3, 2.6, CONCRETE); // back wall, doorway in the middle
  fbox(x + hx - W / 2, z + 1.9, W, 2.3, 2.6, CONCRETE);
  fbox(x, z, hx * 2 + 0.6, 0.7, hz * 2 + 0.6, CONCRETE, { y: 2.3, label });
  return { x: x - 0.9, z };
};
/** A ring of sandbags open at the back, a machine gun in it. */
const mgNest = (z) => {
  const x = DUNE(z) - 2;
  fbox(x - 1.8, z, 0.9, 1.05, 4.4, SANDBAG);
  fbox(x, z - 2.2, 3.6, 1.05, 0.9, SANDBAG, { rotY: 0.35 });
  fbox(x, z + 2.2, 3.6, 1.05, 0.9, SANDBAG, { rotY: -0.35 });
  return { x: x - 0.4, z };
};
/** A Czech hedgehog: three steel beams (two crossed, one upright). */
const hedgehog = (x, z, a) => {
  fortObjects.push({ type: "box", pos: [r2(x), 0, r2(z)], size: [2.4, 0.25, 0.25], color: STEEL, rotY: r2(a) });
  fortObjects.push({ type: "box", pos: [r2(x), 0, r2(z)], size: [0.25, 0.25, 2.4], color: STEEL, rotY: r2(a) });
  fortObjects.push({ type: "box", pos: [r2(x), 0, r2(z)], size: [0.25, 1.5, 0.25], color: STEEL, rotY: r2(a + 0.8) });
};
const LANES = [-330, -110, 110, 330];
const bunkers = [-420, -220, 0, 220, 420].map((z, k) => bunker(z, `Bunker WN-${60 + k}`));
const nests = [-320, -110, 110, 320].map(mgNest);
// Sandbagged trench parapet along the dunes, broken every 40 m to get through.
for (let z = -470; z < 470; z += 40) {
  if (bunkers.some((b) => Math.abs(b.z - (z + 15)) < 14) || nests.some((n) => Math.abs(n.z - (z + 15)) < 10)) continue;
  fbox(DUNE(z + 15) - 4, z + 15, 0.9, 1.1, 28, SANDBAG, { rotY: 0 });
}
// Hedgehogs on the sand, clear of the landing lanes.
for (let z = -480; z <= 480; z += 14) {
  if (LANES.some((l) => Math.abs(l - z) < 22)) continue;
  for (const off of [18, 38, 58]) hedgehog(coastX(z) + off + rnd() * 6, z + (rnd() - 0.5) * 6, rnd() * Math.PI);
}
objects.push(...fortObjects);
const assault = {
  defender: "germany",
  lanes: LANES.map((z) => ({ start: [Math.round(coastX(z) - 1150), z], beach: [Math.round(coastX(z) + 4), z] })),
  // Where attackers go once ashore: through the gaps in the wire, then inland.
  exits: [[DUNE(-330) + 30, -330], [DUNE(-110) + 30, -110], [DUNE(110) + 30, 110], [DUNE(330) + 30, 330]].map(([x, z]) => [Math.round(x), z]),
  // The defending player's squad starts behind the middle bunker, facing the sea (yaw π/2 = -x).
  defendSpawn: { pos: [Math.round(DUNE(0) + 14), 0, 12], yaw: r2(Math.PI / 2) },
};
const garrison = [
  ...bunkers.map((b) => ({ team: 1, side: "defend", x: r2(b.x), z: b.z, yaw: Math.PI / 2, count: 2, role: "heavy" })),
  ...nests.map((n) => ({ team: 1, side: "defend", x: r2(n.x), z: n.z, yaw: Math.PI / 2, count: 1, role: "heavy" })),
  ...[-280, -170, -50, 50, 170, 280].map((z) => ({ team: 1, side: "defend", x: r2(DUNE(z) - 3), z, yaw: Math.PI / 2, count: 2 })),
];

// ── Woods outside the bocage, and bushes ──────────────────────────────────────────────────────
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
const woodiness = (x, z) => noise(x / 380, z / 380) * 0.65 + noise(x / 110 + 30, z / 110) * 0.35;
const airfield = (x, z) => Math.abs(x) < 170 && Math.abs(Math.abs(z) - 2000) < 560;
const inZone = (x, z) => Math.abs(x) < ZONE + 20 && Math.abs(z) < ZONE + 20;
for (let i = 0; i < 40000 && trees.length < 5200; i++) {
  const x = Math.round((rnd() - 0.5) * 5600);
  const z = Math.round((rnd() - 0.5) * 5600);
  const w = woodiness(x, z) + (inZone(x, z) ? -0.12 : 0.08);
  if (w < 0.55 || rnd() > (w - 0.5) * 2.2) continue;
  if (airfield(x, z) || clear(x, z, 6) || (inZone(x, z) && rnd() < 0.85)) continue;
  if (atSea(x, z, 8) || (atSea(x, z, 40) && Math.abs(z) < 520)) continue;
  trees.push({ x, z, r: 3 + Math.round(rnd() * 3), h: 9 + Math.round(rnd() * 9), k: w > 0.7 && rnd() < 0.4 ? 1 : 0 });
}
// Pines on the hills.
for (const h of hills)
  for (let i = 0; i < 60; i++) {
    const a = rnd() * Math.PI * 2;
    const d = (0.35 + rnd() * 0.6) * h.r;
    trees.push({ x: Math.round(h.x + Math.cos(a) * d), z: Math.round(h.z + Math.sin(a) * d), r: 2 + Math.round(rnd() * 2), h: 8 + Math.round(rnd() * 6), k: 1 });
  }
for (let i = 0; i < 20000 && bushes.length < 9000; i++) {
  const x = Math.round((rnd() - 0.5) * 5000);
  const z = Math.round((rnd() - 0.5) * 5000);
  const w = woodiness(x, z);
  if (rnd() > 0.2 + Math.max(0, 0.6 - Math.abs(w - 0.55) * 3)) continue;
  if (airfield(x, z) || nearRoad(x, z, 3) || nearRiver(x, z, 2) || inVillage(x, z, 0) || nearCamp(x, z, 0)) continue;
  if (atSea(x, z, 4) || (atSea(x, z, 30) && Math.abs(z) < 520)) continue;
  bushes.push([x, z, r2(0.8 + rnd() * 1.4)]);
}

// ── Sides ─────────────────────────────────────────────────────────────────────────────────────
const face = (x, z, tx = 0, tz = 0) => Math.round(Math.atan2(-(tx - x), -(tz - z)) * 1000) / 1000;
const nest = (x, z, label) => ({ x, z, yaw: face(x, z), label });

const map = {
  id: "normandy",
  name: "Normandy Bocage",
  size: 6000,
  groundColor: "#56693a",
  spawn: { pos: [-5, 0, 694], yaw: 0 },
  defaultDropZone: [170, 420],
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
  trees,
  mountains: hills,
  sniperNests: [
    nest(-640, 560, "Hill 30 — summit"),
    nest(-560, 500, "Hill 30 — south slope"),
    nest(-470, 120, "Hedgerow corner (low)"),
    nest(250, 300, "Orchard hedge (low)"),
  ],
  water: [],
  sea,
  rivers,
  crossings,
  roads,
  bushes,
  noDrop: [{ x: 0, z: -650, r: 220, label: "Enemy camp" }],
  town: { x: VILLAGE.x, z: VILLAGE.z, seed: 23, name: "Saint-Martin", halfLength: VILLAGE.hl, halfWidth: VILLAGE.hw },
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
  camps: [
    { team: 0, x: 0, z: 700, yaw: 0, label: "Friendly camp", route: [[0, 640], [0, 600]] },
    { team: 1, x: 0, z: -700, yaw: Math.PI, label: "Enemy camp", route: [[0, -640], [0, -600]] },
  ],
  objectives: [
    { id: "A", name: "Crossroads", x: CROSSROADS.x, z: CROSSROADS.z, r: 30 },
    { id: "B", name: "Village church", x: VILLAGE.x, z: VILLAGE.z, r: 32 },
    { id: "C", name: "Bridge", x: BRIDGE.x, z: BRIDGE.z, r: 30 },
    { id: "D", name: "Farmhouse", x: FARM.x, z: FARM.z, r: 34 },
  ],
  assault,
  npcs: [
    { team: 1, side: "defend", x: 640, z: -560, yaw: face(640, -560), count: 1, role: "sniper" },
    { team: 1, side: "defend", x: 560, z: -500, yaw: face(560, -500), count: 1, role: "sniper" },
    { team: 1, side: "defend", x: -20, z: -200, yaw: Math.PI, count: 4 },
    { team: 1, side: "defend", x: 24, z: -230, yaw: Math.PI, count: 4 },
    { team: 1, side: "defend", x: -330, z: -300, yaw: Math.PI, count: 3 },
    { team: 1, side: "defend", x: 300, z: -120, yaw: Math.PI, count: 3 },
    { team: 1, side: "defend", x: -150, z: -330, yaw: Math.PI, count: 2 },
    // The landing force: comes ashore in landing craft and pushes inland.
    ...assault.exits.map(([x, z]) => ({ team: 0, side: "attack", x, z, yaw: -Math.PI / 2, count: 4 })),
    { team: 0, side: "attack", x: CROSSROADS.x, z: CROSSROADS.z, yaw: -Math.PI / 2, count: 3 },
    { team: 0, side: "attack", x: FARM.x, z: FARM.z, yaw: -Math.PI / 2, count: 3 },
    // The Atlantic Wall's garrison.
    ...garrison,
  ],
  enemyDrops: [{ from: [0, -2600], dz: [160, 460] }, { from: [-2000, -1600], dz: [-220, 480] }],
  targetPlanes: [
    { centre: [0, 320, -350], radius: 450 },
    { centre: [150, 520, -700], radius: 650 },
  ],
};
mkdirSync(new URL("../public/maps/normandy/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/maps/normandy/map.json", import.meta.url), JSON.stringify(map));
console.log(`objects ${objects.length} (hedge ${objects.filter((o) => o.color === HEDGE).length}), trees ${trees.length}, bushes ${bushes.length}`);
