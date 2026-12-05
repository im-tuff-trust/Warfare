import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { NationDef } from "../data/nations";
import type { PaintStroke, TankPaint } from "../data/paint";
import { tankLook, type Camo, type TankLook } from "../data/tankLooks";
import type { TankDef, TankDims } from "../data/tanks";
import type { ModuleVisual } from "../data/tankModules";
import { headGeometry, headgearGeometry, limbGeometry, mat, RIG, roleOutfit, skinTone, torsoGeometry } from "./soldierParts";

/** Canvas-drawn nation marking (military markings only, README §7). */
function markingTexture(nation: NationDef): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 64, 64);
  const star = (fill: string, r: number) => {
    g.fillStyle = fill;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.4;
      g.lineTo(32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  };
  const roundel = (outer: string, mid: string, inner: string) => {
    for (const [r, col] of [
      [28, outer],
      [19, mid],
      [10, inner],
    ] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(32, 32, r, 0, Math.PI * 2);
      g.fill();
    }
  };
  switch (nation.marking) {
    case "balkenkreuz":
      g.fillStyle = "#fff";
      g.fillRect(22, 6, 20, 52);
      g.fillRect(6, 22, 52, 20);
      g.fillStyle = "#111";
      g.fillRect(26, 6, 12, 52);
      g.fillRect(6, 26, 52, 12);
      break;
    case "red_star":
      star("#c62828", 28);
      break;
    case "white_star":
      star("#f2f2f2", 28);
      break;
    case "roundel":
      roundel("#1f3f8f", "#fff", "#c62828");
      break;
    case "tricolour_roundel":
      roundel("#c62828", "#fff", "#1f3f8f");
      break;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Paint atlas: 6 × 3 cells of 256 px. Row = part (hull, turret, cupola), column = face direction
 * (+x, -x, +y, -y, +z, -z). Every painted surface has its own spot, so brush and spray strokes
 * land exactly where they were put (and nowhere else).
 */
export const ATLAS_COLS = 6;
export const ATLAS_ROWS = 3;
const CELL_PX = 256;

/** Factory finish: base coat, camouflage, grime streaks and chipping, scaled to `pxPerM`. */
function drawFactory(g: CanvasRenderingContext2D, base: number, camo: Camo, colors: number[], pxPerM: number, seed0: number) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  g.fillStyle = `#${new THREE.Color(base).getHexString()}`;
  g.fillRect(0, 0, W, H);
  let seed = (seed0 % 9973) + 1;
  const r = () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647;
  const area = (W * H) / (256 * 256);
  // Mottled base coat.
  for (let i = 0; i < 1800 * area; i++) {
    const v = r() * 0.16 - 0.08;
    g.fillStyle = v > 0 ? `rgba(255,250,230,${v})` : `rgba(20,18,10,${-v})`;
    const d = (0.08 + r() * 0.12) * pxPerM;
    g.fillRect(r() * W, r() * H, d, d);
  }
  const cc = colors.map((c) => `#${new THREE.Color(c).getHexString()}`);
  if (camo === "stripes" && cc.length) {
    for (let i = 0; i < 26 * area; i++) {
      g.save();
      g.translate(r() * W, r() * H);
      g.rotate(-0.9 + r() * 0.5);
      g.fillStyle = cc[i % cc.length];
      g.globalAlpha = 0.85;
      g.beginPath();
      g.ellipse(0, 0, (0.9 + r()) * pxPerM, (0.12 + r() * 0.12) * pxPerM, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  } else if (camo === "blotches" && cc.length) {
    for (let i = 0; i < 24 * area; i++) {
      g.fillStyle = cc[i % cc.length];
      g.globalAlpha = 0.9;
      g.beginPath();
      const x = r() * W;
      const y = r() * H;
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2;
        const rr = (0.35 + r() * 0.45) * pxPerM;
        g.lineTo(x + Math.cos(a) * rr * 1.4, y + Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
    }
  } else if (camo === "whitewash") {
    // Brushed-on winter whitewash, worn through in streaks and patches.
    g.globalAlpha = 0.85;
    g.fillStyle = cc[0] ?? "#dcdcd2";
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 70 * area; i++) {
      g.globalAlpha = 0.3 + r() * 0.5;
      g.beginPath();
      g.ellipse(r() * W, r() * H, (0.3 + r() * 0.9) * pxPerM, (0.1 + r() * 0.3) * pxPerM, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "destination-over";
    g.globalAlpha = 1;
    g.fillStyle = `#${new THREE.Color(base).getHexString()}`;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }
  g.globalAlpha = 1;
  // Grime: vertical streaks and chipped paint.
  for (let i = 0; i < 70 * area; i++) {
    g.fillStyle = `rgba(40,32,20,${0.05 + r() * 0.12})`;
    g.fillRect(r() * W, r() * H, (0.02 + r() * 0.04) * pxPerM, (0.2 + r() * 0.8) * pxPerM);
  }
  for (let i = 0; i < 120 * area; i++) {
    g.fillStyle = r() < 0.5 ? "rgba(60,58,52,0.6)" : "rgba(110,80,50,0.35)";
    g.fillRect(r() * W, r() * H, (0.02 + r() * 0.04) * pxPerM, (0.02 + r() * 0.04) * pxPerM);
  }
}

/** Draw one brush or spray stroke onto the atlas, clipped to its cell. */
export function drawStroke(g: CanvasRenderingContext2D, st: PaintStroke, pxPerM: number, from = 0) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  const col = new THREE.Color(st.color);
  const css = (a: number, k = 1) => `rgba(${Math.round(col.r * 255 * k)},${Math.round(col.g * 255 * k)},${Math.round(col.b * 255 * k)},${a})`;
  const cx = (st.cell % ATLAS_COLS) * CELL_PX;
  const cy = Math.floor(st.cell / ATLAS_COLS) * CELL_PX;
  g.save();
  g.beginPath();
  g.rect(cx, cy, CELL_PX, CELL_PX);
  g.clip();
  const P = (i: number) => [st.pts[i * 2] * W, (1 - st.pts[i * 2 + 1]) * H] as const;
  const n = st.pts.length / 2;
  const rad = st.size * pxPerM;
  let seed = Math.floor(st.pts[0] * 1e6) + from * 7919;
  const rnd = () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647;
  if (st.tool === "spray") {
    // Soft cone of paint with overspray speckle.
    for (let i = from; i < n; i++) {
      const [x, y] = P(i);
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, css(0.5));
      grad.addColorStop(0.6, css(0.25));
      grad.addColorStop(1, css(0));
      g.fillStyle = grad;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      g.fillStyle = css(0.7);
      for (let k = 0; k < 14; k++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * rad * 1.4;
        g.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1, 1);
      }
    }
  } else {
    // Brush: a solid stroke with visible bristle marks, darker and lighter streaks.
    g.lineCap = "round";
    g.lineJoin = "round";
    const start = Math.max(0, from - 1);
    const line = (w: number, style: string, dx: number, dy: number) => {
      g.strokeStyle = style;
      g.lineWidth = w;
      g.beginPath();
      for (let i = start; i < n; i++) {
        const [x, y] = P(i);
        if (i === start) g.moveTo(x + dx, y + dy);
        else g.lineTo(x + dx, y + dy);
      }
      if (n - start === 1) g.lineTo(P(start)[0] + dx + 0.1, P(start)[1] + dy);
      g.stroke();
    };
    line(Math.max(1.5, rad), css(0.92), 0, 0);
    const bw = Math.max(1, rad * 0.12);
    for (let k = 0; k < 4; k++) {
      const off = (k / 3 - 0.5) * rad * 0.7;
      line(bw, k % 2 ? css(0.5, 0.8) : css(0.4, 1), off * 0.7, off * 0.7);
    }
  }
  g.restore();
}

/** A tank's paint atlas: factory finish (or a respray), then the player's strokes. */
function buildPaintCanvas(def: TankDef, look: TankLook, nation: NationDef, paint: TankPaint | null, pxPerM: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = ATLAS_COLS * CELL_PX;
  c.height = ATLAS_ROWS * CELL_PX;
  const g = c.getContext("2d")!;
  let seed = 0;
  for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) % 99991;
  if (paint?.base !== undefined) drawFactory(g, paint.base, "plain", [], pxPerM, seed);
  else drawFactory(g, look.paint ?? nation.vehicleColor, look.camo, look.camoColors ?? [], pxPerM, seed);
  for (const st of paint?.strokes ?? []) drawStroke(g, st, pxPerM);
  return c;
}

const factoryCache = new Map<string, THREE.CanvasTexture>();

/**
 * Atlas UVs for a painted part: each triangle goes to the cell for its part and face direction,
 * its position mapped across a `size`-metre square centred on `centre`.
 */
function atlasUV(geo: THREE.BufferGeometry, part: number, size: number, centre: THREE.Vector3): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const p = g.getAttribute("position");
  const tri = new THREE.Triangle();
  const nrm = new THREE.Vector3();
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const uv = new Float32Array(p.count * 2);
  const m = 0.03;
  for (let i = 0; i + 2 < p.count; i += 3) {
    A.fromBufferAttribute(p, i);
    B.fromBufferAttribute(p, i + 1);
    C.fromBufferAttribute(p, i + 2);
    tri.set(A, B, C).getNormal(nrm);
    const ax = Math.abs(nrm.x);
    const ay = Math.abs(nrm.y);
    const az = Math.abs(nrm.z);
    const face = ax >= ay && ax >= az ? (nrm.x >= 0 ? 0 : 1) : ay >= az ? (nrm.y >= 0 ? 2 : 3) : nrm.z >= 0 ? 4 : 5;
    const cell = part * ATLAS_COLS + face;
    const c0 = cell % ATLAS_COLS;
    const r0 = Math.floor(cell / ATLAS_COLS);
    for (let k = i; k < i + 3; k++) {
      const x = p.getX(k) - centre.x;
      const y = p.getY(k) - centre.y;
      const z = p.getZ(k) - centre.z;
      const [a, b] = face < 2 ? [z, y] : face < 4 ? [x, z] : [x, y];
      const fa = Math.min(1, Math.max(0, a / size + 0.5));
      const fb = Math.min(1, Math.max(0, b / size + 0.5));
      uv[k * 2] = (c0 + m + fa * (1 - 2 * m)) / ATLAS_COLS;
      uv[k * 2 + 1] = 1 - (r0 + 1 - m - fb * (1 - 2 * m)) / ATLAS_ROWS;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** World-ish box-projected UVs (1 texture tile ≈ 2.5 m) for a non-indexed geometry. */
function boxUV(geo: THREE.BufferGeometry, scale = 0.4): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    // One projection per triangle, by its dominant normal axis.
    const nx = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2));
    const ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2));
    const nz = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let k = i; k < i + 3; k++) {
      const x = p.getX(k);
      const y = p.getY(k);
      const z = p.getZ(k);
      const [u, v] = nx >= ny && nx >= nz ? [z, y] : ny >= nz ? [x, z] : [x, y];
      uv[k * 2] = u * scale;
      uv[k * 2 + 1] = v * scale;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/**
 * A six-sided block from a bottom and top rectangle: half-widths and front/back Z at two heights.
 * Builds sloped glacis plates, sloped sides and sloped rear decks in one piece.
 */
function hexa(b: { hw: number; zf: number; zb: number; y: number }, t: { hw: number; zf: number; zb: number; y: number }): THREE.BufferGeometry {
  const v = (s: number, r: typeof b, front: boolean) => [s * r.hw, r.y, front ? r.zf : r.zb];
  const B = [v(-1, b, true), v(1, b, true), v(1, b, false), v(-1, b, false)];
  const T = [v(-1, t, true), v(1, t, true), v(1, t, false), v(-1, t, false)];
  const quads = [
    [B[0], B[3], B[2], B[1]], // bottom
    [T[0], T[1], T[2], T[3]], // top
    [B[0], B[1], T[1], T[0]], // front
    [B[2], B[3], T[3], T[2]], // back
    [B[1], B[2], T[2], T[1]], // right
    [B[3], B[0], T[0], T[3]], // left
  ];
  const pos: number[] = [];
  for (const [a, bq, c, d] of quads) pos.push(...a, ...c, ...bq, ...a, ...d, ...c);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return boxUV(g);
}

/**
 * A turret-like solid from a plan outline (x, z points; -z = front), extruded up `h` and
 * tapered toward the top (`taper` scales the top outline; `lean` slides the top backward).
 */
function planSolid(plan: [number, number][], h: number, taper: number, lean = 0, holes: [number, number][][] = []): THREE.BufferGeometry {
  const shape = new THREE.Shape(plan.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const k = p.getY(i) / h;
    const s = 1 + (taper - 1) * k;
    p.setXYZ(i, p.getX(i) * s, p.getY(i) - h / 2, p.getZ(i) * s + lean * k);
  }
  return boxUV(g);
}

/** Rounded-rectangle / ellipse / polygon outlines for turret plans. */
function ellipsePlan(hw: number, hl: number, n = 16, zOff = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * hw, Math.sin(a) * hl + zOff]);
  }
  return out;
}

/** Road wheel: rubber tyre, dished disc and hub, axis along X. */
const wheelCache = new Map<string, { tyre: THREE.BufferGeometry; disc: THREE.BufferGeometry; hub: THREE.BufferGeometry }>();
function wheelGeometry(r: number, w: number) {
  const key = `${r.toFixed(3)}.${w.toFixed(3)}`;
  let g = wheelCache.get(key);
  if (!g) {
    const tyre = new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2);
    const disc = new THREE.CylinderGeometry(r * 0.8, r * 0.86, w + 0.03, 18).rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(r * 0.22, r * 0.28, w + 0.08, 8).rotateZ(Math.PI / 2);
    g = { tyre, disc, hub };
    wheelCache.set(key, g);
  }
  return g;
}

/** Toothed drive sprocket, axis along X. */
const sprocketCache = new Map<string, THREE.BufferGeometry>();
function sprocketGeometry(r: number, w: number): THREE.BufferGeometry {
  const key = `${r.toFixed(3)}.${w.toFixed(3)}`;
  let g = sprocketCache.get(key);
  if (!g) {
    const shape = new THREE.Shape();
    const teeth = 13;
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i / (teeth * 2)) * Math.PI * 2;
      const rr = i % 2 === 0 ? r : r * 0.86;
      if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
    sprocketCache.set(key, g);
  }
  return g;
}

type AddFn = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => THREE.Mesh;

/**
 * Procedural tank (README §7): nation-styled hull (sloped or boxy plates, sponsons), the right
 * running gear (interleaved, Christie, bogies, panniers, skirts) with wheels that turn and tracks
 * that scroll, a turret shaped for the tank (cast, welded, hexagonal, horseshoe, casemate, open),
 * mantlet, muzzle brake, cupola, stowage, camouflage and weathering, and a commander who turns
 * out of the hatch and takes the pintle MG out of its stowage (README §4.2).
 * Proportions come from `tankDims` (hitboxes use the same numbers); the look from tankLooks.ts.
 */
export class TankModel {
  readonly root = new THREE.Group();
  readonly turret = new THREE.Group();
  readonly gun = new THREE.Group();
  readonly muzzle = new THREE.Object3D();
  /** Where the commander's head is when turned out (camera pivot / hitboxes). */
  readonly cupola = new THREE.Object3D();
  readonly hullY: number;
  readonly turretY: number;
  readonly look: TankLook;
  private hatch: THREE.Mesh;
  private commander = new THREE.Group();
  private cmdShoulder: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private cmdElbow: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private hatchBase = new THREE.Group();
  /** Pintle MG: stowed on the roof, lifted onto its mount and aimed. */
  private pintle: { mount: THREE.Group; gun: THREE.Group } | null = null;
  private pintleT = 0;
  private pintleYaw = 0;
  private bodyMats: THREE.MeshStandardMaterial[] = [];
  private paintMats = new Set<THREE.Material>();
  private paintCanvas: HTMLCanvasElement | null = null;
  private paintMap!: THREE.CanvasTexture;
  private atlasM = 1;
  private pxPerM = 1;
  readonly barrelMat: THREE.MeshStandardMaterial;
  /** Meshes carrying the paint atlas (for brush / spray raycasts). */
  readonly paintables: THREE.Mesh[] = [];
  barrelMesh: THREE.Mesh | null = null;
  private wheels: { obj: THREE.Object3D; r: number }[] = [];
  private trackOffset = 0;
  private trackTex: THREE.CanvasTexture;
  private hatchOpen = 1;

  constructor(
    readonly def: TankDef,
    readonly dims: TankDims,
    readonly nation: NationDef,
    visuals: readonly ModuleVisual[] = [],
    gunLengthMult = 1,
    /** A custom paint job (own atlas canvas, can be painted on live), or null for the factory finish. */
    customPaint: TankPaint | null = null,
  ) {
    const look = (this.look = tankLook(def.id));
    const [hw, hh, hl] = dims.hull;
    const [tw, th, tl] = dims.turret;
    const s = hl / 6;
    const clearance = 0.42 * (hh / 1.25);
    this.hullY = clearance + hh / 2;
    this.turretY = clearance + hh + th / 2;
    const yTop = clearance + hh;
    const trackW = dims.trackWidth;

    // Paint atlas: shared per tank type for factory finishes, own canvas for a custom paint job.
    this.atlasM = hl * 1.15;
    this.pxPerM = CELL_PX / this.atlasM;
    let paintMap: THREE.CanvasTexture;
    if (customPaint) {
      this.paintCanvas = buildPaintCanvas(def, look, nation, customPaint, this.pxPerM);
      paintMap = new THREE.CanvasTexture(this.paintCanvas);
    } else {
      const key = `${def.id}.${hl.toFixed(2)}`;
      paintMap = factoryCache.get(key) ?? new THREE.CanvasTexture(buildPaintCanvas(def, look, nation, null, this.pxPerM));
      factoryCache.set(key, paintMap);
    }
    paintMap.colorSpace = THREE.SRGBColorSpace;
    paintMap.anisotropy = 4;
    this.paintMap = paintMap;
    const paintM = new THREE.MeshStandardMaterial({ map: paintMap, roughness: 0.82, metalness: 0.12 });
    const paint = paintM;
    // Lower hull and running gear carry mud.
    const dirty = new THREE.MeshStandardMaterial({ map: paintMap, color: 0xa08a6a, roughness: 0.95, metalness: 0.05 });
    this.paintMats = new Set([paint, dirty]);
    this.barrelMat = new THREE.MeshStandardMaterial({ color: customPaint?.barrel ?? look.barrel ?? look.paint ?? nation.vehicleColor, roughness: 0.6, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2a26, roughness: 0.9 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1d1c1a, roughness: 0.95 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x3e3e3a, roughness: 0.45, metalness: 0.6 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.95 });
    const canvasMat = new THREE.MeshStandardMaterial({ color: 0x6b6446, roughness: 1 });
    this.bodyMats.push(paint, dirty);

    // Track texture (scrolls when moving): plates with grousers.
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#24231e";
    g.fillRect(0, 0, 16, 64);
    for (let y = 0; y < 64; y += 8) {
      g.fillStyle = "#3d3b33";
      g.fillRect(0, y, 16, 5);
      g.fillStyle = "#57534a";
      g.fillRect(2, y + 1, 12, 1);
    }
    this.trackTex = new THREE.CanvasTexture(c);
    this.trackTex.colorSpace = THREE.SRGBColorSpace;
    this.trackTex.wrapS = this.trackTex.wrapT = THREE.RepeatWrapping;
    this.trackTex.repeat.set(1, hl / 0.6);
    const trackMat = new THREE.MeshStandardMaterial({ map: this.trackTex, roughness: 1, metalness: 0.2 });

    // Static pieces are gathered per (parent, material) and merged into one mesh each.
    const batches = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
    const put = (parent: THREE.Object3D, m: THREE.Material, geo: THREE.BufferGeometry) => {
      let byMat = batches.get(parent);
      if (!byMat) batches.set(parent, (byMat = new Map()));
      const list = byMat.get(m) ?? [];
      list.push(geo);
      byMat.set(m, list);
    };
    const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number) => boxUV(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const cylX = (r: number, len: number, x: number, y: number, z: number, seg = 10) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z);
    const cylZ = (r1: number, r2: number, len: number, x: number, y: number, z: number, seg = 10) => new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
    const add: AddFn = (parent, geo, m, x, y, z) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // ── Running gear ───────────────────────────────────────────────────
    const wr = look.wheelR * s;
    const trackT = 0.07 * s;
    const pannier = look.suspension === "pannier";
    const trackTop = pannier ? clearance + hh * 0.92 : Math.max(clearance + hh * 0.45, 2 * wr + trackT + 0.08 * s);
    const rs = Math.min(0.3 * s, (trackTop - trackT) * 0.42);
    const sprY = trackTop - rs - trackT / 2;
    const zSpr = (look.sprocketFront ? -1 : 1) * (hl / 2 - rs);
    const zIdl = -zSpr;
    const n = look.wheels;
    const wheelSpan = hl - rs * 4.2;
    const wheelZ = (i: number) => -wheelSpan / 2 + (n === 1 ? 0 : (i * wheelSpan) / (n - 1));
    for (const side of [-1, 1]) {
      const x = side * (hw / 2 - trackW / 2);
      // Track: top and bottom runs, the slopes down to the end wheels, and the wraps.
      const z1 = wheelZ(0);
      const zn = wheelZ(n - 1);
      put(this.root, trackMat, boxAt(trackW, trackT, Math.abs(zIdl - zSpr), x, trackTop - trackT / 2, 0));
      put(this.root, trackMat, boxAt(trackW, trackT, zn - z1, x, trackT / 2, (z1 + zn) / 2));
      for (const [zEnd, zWheel] of [
        [Math.min(zSpr, zIdl), z1],
        [Math.max(zSpr, zIdl), zn],
      ]) {
        const a = new THREE.Vector2(zEnd, sprY - rs * 0.7);
        const b = new THREE.Vector2(zWheel, trackT / 2);
        const len = a.distanceTo(b);
        const geo = boxAt(trackW, trackT, len, 0, 0, 0).rotateX(-Math.atan2(b.y - a.y, b.x - a.x));
        put(this.root, trackMat, geo.translate(x, (a.y + b.y) / 2, (a.x + b.x) / 2));
        put(this.root, trackMat, new THREE.CylinderGeometry(rs + trackT * 0.6, rs + trackT * 0.6, trackW, 16, 1, true).rotateZ(Math.PI / 2).translate(x, sprY, zEnd));
      }
      // Sprocket (toothed) and idler.
      const xo = x + side * (trackW / 2 - 0.02);
      const spr = add(this.root, sprocketGeometry(rs * 0.95, trackW * 0.5), metal, xo, sprY, zSpr);
      this.wheels.push({ obj: spr, r: rs });
      const idl = new THREE.Group();
      idl.position.set(xo, sprY, zIdl);
      this.root.add(idl);
      const ig = wheelGeometry(rs * 0.9, trackW * 0.4);
      add(idl, ig.tyre, rubber, 0, 0, 0);
      add(idl, ig.disc, dirty, 0, 0, 0);
      add(idl, ig.hub, metal, 0, 0, 0);
      this.wheels.push({ obj: idl, r: rs });

      const roadWheel = (z: number, r: number, xOff = 0, w = trackW * 0.55) => {
        const grp = new THREE.Group();
        grp.position.set(x + side * xOff, r + trackT, z);
        this.root.add(grp);
        const wg = wheelGeometry(r, w);
        add(grp, wg.tyre, rubber, 0, 0, 0);
        add(grp, wg.disc, dirty, side * 0.01, 0, 0);
        add(grp, wg.hub, metal, side * 0.02, 0, 0);
        this.wheels.push({ obj: grp, r });
      };
      const returnRoller = (z: number) => put(this.root, metal, cylX(0.09 * s, trackW * 0.4, x, trackTop - trackT - 0.09 * s, z, 8));
      switch (look.suspension) {
        case "interleaved":
          // Two staggered rows of big wheels overlapping.
          for (let i = 0; i < n; i++) roadWheel(wheelZ(i), wr, i % 2 === 0 ? trackW * 0.22 : -trackW * 0.18, trackW * 0.3);
          break;
        case "christie":
          for (let i = 0; i < n; i++) roadWheel(wheelZ(i), wr);
          break;
        case "leaf":
          for (let i = 0; i < n; i++) roadWheel(wheelZ(i), wr);
          for (let i = 0; i < Math.ceil(n / 2); i++) {
            const za = wheelZ(i * 2);
            const zb = wheelZ(Math.min(n - 1, i * 2 + 1));
            put(this.root, dark, boxAt(0.12 * s, 0.14 * s, zb - za + 0.1, x + side * trackW * 0.38, wr + trackT, (za + zb) / 2));
          }
          for (let i = 0; i < 4; i++) returnRoller(-wheelSpan / 2 + ((i + 0.5) * wheelSpan) / 4);
          break;
        case "torsion":
          for (let i = 0; i < n; i++) roadWheel(wheelZ(i), wr);
          for (let i = 0; i < Math.max(3, n - 3); i++) returnRoller(-wheelSpan / 2 + ((i + 0.5) * wheelSpan) / Math.max(3, n - 3));
          break;
        case "vvss":
        case "hvss": {
          // Three bogies of two wheels; HVSS has doubled wheels and a horizontal spring.
          for (let b = 0; b < 3; b++) {
            const zc = -wheelSpan / 2 + wr * 1.2 + (b * (wheelSpan - wr * 2.4)) / 2;
            for (const dz of [-wr * 1.05, wr * 1.05]) {
              if (look.suspension === "hvss") {
                roadWheel(zc + dz, wr, trackW * 0.2, trackW * 0.25);
                roadWheel(zc + dz, wr, -trackW * 0.2, trackW * 0.25);
              } else roadWheel(zc + dz, wr);
            }
            if (look.suspension === "vvss") {
              put(this.root, dirty, boxAt(0.18 * s, wr * 1.6, wr * 1.5, x + side * trackW * 0.1, wr * 1.9 + trackT, zc));
              returnRoller(zc + wr * 0.4);
            } else {
              put(this.root, metal, cylZ(0.07 * s, 0.07 * s, wr * 2.2, x + side * trackW * 0.45, wr + trackT, zc));
              returnRoller(zc);
            }
          }
          break;
        }
        case "pannier":
          for (let i = 0; i < n; i++) roadWheel(wheelZ(i), wr);
          // Tall armoured panniers over the tracks, along the hull sides.
          put(this.root, paint, boxAt(trackW * 0.92, trackTop - wr * 2.6, hl * 0.82, x, (trackTop + wr * 2.6) / 2, 0));
          for (let i = 0; i < 5; i++) put(this.root, dark, boxAt(0.02, 0.14 * s, 0.32 * s, x + side * trackW * 0.47, wr * 3.4, -hl * 0.32 + i * hl * 0.16));
          break;
        case "skirted":
          for (let i = 0; i < n; i++) roadWheel(wheelZ(i), wr);
          // Armoured side skirt with mud chutes.
          put(this.root, paint, boxAt(0.06 * s, trackTop - wr * 1.3, hl * 0.9, x + side * (trackW / 2 + 0.04), (trackTop + wr * 1.3) / 2 + 0.02, 0));
          for (let i = 0; i < 5; i++) put(this.root, dark, boxAt(0.02, 0.12 * s, 0.28 * s, x + side * (trackW / 2 + 0.08), wr * 1.6, -hl * 0.32 + i * hl * 0.16));
          break;
      }
      // Fenders over the tracks.
      if (!pannier && look.suspension !== "skirted") put(this.root, dirty, boxAt(trackW + 0.06, 0.03, hl * 0.98, x, trackTop + 0.02, 0));
    }

    // ── Hull ────────────────────────────────────────────────────────────
    const yMid = Math.max(trackTop - 0.02, clearance + hh * (1 - look.upperFrac));
    const lowerHW = hw / 2 - trackW;
    const tan = (d: number) => Math.tan((d * Math.PI) / 180);
    const lowerH = yMid - clearance;
    const upperH = yTop - yMid;
    put(
      this.root,
      dirty,
      hexa({ hw: lowerHW, y: clearance, zf: -hl / 2 + lowerH * tan(look.noseDeg), zb: hl / 2 - lowerH * tan(20) }, { hw: lowerHW, y: yMid, zf: -hl / 2, zb: hl / 2 }),
    );
    const upperHW = look.sponsons ? hw / 2 : lowerHW + (pannier ? trackW * 0.1 : 0);
    const zfTop = -hl / 2 + Math.min(hl * 0.4, upperH * tan(look.glacisDeg));
    const zbTop = hl / 2 - Math.min(hl * 0.25, upperH * tan(look.rearDeg));
    put(this.root, paint, hexa({ hw: upperHW, y: yMid, zf: -hl / 2, zb: hl / 2 }, { hw: upperHW * (1 - look.sideSlope), y: yTop, zf: zfTop, zb: zbTop }));
    const glacisMid = (-hl / 2 + zfTop) / 2;
    const glacisAngle = Math.atan2(zfTop + hl / 2, upperH);
    // Driver's visor and periscopes on the front plate.
    const visor = boxAt(0.42 * s, 0.12 * s, 0.08, 0, 0, 0).rotateX(-glacisAngle);
    put(this.root, dark, visor.translate(-hw * 0.2, yMid + upperH * 0.6, glacisMid + (zfTop + hl / 2) * 0.1));
    put(this.root, dark, boxAt(0.18 * s, 0.07 * s, 0.14 * s, -hw * 0.2, yTop + 0.035 * s, zfTop + 0.15 * s));
    // Headlights.
    for (const sx of [-1, 1]) put(this.root, metal, cylZ(0.07 * s, 0.07 * s, 0.1 * s, sx * upperHW * 0.75, yTop + 0.06 * s, -hl / 2 + 0.06 * s));
    // Engine deck: grilles and hatches.
    const deckZ = (zbTop + Math.max(dims.turretZ + tl * 0.6, 0)) / 2;
    for (let i = 0; i < 5; i++) put(this.root, dark, boxAt(upperHW * 1.1 * (1 - look.sideSlope), 0.03, 0.06 * s, 0, yTop + 0.015, deckZ - 0.3 * s + i * 0.15 * s));
    put(this.root, paint, boxAt(upperHW * 0.7, 0.05 * s, 0.5 * s, 0, yTop + 0.03, deckZ + 0.55 * s));
    // Tow hooks.
    for (const sx of [-1, 1]) put(this.root, metal, boxAt(0.08 * s, 0.14 * s, 0.14 * s, sx * lowerHW * 0.7, clearance + 0.12 * s, -hl / 2 + lowerH * tan(look.noseDeg) * 0.2 - 0.05 * s));

    // ── Extras (the details that tell tanks apart) ─────────────────────
    const rearY = (yMid + yTop) / 2;
    for (const e of look.extras) {
      switch (e) {
        case "exhausts":
          for (const sx of [-1, 1]) put(this.root, metal, cylZ(0.08 * s, 0.08 * s, 0.4 * s, sx * upperHW * 0.4, rearY, hl / 2 + 0.05 * s));
          break;
        case "verticalExhausts":
          for (const sx of [-1, 1]) put(this.root, metal, new THREE.CylinderGeometry(0.08 * s, 0.09 * s, 0.7 * s, 10).translate(sx * upperHW * 0.35, yTop + 0.1 * s, hl / 2 - 0.05 * s));
          break;
        case "spareTracks":
          // Spare links across the front plate.
          for (let i = 0; i < 4; i++) {
            const k = 0.25 + i * 0.17;
            const geo = boxAt(lowerHW * 1.3, 0.05 * s, 0.14 * s, 0, 0, 0).rotateX(-glacisAngle);
            put(this.root, dark, geo.translate(0, yMid + upperH * k + 0.03, -hl / 2 + (zfTop + hl / 2) * k - 0.04));
          }
          break;
        case "jerrycans":
          for (let i = 0; i < 3; i++) put(this.root, mat(0x4a4f36, 0.7), boxAt(0.16 * s, 0.32 * s, 0.26 * s, upperHW * 0.75, yTop + 0.16 * s, zbTop - 0.25 * s - i * 0.3 * s));
          break;
        case "fuelDrums":
          for (const sx of [-1, 1])
            for (let i = 0; i < 2; i++) put(this.root, metal, cylZ(0.17 * s, 0.17 * s, 0.6 * s, sx * (upperHW + 0.1 * s), yMid + 0.1 * s, hl * 0.18 + i * 0.7 * s));
          break;
        case "bins":
          for (const sx of [-1, 1]) put(this.root, paint, boxAt(0.3 * s, 0.35 * s, hl * 0.35, sx * (hw / 2 - 0.12 * s), trackTop + 0.2 * s, hl * 0.12));
          break;
        case "toolbox":
          put(this.root, paint, boxAt(0.25 * s, 0.22 * s, 0.6 * s, -upperHW * 0.8, yTop + 0.1 * s, zbTop - 0.5 * s));
          // Shovel and axe on the deck.
          put(this.root, wood, boxAt(0.05 * s, 0.03, 1.1 * s, upperHW * 0.5, yTop + 0.02, deckZ));
          break;
        case "logs":
          put(this.root, wood, cylX(0.14 * s, hw * 0.9, 0, yTop + 0.14 * s, zbTop + 0.05 * s, 8));
          break;
        case "handrails":
          for (const sx of [-1, 1]) put(this.root, metal, cylZ(0.02, 0.02, hl * 0.5, sx * upperHW * (1 - look.sideSlope) * 0.98, yTop - 0.15 * s, 0, 6));
          break;
        case "schurzen":
          // Thin spaced plates hung outside the tracks.
          for (const sx of [-1, 1])
            for (let i = 0; i < 5; i++) put(this.root, paint, boxAt(0.03, trackTop * 0.5, hl * 0.17, sx * (hw / 2 + 0.07 * s), trackTop * 0.72, -hl * 0.36 + i * hl * 0.18));
          break;
        case "hullGun": {
          // Char B1: the 75 mm in the hull front, right side.
          put(this.root, paint, boxAt(0.5 * s, 0.4 * s, 0.4 * s, hw * 0.15, yMid + upperH * 0.3, -hl / 2 + 0.1 * s));
          put(this.root, metal, cylZ(0.06 * s, 0.07 * s, 0.9 * s, hw * 0.15, yMid + upperH * 0.3, -hl / 2 - 0.45 * s));
          break;
        }
        case "tailSkid":
          put(this.root, dirty, hexa({ hw: lowerHW * 0.6, y: clearance * 0.6, zf: hl / 2, zb: hl / 2 + 0.9 * s }, { hw: lowerHW * 0.6, y: clearance + 0.2 * s, zf: hl / 2, zb: hl / 2 + 0.6 * s }));
          break;
        case "hullMg":
          break;
      }
    }
    // Hull MG ball for tanks with a radio operator/hull gunner.
    if (def.crew.some((c) => c.role === "radio")) {
      const ball = new THREE.SphereGeometry(0.13 * s, 10, 8).translate(hw * 0.22, yMid + upperH * 0.4, -hl / 2 + (zfTop + hl / 2) * 0.4 - 0.04);
      put(this.root, metal, ball);
      put(this.root, metal, cylZ(0.025, 0.025, 0.35 * s, hw * 0.22, yMid + upperH * 0.4, -hl / 2 + (zfTop + hl / 2) * 0.4 - 0.2 * s, 6));
    }

    // ── Turret ─────────────────────────────────────────────────────────
    this.turret.position.set(0, this.turretY, dims.turretZ);
    this.root.add(this.turret);
    const [sw, sh, sl] = look.turretScale ?? [1, 1, 1];
    // Visual turret: scaled from the hitbox size; kept within the hull width.
    const TW = Math.min(tw * sw, hw * 0.98);
    const TH = th * sh;
    const TL = tl * sl;
    const bustleL = TL * look.bustle;
    const tY = (TH - th) / 2; // keep the bottom on the hull roof
    let roofY = th / 2 + (TH - th);
    switch (look.turret) {
      case "box":
        put(this.turret, paint, planSolid([[-TW / 2, -TL / 2], [TW / 2, -TL / 2], [TW / 2, TL / 2], [-TW / 2, TL / 2]], TH, 0.84, 0.06 * s).translate(0, tY, 0));
        break;
      case "slab":
        put(this.turret, paint, planSolid([[-TW / 2, -TL / 2], [TW / 2, -TL / 2], [TW / 2, TL / 2], [-TW / 2, TL / 2]], TH, 0.97).translate(0, tY, 0));
        // Bolted plate edges.
        for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) put(this.turret, metal, new THREE.SphereGeometry(0.025, 5, 4).translate(sx * (TW / 2 + 0.005), tY + TH * 0.35, -TL * 0.4 + i * TL * 0.2));
        break;
      case "horseshoe": {
        const plan: [number, number][] = [[-TW / 2, -TL / 2], [TW / 2, -TL / 2]];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI;
          plan.push([Math.cos(a) * (TW / 2), TL * 0.05 + Math.sin(a) * TL * 0.45]);
        }
        put(this.turret, paint, planSolid(plan, TH, 0.96).translate(0, tY, 0));
        // Stowage bin on the back.
        put(this.turret, paint, boxAt(TW * 0.6, TH * 0.5, 0.35 * s, 0, tY + TH * 0.05, TL / 2 + 0.15 * s));
        break;
      }
      case "wedge":
        put(this.turret, paint, planSolid([[-TW * 0.38, -TL / 2], [TW * 0.38, -TL / 2], [TW / 2, TL / 2], [-TW / 2, TL / 2]], TH, 0.72, 0.08 * s).translate(0, tY, 0));
        break;
      case "hex":
        put(this.turret, paint, planSolid([[-TW * 0.3, -TL / 2], [TW * 0.3, -TL / 2], [TW / 2, -TL * 0.1], [TW / 2, TL * 0.35], [TW * 0.3, TL / 2], [-TW * 0.3, TL / 2], [-TW / 2, TL * 0.35], [-TW / 2, -TL * 0.1]], TH, 0.78, 0.05 * s).translate(0, tY, 0));
        break;
      case "cast":
      case "apx": {
        const apx = look.turret === "apx";
        put(this.turret, paint, planSolid(ellipsePlan(TW / 2, TL / 2, 18), TH * 0.7, apx ? 0.9 : 0.86).translate(0, tY - TH * 0.15, 0));
        const dome = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale((TW / 2) * (apx ? 0.9 : 0.86), TH * 0.32, (TL / 2) * (apx ? 0.9 : 0.86));
        put(this.turret, paint, boxUV(dome.translate(0, tY + TH * 0.2, 0)));
        roofY = th / 2 + (TH - th) + TH * 0.12;
        break;
      }
      case "casemate":
        // Fixed superstructure: steep front, sloped sides, flat roof.
        put(this.turret, paint, planSolid([[-TW / 2, -TL / 2], [TW / 2, -TL / 2], [TW / 2, TL / 2], [-TW / 2, TL / 2]], TH, 0.8, 0.22 * s).translate(0, tY, 0));
        break;
      case "open": {
        // Sloped walls round an open fighting compartment, counterweights on the back.
        const outer = ellipsePlan(TW / 2, TL / 2, 6);
        const inner = ellipsePlan(TW / 2 - 0.08 * s, TL / 2 - 0.08 * s, 6).reverse();
        put(this.turret, paint, planSolid(outer, TH, 0.78, 0, [inner]).translate(0, tY, 0));
        for (const sx of [-1, 1]) put(this.turret, paint, boxAt(TW * 0.3, TH * 0.6, 0.4 * s, sx * TW * 0.2, tY - TH * 0.1, TL / 2 + 0.2 * s));
        roofY = th / 2 + (TH - th) - TH * 0.4;
        break;
      }
    }
    if (bustleL > 0.01 && look.turret !== "open") put(this.turret, paint, boxAt(TW * 0.72, TH * 0.55, bustleL, 0, tY + TH * 0.12, TL / 2 + bustleL / 2 - 0.05 * s));
    // Pistol ports / vision blocks on the turret sides.
    if (look.turret !== "open")
      for (const sx of [-1, 1]) put(this.turret, dark, boxAt(0.03, 0.1 * s, 0.16 * s, sx * TW * 0.43, tY + TH * 0.1, -TL * 0.05));

    // Markings on both turret sides.
    const markMat = new THREE.MeshBasicMaterial({ map: markingTexture(nation), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const side of [-1, 1]) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(TH * 0.6, TH * 0.6), markMat);
      plane.position.set(side * (TW / 2 * (look.turret === "wedge" ? 0.9 : 0.95) + 0.02), tY - TH * 0.05, TL * 0.12);
      plane.rotation.y = side * (Math.PI / 2);
      this.turret.add(plane);
    }

    // ── Mantlet and gun ────────────────────────────────────────────────
    const front = -TL / 2;
    const gy = tY - TH * 0.05;
    this.gun.position.set(0, gy, front - 0.12 * s);
    this.turret.add(this.gun);
    switch (look.mantlet) {
      case "box":
        put(this.turret, metal, boxAt(TW * 0.42, TH * 0.6, 0.26 * s, 0, gy, front - 0.08 * s));
        break;
      case "rotor":
        put(this.turret, paint, boxAt(TW * 0.5, TH * 0.55, 0.18 * s, 0, gy, front - 0.06 * s));
        put(this.turret, paint, boxAt(TW * 0.3, TH * 0.4, 0.2 * s, 0, gy, front - 0.2 * s));
        break;
      case "curved":
        put(this.turret, paint, cylX(TH * 0.36, TW * 0.45, 0, gy - TH * 0.05, front - 0.02, 16));
        break;
      case "saukopf":
        put(this.turret, paint, cylZ(0.18 * s, 0.34 * s, 0.6 * s, 0, gy, front - 0.25 * s, 12));
        break;
      case "cast":
        put(this.turret, paint, boxUV(new THREE.SphereGeometry(1, 14, 10).scale(TW * 0.26, TH * 0.32, 0.26 * s).translate(0, gy, front - 0.04)));
        break;
    }
    const r = 0.05 + def.mainGun.caliberMm / 1400;
    const gunLength = dims.gunLength * gunLengthMult;
    // Barrel: sleeve at the mantlet, tapering tube, muzzle brake.
    const gunParts: THREE.BufferGeometry[] = [
      cylZ(r * 1.5, r * 1.6, 0.5 * s, 0, 0, -0.25 * s, 12),
      cylZ(r, r * 1.2, gunLength - 0.4 * s, 0, 0, -0.4 * s - (gunLength - 0.4 * s) / 2, 12),
    ];
    if (look.brake === "double") gunParts.push(cylZ(r * 1.7, r * 1.7, 0.14 * s, 0, 0, -gunLength - 0.02, 10), cylZ(r * 1.7, r * 1.7, 0.14 * s, 0, 0, -gunLength + 0.18 * s, 10), cylZ(r * 1.2, r * 1.2, 0.36 * s, 0, 0, -gunLength + 0.08 * s, 10));
    if (look.brake === "single" || gunLengthMult > 1) gunParts.push(cylZ(r * 1.45, r * 1.5, 0.24 * s, 0, 0, -gunLength + 0.05, 10));
    if (def.mainGun.caliberMm >= 100) gunParts.push(cylZ(r * 1.45, r * 1.45, 0.4 * s, 0, 0, -gunLength * 0.55, 10)); // fume extractor
    const aa = def.aa;
    if (def.mg) {
      // Tankette: a small armoured mantlet with thin machine-gun barrels in cooling jackets.
      const n = def.mg.count;
      const sp = 0.16;
      const len = 0.75;
      put(this.gun, paint, new THREE.BoxGeometry(n * sp + 0.16, 0.24, 0.3).translate(0, 0, -0.05));
      for (let k = 0; k < n; k++) {
        const x = (k - (n - 1) / 2) * sp;
        put(this.gun, this.barrelMat, cylZ(0.04, 0.04, len * 0.55, x, 0, -0.2 - len * 0.275, 8));
        put(this.gun, this.barrelMat, cylZ(0.014, 0.014, len, x, 0, -0.2 - len / 2, 6));
      }
      this.muzzle.position.set(0, 0, -0.2 - len - 0.05);
    } else if (aa) {
      // SPAAG: a cradle with the barrels side by side (Flakvierling: two over two), flash hiders
      // and ammunition magazines on top.
      const n = aa.barrels;
      const rows = n === 4 ? 2 : 1;
      const perRow = n / rows;
      const len = Math.max(1.6 * s, gunLength * 0.8);
      put(this.gun, paint, new THREE.BoxGeometry(perRow * aa.spacingM + 0.25 * s, rows * 0.22 * s + 0.15 * s, 0.9 * s).translate(0, 0, 0.1 * s));
      for (let k = 0; k < n; k++) {
        const x = ((k % perRow) - (perRow - 1) / 2) * aa.spacingM;
        const y = rows > 1 ? (Math.floor(k / perRow) - 0.5) * 0.24 * s : 0;
        put(this.gun, this.barrelMat, cylZ(r, r * 1.1, len, x, y, -len / 2 - 0.3 * s, 10));
        put(this.gun, this.barrelMat, cylZ(r * 1.6, r * 1.4, 0.22 * s, x, y, -len - 0.3 * s, 8));
        put(this.gun, this.barrelMat, new THREE.BoxGeometry(0.12 * s, 0.22 * s, 0.3 * s).translate(x, y + 0.2 * s, 0.05 * s));
      }
      this.muzzle.position.set(0, 0, -len - 0.45 * s);
    } else {
      for (const gp of gunParts) put(this.gun, this.barrelMat, gp);
      this.muzzle.position.set(0, 0, -gunLength - 0.15);
    }
    this.gun.add(this.muzzle);

    // ── Cupola, hatch and commander ────────────────────────────────────
    const hatchBase = this.hatchBase;
    hatchBase.position.set(tw * 0.15, th / 2, tl * 0.15);
    hatchBase.position.y = roofY;
    this.turret.add(hatchBase);
    const cupR = 0.33 * s;
    switch (look.cupola) {
      case "german":
        put(hatchBase, paint, new THREE.CylinderGeometry(cupR, cupR * 1.05, 0.2 * s, 16).translate(0, 0.1 * s, 0));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          put(hatchBase, dark, boxAt(0.1 * s, 0.06 * s, 0.03, Math.cos(a) * cupR, 0.12 * s, Math.sin(a) * cupR).rotateY(0));
        }
        break;
      case "allround":
        put(hatchBase, paint, new THREE.CylinderGeometry(cupR, cupR * 1.08, 0.14 * s, 12).translate(0, 0.07 * s, 0));
        for (let i = 0; i < 4; i++) put(hatchBase, dark, boxAt(0.08 * s, 0.08 * s, 0.08 * s, Math.cos(i * 1.57) * cupR * 0.9, 0.15 * s, Math.sin(i * 1.57) * cupR * 0.9));
        break;
      case "soviet":
        put(hatchBase, paint, new THREE.CylinderGeometry(cupR * 1.05, cupR * 1.1, 0.07 * s, 12).translate(0, 0.035 * s, 0));
        put(hatchBase, dark, boxAt(0.12 * s, 0.1 * s, 0.12 * s, -cupR * 1.3, 0.05 * s, -cupR * 0.4));
        break;
      case "dome":
        put(hatchBase, paint, boxUV(new THREE.SphereGeometry(cupR * 1.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1)));
        break;
      case "split":
        put(hatchBase, paint, new THREE.CylinderGeometry(cupR * 1.1, cupR * 1.15, 0.06 * s, 12).translate(0, 0.03 * s, 0));
        break;
    }
    const hatchY = look.cupola === "german" ? 0.2 * s : look.cupola === "allround" ? 0.14 * s : 0.07 * s;
    this.hatch = add(hatchBase, new THREE.CylinderGeometry(0.31 * s, 0.31 * s, 0.05, 14), paint, 0, hatchY + 0.025, 0);
    this.hatch.geometry.translate(0, 0, 0.31 * s);
    this.hatch.position.z = -0.31 * s;

    this.buildCommander(nation);
    hatchBase.add(this.commander);
    this.cupola.position.set(0, 0.62, 0);
    this.commander.add(this.cupola);

    // Antenna.
    if (def.hasRadio) put(this.turret, dark, new THREE.CylinderGeometry(0.008, 0.012, 2.4 * s, 4).translate(-TW * 0.38, roofY + 1.2 * s, TL * 0.3));

    this.addModules(visuals, add, { paint, dark, metal, canvas: canvasMat });

    // Merge the static batches.
    for (const [parent, byMat] of batches) {
      for (const [m, list] of byMat) {
        const geos = list.map((gm) => {
          const ng = gm.index ? gm.toNonIndexed() : gm;
          if (!ng.getAttribute("normal")) ng.computeVertexNormals();
          if (this.paintMats.has(m)) {
            // Painted parts get atlas UVs in their parent's space: hull, turret, cupola.
            const part = parent === this.root ? 0 : parent === this.hatchBase ? 2 : 1;
            const centre = part === 0 ? new THREE.Vector3(0, this.hullY, 0) : new THREE.Vector3();
            atlasUV(ng, part, part === 2 ? 1.6 : this.atlasM, centre);
          } else if (!ng.getAttribute("uv")) boxUV(ng);
          for (const name of Object.keys(ng.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") ng.deleteAttribute(name);
          return ng;
        });
        const merged = mergeGeometries(geos, false);
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, m);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (this.paintMats.has(m)) this.paintables.push(mesh);
        if (m === this.barrelMat) this.barrelMesh = mesh;
        parent.add(mesh);
      }
    }
  }

  /** Paint a stroke onto this tank (custom paint job only), from point index `from` on. */
  paintStroke(st: PaintStroke, from = 0) {
    if (!this.paintCanvas) return;
    drawStroke(this.paintCanvas.getContext("2d")!, st, st.cell >= ATLAS_COLS * 2 ? CELL_PX / 1.6 : this.pxPerM, from);
    this.paintMap.needsUpdate = true;
  }

  /** Repaint the whole atlas from a paint job (undo, respray). */
  repaint(paint: TankPaint) {
    if (!this.paintCanvas) return;
    const fresh = buildPaintCanvas(this.def, this.look, this.nation, { ...paint, strokes: [] }, this.pxPerM);
    const g = this.paintCanvas.getContext("2d")!;
    g.drawImage(fresh, 0, 0);
    for (const st of paint.strokes) drawStroke(g, st, st.cell >= ATLAS_COLS * 2 ? CELL_PX / 1.6 : this.pxPerM);
    this.paintMap.needsUpdate = true;
    this.barrelMat.color.set(paint.barrel ?? this.look.barrel ?? this.look.paint ?? this.nation.vehicleColor);
  }

  setBarrelColor(c: number) {
    this.barrelMat.color.set(c);
  }

  /** Turned-out commander: torso, head in tank crew headgear, and arms that can work the MG. */
  private buildCommander(nation: NationDef) {
    const fit = roleOutfit("crew", nation.id);
    const cloth = mat(fit.top ?? nation.uniformColor, 0.9);
    const skin = mat(skinTone(this.def.id.length), 0.75);
    const hg = mat(fit.headColor ?? nation.gearColor, 0.7);
    const T = torsoGeometry();
    const H = headGeometry();
    const Lg = limbGeometry();
    const m = (geo: THREE.BufferGeometry, mt: THREE.Material, parent: THREE.Object3D) => {
      const x = new THREE.Mesh(geo, mt);
      x.castShadow = true;
      parent.add(x);
      return x;
    };
    m(T.cloth, cloth, this.commander);
    const head = new THREE.Group();
    head.position.y = RIG.neckY + 0.12;
    this.commander.add(head);
    m(H.skin, skin, head);
    m(H.dark, mat(0x1a1512, 0.6), head);
    m(headgearGeometry(fit.headgear), hg, head);
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      const sh = this.cmdShoulder[i];
      sh.position.set(side * RIG.shoulderX, RIG.shoulderY, 0);
      this.commander.add(sh);
      m(Lg.upperArm, cloth, sh);
      const el = this.cmdElbow[i];
      el.position.y = -RIG.upperArm;
      sh.add(el);
      m(Lg.foreArm, cloth, el);
      m(Lg.hand, skin, el);
    }
  }

  /** Placeholder shapes for installed Garage modules (README §4.2). */
  private addModules(visuals: readonly ModuleVisual[], add: AddFn, mats: { paint: THREE.Material; dark: THREE.Material; metal: THREE.Material; canvas: THREE.Material }) {
    const [hw, hh, hl] = this.dims.hull;
    const [tw, th, tl] = this.dims.turret;
    const tracks = this.dims.trackWidth;
    const sand = new THREE.MeshStandardMaterial({ color: 0x9c8a62, roughness: 1 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8d8b84, roughness: 1 });
    const olive = new THREE.MeshStandardMaterial({ color: 0x4a4f36, roughness: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0xa8372a, roughness: 0.7 });
    const frontZ = -hl / 2;
    const deckY = this.hullY + hh / 2;
    for (const v of new Set(visuals)) {
      switch (v) {
        case "trackLinks":
          for (let i = 0; i < 4; i++) add(this.root, new THREE.BoxGeometry(hw * 0.6, 0.1, 0.22), mats.dark, 0, this.hullY + hh * 0.05 + i * 0.12 - 0.2, frontZ - 0.25 + i * 0.07).rotation.x = -0.9;
          add(this.turret, new THREE.BoxGeometry(tw * 0.7, 0.1, 0.24), mats.dark, 0, th * 0.25, -tl / 2 - 0.04);
          break;
        case "sandbags":
          for (let i = 0; i < 5; i++) add(this.root, new THREE.BoxGeometry(0.5, 0.25, 0.35), sand, -hw * 0.3 + i * hw * 0.15, this.hullY + hh * 0.2, frontZ + 0.2);
          for (const side of [-1, 1]) add(this.root, new THREE.BoxGeometry(0.35, 0.3, hl * 0.6), sand, side * (hw / 2 - 0.1), deckY + 0.1, 0);
          break;
        case "spacedPlates":
          for (const side of [-1, 1]) add(this.turret, new THREE.BoxGeometry(0.05, th * 0.85, tl * 0.85), mats.paint, side * (tw / 2 + 0.14), 0, 0.05);
          break;
        case "skirts":
          for (const side of [-1, 1]) add(this.root, new THREE.BoxGeometry(0.04, hh * 0.55, hl * 0.85), mats.paint, side * (hw / 2 + 0.12), this.hullY + hh * 0.05, 0);
          break;
        case "concrete":
          add(this.root, new THREE.BoxGeometry(hw - tracks * 2, hh * 0.8, 0.3), concrete, 0, this.hullY + hh * 0.05, frontZ - 0.32).rotation.x = -0.9;
          break;
        case "pintle":
          this.buildPintle(add, mats);
          break;
        case "coaxUpgrade":
          add(this.turret, new THREE.BoxGeometry(0.2, 0.18, 0.3), olive, tw * 0.25, -th * 0.15, -tl / 2 + 0.05);
          break;
        case "hullMg":
          add(this.root, new THREE.SphereGeometry(0.14, 8, 6), mats.metal, hw * 0.22, this.hullY + hh * 0.3, frontZ - 0.05);
          add(this.root, new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), mats.metal, hw * 0.22, this.hullY + hh * 0.3, frontZ - 0.3).rotation.x = Math.PI / 2;
          break;
        case "rocketRails":
          for (const side of [-1, 1])
            for (let i = 0; i < 2; i++) add(this.turret, new THREE.CylinderGeometry(0.07, 0.07, 1.4, 8), olive, side * (tw / 2 + 0.25), -th * 0.1 + i * 0.18, -0.2).rotation.x = Math.PI / 2;
          break;
        case "calliope": {
          const rack = new THREE.Group();
          rack.position.set(0, th / 2 + 0.55, -0.1);
          for (let x = 0; x < 6; x++)
            for (let y = 0; y < 3; y++) add(rack, new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), olive, -0.6 + x * 0.24, y * 0.15, 0).rotation.x = Math.PI / 2;
          this.turret.add(rack);
          break;
        }
        case "schreckMount":
          for (const side of [-1, 1]) add(this.turret, new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8), olive, side * (tw / 2 + 0.2), th * 0.1, -0.1).rotation.x = Math.PI / 2;
          break;
        case "smoke":
          for (const side of [-1, 1])
            for (let i = 0; i < 3; i++) add(this.turret, new THREE.CylinderGeometry(0.05, 0.05, 0.22, 6), mats.metal, side * (tw / 2 - 0.05), th * 0.1 + i * 0.1, -tl / 2 + 0.2).rotation.x = -0.6;
          break;
        case "optics":
          add(this.turret, new THREE.BoxGeometry(0.18, 0.18, 0.22), mats.metal, -tw * 0.25, th / 2 + 0.09, -tl * 0.25);
          break;
        case "radio":
          add(this.turret, new THREE.CylinderGeometry(0.012, 0.012, 2.4, 4), mats.dark, -tw * 0.4, th / 2 + 1.2, tl * 0.4);
          break;
        case "extinguisher":
          add(this.root, new THREE.CylinderGeometry(0.09, 0.09, 0.5, 8), red, -hw * 0.3, deckY + 0.1, hl * 0.42).rotation.z = Math.PI / 2;
          break;
        case "spareParts":
          add(this.root, new THREE.BoxGeometry(0.6, 0.3, 0.4), olive, hw * 0.25, deckY + 0.15, hl * 0.38);
          break;
        case "longBarrel":
        case "shortBarrel":
        case "ammoRacks":
          break;
      }
    }
  }

  /** The commander's MG: a mount on the hatch ring and the gun itself (receiver, barrel, belt box). */
  private buildPintle(add: AddFn, mats: { metal: THREE.Material; dark: THREE.Material }) {
    const mount = new THREE.Group();
    this.hatchBase.add(mount);
    add(mount, new THREE.CylinderGeometry(0.025, 0.03, 0.42, 6), mats.metal, 0, 0.21, 0);
    const gun = new THREE.Group();
    this.hatchBase.add(gun);
    add(gun, new THREE.BoxGeometry(0.09, 0.11, 0.48), mats.metal, 0, 0, 0.02);
    add(gun, new THREE.CylinderGeometry(0.022, 0.022, 0.62, 8), mats.metal, 0, 0.01, -0.52).rotation.x = Math.PI / 2;
    add(gun, new THREE.CylinderGeometry(0.035, 0.035, 0.36, 8), mats.dark, 0, 0.01, -0.38).rotation.x = Math.PI / 2;
    add(gun, new THREE.BoxGeometry(0.1, 0.12, 0.14), mats.dark, 0.09, -0.04, 0.02);
    add(gun, new THREE.BoxGeometry(0.03, 0.1, 0.03), mats.metal, 0, -0.08, 0.2);
    this.pintle = { mount, gun };
    this.setPintle(0, 0, 0);
  }

  /** Mount point on the hatch ring (front), and the stowed position on the roof behind the hatch. */
  private static PINTLE_MOUNT = new THREE.Vector3(0, 0.42, -0.4);
  private static PINTLE_STOW = new THREE.Vector3(0.36, 0.06, 0.25);

  /**
   * The commander takes the pintle MG out (t 0 → 1): it comes up off its stowage behind the hatch,
   * swings round onto the mount and is then aimed (yaw relative to the turret, pitch).
   */
  setPintle(t: number, yaw: number, pitch: number) {
    this.pintleT = t;
    this.pintleYaw = yaw;
    const p = this.pintle;
    if (!p) return;
    p.mount.position.set(TankModel.PINTLE_MOUNT.x, 0, TankModel.PINTLE_MOUNT.z);
    // Lift (first half), swing onto the mount and level (second half).
    const lift = Math.min(1, t * 2);
    const swing = Math.max(0, t * 2 - 1);
    const ease = (x: number) => x * x * (3 - 2 * x);
    const stow = TankModel.PINTLE_STOW;
    const mount = TankModel.PINTLE_MOUNT;
    const mid = new THREE.Vector3(stow.x * 0.6, 0.55, stow.z * 0.3);
    const pos = swing > 0 ? mid.clone().lerp(mount, ease(swing)) : stow.clone().lerp(mid, ease(lift));
    p.gun.position.copy(pos);
    const stowQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI * 0.95, Math.PI / 2, "YXZ"));
    const liftQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, Math.PI * 0.5, 0, "YXZ"));
    const aimQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"));
    if (swing > 0) p.gun.quaternion.copy(liftQ).slerp(aimQ, ease(swing));
    else p.gun.quaternion.copy(stowQ).slerp(liftQ, ease(lift));
  }

  /** turretYaw/gunPitch in radians, relative to the hull; hatch 0 = closed, 1 = open. */
  pose(turretYaw: number, gunPitch: number, hatch: number, occupied: boolean) {
    this.turret.rotation.y = turretYaw;
    this.gun.rotation.x = gunPitch;
    this.hatch.rotation.x = hatch * 1.9;
    this.hatchOpen = hatch;
    this.commander.visible = occupied && hatch > 0.05;
    // Commander rises out of the hatch as it opens; the cupola point stays meaningful when closed.
    this.commander.position.y = -0.75 + hatch * 0.75;
    this.poseCommander();
  }

  /** Arms: on the MG grips while it's out (following it up as it's lifted), else on the hatch rim. */
  private poseCommander() {
    if (!this.commander.visible) return;
    const p = this.pintle;
    const t = this.pintleT;
    const targets: THREE.Vector3[] = [];
    if (p && t > 0.02) {
      this.commander.updateMatrixWorld(true);
      p.gun.updateMatrixWorld(true);
      // Hands on the spade grips (right) and the receiver (left), in commander space.
      for (const local of [new THREE.Vector3(-0.07, -0.06, 0.22), new THREE.Vector3(0.05, -0.06, 0.24)]) {
        const w = p.gun.localToWorld(local.clone());
        targets.push(this.commander.worldToLocal(w));
      }
      // Turn the upper body toward the gun.
      this.commander.rotation.y = Math.max(-1.2, Math.min(1.2, this.pintleYaw)) * Math.min(1, t * 1.5);
    } else {
      this.commander.rotation.y = 0;
      targets.push(new THREE.Vector3(-0.27, 0.12, -0.18), new THREE.Vector3(0.27, 0.12, -0.18));
    }
    const q = new THREE.Quaternion();
    for (const i of [0, 1] as const) ik(this.cmdShoulder[i], this.cmdElbow[i], this.cmdShoulder[i].position, targets[i], new THREE.Vector3(i === 0 ? -0.6 : 0.6, 0, 0.3), RIG.upperArm, RIG.foreArm + 0.04, q);
  }

  /** Track scroll and wheel spin for distance driven this tick (m, + forward). */
  scrollTracks(distance: number) {
    this.trackOffset += distance / 0.6;
    this.trackTex.offset.y = this.trackOffset;
    for (const w of this.wheels) w.obj.rotation.x -= distance / w.r;
  }

  setDestroyed(destroyed: boolean, nationColor: number) {
    void nationColor;
    for (const m of this.bodyMats) m.color.set(destroyed ? 0x2a2622 : m === this.bodyMats[1] ? 0xa08a6a : 0xffffff);
  }

  /** Hatch openness last posed (0..1). */
  get hatchAmount(): number {
    return this.hatchOpen;
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** Two-bone IK (same as the soldier rig): upper limb pivot `a`, lower `b`, reaching `target`. */
function ik(a: THREE.Object3D, b: THREE.Object3D, S: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number, q: THREE.Quaternion) {
  const toT = target.clone().sub(S);
  let d = toT.length();
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  const dir = toT.normalize();
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const angA = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const toPole = pole.clone().sub(S);
  const perp = toPole.sub(dir.clone().multiplyScalar(toPole.dot(dir)));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0);
  perp.normalize();
  const elbowDir = dir.clone().multiplyScalar(Math.cos(angA)).addScaledVector(perp, Math.sin(angA)).normalize();
  a.quaternion.setFromUnitVectors(DOWN, elbowDir);
  const elbow = S.clone().addScaledVector(elbowDir, l1);
  const lower = target.clone().sub(elbow).normalize().applyQuaternion(q.copy(a.quaternion).invert());
  b.quaternion.setFromUnitVectors(DOWN, lower);
}
