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

// Perimeter berms.
box(0, 160, 320, 3, 4, "#6e6a4f");
box(0, -260, 320, 3, 4, "#6e6a4f");
box(-160, -50, 4, 3, 420, "#6e6a4f");
box(160, -50, 4, 3, 420, "#6e6a4f");

const dummies = [
  { pos: [-3, 0, -15], yaw: 0 },
  { pos: [3, 0, -15], yaw: 0 },
  { pos: [0, 0, -25], yaw: 0 },
  { pos: [-8, 0, -25], yaw: 0.6 },
  { pos: [0, 0, -40], yaw: 0, moving: { axis: "x", range: 8 } },
  { pos: [6, 0, -50], yaw: 0, stance: "crouch" },
  { pos: [-10, 0, -50], yaw: -0.4 },
  { pos: [0, 0, -75], yaw: 0, moving: { axis: "x", range: 12 } },
  { pos: [-6, 0, -100], yaw: 0, stance: "crouch", hostile: "semiRifle" },
  { pos: [5, 0, -100], yaw: 0 },
  { pos: [8, 0, -128], yaw: 0, stance: "crouch", hostile: "lmg" },
  { pos: [0, 0, -150], yaw: 0, moving: { axis: "x", range: 15 } },
  { pos: [-4, 0, -200], yaw: 0 },
  { pos: [4, 0, -200], yaw: 0, stance: "prone" },
  { pos: [-35, 0, -22], yaw: 0.3, hostile: "smg" },
  { pos: [38, 0, -36], yaw: -0.5, stance: "crouch" },
];

const map = {
  id: "test_range",
  name: "Proving Ground",
  size: 600,
  groundColor: "#5b6b3a",
  spawn: { pos: [0, 0, 8], yaw: 0 },
  objects,
  dummies,
};
writeFileSync(new URL("../public/maps/test_range/map.json", import.meta.url), JSON.stringify(map, null, 1));
console.log(`objects: ${objects.length}, dummies: ${dummies.length}`);
