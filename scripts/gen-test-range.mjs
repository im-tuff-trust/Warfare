// Generates public/maps/test_range/map.json. Run: node scripts/gen-test-range.mjs
import { writeFileSync } from "node:fs";

const objects = [];
const box = (x, z, w, h, d, color, extra = {}) => objects.push({ type: "box", pos: [x, 0, z], size: [w, h, d], color, ...extra });

// Sandbag line in front of the spawn.
for (let i = -3; i <= 3; i++) box(i * 2.2, -6, 2, 0.9, 0.7, "#8f8463", { cover: true });
// Low walls / crates around the spawn yard.
box(-8, 2, 0.4, 1.1, 6, "#7d7468", { cover: true });
box(8, 2, 0.4, 1.1, 6, "#7d7468", { cover: true });
const crates = [[-4, 4], [5, 6], [-12, -10], [12, -14], [3, -20], [-6, -32], [10, -45]];
for (const [x, z] of crates) box(x, z, 1.2, 1.2, 1.2, "#6b5233", { cover: true });

// Firing lane distance posts.
for (const d of [25, 50, 100, 150, 200]) box(-20, -d, 0.3, 2.5, 0.3, "#d8d2c0", { label: `${d} m` });

// Mid-field cover for the squad.
for (const [x, z] of [[-10, -60], [9, -66], [-3, -82], [14, -88], [-14, -112]]) box(x, z, 2.6, 1.1, 0.8, "#8f8463", { cover: true });

// Cover for some targets.
box(6, -48, 3, 1, 0.8, "#8f8463", { cover: true });
box(-6, -98, 3, 1, 0.8, "#8f8463", { cover: true });

// Ruined buildings: four walls with a door gap, no roof (placeholder until M7 art).
function building(cx, cz, w, d, h, color) {
  const t = 0.4;
  box(cx, cz - d / 2, w, h, t, color); // back
  box(cx - w / 2, cz, t, h, d, color); // left
  box(cx + w / 2, cz, t, h, d, color); // right
  const gap = 1.6;
  const seg = (w - gap) / 2;
  box(cx - gap / 2 - seg / 2, cz + d / 2, seg, h, t, color); // front left
  box(cx + gap / 2 + seg / 2, cz + d / 2, seg, h, t, color); // front right
  box(cx, cz + d / 2, gap, 0.6, t, color, { atTop: h }); // lintel
}
building(-35, -20, 10, 8, 3.2, "#a39a88");
building(38, -35, 8, 10, 3.6, "#9c9283");
building(-40, -70, 12, 9, 3.0, "#a8a08e");
building(30, -110, 9, 9, 3.4, "#978d7e");

// Hedgerow strips (bocage feel).
for (let x = -90; x <= 90; x += 6) if (Math.abs(x) > 26) box(x, -140, 6, 2.2, 1.6, "#3f5a2c", { cover: true });

// Tank gunnery lane beyond the hedgerow (M4): distance posts and some hard cover.
for (const d of [200, 300, 400, 500]) box(-34, -d, 0.4, 3, 0.4, "#d8d2c0", { label: `${d} m` });
// (The old hard cover here is now the town of Villers-la-Croix: see `town`.)
// Low earth ramp to test driving over obstacles.
box(-40, -35, 10, 0.35, 6, "#6b6a4a");

// (No perimeter berms: the battlefield runs on into forest and farmland.)

// M10: the range dummies are gone; real squads hold the field (see `npcs`). The list stays for
// maps that want static targets.
const dummies = [];

// A wood west of the range: deterministic scatter.
const trees = [];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 60; i++) {
  const a = rnd() * Math.PI * 2;
  const r = Math.sqrt(rnd()) * 110;
  trees.push({ x: Math.round(-250 + Math.cos(a) * r * 1.4), z: Math.round(60 + Math.sin(a) * r), r: 3 + Math.round(rnd() * 3), h: 9 + Math.round(rnd() * 7) });
}

// Two hills on the flanks, overlooking the range: sniper country.
const mountains = [
  { x: -470, z: -320, r: 190, h: 95, seed: 3, label: "Hill 95" },
  { x: 430, z: -290, r: 210, h: 115, seed: 5, label: "Hill 115" },
];
const face = (x, z, tx = 0, tz = -250) => Math.round(Math.atan2(-(tx - x), -(tz - z)) * 1000) / 1000;
const nest = (x, z, label) => ({ x, z, yaw: face(x, z), label });
const sniperNests = [
  nest(-470, -320, "Hill 95 — summit"),
  nest(-372, -298, "Hill 95 — east ledge"),
  nest(430, -290, "Hill 115 — summit"),
  nest(328, -268, "Hill 115 — west ledge"),
  nest(-160, 10, "Wood edge (low)"),
];

// Rivers: one across the field between the lines (bridge on the lane, fords either side), a
// tributary from the north-west past Hill 95 and one from the east.
const rivers = [
  {
    name: "Ourthe",
    width: 22,
    depth: 2.4,
    points: [[-2600, -120], [-1400, -60], [-760, -90], [-560, -110], [-320, -150], [-150, -184], [0, -188], [150, -180], [300, -112], [480, -60], [700, -40], [1400, 0], [2600, 60]],
  },
  { name: "Aisne brook", width: 14, depth: 1.8, points: [[-1000, -2600], [-900, -1500], [-780, -800], [-720, -420], [-700, -200], [-760, -90]] },
  { name: "Mill stream", width: 16, depth: 2.0, points: [[2400, 1800], [1400, 1200], [900, 700], [700, 200], [700, -40]] },
];
const crossings = [
  { x: 0, z: -188, r: 9, kind: "bridge", yaw: 0 },
  { x: 150, z: -180, r: 14, kind: "ford" },
  { x: -200, z: -176, r: 12, kind: "ford" },
  { x: -720, z: -420, r: 12, kind: "ford" },
  { x: 900, z: 700, r: 8, kind: "bridge", yaw: 0.9 },
];
// Densified river polylines for keeping trees out of the water.
const riverPts = rivers.flatMap((r) => {
  const out = [];
  for (let i = 0; i + 1 < r.points.length; i++) {
    const [ax, az] = r.points[i];
    const [bx, bz] = r.points[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 15);
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, r.width / 2]);
  }
  return out;
});
const nearRiver = (x, z, m) => riverPts.some(([px, pz, h]) => Math.abs(px - x) < h + m && Math.abs(pz - z) < h + m && Math.hypot(px - x, pz - z) < h + m);

// Forests and bushes everywhere except the open lane, the camps, the airstrip, the hills
// (they have their own pines) and the water. Value noise decides where the woods are thick.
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
const woodiness = (x, z) => noise(x / 420, z / 420) * 0.65 + noise(x / 120 + 50, z / 120) * 0.35;
const blocked = (x, z, m) =>
  (Math.abs(x) < 75 && z > -580 && z < 180) || // the lane, the range and both camps
  (Math.abs(x) < 230 && z > -480 && z < -200) || // the town
  (Math.abs(x) < 200 && z < -2450) || // enemy airbase
  Math.hypot(x, z - 60) < 110 ||
  Math.hypot(x, z + 500) < 120 ||
  (Math.abs(x) < 160 && z > 1750 && z < 3000) || // airstrip
  Math.hypot(x + 470, z + 320) < 200 ||
  Math.hypot(x - 430, z + 290) < 220 ||
  Math.hypot(x - 60, z - 120) < 90 || // drop zones
  Math.hypot(x + 120, z - 220) < 90 ||
  Math.hypot(x + 320, z + 150) < 55 ||
  nearRiver(x, z, m);
const bushes = [];
for (let i = 0; i < 26000 && trees.length < 4200; i++) {
  const x = Math.round((rnd() - 0.5) * 5200);
  const z = Math.round(-2700 + rnd() * 4700);
  const w = woodiness(x, z);
  if (w < 0.55 || rnd() > (w - 0.5) * 2.2) continue;
  if (blocked(x, z, 6)) continue;
  trees.push({ x, z, r: 3 + Math.round(rnd() * 3), h: 9 + Math.round(rnd() * 9), k: w > 0.68 && rnd() < 0.6 ? 1 : 0 });
}
for (let i = 0; i < 30000 && bushes.length < 7000; i++) {
  const x = Math.round((rnd() - 0.5) * 5200);
  const z = Math.round(-2700 + rnd() * 4700);
  const w = woodiness(x, z);
  // Thickest at wood edges and along hedges, but some everywhere (even near the lane).
  if (rnd() > 0.25 + Math.max(0, 0.6 - Math.abs(w - 0.55) * 3)) continue;
  const lane = Math.abs(x) < 75 && z > -580 && z < 180;
  if (lane ? Math.abs(x) < 25 || rnd() < 0.7 : blocked(x, z, 2)) continue;
  if (nearRiver(x, z, 1)) continue;
  bushes.push([x, z, Math.round((0.8 + rnd() * 1.4) * 10) / 10]);
}

const map = {
  id: "test_range",
  name: "Proving Ground",
  // Big enough for the airstrip 2.4–2.9 km behind the range (README §5.3).
  size: 7000,
  groundColor: "#5b6b3a",
  // Everyone starts at their camp and moves up (README §10).
  spawn: { pos: [-5, 0, 54], yaw: 0 },
  objects,
  dummies,
  // team 0 = the player's nation (index into its roster), team 1 = enemy target tanks.
  // `pos` is where a vehicle starts (its camp's vehicle park); AI crews then drive to `post`.
  vehicles: [
    { team: 0, pos: [-4, 0, 105], yaw: 0 },
    { team: 0, ai: true, index: 1, pos: [4, 0, 105], yaw: 0, post: [22, -75], postYaw: 0 },
    // Enemy armour faces the friendly side (yaw PI points the front at +Z).
    { team: 1, index: 3, pos: [-4, 0, -545], yaw: Math.PI, post: [-4, -228], postYaw: Math.PI },
    { team: 1, index: 1, pos: [4, 0, -545], yaw: Math.PI, post: [6, -318], postYaw: Math.PI / 2 },
    { team: 1, index: 0, pos: [-4, 0, -531], yaw: Math.PI, post: [-6, -420], postYaw: Math.PI },
    { team: 1, index: 4, pos: [4, 0, -531], yaw: Math.PI, post: [60, -465], postYaw: Math.PI + 0.3 },
    // Machine-gun tankettes: infantry support on both sides.
    { team: 0, ai: true, tankette: true, pos: [-4, 0, 92], yaw: 0, post: [-45, -40], postYaw: 0 },
    { team: 1, tankette: true, pos: [-14, 0, -545], yaw: Math.PI, post: [3, -270], postYaw: Math.PI },
    { team: 1, tankette: true, pos: [4, 0, -517], yaw: Math.PI, post: [-3, -390], postYaw: Math.PI },
    // SPAAGs: one covering each camp, one at each airbase.
    { team: 0, ai: true, aa: true, pos: [12, 0, 105], yaw: 0, post: [-28, 60], postYaw: 0 },
    { team: 0, ai: true, aa: true, pos: [45, 0, 2560], yaw: 0, post: [45, 2560], postYaw: 0 },
    { team: 1, aa: true, pos: [12, 0, -545], yaw: Math.PI, post: [30, -495], postYaw: Math.PI },
    { team: 1, aa: true, pos: [-45, 0, -3220], yaw: Math.PI, post: [-45, -3220], postYaw: Math.PI },
  ],
  // Runway heads north (-Z) toward the range; the service pad sits at its south end.
  airstrip: {
    runway: { x: 0, z: 2350, length: 900, width: 32, yaw: 0 },
    pad: { x: 0, z: 2860, radius: 40 },
    planeSpawn: { pos: [0, 0, 2860], yaw: 0 },
    pilotSpawn: { pos: [6, 0, 2864], yaw: 0 },
  },
  // M9: a wood and a pond west of the range (paratroopers landing in them get hurt), and the
  // enemy positions where the player may not pick a drop zone.
  trees,
  mountains,
  sniperNests,
  water: [{ x: -320, z: -150, r: 45 }],
  rivers,
  crossings,
  bushes,
  noDrop: [
    { x: 0, z: -380, r: 220, label: "Enemy armour" },
  ],
  // Field camps (README §10): soldiers and crews who die come back here and move up again.
  // The town in the middle of the battlefield, just north of the bridge (README §8).
  town: { x: 0, z: -330, seed: 11, name: "Villers-la-Croix", halfLength: 120, halfWidth: 205 },
  // Both air forces fly from their own airbase; the supply dumps beside each runway keep them
  // flying (the friendly runway is the player's airstrip above).
  airbases: [
    {
      team: 0,
      runway: { x: 0, z: 2350, length: 900, width: 32, yaw: 0 },
      start: [0, 2770],
      heading: 0,
      dumps: [{ x: -70, z: 2660, kind: "fuel" }, { x: 70, z: 2660, kind: "ammo" }, { x: -70, z: 2420, kind: "ammo" }, { x: 70, z: 2420, kind: "fuel" }],
    },
    {
      team: 1,
      runway: { x: 0, z: -3000, length: 900, width: 32, yaw: 0 },
      pad: { x: 0, z: -3465, radius: 40 },
      start: [0, -3400],
      heading: Math.PI,
      dumps: [{ x: -70, z: -3340, kind: "fuel" }, { x: 70, z: -3340, kind: "ammo" }, { x: -70, z: -3100, kind: "ammo" }, { x: 70, z: -3100, kind: "fuel" }],
    },
  ],
  camps: [
    { team: 0, x: 0, z: 60, yaw: 0, label: "Friendly camp" },
    { team: 1, x: 0, z: -500, yaw: Math.PI, label: "Enemy camp", route: [[0, -150], [0, -128]] },
  ],
  // Capture points (README §2): the ruins we hold, the bridge and the west ford between the
  // lines, and the town square the enemy holds.
  objectives: [
    { id: "A", name: "Ruins", x: -12, z: -62, r: 28, owner: 0 },
    { id: "B", name: "Bridge", x: 0, z: -188, r: 26 },
    { id: "C", name: "West ford", x: -200, z: -176, r: 26 },
    { id: "D", name: "Town square", x: 0, z: -330, r: 30, owner: 1 },
  ],
  // AI infantry squads: they start at their side's camp, move up to their post, fight, and come
  // back at the camp when killed.
  npcs: [
    // Enemy snipers in hides on the far slopes of both hills, watching the range.
    { team: 1, x: 468, z: -372, yaw: face(468, -372, 0, -100), count: 1, role: "sniper" },
    { team: 1, x: -438, z: -402, yaw: face(-438, -402, 0, -100), count: 1, role: "sniper" },
    // Enemy: the hedgerow line and the ground in front of their armour.
    { team: 1, x: -14, z: -150, yaw: Math.PI, count: 4 },
    { team: 1, x: 32, z: -150, yaw: Math.PI, count: 4 },
    { team: 1, x: 0, z: -205, yaw: Math.PI, count: 3 },
    { team: 1, x: -5, z: -262, yaw: Math.PI, count: 2 },
    { team: 1, x: 34, z: -378, yaw: Math.PI, count: 2 },
    // Friendly: the ruins and mid-field cover.
    { team: 0, x: -40, z: -70, yaw: 0, count: 3 },
    { team: 0, x: 30, z: -110, yaw: 0, count: 3 },
    { team: 0, x: 38, z: -35, yaw: 0, count: 2 },
    { team: 0, x: -10, z: -62, yaw: 0, count: 2 },
  ],
  // Enemy paratroopers fly in from the north and drop behind the friendly line (M9).
  enemyDrops: [{ from: [0, -3000], dz: [60, 120] }, { from: [-2500, -2000], dz: [-120, 220] }],
  // Enemy target planes circling over the range (M7).
  targetPlanes: [
    { centre: [0, 320, -500], radius: 450 },
    { centre: [150, 520, -900], radius: 650 },
  ],
};
writeFileSync(new URL("../public/maps/test_range/map.json", import.meta.url), JSON.stringify(map, null, 1));
console.log(`objects: ${objects.length}, dummies: ${dummies.length}`);
