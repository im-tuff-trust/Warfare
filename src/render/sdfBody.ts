import * as THREE from "three";
import { edgeTable, triTable } from "three/examples/jsm/objects/MarchingCubes.js";
import { HIP_HEIGHT, RIG } from "./soldierParts";

/**
 * The soldier's body as one continuous, skinned surface (user request: "an actual face",
 * "removing geometric shapes", "one animation"). It is sculpted as a signed distance field —
 * torso, limbs, hands and boots blended with smooth unions, so no primitive shows — and the head
 * on its own finer field (skull, jaw, cheekbones, brow, nose, lips, ears, set-in eyes). Marching
 * cubes turns both into one mesh, baked once per detail level. Every vertex is weighted to the
 * joints of the existing rig by its distance to each part, so knees, elbows, hips and shoulders
 * bend as one skin; colours (uniform, skin, hair, eyes…) are painted per vertex with baked cavity
 * shading, per outfit.
 */

/** Rig joints, in the order the skinned mesh's bones are given. */
export const BONES = ["hips", "spine", "neck", "head", "thighL", "kneeL", "ankleL", "thighR", "kneeR", "ankleR", "shoulderL", "elbowL", "shoulderR", "elbowR"] as const;
const B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<(typeof BONES)[number], number>;

export const Region = { Jacket: 0, Trousers: 1, Shin: 2, Boot: 3, Sole: 4, Skin: 5, Scalp: 6, Brow: 7, Lips: 8, Eye: 9, Ear: 10 } as const;
export type Region = (typeof Region)[keyof typeof Region];

type V3 = [number, number, number];
interface Prim {
  f: (x: number, y: number, z: number) => number;
  bone: number;
  region: Region;
  /** Smooth-union radius with what came before (m). */
  k: number;
  /** Carved away instead of added. */
  sub?: boolean;
}

// ── Distance functions ──────────────────────────────────────────────────────────────────────
function ellipsoid(c: V3, r: V3) {
  return (x: number, y: number, z: number) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k0 = Math.hypot(px, py, pz);
    const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
}
/** A capsule whose radius runs from ra at a to rb at b. */
function cone(a: V3, b: V3, ra: number, rb: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const bb = bx * bx + by * by + bz * bz;
  return (x: number, y: number, z: number) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / bb));
    return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h);
  };
}
function roundBox(c: V3, half: V3, r: number) {
  return (x: number, y: number, z: number) => {
    const qx = Math.abs(x - c[0]) - half[0] + r, qy = Math.abs(y - c[1]) - half[1] + r, qz = Math.abs(z - c[2]) - half[2] + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  };
}
/** A ring around the vertical axis. */
function torus(c: V3, R: number, r: number) {
  return (x: number, y: number, z: number) => Math.hypot(Math.hypot(x - c[0], z - c[2]) - R, y - c[1]) - r;
}
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
/** Cloth creases across a limb near a joint (small ripples along y, fading away from it). */
const creases = (y: number, at: number, amp = 0.0022) => amp * Math.sin(y * 260) * Math.exp(-(((y - at) / 0.05) ** 2));

// ── The sculpt ──────────────────────────────────────────────────────────────────────────────
const HIP = HIP_HEIGHT;
const SPINE = HIP + 0.04;
const SHOULDER_Y = SPINE + RIG.shoulderY;
const ELBOW_Y = SHOULDER_Y - RIG.upperArm;
const WRIST_Y = ELBOW_Y - RIG.foreArm;
const KNEE_Y = HIP - RIG.thigh;
const ANKLE_Y = KNEE_Y - RIG.shin;
/** The head joint (the head's own field is in coordinates around it). */
export const HEAD_Y = SPINE + RIG.neckY + 0.12;

function bodyPrims(): Prim[] {
  const P: Prim[] = [];
  const add = (f: Prim["f"], bone: number, region: Region, k = 0.03, sub = false) => P.push({ f, bone, region, k, sub });
  // Hips and seat (trousers), the jacket skirt hanging over them.
  add(ellipsoid([0, HIP, 0.005], [0.165, 0.12, 0.115]), B.hips, Region.Trousers);
  for (const sx of [-1, 1]) add(ellipsoid([sx * 0.08, HIP - 0.05, 0.05], [0.085, 0.09, 0.07]), B.hips, Region.Trousers, 0.04);
  add(ellipsoid([0, HIP + 0.06, 0.0], [0.178, 0.1, 0.125]), B.hips, Region.Jacket, 0.03);
  // Torso: belly and chest, the shoulder line, collar and breast pockets.
  add(ellipsoid([0, SPINE + 0.13, 0.008], [0.162, 0.15, 0.108]), B.spine, Region.Jacket, 0.06);
  add(ellipsoid([0, SPINE + 0.3, 0.0], [0.182, 0.16, 0.115]), B.spine, Region.Jacket, 0.06);
  add(cone([-0.15, SHOULDER_Y - 0.02, 0.012], [0.15, SHOULDER_Y - 0.02, 0.012], 0.07, 0.07), B.spine, Region.Jacket, 0.05);
  add(torus([0, SPINE + RIG.neckY - 0.02, 0.006], 0.058, 0.02), B.spine, Region.Jacket, 0.02);
  for (const sx of [-1, 1]) add(roundBox([sx * 0.085, SPINE + 0.31, -0.112], [0.042, 0.048, 0.01], 0.006), B.spine, Region.Jacket, 0.006);
  for (const [i, sx] of [[0, -1], [1, 1]] as const) {
    const sh = i === 0 ? B.shoulderL : B.shoulderR;
    const el = i === 0 ? B.elbowL : B.elbowR;
    const th = i === 0 ? B.thighL : B.thighR;
    const kn = i === 0 ? B.kneeL : B.kneeR;
    const an = i === 0 ? B.ankleL : B.ankleR;
    const X = sx * RIG.shoulderX;
    // Arm: deltoid, upper arm, sleeve to the cuff (creased at the elbow), wrist and a gripping hand.
    add(ellipsoid([X, SHOULDER_Y - 0.01, 0.004], [0.068, 0.072, 0.068]), sh, Region.Jacket, 0.05);
    const upper = cone([X, SHOULDER_Y - 0.02, 0], [X, ELBOW_Y, 0.004], 0.058, 0.049);
    add((x, y, z) => upper(x, y, z) + creases(y, ELBOW_Y + 0.02), sh, Region.Jacket, 0.03);
    const fore = cone([X, ELBOW_Y, 0.004], [X, WRIST_Y + 0.035, -0.004], 0.05, 0.041);
    add((x, y, z) => fore(x, y, z) + creases(y, ELBOW_Y - 0.03), el, Region.Jacket, 0.03);
    add(cone([X, WRIST_Y + 0.04, -0.004], [X, WRIST_Y - 0.005, -0.004], 0.03, 0.027), el, Region.Skin, 0.012);
    add(ellipsoid([X, WRIST_Y - 0.035, -0.002], [0.019, 0.04, 0.033]), el, Region.Skin, 0.015);
    add(cone([X - sx * 0.002, WRIST_Y - 0.075, 0.018], [X - sx * 0.002, WRIST_Y - 0.075, -0.03], 0.017, 0.015), el, Region.Skin, 0.014);
    add(cone([X - sx * 0.012, WRIST_Y - 0.03, -0.03], [X - sx * 0.006, WRIST_Y - 0.06, -0.042], 0.012, 0.01), el, Region.Skin, 0.01);
    // Leg: thigh, knee (creased trousers), calf and shin, ankle; the boot with its welted sole.
    const LX = sx * RIG.hipWidth;
    const thigh = cone([LX, HIP - 0.02, 0.0], [LX, KNEE_Y, -0.004], 0.094, 0.066);
    add((x, y, z) => thigh(x, y, z) + creases(y, KNEE_Y + 0.04, 0.0018), th, Region.Trousers, 0.05);
    add(cone([LX, KNEE_Y, -0.004], [LX, ANKLE_Y + 0.04, 0.006], 0.066, 0.046), kn, Region.Shin, 0.03);
    add(ellipsoid([LX, KNEE_Y - 0.15, 0.026], [0.058, 0.1, 0.056]), kn, Region.Shin, 0.04);
    add(roundBox([LX, ANKLE_Y - 0.035, -0.03], [0.046, 0.05, 0.1], 0.03), an, Region.Boot, 0.03);
    add(ellipsoid([LX, ANKLE_Y - 0.06, -0.12], [0.05, 0.036, 0.07]), an, Region.Boot, 0.03);
    add(roundBox([LX, ANKLE_Y - 0.079, -0.05], [0.051, 0.011, 0.15], 0.008), an, Region.Sole, 0.008);
  }
  return P;
}

function headPrims(): Prim[] {
  const P: Prim[] = [];
  const add = (f: Prim["f"], region: Region, k: number, bone: number = B.head, sub = false) => P.push({ f, bone, region, k, sub });
  // Skull and face (head-local coordinates: origin at the head joint, facing -Z).
  add(ellipsoid([0, 0.012, 0.006], [0.091, 0.106, 0.102]), Region.Scalp, 0.02);
  add(ellipsoid([0, -0.052, -0.024], [0.062, 0.05, 0.07]), Region.Skin, 0.035);
  add(ellipsoid([0, -0.09, -0.06], [0.027, 0.022, 0.024]), Region.Skin, 0.025);
  for (const sx of [-1, 1]) add(ellipsoid([sx * 0.05, -0.016, -0.068], [0.026, 0.018, 0.022]), Region.Skin, 0.018);
  add(cone([-0.048, 0.034, -0.088], [0.048, 0.034, -0.088], 0.012, 0.012), Region.Brow, 0.016);
  // Nose: bridge sloping out to the tip, the wings either side; lips; ears.
  add(cone([0, 0.024, -0.097], [0, -0.019, -0.12], 0.0075, 0.012), Region.Skin, 0.01);
  add(ellipsoid([0, -0.026, -0.107], [0.0185, 0.0095, 0.011]), Region.Skin, 0.007);
  add(ellipsoid([0, -0.05, -0.094], [0.021, 0.0075, 0.01]), Region.Lips, 0.007);
  add(ellipsoid([0, -0.061, -0.092], [0.018, 0.008, 0.01]), Region.Lips, 0.007);
  for (const sx of [-1, 1]) {
    add(ellipsoid([sx * 0.092, 0.0, 0.01], [0.014, 0.031, 0.021]), Region.Ear, 0.01);
    add(ellipsoid([sx * 0.1, 0.002, 0.006], [0.006, 0.018, 0.011]), Region.Ear, 0.004, B.head, true);
    // Eye sockets, carved in under the brow.
    add(ellipsoid([sx * 0.034, 0.012, -0.1], [0.019, 0.0075, 0.014]), Region.Skin, 0.006, B.head, true);
  }
  // The parting of the lips.
  add(cone([-0.019, -0.0555, -0.101], [0.019, -0.0555, -0.101], 0.0018, 0.0018), Region.Lips, 0.003, B.head, true);
  // Neck, down into the collar.
  add(cone([0, -0.06, 0.012], [0, -0.19, 0.008], 0.051, 0.056), Region.Skin, 0.03, B.neck);
  return P;
}

function field(prims: Prim[]) {
  return (x: number, y: number, z: number) => {
    let d = 1e9;
    for (const p of prims) {
      const v = p.f(x, y, z);
      d = p.sub ? smax(d, -v, p.k) : d > 1e8 ? v : smin(d, v, p.k);
    }
    return d;
  };
}

// ── Marching cubes (Bourke's tables, as three's MarchingCubes uses them) ───────────────────
// Corners: 0 (0,0,0) 1 (1,0,0) 2 (1,1,0) 3 (0,1,0) 4 (0,0,1) 5 (1,0,1) 6 (1,1,1) 7 (0,1,1).
const CORNER: V3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGE: [number, number][] = [[0, 1], [1, 2], [3, 2], [0, 3], [4, 5], [5, 6], [7, 6], [4, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

interface Surface {
  pos: number[];
  idx: number[];
}

function polygonize(sdf: (x: number, y: number, z: number) => number, min: V3, max: V3, step: number, offset: V3 = [0, 0, 0]): Surface {
  const nx = Math.ceil((max[0] - min[0]) / step), ny = Math.ceil((max[1] - min[1]) / step), nz = Math.ceil((max[2] - min[2]) / step);
  const sx = nx + 1, sy = ny + 1;
  const v = new Float32Array(sx * sy * (nz + 1));
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v[i + sx * (j + sy * k)] = sdf(min[0] + i * step, min[1] + j * step, min[2] + k * step);
  const pos: number[] = [];
  const idx: number[] = [];
  const edgeVert = new Map<number, number>();
  const gid = (i: number, j: number, k: number) => i + sx * (j + sy * k);
  const vertOn = (i: number, j: number, k: number, e: number) => {
    const [a, b] = EDGE[e];
    const ca = CORNER[a], cb = CORNER[b];
    const ga = gid(i + ca[0], j + ca[1], k + ca[2]), gb = gid(i + cb[0], j + cb[1], k + cb[2]);
    const key = Math.min(ga, gb) * 3 + (ca[0] !== cb[0] ? 0 : ca[1] !== cb[1] ? 1 : 2);
    const hit = edgeVert.get(key);
    if (hit !== undefined) return hit;
    const fa = v[ga], fb = v[gb];
    const t = fa / (fa - fb);
    const x = min[0] + (i + ca[0] + (cb[0] - ca[0]) * t) * step;
    const y = min[1] + (j + ca[1] + (cb[1] - ca[1]) * t) * step;
    const z = min[2] + (k + ca[2] + (cb[2] - ca[2]) * t) * step;
    const n = pos.length / 3;
    pos.push(x + offset[0], y + offset[1], z + offset[2]);
    edgeVert.set(key, n);
    return n;
  };
  const ev: number[] = new Array(12);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        let ci = 0;
        for (let c = 0; c < 8; c++) if (v[gid(i + CORNER[c][0], j + CORNER[c][1], k + CORNER[c][2])] < 0) ci |= 1 << c;
        const bits = edgeTable[ci];
        if (!bits) continue;
        for (let e = 0; e < 12; e++) if (bits & (1 << e)) ev[e] = vertOn(i, j, k, e);
        for (let t = ci * 16; triTable[t] !== -1; t += 3) idx.push(ev[triTable[t]], ev[triTable[t + 1]], ev[triTable[t + 2]]);
      }
  return { pos, idx };
}

// ── Baking ──────────────────────────────────────────────────────────────────────────────────
interface Part {
  prims: Prim[];
  sdf: (x: number, y: number, z: number) => number;
  /** Where its coordinates sit in the rig (the head's are around the head joint). */
  offset: V3;
}

/** One detail level: the shape and its skinning, shared by every soldier. */
export interface BodyShape {
  geometry: THREE.BufferGeometry;
  /** Per vertex: region, cavity shading (0..1), and the position in its part's own frame. */
  region: Uint8Array;
  ao: Float32Array;
  local: Float32Array;
}

const shapes: (BodyShape | null)[] = [null, null];

/** 0: close up (fine), 1: mid distance (coarse). */
export function bodyShape(level: 0 | 1): BodyShape {
  const hit = shapes[level];
  if (hit) return hit;
  const bodyP = bodyPrims();
  const headP = headPrims();
  const parts: { part: Part; min: V3; max: V3; step: number }[] = [
    { part: { prims: bodyP, sdf: field(bodyP), offset: [0, 0, 0] }, min: [-0.3, -0.02, -0.22], max: [0.3, SPINE + RIG.neckY + 0.04, 0.2], step: level === 0 ? 0.016 : 0.03 },
    { part: { prims: headP, sdf: field(headP), offset: [0, HEAD_Y, 0] }, min: [-0.12, -0.2, -0.14], max: [0.12, 0.13, 0.13], step: level === 0 ? 0.0048 : 0.009 },
  ];
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const skinI: number[] = [];
  const skinW: number[] = [];
  const region: number[] = [];
  const ao: number[] = [];
  const local: number[] = [];
  for (const { part, min, max, step } of parts) {
    const s = polygonize(part.sdf, min, max, step, part.offset);
    const base = pos.length / 3;
    const h = step * 0.5;
    for (let n = 0; n < s.pos.length / 3; n++) {
      const x = s.pos[n * 3] - part.offset[0], y = s.pos[n * 3 + 1] - part.offset[1], z = s.pos[n * 3 + 2] - part.offset[2];
      // Smooth normal from the field's gradient.
      const gx = part.sdf(x + h, y, z) - part.sdf(x - h, y, z);
      const gy = part.sdf(x, y + h, z) - part.sdf(x, y - h, z);
      const gz = part.sdf(x, y, z + h) - part.sdf(x, y, z - h);
      const gl = Math.hypot(gx, gy, gz) || 1;
      const nx = gx / gl, ny = gy / gl, nz = gz / gl;
      pos.push(s.pos[n * 3], s.pos[n * 3 + 1], s.pos[n * 3 + 2]);
      nrm.push(nx, ny, nz);
      local.push(x, y, z);
      // Skin weights: each part pulls the vertices on or near its own surface.
      const w = new Map<number, number>();
      let best = 1e9;
      let reg: Region = Region.Skin;
      for (const p of part.prims) {
        if (p.sub) continue;
        const d = Math.abs(p.f(x, y, z));
        w.set(p.bone, (w.get(p.bone) ?? 0) + Math.exp(-d / 0.012));
        if (d < best) {
          best = d;
          reg = p.region;
        }
      }
      const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((a, [, v]) => a + v, 0) || 1;
      for (let q = 0; q < 4; q++) {
        skinI.push(top[q]?.[0] ?? 0);
        skinW.push((top[q]?.[1] ?? 0) / sum);
      }
      region.push(reg);
      // Cavity shading: how much the field closes in just outside the surface.
      let occ = 0;
      for (const [dist, wgt] of [[0.006, 0.5], [0.016, 0.3], [0.035, 0.2]] as const) occ += (wgt * Math.max(0, dist - part.sdf(x + nx * dist, y + ny * dist, z + nz * dist))) / dist;
      ao.push(Math.max(0.35, 1 - occ * 1.3));
    }
    for (let t = 0; t < s.idx.length; t += 3) {
      // Wind every triangle to face along the field's gradient.
      const a = s.idx[t] + base, b = s.idx[t + 1] + base, c = s.idx[t + 2] + base;
      const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
      const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      const dot = cx * (nrm[a * 3] + nrm[b * 3] + nrm[c * 3]) + cy * (nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1]) + cz * (nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2]);
      if (dot >= 0) idx.push(a, b, c);
      else idx.push(a, c, b);
    }
  }
  // Eyeballs: true spheres (painted white, iris and pupil), on the head joint.
  for (const sx of [-1, 1]) {
    // Pole turned to face forward, so the iris and pupil are clean rings, not a pinched seam.
    const eye = new THREE.SphereGeometry(0.0122, level === 0 ? 16 : 8, level === 0 ? 12 : 6).rotateX(-Math.PI / 2);
    const ep = eye.getAttribute("position");
    const en = eye.getAttribute("normal");
    const base = pos.length / 3;
    const c: V3 = [sx * 0.034, 0.012, -0.0835];
    for (let n = 0; n < ep.count; n++) {
      pos.push(ep.getX(n) + c[0], ep.getY(n) + c[1] + HEAD_Y, ep.getZ(n) + c[2]);
      nrm.push(en.getX(n), en.getY(n), en.getZ(n));
      local.push(ep.getX(n) / 0.0122, ep.getY(n) / 0.0122, ep.getZ(n) / 0.0122);
      skinI.push(B.head, 0, 0, 0);
      skinW.push(1, 0, 0, 0);
      region.push(Region.Eye);
      ao.push(1);
    }
    const ei = eye.getIndex()!;
    for (let n = 0; n < ei.count; n++) idx.push(ei.getX(n) + base);
    eye.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinI, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinW, 4));
  g.setIndex(idx);
  const shape: BodyShape = { geometry: g, region: Uint8Array.from(region), ao: Float32Array.from(ao), local: Float32Array.from(local) };
  shapes[level] = shape;
  return shape;
}

// ── Painting ────────────────────────────────────────────────────────────────────────────────
export interface BodyPalette {
  jacket: number;
  trousers: number;
  /** Lower legs: boots, leggings, gaiters or puttees, up to this height above the ground. */
  legWear: number;
  legTop: number;
  boot: number;
  skin: number;
  hair: number;
  iris: number;
  /** Camouflage smock: the jacket takes its pattern instead. */
  camo?: { data: Uint8ClampedArray; size: number } | null;
  /** Face paint (0..1) towards this colour. */
  facePaint?: { color: number; amount: number };
}

const lin = (hex: number) => new THREE.Color(hex);

/** A copy of the shape's geometry (sharing its buffers) with this outfit's colours. */
export function paintedBody(shape: BodyShape, p: BodyPalette): THREE.BufferGeometry {
  const n = shape.region.length;
  const col = new Float32Array(n * 3);
  const jacket = lin(p.jacket), trousers = lin(p.trousers), legWear = lin(p.legWear), boot = lin(p.boot);
  const sole = lin(0x1c1814);
  let skin = lin(p.skin);
  if (p.facePaint && p.facePaint.amount > 0) skin = skin.clone().lerp(lin(p.facePaint.color), Math.min(0.85, p.facePaint.amount));
  const hair = lin(p.hair);
  const lips = skin.clone().lerp(lin(0x9a4a44), 0.35);
  const white = lin(0xd2cabd), iris = lin(p.iris), pupil = lin(0x0a0808);
  const handSkin = lin(p.skin);
  const pos = shape.geometry.getAttribute("position") as THREE.BufferAttribute;
  const c = new THREE.Color();
  const camoAt = (x: number, y: number, z: number) => {
    const cm = p.camo!;
    const u = Math.floor((((x * 1.4 + z * 0.9) % 1) + 1) % 1 * cm.size);
    const v = Math.floor((((y * 1.4) % 1) + 1) % 1 * cm.size);
    const i = (v * cm.size + u) * 4;
    return c.setRGB(cm.data[i] / 255, cm.data[i + 1] / 255, cm.data[i + 2] / 255, THREE.SRGBColorSpace);
  };
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const lx = shape.local[i * 3], ly = shape.local[i * 3 + 1], lz = shape.local[i * 3 + 2];
    switch (shape.region[i] as Region) {
      case Region.Jacket:
        if (p.camo) camoAt(x, y, z);
        else c.copy(jacket);
        break;
      case Region.Trousers:
        c.copy(trousers);
        break;
      case Region.Shin:
        c.copy(y < p.legTop ? legWear : trousers);
        break;
      case Region.Boot:
        c.copy(boot);
        break;
      case Region.Sole:
        c.copy(sole);
        break;
      case Region.Skin:
        // Hands keep their own tone (face paint is on the face).
        c.copy(y < HEAD_Y - 0.3 ? handSkin : skin);
        // A shade of stubble along the jaw.
        if (y > HEAD_Y - 0.3 && ly < -0.04 && lz > -0.09 && ly > -0.11) c.lerp(hair, 0.12);
        break;
      case Region.Ear:
        c.copy(skin);
        break;
      case Region.Lips:
        c.copy(lips);
        break;
      case Region.Brow:
        // Eyebrows on the ridge's front, skin elsewhere.
        c.copy(skin);
        if (lz < -0.088 && ly > 0.03 && Math.abs(lx) > 0.012 && Math.abs(lx) < 0.058) c.lerp(hair, 0.85);
        break;
      case Region.Scalp: {
        // Close-cropped hair above the hairline and back of the head; the face below it.
        const face = lz < -0.045 && ly < 0.055 - Math.abs(lx) * 0.25;
        const sideburn = Math.abs(lx) > 0.075 && ly > -0.03 && lz > -0.035;
        c.copy(skin);
        if (!face && (ly > -0.015 || sideburn || lz > 0.03)) c.lerp(hair, ly > 0.02 ? 0.9 : 0.6);
        break;
      }
      case Region.Eye: {
        // Unit-sphere direction: the iris looks forward (-Z).
        const f = -lz;
        if (f > 0.955) c.copy(pupil);
        else if (f > 0.8) c.copy(iris);
        else c.copy(white);
        // The upper lid's shadow over the top of the eye.
        if (ly > 0.35) c.multiplyScalar(0.55);
        break;
      }
    }
    const a = shape.ao[i];
    col[i * 3] = c.r * a;
    col[i * 3 + 1] = c.g * a;
    col[i * 3 + 2] = c.b * a;
  }
  const g = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "skinIndex", "skinWeight"]) g.setAttribute(name, shape.geometry.getAttribute(name));
  g.setIndex(shape.geometry.getIndex());
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Leg-wear heights (m above the ground) per kind. */
export const LEG_TOP = { jackboots: 0.44, leggings: 0.36, gaiters: 0.2, puttees: 0.32 } as const;

/** Rest pose of the rig the shape was sculpted in (joints' positions in their parents). */
export const REST = { hipY: HIP, spineY: 0.04, neckY: RIG.neckY, headY: 0.12 };
