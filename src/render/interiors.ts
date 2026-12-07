import * as THREE from "three";
import type { BoatDef } from "../data/boats";
import type { HeliDef } from "../data/helicopters";
import type { NationId } from "../data/nations";
import type { PlaneDef } from "../data/planes";
import type { TankDims } from "../data/tanks";

/**
 * Vehicle interiors you can walk around in (user request: "add interior for each vehicle, and you
 * should be able to freely move in it"). Built procedurally from each vehicle's own proportions,
 * in the vehicle model's local frame (-Z forward, Y up), and attached to the model so it moves,
 * pitches and rolls with it. Hidden except while the player is inside.
 *
 *   tank        the fighting compartment: driver's and radio operator's seats, the gun breech
 *               under the turret, ammunition racks, periscopes, the engine bulkhead
 *   plane       the cockpit: seat, instrument panel, stick, throttle quadrant (a transport or
 *               glider: the cabin with its benches)
 *   helicopter  the cabin: pilots' seats and panel, benches, the door gun, open side doors
 *   boats       below decks: crew quarters, galley, engine room (a submarine: torpedo room,
 *               control room with the periscopes, diesels; a destroyer: magazine, mess, boilers,
 *               turbines). A landing craft is all open well deck.
 *
 * Walking is 2-D on one floor: `rooms` are where you can stand (their top is the ceiling there)
 * and `solids` are fittings you walk around.
 */
export interface Interior {
  group: THREE.Group;
  /** Floor height (local). */
  floorY: number;
  /** Walkable volumes (local): x/z extent, y up to the ceiling. */
  rooms: THREE.Box3[];
  /** Fittings in the way (local x/z extent). */
  solids: THREE.Box3[];
  /** Where you appear (local, on the floor) and which way you face (local yaw). */
  spawn: THREE.Vector3;
  spawnYaw: number;
  /** Standing eye height above the floor (lower in a cockpit or a tank). */
  eye: number;
  /** A closed space: the sea and sky outside can't be seen (the sea is hidden while inside). */
  closed: boolean;
  /** Where you are, for the HUD. */
  name: string;
}

// ── Geometry helpers ──────────────────────────────────────────────────────

type Part = THREE.BufferGeometry;

function colorize(g: THREE.BufferGeometry, color: number, shade = 1): Part {
  const ni = g.index ? g.toNonIndexed() : g;
  if (ni.getAttribute("uv")) ni.deleteAttribute("uv");
  const n = ni.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(color).multiplyScalar(shade);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ni.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return ni;
}

function merge(parts: Part[]): THREE.BufferGeometry {
  let n = 0;
  for (const p of parts) n += p.getAttribute("position").count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    const c = p.getAttribute("position").count;
    pos.set(p.getAttribute("position").array as Float32Array, o * 3);
    nor.set(p.getAttribute("normal").array as Float32Array, o * 3);
    col.set(p.getAttribute("color").array as Float32Array, o * 3);
    o += c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** One quad facing `normal` (corners in order). */
function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number): Part {
  const g = new THREE.BufferGeometry();
  const p = [a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]);
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return colorize(g, color);
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Inward-facing walls of a room. `windows`: a gap band [y0, y1] cut along the named walls (bridge
 * windows, vision slits); `open`: walls (or the roof) left out entirely; `hole`: a rectangle cut
 * out of the ceiling (the turret ring). Floor darker, ceiling lighter.
 */
function room(
  x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
  colors: { wall: number; floor: number; ceiling: number },
  opts: { open?: ("left" | "right" | "front" | "back" | "roof")[]; windows?: { walls: ("left" | "right" | "front" | "back")[]; y0: number; y1: number }; hole?: [number, number, number, number] } = {},
): Part[] {
  const out: Part[] = [];
  const open = new Set(opts.open ?? []);
  // Floor (facing up).
  out.push(quad(v3(x0, y0, z1), v3(x1, y0, z1), v3(x1, y0, z0), v3(x0, y0, z0), colors.floor));
  // Ceiling (facing down), possibly with a hole.
  if (!open.has("roof")) {
    const ceil = (ax: number, bx: number, az: number, bz: number) => out.push(quad(v3(ax, y1, az), v3(bx, y1, az), v3(bx, y1, bz), v3(ax, y1, bz), colors.ceiling));
    if (opts.hole) {
      const [hx0, hx1, hz0, hz1] = opts.hole;
      ceil(x0, x1, z0, hz0);
      ceil(x0, x1, hz1, z1);
      ceil(x0, hx0, hz0, hz1);
      ceil(hx1, x1, hz0, hz1);
    } else ceil(x0, x1, z0, z1);
  }
  const win = opts.windows;
  const wall = (name: "left" | "right" | "front" | "back", corners: (ya: number, yb: number) => [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]) => {
    if (open.has(name)) return;
    const bands: [number, number][] = win && win.walls.includes(name) ? [[y0, win.y0], [win.y1, y1]] : [[y0, y1]];
    for (const [ya, yb] of bands) if (yb - ya > 0.01) out.push(quad(...corners(ya, yb), colors.wall));
  };
  // Each wall faces into the room.
  wall("left", (ya, yb) => [v3(x0, ya, z0), v3(x0, ya, z1), v3(x0, yb, z1), v3(x0, yb, z0)]);
  wall("right", (ya, yb) => [v3(x1, ya, z1), v3(x1, ya, z0), v3(x1, yb, z0), v3(x1, yb, z1)]);
  wall("front", (ya, yb) => [v3(x1, ya, z0), v3(x0, ya, z0), v3(x0, yb, z0), v3(x1, yb, z0)]);
  wall("back", (ya, yb) => [v3(x0, ya, z1), v3(x1, ya, z1), v3(x1, yb, z1), v3(x0, yb, z1)]);
  return out;
}

const box = (color: number, w: number, h: number, d: number, x: number, y: number, z: number) => colorize(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const cylY = (color: number, r: number, h: number, x: number, y: number, z: number, seg = 12) => colorize(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z), color);
const cylZ = (color: number, r: number, len: number, x: number, y: number, z: number, seg = 12) =>
  colorize(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z), color);
const cylX = (color: number, r: number, len: number, x: number, y: number, z: number, seg = 12) =>
  colorize(new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z), color);
const torusY = (color: number, r: number, t: number, x: number, y: number, z: number) => colorize(new THREE.TorusGeometry(r, t, 5, 18).rotateX(Math.PI / 2).translate(x, y, z), color);

/** A round gauge on a panel facing -z... or +z (`facing`). */
function gauge(x: number, y: number, z: number, r = 0.035, facing = 1): Part[] {
  return [
    colorize(new THREE.CylinderGeometry(r, r, 0.01, 12).rotateX(Math.PI / 2).translate(x, y, z), 0x101010),
    colorize(new THREE.TorusGeometry(r, 0.005, 4, 12).translate(x, y, z + 0.006 * facing), 0xd8d4c4),
  ];
}

/** A solid fitting: geometry plus its footprint for walking around. */
class Fit {
  parts: Part[] = [];
  solids: THREE.Box3[] = [];
  add(...p: Part[]) {
    this.parts.push(...p);
    return this;
  }
  /** A box that's in the way. */
  block(color: number, w: number, h: number, d: number, x: number, y: number, z: number) {
    this.parts.push(box(color, w, h, d, x, y, z));
    this.solids.push(new THREE.Box3(v3(x - w / 2, y - h / 2, z - d / 2), v3(x + w / 2, y + h / 2, z + d / 2)));
    return this;
  }
  solid(x0: number, x1: number, z0: number, z1: number) {
    this.solids.push(new THREE.Box3(v3(x0, -1e3, z0), v3(x1, 1e3, z1)));
    return this;
  }
}

/** Interior paint by nation (German ivory, US and British white, Soviet green, French grey). */
const PAINT: Record<NationId, number> = { germany: 0xd8d0b8, usa: 0xe2dfd4, uk: 0xd9d7cc, ussr: 0x8a9876, france: 0xb0b2a6 };
const FLOOR = 0x3c3c38;
const STEEL = 0x55585c;
const DARK = 0x26282a;
const BRASS = 0xa8843f;
const WOOD = 0x6a4a2e;
const RED = 0x8a2a22;
const CANVAS = 0x6e6648;

function finish(fit: Fit, shell: Part[], rest: Omit<Interior, "group" | "solids">): Interior {
  const group = new THREE.Group();
  group.name = "interior";
  const shellMesh = new THREE.Mesh(merge(shell), shellMaterial());
  const fitMesh = new THREE.Mesh(merge(fit.parts), fitMaterial());
  for (const m of [shellMesh, fitMesh]) {
    m.receiveShadow = false;
    m.castShadow = false;
    // Walls are seen from inside only; keep them out of everyone else's view.
    m.frustumCulled = false;
    group.add(m);
  }
  group.visible = false;
  return { group, solids: fit.solids, ...rest };
}

let shellMat: THREE.MeshStandardMaterial | null = null;
let fitMat: THREE.MeshStandardMaterial | null = null;
// Lit from within (no lamps: that would add lights to every material in the scene) — a warm
// emissive floor under the vertex colours keeps it readable in the hull's shadow.
function shellMaterial() {
  shellMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, emissive: 0x2a2620, emissiveIntensity: 1 });
  return shellMat;
}
function fitMaterial() {
  fitMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, emissive: 0x1e1b16, emissiveIntensity: 1 });
  return fitMat;
}

// ── Tank ──────────────────────────────────────────────────────────────────

export function tankInterior(dims: TankDims, hullY: number, nation: NationId, casemate: boolean): Interior {
  const [hw, hh, hl] = dims.hull;
  const [tw, th, tl] = dims.turret;
  const paint = PAINT[nation];
  const bottom = hullY - hh / 2 + 0.18;
  const top = hullY + hh / 2 - 0.06;
  const x = hw * 0.34;
  const zf = -hl / 2 + 0.45;
  const zr = hl * 0.16;
  const tz = dims.turretZ;
  const tx = Math.min(x, tw * 0.42);
  const tz0 = tz - tl * 0.4;
  const tz1 = tz + tl * 0.4;
  const ttop = top + th * 0.82;
  const colors = { wall: paint, floor: FLOOR, ceiling: paint };
  const shell = [
    // Hull: vision slits for the driver and radio operator along the front plate.
    ...room(-x, x, bottom, top, zf, zr, colors, { hole: [-tx, tx, tz0, tz1], windows: { walls: ["front"], y0: top - 0.32, y1: top - 0.26 } }),
    // Turret (or casemate) above, open below into the hull.
    ...room(-tx, tx, top, ttop, tz0, tz1, colors, { open: [], windows: { walls: ["left", "right"], y0: ttop - 0.38, y1: ttop - 0.33 } }).slice(1),
  ];
  const fit = new Fit();
  // Driver (left) and radio operator / hull gunner (right): seats, levers, the radio set.
  for (const s of [-1, 1]) {
    fit.block(DARK, 0.42, 0.42, 0.45, s * x * 0.55, bottom + 0.21, zf + 0.75);
    fit.add(box(DARK, 0.42, 0.45, 0.08, s * x * 0.55, bottom + 0.62, zf + 0.98));
  }
  fit.add(box(STEEL, 0.04, 0.5, 0.04, -x * 0.55 - 0.12, bottom + 0.4, zf + 0.35), box(STEEL, 0.04, 0.5, 0.04, -x * 0.55 + 0.12, bottom + 0.4, zf + 0.35));
  fit.add(box(DARK, 0.5, 0.22, 0.08, -x * 0.55, top - 0.45, zf + 0.06), ...gauge(-x * 0.55 - 0.12, top - 0.45, zf + 0.11), ...gauge(-x * 0.55 + 0.1, top - 0.45, zf + 0.11));
  fit.block(0x4a5040, 0.36, 0.3, 0.3, x - 0.2, top - 0.35, zf + 0.6); // radio
  fit.add(...gauge(x - 0.2, top - 0.33, zf + 0.44, 0.025, -1));
  // Gun breech and recoil guard under the turret, the gun's elevation wheel.
  const gunY = top + th * 0.3;
  fit.block(STEEL, 0.34, 0.32, 0.9, 0, gunY, tz + 0.2);
  fit.add(box(DARK, 0.5, 0.05, 0.7, 0, gunY - 0.25, tz + 0.45), torusY(DARK, 0.11, 0.015, -0.32, gunY - 0.05, tz - 0.1).rotateZ(0));
  // Commander's and gunner's seats on posts.
  if (!casemate) fit.add(torusY(STEEL, Math.min(tx, tl * 0.4) * 0.95, 0.03, 0, top + 0.02, tz));
  fit.block(DARK, 0.32, 0.08, 0.32, -tx * 0.55, top - 0.1, tz + 0.15).add(cylY(STEEL, 0.03, top - 0.14 - bottom, -tx * 0.55, (top - 0.14 + bottom) / 2, tz + 0.15));
  fit.block(DARK, 0.32, 0.08, 0.32, tx * 0.55, top + 0.3, tz + tl * 0.25);
  // Ammunition racks along both walls: rows of brass shell cases.
  const rackZ0 = tz0 - 0.1;
  const rackZ1 = Math.min(zr - 0.15, tz1 + 0.5);
  for (const s of [-1, 1]) {
    const rx = s * (x - 0.14);
    fit.block(STEEL, 0.26, 0.55, rackZ1 - rackZ0, rx, bottom + 0.3, (rackZ0 + rackZ1) / 2);
    for (let z = rackZ0 + 0.08; z < rackZ1 - 0.05; z += 0.11) for (let k = 0; k < 3; k++) fit.add(cylX(BRASS, 0.04, 0.24, rx, bottom + 0.14 + k * 0.15, z, 8));
  }
  // Periscopes in the roof, the engine bulkhead with its grille at the back.
  for (const px of [-x * 0.55, x * 0.55]) fit.add(box(DARK, 0.14, 0.12, 0.08, px, top - 0.06, zf + 0.25), box(0x8fb2bd, 0.11, 0.05, 0.01, px, top - 0.1, zf + 0.29));
  for (let i = 0; i < 6; i++) fit.add(box(DARK, x * 1.6, 0.02, 0.02, 0, bottom + 0.3 + i * 0.12, zr - 0.02));
  fit.add(cylZ(RED, 0.06, 0.32, x - 0.12, top - 0.2, zr - 0.25, 10)); // extinguisher
  return finish(fit, shell, {
    floorY: bottom,
    rooms: [new THREE.Box3(v3(-x, bottom, zf), v3(x, top, zr)), new THREE.Box3(v3(-tx, bottom, tz0), v3(tx, ttop, tz1))],
    spawn: v3(0, bottom, Math.min(tz1 - 0.3, zr - 0.3)),
    spawnYaw: 0,
    eye: 1.5,
    closed: true,
    name: "Fighting compartment",
  });
}

// ── Aircraft ──────────────────────────────────────────────────────────────

export function planeInterior(def: PlaneDef, head: THREE.Vector3, nation: NationId): Interior {
  const fit = new Fit();
  const paint = nation === "germany" ? 0x5c6366 : nation === "ussr" ? 0x6e7a62 : nation === "uk" ? 0x5f6a4e : nation === "usa" ? 0x6b7046 : 0x6a6c5e;
  const colors = { wall: paint, floor: DARK, ceiling: paint };
  if (def.role === "transport" || def.role === "glider") {
    // The cabin: benches down both sides, the door, static-line cable overhead.
    // Cabin size from the weight, but never narrower than a man between the benches (light gliders).
    const R = Math.max(0.72, 0.42 + def.massKg / 40000);
    const w = R * 1.1;
    const floor = -R * 0.7;
    const top = R * 0.85;
    const z0 = head.z + 0.9;
    const z1 = def.lengthM * 0.28;
    const shell = room(-w, w, floor, top, z0, z1, colors, { windows: { walls: ["left", "right"], y0: floor + 1.0, y1: floor + 1.25 } });
    for (const s of [-1, 1]) {
      fit.block(CANVAS, 0.42, 0.1, z1 - z0 - 0.6, s * (w - 0.24), floor + 0.45, (z0 + z1) / 2);
      for (let z = z0 + 0.5; z < z1 - 0.4; z += 0.55) fit.add(box(STEEL, 0.03, 0.45, 0.03, s * (w - 0.05), floor + 0.22, z));
    }
    fit.add(cylZ(STEEL, 0.01, z1 - z0, w * 0.6, top - 0.15, (z0 + z1) / 2, 4));
    return finish(fit, shell, { floorY: floor, rooms: [new THREE.Box3(v3(-w, floor, z0), v3(w, top, z1))], spawn: v3(0, floor, z1 - 0.8), spawnYaw: 0, eye: Math.min(1.6, top - floor - 0.12), closed: false, name: "Cabin" });
  }
  // A single-seat cockpit: there's no room to walk, so you shift and lean about in the seat and
  // look around; the canopy is the model's own glass.
  // DESIGN-NOTE: single-seaters get a lean-about cockpit; walk-around space is the transports'/gliders' cabins.
  const w = 0.36;
  const floor = head.y - 1.05;
  const z0 = head.z - 0.55;
  const z1 = head.z + 0.45;
  const sill = head.y - 0.38;
  const shell = room(-w, w, floor, sill, z0, z1, colors, { open: ["roof"] });
  // Seat and armour plate behind, the instrument panel ahead, stick, rudder pedals, throttle.
  // (The seat is what you sit in, not something to walk round: no collision, you lean about on it.)
  fit.add(box(DARK, 0.42, 0.12, 0.4, 0, floor + 0.42, head.z + 0.2), box(DARK, 0.44, 0.7, 0.06, 0, floor + 0.8, head.z + 0.42));
  fit.add(box(0x1c1c1c, 0.62, 0.34, 0.06, 0, head.y - 0.32, z0 + 0.04));
  for (const [gx, gy] of [[-0.2, 0.08], [-0.07, 0.1], [0.07, 0.1], [0.2, 0.08], [-0.14, -0.06], [0, -0.05], [0.14, -0.06]]) fit.add(...gauge(gx, head.y - 0.32 + gy, z0 + 0.075, 0.032, 1));
  fit.add(box(0x8a8a80, 0.07, 0.07, 0.01, 0, head.y - 0.12, z0 - 0.02)); // gunsight
  fit.add(cylY(DARK, 0.016, 0.5, 0, floor + 0.45, head.z - 0.15, 6), cylY(DARK, 0.03, 0.06, 0, floor + 0.72, head.z - 0.15, 8));
  for (const s of [-1, 1]) fit.add(box(STEEL, 0.1, 0.03, 0.18, s * 0.16, floor + 0.08, z0 + 0.12));
  fit.add(box(DARK, 0.1, 0.06, 0.32, -w + 0.06, sill - 0.1, head.z - 0.05), box(RED, 0.025, 0.12, 0.025, -w + 0.08, sill - 0.02, head.z - 0.08));
  return finish(fit, shell, {
    floorY: floor,
    rooms: [new THREE.Box3(v3(-w + 0.08, floor, z0 + 0.25), v3(w - 0.08, head.y + 0.25, z1 - 0.1))],
    spawn: v3(0, floor, head.z),
    spawnYaw: 0,
    eye: 1.05,
    closed: false,
    name: `${def.name} cockpit`,
  });
}

export function heliInterior(def: HeliDef, nation: NationId): Interior {
  const L = def.lengthM;
  const cabL = L * 0.36;
  const cz = -L * 0.05;
  const floor = 0.88;
  const top = 2.55;
  const w = 0.86;
  const z0 = cz - cabL / 2 - 0.2;
  const z1 = cz + cabL / 2 + 0.3;
  const paint = PAINT[nation];
  const colors = { wall: paint, floor: FLOOR, ceiling: paint };
  // Open nose (the glazing is the model's), open door band on both sides in the back.
  const shell = room(-w, w, floor, top, z0, z1, colors, { open: ["front"], windows: { walls: ["left", "right"], y0: floor + 0.05, y1: top - 0.35 } });
  const fit = new Fit();
  // Pilots' seats and the panel, cyclic and collective.
  for (const s of [-1, 1]) fit.block(DARK, 0.45, 0.45, 0.45, s * 0.38, floor + 0.23, z0 + 0.95).add(box(DARK, 0.45, 0.55, 0.06, s * 0.38, floor + 0.7, z0 + 1.18));
  fit.add(box(0x1c1c1c, 1.3, 0.3, 0.12, 0, floor + 0.95, z0 + 0.25));
  for (let i = 0; i < 6; i++) fit.add(...gauge(-0.5 + i * 0.2, floor + 0.98, z0 + 0.32, 0.035, 1));
  for (const s of [-1, 1]) fit.add(cylY(DARK, 0.015, 0.55, s * 0.38, floor + 0.3, z0 + 0.55, 6), box(DARK, 0.04, 0.04, 0.4, s * 0.38 - s * 0.3, floor + 0.35, z0 + 0.85));
  // Benches down both sides; the door gun on its post by the right door.
  for (const s of [-1, 1]) fit.block(CANVAS, 0.42, 0.1, z1 - z0 - 2.2, s * (w - 0.24), floor + 0.45, (z0 + 1.6 + z1) / 2);
  fit.block(STEEL, 0.08, 1.0, 0.08, w - 0.25, floor + 0.5, z1 - 0.9).add(box(DARK, 0.1, 0.12, 0.9, w - 0.25, floor + 1.05, z1 - 1.2), box(DARK, 0.15, 0.1, 0.12, w - 0.15, floor + 0.95, z1 - 0.9));
  fit.add(box(0x5a5444, 0.4, 0.3, 0.3, -w + 0.25, floor + 0.15, z1 - 0.3)); // ammo boxes
  return finish(fit, shell, {
    floorY: floor,
    rooms: [new THREE.Box3(v3(-w, floor, z0 + 0.5), v3(w, top, z1))],
    spawn: v3(0, floor, z1 - 0.7),
    spawnYaw: 0,
    eye: 1.55,
    closed: false,
    name: "Cabin",
  });
}

// ── Boats ─────────────────────────────────────────────────────────────────

/** A bulkhead across the boat at z with a doorway in the middle. */
function bulkhead(fit: Fit, half: number, floor: number, top: number, z: number, color: number, door = 0.8) {
  const wPart = half - door / 2;
  for (const s of [-1, 1]) fit.block(color, wPart, top - floor, 0.1, s * (door / 2 + wPart / 2), (floor + top) / 2, z);
  fit.add(box(color, door, top - floor - 2.0, 0.1, 0, top - (top - floor - 2.0) / 2, z));
}

export function boatInterior(def: BoatDef, nation: NationId): Interior {
  const L = def.lengthM;
  const B = def.beamM;
  const F = def.freeboardM;
  const paint = PAINT[nation];
  const colors = { wall: paint, floor: FLOOR, ceiling: paint };
  const fit = new Fit();

  if (def.kind === "landing") {
    // The open well: walk among the men; the ramp ahead, the coxswain's house astern.
    const x = B / 2 - 0.4;
    const floor = 0.37;
    const z0 = -L / 2 + 1.9;
    const z1 = L / 2 - 2.7;
    return finish(fit.add(box(FLOOR, 0.01, 0.01, 0.01, 0, floor, 0)), [], {
      floorY: floor,
      rooms: [new THREE.Box3(v3(-x, floor, z0), v3(x, floor + 2.4, z1))],
      spawn: v3(0, floor, z1 - 0.5),
      spawnYaw: 0,
      eye: 1.6,
      closed: false,
      name: "Well deck",
    });
  }

  if (def.kind === "submarine") {
    // Pressure hull: torpedo room forward, control room amidships, diesels aft.
    const R = B / 2;
    const hullY = F - R - 0.4;
    const floor = hullY - R * 0.45;
    const top = Math.min(hullY + R * 0.55, floor + 2.6);
    const x = Math.min(R * 0.62, 2.2);
    const z0 = -L * 0.36;
    const z1 = L * 0.34;
    const shell = room(-x, x, floor, top, z0, z1, { wall: 0x9aa39a, floor: FLOOR, ceiling: 0x9aa39a });
    // Torpedo room: tube doors on the forward bulkhead, reloads on the racks.
    for (const [tx, ty] of [[-0.6, 0.9], [0.6, 0.9], [-0.6, 1.7], [0.6, 1.7]]) fit.add(cylZ(BRASS, 0.32, 0.25, tx, floor + ty, z0 + 0.12, 16), cylZ(DARK, 0.26, 0.27, tx, floor + ty, z0 + 0.12, 12));
    for (const s of [-1, 1]) {
      fit.block(STEEL, 0.6, 0.12, L * 0.12, s * (x - 0.35), floor + 0.65, z0 + 0.6 + L * 0.06);
      fit.add(cylZ(0x4a5a5e, 0.27, L * 0.11, s * (x - 0.35), floor + 0.95, z0 + 0.6 + L * 0.06, 12));
    }
    bulkhead(fit, x, floor, top, z0 + L * 0.2, STEEL);
    // Control room: the two periscopes, the ladder up to the tower, the chart table, the dive
    // station with its big hand wheels and depth gauges.
    const cz = -L * 0.04;
    fit.block(STEEL, 0.26, top - floor, 0.26, 0, (floor + top) / 2, cz + 0.6).add(box(DARK, 0.3, 0.35, 0.2, 0, floor + 1.55, cz + 0.42));
    fit.block(STEEL, 0.2, top - floor, 0.2, 0, (floor + top) / 2, cz + 2.1);
    fit.block(STEEL, 0.5, top - floor, 0.06, -0.9, (floor + top) / 2, cz - 1.4);
    for (let i = 0; i < 8; i++) fit.add(box(STEEL, 0.5, 0.03, 0.03, -0.9, floor + 0.3 + i * 0.3, cz - 1.36));
    fit.block(WOOD, 1.0, 0.08, 0.6, x - 0.55, floor + 0.95, cz + 1.3).add(box(0xd8d0b0, 0.8, 0.005, 0.5, x - 0.55, floor + 1.0, cz + 1.3));
    for (const s of [0, 1]) fit.add(torusY(RED, 0.22, 0.025, -x + 0.12, floor + 1.2 + s * 0.6, cz + 0.3).rotateZ(0));
    fit.block(DARK, 0.25, 1.6, 1.6, -x + 0.12, floor + 1.3, cz + 0.3);
    for (let i = 0; i < 4; i++) fit.add(...gauge(-x + 0.25, floor + 1.8, cz - 0.2 + i * 0.3, 0.07, 1).map((g) => g.rotateY(Math.PI / 2)));
    bulkhead(fit, x, floor, top, z1 - L * 0.22, STEEL);
    // Engine room: two diesels with their cylinder heads, a catwalk between them.
    const ez = z1 - L * 0.11;
    for (const s of [-1, 1]) {
      fit.block(0x5a6260, 0.9, 1.3, L * 0.16, s * (x - 0.6), floor + 0.65, ez);
      for (let k = 0; k < 6; k++) fit.add(box(DARK, 0.5, 0.2, 0.3, s * (x - 0.6), floor + 1.4, ez - L * 0.06 + k * (L * 0.024)));
    }
    // Pipes along the deckhead, lamps.
    for (const px of [-x + 0.3, -x + 0.6, x - 0.3]) fit.add(cylZ(STEEL, 0.05, z1 - z0, px, top - 0.12, (z0 + z1) / 2, 6));
    for (let z = z0 + 2; z < z1; z += 6) fit.add(box(0xf2e6b8, 0.25, 0.04, 0.12, 0, top - 0.04, z));
    return finish(fit, shell, {
      floorY: floor,
      rooms: [new THREE.Box3(v3(-x, floor, z0), v3(x, top, z1))],
      spawn: v3(0.6, floor, cz + 0.2),
      spawnYaw: 0,
      eye: 1.6,
      closed: true,
      name: "Control room",
    });
  }

  if (def.kind === "destroyer") {
    // Below decks: shell magazine forward, mess deck, boiler room, engine room aft.
    const floor = F - 3.1;
    const top = F - 0.3;
    const x = Math.min(B / 2 - 1.6, 4);
    const z0 = -L * 0.3;
    const z1 = L * 0.3;
    const shell = room(-x, x, floor, top, z0, z1, colors);
    // Magazine: shell racks both sides.
    for (const s of [-1, 1]) {
      fit.block(STEEL, 0.7, 1.8, L * 0.1, s * (x - 0.4), floor + 0.9, z0 + L * 0.06);
      for (let k = 0; k < 4; k++) for (let j = 0; j < 10; j++) fit.add(cylX(BRASS, 0.08, 0.6, s * (x - 0.4), floor + 0.3 + k * 0.42, z0 + 0.4 + j * (L * 0.009), 8));
    }
    bulkhead(fit, x, floor, top, z0 + L * 0.13, STEEL);
    // Mess deck: tables and benches, hammock hooks, a ladder up.
    for (let k = 0; k < 3; k++) {
      const tz = z0 + L * 0.16 + k * 2.4;
      for (const s of [-1, 1]) {
        fit.block(WOOD, 1.6, 0.08, 0.8, s * (x - 1.2), floor + 0.75, tz);
        fit.add(box(WOOD, 1.6, 0.06, 0.3, s * (x - 1.2), floor + 0.45, tz - 0.6), box(WOOD, 1.6, 0.06, 0.3, s * (x - 1.2), floor + 0.45, tz + 0.6));
      }
    }
    fit.block(STEEL, 0.6, top - floor, 0.08, 0, (floor + top) / 2, z0 + L * 0.27);
    bulkhead(fit, x, floor, top, z0 + L * 0.3, STEEL);
    // Boiler room: big drums either side, the burners' glow.
    for (const s of [-1, 1]) {
      fit.block(0x6a6e6a, 1.8, 2.2, L * 0.1, s * (x - 1.1), floor + 1.1, z0 + L * 0.37);
      fit.add(box(0xd06a20, 0.3, 0.2, 0.02, s * (x - 1.1), floor + 0.5, z0 + L * 0.37 - L * 0.05 - 0.02));
    }
    bulkhead(fit, x, floor, top, z0 + L * 0.44, STEEL);
    // Engine room: turbine casings and the shaft, gauge boards.
    for (const s of [-1, 1]) {
      fit.add(cylZ(0x6a6e6a, 0.7, L * 0.08, s * (x - 1.2), floor + 0.8, z0 + L * 0.51, 14));
      fit.solid(s * (x - 1.2) - 0.7, s * (x - 1.2) + 0.7, z0 + L * 0.47, z0 + L * 0.55);
      fit.add(box(DARK, 0.06, 0.8, 1.6, s * (x - 0.03), floor + 1.4, z0 + L * 0.51));
      for (let i = 0; i < 4; i++) fit.add(...gauge(s * (x - 0.07), floor + 1.5, z0 + L * 0.51 - 0.6 + i * 0.4, 0.06).map((g) => g.rotateY(Math.PI / 2)));
    }
    for (let z = z0 + 2; z < z1; z += 5) fit.add(box(0xf2e6b8, 0.3, 0.04, 0.14, 0, top - 0.04, z));
    return finish(fit, shell, {
      floorY: floor,
      rooms: [new THREE.Box3(v3(-x, floor, z0), v3(x, top, z1))],
      spawn: v3(0, floor, z0 + L * 0.2),
      spawnYaw: 0,
      eye: 1.65,
      closed: true,
      name: "Below decks",
    });
  }

  // Motor torpedo boat: crew quarters forward, the chart room, three big engines aft.
  const floor = F - 2.15;
  const top = F - 0.12;
  const x = Math.max(0.9, B / 2 - 0.8);
  const z0 = -L * 0.3;
  const z1 = L * 0.28;
  const shell = room(-x, x, floor, top, z0, z1, colors);
  for (const s of [-1, 1]) {
    fit.block(CANVAS, 0.7, 0.08, 1.9, s * (x - 0.36), floor + 0.5, z0 + 1.3);
    fit.block(CANVAS, 0.7, 0.08, 1.9, s * (x - 0.36), floor + 1.3, z0 + 1.3);
  }
  bulkhead(fit, x, floor, top, z0 + L * 0.2, STEEL, 0.7);
  fit.block(WOOD, 0.9, 0.08, 0.6, x - 0.5, floor + 0.95, z0 + L * 0.27).add(box(0xd8d0b0, 0.7, 0.005, 0.45, x - 0.5, floor + 1.0, z0 + L * 0.27));
  fit.block(0x4a5040, 0.5, 0.5, 0.35, -x + 0.3, floor + 1.1, z0 + L * 0.27).add(...gauge(-x + 0.3, floor + 1.15, z0 + L * 0.27 - 0.18, 0.03, -1));
  bulkhead(fit, x, floor, top, z0 + L * 0.35, STEEL, 0.7);
  const nEng = B > 5.5 ? 3 : 2;
  for (let k = 0; k < nEng; k++) {
    const ex = nEng === 3 ? (k - 1) * (x * 0.62) : (k - 0.5) * x;
    fit.block(0x6a6e6a, 0.7, 0.9, L * 0.15, ex, floor + 0.45, z1 - L * 0.1);
    for (let i = 0; i < 6; i++) fit.add(box(DARK, 0.3, 0.12, 0.25, ex, floor + 0.96, z1 - L * 0.16 + i * (L * 0.025)));
  }
  for (let z = z0 + 1.5; z < z1; z += 4) fit.add(box(0xf2e6b8, 0.25, 0.04, 0.12, 0, top - 0.04, z));
  return finish(fit, shell, {
    floorY: floor,
    rooms: [new THREE.Box3(v3(-x, floor, z0), v3(x, top, z1))],
    spawn: v3(0, floor, z0 + L * 0.3),
    spawnYaw: 0,
    eye: 1.6,
    closed: true,
    name: "Below decks",
  });
}
