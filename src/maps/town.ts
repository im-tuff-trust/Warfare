import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../core/World";
import type { CoverPoint } from "./loader";

/**
 * A town in the middle of the battlefield (README §8). The map only gives its centre, a seed and a
 * name; the streets and buildings are laid out here, deterministically. Buildings are enterable:
 * every storey has door and window openings, a floor, and a staircase up to the next one; the
 * tall ones have a flat roof with a parapet you can climb onto. Everything is merged into one
 * vertex-coloured mesh and one static body with a collider per wall piece.
 */
export interface TownData {
  x: number;
  z: number;
  seed: number;
  name?: string;
  /** Half-length of the main street (along Z), m. */
  halfLength?: number;
  /** Half-length of the cross street (along X), m. */
  halfWidth?: number;
}

type Style = "house" | "shop" | "block" | "tower" | "church" | "ruin";

export interface BuildingSpec {
  x: number;
  z: number;
  /** Facing (multiples of PI/2): the front with the door looks along local +Z. */
  yaw: number;
  w: number;
  d: number;
  floors: number;
  style: Style;
  wall: number;
  roof: "gable" | "flat" | "none";
}

const FLOOR_H = 3.2;
const WALL_T = 0.3;
const SLAB_T = 0.22;
const STEP_RISE = 0.32;
const STEP_RUN = 0.34;
const STAIR_W = 1.2;
const STEPS = Math.round(FLOOR_H / STEP_RISE);

const PLASTER = [0xd8cfbd, 0xc9b89a, 0xb8a88c, 0xd2c3a5, 0xbfb3a0, 0xcbbfa8, 0xa99d8a];
const BRICK = [0x8c5a44, 0x7a4c3a, 0x93644c];
const STONE = 0x9a9285;
const TRIM = 0xe6e0d2;
const ROOF_TILE = [0x8a4a35, 0x7b4232, 0x4a4f55, 0x5b5248];
const WOOD = 0x5a4030;
const STREET = 0x77736b;
const RUBBLE = 0x8d857a;

/** A house standing in the world: its mesh, its collision body, footprint half-sizes and height. */
export interface TownHouse {
  spec: BuildingSpec;
  mesh: THREE.Mesh;
  body: unknown;
  hx: number;
  hz: number;
  height: number;
}

function colliderQuat(c: { yaw: number; tilt?: number }): THREE.Quaternion {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.yaw);
  if (c.tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), c.tilt));
  return q;
}

/** Little deterministic RNG (map seed → same town every time). */
function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export class TownBuilder {
  private geos: THREE.BufferGeometry[] = [];
  /** Solid boxes: yaw, then an optional tilt about the box's own X axis (stair ramps). */
  private colliders: { c: THREE.Vector3; h: THREE.Vector3; yaw: number; tilt?: number }[] = [];
  readonly cover: CoverPoint[] = [];
  /** Building footprints (for keeping other things out). */
  readonly footprints: { x: number; z: number; hx: number; hz: number }[] = [];
  /** Roof tops with parapets: good sniper spots. */
  readonly roofs: { x: number; y: number; z: number; label: string }[] = [];
  /** Every building placed (for tests and AI). */
  readonly specs: BuildingSpec[] = [];
  private rnd: () => number;
  private col = new THREE.Color();
  /** Each house's own geometry and solids (so it can be knocked down); -1 while building shared parts. */
  private cur = -1;
  private parts: { spec: BuildingSpec; geos: THREE.BufferGeometry[]; colliders: { c: THREE.Vector3; h: THREE.Vector3; yaw: number; tilt?: number }[] }[] = [];
  /** Houses that can be knocked down, once added to the world (see systems/buildings.ts). */
  readonly destructible: TownHouse[] = [];

  constructor(private data: TownData) {
    this.rnd = rng(data.seed);
  }

  // ---- Low-level: a box in building-local coordinates -----------------------------------
  private boxWorld(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number, color: number, solid = true, jitter = 0.04) {
    if (sx <= 0.01 || sy <= 0.01 || sz <= 0.01) return;
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.rotateY(yaw).translate(cx, cy, cz);
    this.paint(g, color, jitter);
    const into = this.cur >= 0 ? this.parts[this.cur] : null;
    (into?.geos ?? this.geos).push(g);
    if (solid) (into?.colliders ?? this.colliders).push({ c: new THREE.Vector3(cx, cy, cz), h: new THREE.Vector3(sx / 2, sy / 2, sz / 2), yaw });
  }

  private paint(g: THREE.BufferGeometry, color: number, jitter: number) {
    this.col.set(color);
    const k = 1 + (this.rnd() - 0.5) * jitter * 2;
    const n = g.getAttribute("position").count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([this.col.r * k, this.col.g * k, this.col.b * k], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  }

  /** Box from local min/max corners of a building at (bx, bz) facing `yaw`. */
  private lbox(b: BuildingSpec, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, solid = true) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    // Rotate (cx, cz) by yaw about Y (three.js convention: x' = x c + z s, z' = -x s + z c).
    this.boxWorld(b.x + cx * c + cz * s, (y0 + y1) / 2, b.z - cx * s + cz * c, x1 - x0, y1 - y0, z1 - z0, b.yaw, color, solid);
  }

  // ---- Building parts ------------------------------------------------------------------
  /**
   * One wall along local X (front/back) or Z (sides), from u0 to u1 at fixed v, with bays of
   * window (or door) openings. `axis` "x": the wall runs along X at z = v.
   */
  private wall(b: BuildingSpec, axis: "x" | "z", u0: number, u1: number, v: number, y0: number, h: number, opts: { door?: boolean; shop?: boolean; tall?: boolean; ruin?: boolean; color: number }) {
    const L = u1 - u0;
    const bays = Math.max(1, Math.round(L / 3.2));
    const bw = L / bays;
    const mid = Math.floor(bays / 2);
    const piece = (a0: number, a1: number, ya: number, yb: number) => {
      if (a1 - a0 < 0.02 || yb - ya < 0.02) return;
      if (axis === "x") this.lbox(b, a0, a1, ya, yb, v - WALL_T / 2, v + WALL_T / 2, opts.color);
      else this.lbox(b, v - WALL_T / 2, v + WALL_T / 2, ya, yb, a0, a1, opts.color);
    };
    for (let i = 0; i < bays; i++) {
      const a = u0 + i * bw;
      const c = a + bw / 2;
      // Ruins: some bays are simply gone, others broken off part-way.
      if (opts.ruin && this.rnd() < 0.3) {
        if (this.rnd() < 0.5) piece(a, a + bw, y0, y0 + h * (0.2 + this.rnd() * 0.4));
        continue;
      }
      let ow: number;
      let sill: number;
      let oh: number;
      if (opts.door && i === mid) {
        ow = 1.3;
        sill = 0;
        oh = 2.3;
      } else if (opts.shop) {
        ow = Math.min(bw - 0.6, 2.2);
        sill = 0.45;
        oh = 2.1;
      } else if (opts.tall) {
        ow = Math.min(bw - 0.6, 1.2);
        sill = 2.4;
        oh = Math.min(4.2, h - 3.2);
      } else if (bw < 1.8 || this.rnd() < 0.12) {
        // Blank bay.
        piece(a, a + bw, y0, y0 + h);
        continue;
      } else {
        ow = Math.min(bw - 0.7, 1.1);
        sill = 0.9;
        oh = 1.4;
      }
      piece(a, c - ow / 2, y0, y0 + h);
      piece(c + ow / 2, a + bw, y0, y0 + h);
      piece(c - ow / 2, c + ow / 2, y0, y0 + sill);
      piece(c - ow / 2, c + ow / 2, y0 + sill + oh, y0 + h);
      // Shutters beside house windows (visual only).
      if (!opts.door || i !== mid) {
        if (!opts.shop && !opts.tall && b.style !== "ruin" && this.rnd() < 0.6) {
          const out = axis === "x" ? Math.sign(v) * (WALL_T / 2 + 0.04) : 0;
          const outZ = axis === "z" ? Math.sign(v) * (WALL_T / 2 + 0.04) : 0;
          for (const sd of [-1, 1]) {
            const sx = c + sd * (ow / 2 + 0.28);
            if (axis === "x") this.lbox(b, sx - 0.27, sx + 0.27, y0 + sill, y0 + sill + oh, v + out - 0.03, v + out + 0.03, WOOD, false);
            else this.lbox(b, v + outZ - 0.03, v + outZ + 0.03, y0 + sill, y0 + sill + oh, sx - 0.27, sx + 0.27, WOOD, false);
          }
        }
      }
    }
  }

  /** Floor slab at height y, with a stairwell hole over the flight below (or solid). */
  private slab(b: BuildingSpec, y: number, hole: boolean) {
    const x0 = -b.w / 2 + WALL_T;
    const x1 = b.w / 2 - WALL_T;
    const z0 = -b.d / 2 + WALL_T;
    const z1 = b.d / 2 - WALL_T;
    const y0 = y - SLAB_T;
    if (!hole) {
      this.lbox(b, x0, x1, y0, y, z0, z1, 0x8a8174);
      return;
    }
    const hx1 = x0 + STAIR_W;
    const hz0 = z0 + 0.4;
    const hz1 = hz0 + STEPS * STEP_RUN + 0.3;
    this.lbox(b, hx1, x1, y0, y, z0, z1, 0x8a8174);
    this.lbox(b, x0, hx1, y0, y, z0, hz0, 0x8a8174);
    this.lbox(b, x0, hx1, y0, y, hz1, z1, 0x8a8174);
    // Rail along the open side of the stairwell.
    this.lbox(b, hx1, hx1 + 0.08, y, y + 1.0, hz0, hz1 - 0.6, WOOD);
  }

  /** Staircase from floor y up one storey, along the left wall, rising toward the front. */
  private stairs(b: BuildingSpec, y: number) {
    const x0 = -b.w / 2 + WALL_T;
    const z0 = -b.d / 2 + WALL_T + 0.4;
    for (let j = 1; j <= STEPS; j++) {
      // Solid-looking steps (no gaps under the treads), each one a box from the floor up. They
      // don't collide: the character controller snags on step edges.
      this.lbox(b, x0, x0 + STAIR_W, y, y + j * STEP_RISE, z0 + (j - 1) * STEP_RUN, z0 + j * STEP_RUN, j % 2 ? 0x7d7468 : 0x766d62, false);
    }
    // What you actually walk on: a smooth ramp through the middle of the treads, meeting the floor
    // below and the storey above without a lip.
    const H = STEPS * STEP_RISE;
    const L = STEPS * STEP_RUN;
    const theta = Math.atan2(H, L);
    const shift = STEP_RUN * 0.35;
    const za = z0 - shift;
    const t = 0.3;
    // Centre of the top surface, then half the slab's thickness down along its normal.
    const mz = za + L / 2;
    const my = y + H / 2;
    const cz = mz + Math.sin(theta) * (t / 2);
    const cy = my - Math.cos(theta) * (t / 2);
    const cx = x0 + STAIR_W / 2;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    (this.cur >= 0 ? this.parts[this.cur].colliders : this.colliders).push({
      c: new THREE.Vector3(b.x + cx * c + cz * s, cy, b.z - cx * s + cz * c),
      h: new THREE.Vector3(STAIR_W / 2, t / 2, Math.hypot(H, L) / 2),
      yaw: b.yaw,
      tilt: -theta,
    });
  }

  private gableRoof(b: BuildingSpec, y: number, color: number) {
    const rh = Math.min(b.w, b.d) * 0.38;
    const over = 0.45;
    const sh = new THREE.Shape();
    sh.moveTo(-b.d / 2 - over, 0);
    sh.lineTo(b.d / 2 + over, 0);
    sh.lineTo(0, rh);
    sh.closePath();
    const len = b.w + over * 2;
    const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 1 });
    g.rotateY(Math.PI / 2).translate(-len / 2, y, 0);
    g.rotateY(b.yaw).translate(b.x, 0, b.z);
    this.paint(g, color, 0.05);
    (this.cur >= 0 ? this.parts[this.cur].geos : this.geos).push(g);
    // Solid enough to stand bullets: a box inside the lower half of the roof.
    this.lbox(b, -b.w / 2, b.w / 2, y, y + rh * 0.5, -b.d / 4, b.d / 4, color, true);
    // Chimney.
    if (this.rnd() < 0.7) {
      const cx = (this.rnd() - 0.5) * b.w * 0.6;
      this.lbox(b, cx - 0.35, cx + 0.35, y + rh * 0.3, y + rh + 0.8, -b.d * 0.15 - 0.35, -b.d * 0.15 + 0.35, BRICK[0], false);
    }
  }

  private building(b: BuildingSpec) {
    // Houses, shops and blocks can be knocked down; the church and its tower stand.
    const own = b.style !== "church" && b.style !== "tower";
    if (own) {
      this.cur = this.parts.length;
      this.parts.push({ spec: b, geos: [], colliders: [] });
    }
    try {
      this.buildingParts(b);
    } finally {
      this.cur = -1;
    }
  }

  private buildingParts(b: BuildingSpec) {
    this.specs.push(b);
    const ruin = b.style === "ruin";
    const tall = b.style === "church";
    const fh = tall ? 9 : FLOOR_H;
    const floors = tall ? 1 : b.floors;
    const H = floors * fh;
    this.footprints.push({ x: b.x, z: b.z, hx: (Math.abs(Math.sin(b.yaw)) > 0.5 ? b.d : b.w) / 2, hz: (Math.abs(Math.sin(b.yaw)) > 0.5 ? b.w : b.d) / 2 });
    // Stone plinth course.
    this.lbox(b, -b.w / 2 - 0.05, b.w / 2 + 0.05, 0, 0.5, -b.d / 2 - 0.05, b.d / 2 + 0.05, STONE, false);
    for (let k = 0; k < floors; k++) {
      const y0 = k * fh;
      const top = k === floors - 1;
      const brokenTop = ruin && top;
      const o = { color: b.wall, ruin: ruin && k > 0, tall };
      // Front (door on the ground floor), back (back door), and the sides.
      this.wall(b, "x", -b.w / 2, b.w / 2, b.d / 2 - WALL_T / 2, y0, brokenTop ? fh * 0.6 : fh, { ...o, door: k === 0, shop: k === 0 && b.style === "shop" });
      this.wall(b, "x", -b.w / 2, b.w / 2, -b.d / 2 + WALL_T / 2, y0, brokenTop ? fh * 0.4 : fh, { ...o, door: k === 0 && b.w > 7 });
      this.wall(b, "z", -b.d / 2 + WALL_T, b.d / 2 - WALL_T, -b.w / 2 + WALL_T / 2, y0, fh, o);
      this.wall(b, "z", -b.d / 2 + WALL_T, b.d / 2 - WALL_T, b.w / 2 - WALL_T / 2, y0, brokenTop ? fh * 0.5 : fh, o);
      // Cornice band between storeys (visual).
      if (k > 0 && !ruin) {
        this.lbox(b, -b.w / 2 - 0.08, b.w / 2 + 0.08, y0 - 0.12, y0 + 0.08, b.d / 2 - 0.05, b.d / 2 + 0.08, TRIM, false);
      }
      if (!tall && (!top || b.roof === "flat")) this.stairs(b, y0);
      if (k > 0 && !tall) this.slab(b, y0, true);
    }
    if (b.roof === "flat") {
      this.slab(b, H, true);
      // Parapet all round, with a gap over the stair hatch.
      for (const [a0, a1, v, axis] of [
        [-b.w / 2, b.w / 2, b.d / 2 - 0.15, "x"],
        [-b.w / 2, b.w / 2, -b.d / 2 + 0.15, "x"],
        [-b.d / 2, b.d / 2, -b.w / 2 + 0.15, "z"],
        [-b.d / 2, b.d / 2, b.w / 2 - 0.15, "z"],
      ] as const) {
        if (axis === "x") this.lbox(b, a0, a1, H, H + 1.05, v - 0.15, v + 0.15, b.wall);
        else this.lbox(b, v - 0.15, v + 0.15, H, H + 1.05, a0, a1, b.wall);
      }
      this.roofs.push({ x: b.x, y: H, z: b.z, label: "" });
    } else if (b.roof === "gable") {
      this.slab(b, H, false);
      this.gableRoof(b, H, ROOF_TILE[Math.floor(this.rnd() * ROOF_TILE.length)]);
    } else if (ruin) {
      // Rubble heaps inside and out: low, solid cover.
      for (let i = 0; i < 3; i++) {
        const rx = (this.rnd() - 0.5) * b.w;
        const rz = (this.rnd() - 0.5) * (b.d + 6);
        const rw = 1.5 + this.rnd() * 2.5;
        const rhh = 0.5 + this.rnd() * 0.7;
        this.lbox(b, rx - rw / 2, rx + rw / 2, 0, rhh, rz - rw / 3, rz + rw / 3, RUBBLE);
      }
    }
    // Cover: each corner of the building (AI take cover against the walls).
    const fp = this.footprints[this.footprints.length - 1];
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      this.cover.push({ position: new THREE.Vector3(b.x + sx * (fp.hx - 0.6), 0, b.z + sz * (fp.hz - 0.6)), halfX: 0.6, halfZ: 0.6, height: Math.min(3, H) });
  }

  private church(cx: number, cz: number, yaw: number) {
    const nave: BuildingSpec = { x: cx, z: cz, yaw, w: 12, d: 22, floors: 1, style: "church", wall: STONE, roof: "gable" };
    this.building(nave);
    // Bell tower in front of the nave, climbable to a parapet roof 22 m up.
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // Behind the nave: its back door opens into the tower's front door.
    const off = -(11 + 3.2);
    const tower: BuildingSpec = { x: cx + off * s, z: cz + off * c, yaw, w: 6.4, d: 6.4, floors: 7, style: "tower", wall: 0x8f877a, roof: "flat" };
    this.building(tower);
    this.roofs[this.roofs.length - 1].label = "church tower";
  }

  // ---- Layout --------------------------------------------------------------------------
  build(): this {
    const { x: X, z: Z } = this.data;
    const HL = this.data.halfLength ?? 115;
    const HW = this.data.halfWidth ?? 125;
    const street = 10; // half-width of the main street (keeps the tanks' lane clear)
    const cross = 9;
    const square = 22;
    const r = this.rnd;
    const pick = (a: number[]) => a[Math.floor(r() * a.length)];

    // Cobbles: main street, cross street, square (visual, flush with the ground).
    const flat = (x0: number, x1: number, z0: number, z1: number) => {
      const g = new THREE.BoxGeometry(x1 - x0, 0.04, z1 - z0).translate((x0 + x1) / 2, 0.02, (z0 + z1) / 2);
      this.paint(g, STREET, 0.02);
      this.geos.push(g);
    };
    flat(X - street, X + street, Z - HL, Z + HL);
    flat(X - HW, X + HW, Z - cross, Z + cross);
    flat(X - square, X + square, Z - square, Z + square);
    // Parallel back streets either side of the main street.
    const back = 70;
    const lane = 5;
    for (const sx of [-1, 1]) flat(X + sx * back - lane, X + sx * back + lane, Z - HL, Z + HL);
    // Fountain in the square, off the tanks' lane (cover).
    const fx = X - 15;
    const fz = Z + 14;
    this.boxWorld(fx, 0.45, fz, 6, 0.9, 6, 0, STONE);
    this.boxWorld(fx, 1.6, fz, 0.9, 2.4, 0.9, 0, STONE);
    this.cover.push({ position: new THREE.Vector3(fx, 0, fz), halfX: 3, halfZ: 3, height: 0.9 });

    const styleFor = (nearSquare: boolean): { style: Style; floors: number; roof: BuildingSpec["roof"]; wall: number } => {
      const t = r();
      if (t < 0.13) return { style: "ruin", floors: 2 + Math.floor(r() * 2), roof: "none", wall: pick(PLASTER) };
      if (nearSquare && t < 0.55) return { style: "block", floors: 4 + Math.floor(r() * 3), roof: "flat", wall: pick([...PLASTER, ...BRICK]) };
      if (t < 0.45) return { style: "shop", floors: 2 + Math.floor(r() * 2), roof: "gable", wall: pick(PLASTER) };
      if (t < 0.62) return { style: "block", floors: 3 + Math.floor(r() * 2), roof: r() < 0.5 ? "flat" : "gable", wall: pick(BRICK) };
      return { style: "house", floors: 2 + Math.floor(r() * 2), roof: "gable", wall: pick(PLASTER) };
    };

    /** A row of buildings fronting a street: along `axis` from a to b, facade line at `face`. */
    const row = (axis: "x" | "z", a: number, b: number, face: number, outward: number, skip: (u: number, w: number) => boolean) => {
      let u = a;
      while (u < b - 6) {
        const w = 8 + Math.round(r() * 6);
        if (u + w > b) break;
        const uc = u + w / 2;
        if (!skip(uc, w)) {
          const d = 10 + Math.round(r() * 4);
          const near = Math.abs(axis === "z" ? uc - Z : uc - X) < square + 26;
          const st = styleFor(near);
          // Local +Z (the front) must face the street: outward is the direction away from it.
          const yaw = axis === "z" ? (outward < 0 ? Math.PI / 2 : -Math.PI / 2) : outward < 0 ? 0 : Math.PI;
          const centreAcross = face + outward * (d / 2);
          const spec: BuildingSpec = axis === "z" ? { x: centreAcross, z: uc, yaw, w, d, ...st } : { x: uc, z: centreAcross, yaw, w, d, ...st };
          this.building(spec);
        }
        u += w + (r() < 0.35 ? 3 + Math.round(r() * 3) : 0.4);
      }
    };
    // Main street, both sides: buildings stop at the square (the cross street runs out of it).
    for (const side of [-1, 1]) row("z", Z - HL, Z + HL, X + side * street, side, (u, w) => Math.abs(u - Z) < square + w / 2 + 2);
    // Back streets, both sides of each, stopping short of the cross street's rows.
    for (const sx of [-1, 1])
      for (const side of [-1, 1]) row("z", Z - HL, Z + HL, X + sx * back + side * lane, side, (u, w) => Math.abs(u - Z) < cross + 15 + w / 2);
    // Cross street, both sides, out from the square, leaving the back streets open (and room
    // for the church north-west).
    const churchX = X - 125;
    const crossesBack = (u: number, w: number) => Math.abs(Math.abs(u - X) - back) < lane + w / 2;
    for (const side of [-1, 1]) {
      row("x", X + square + 2, X + HW, Z + side * cross, side, crossesBack);
      row("x", X - HW, X - square - 2, Z + side * cross, side, (u, w) => crossesBack(u, w) || (side < 0 && Math.abs(u - churchX) < 18));
    }
    // The church with its tower on the cross street west of the square, facing the street.
    this.church(churchX, Z - cross - 11 - 0.5, 0);
    return this;
  }

  /** Put the merged mesh and the colliders into the world (each house its own, removable). */
  addTo(world: World) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    for (const [i, part] of this.parts.entries()) {
      const g = mergeGeometries(part.geos.map((x) => (x.index ? x.toNonIndexed() : x)), false);
      part.geos.forEach((x) => x.dispose());
      if (!g) continue;
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `town-house-${i}`;
      world.scene.add(mesh);
      const b = part.spec;
      const across = Math.abs(Math.sin(b.yaw)) > 0.5;
      const height = part.colliders.reduce((m, c) => Math.max(m, c.c.y + c.h.y), 0);
      const body = world.addRemovableSolid(part.colliders.map((c) => ({ c: c.c, h: c.h, q: colliderQuat(c) })));
      this.destructible.push({ spec: b, mesh, body, hx: (across ? b.d : b.w) / 2, hz: (across ? b.w : b.d) / 2, height });
    }
    this.parts = [];
    const merged = mergeGeometries(this.geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    this.geos.forEach((g) => g.dispose());
    this.geos = [];
    if (!merged) return;
    merged.computeVertexNormals();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = "town";
    world.scene.add(mesh);
    // Batched into the world's static trimeshes (see World.bakeStatics).
    const q = new THREE.Quaternion();
    const tilt = new THREE.Quaternion();
    void tilt;
    for (const c of this.colliders) world.addStaticCuboid(c.c, c.h, q.copy(colliderQuat(c)));
  }
}
