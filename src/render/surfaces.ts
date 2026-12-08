import * as THREE from "three";

/**
 * Surfaces for the maps' box objects (hedgerows, sandbags, walls, logs, bunkers…): a tiling
 * detail texture and normal map per kind of surface, chosen from the object's colour, with box
 * UVs in metres so a sandbag is sandbag-sized on any box. Before this they were flat-shaded
 * single-colour slabs.
 */
export type SurfaceKind = "hedge" | "sandbag" | "logs" | "planks" | "stone" | "plaster" | "concrete" | "earth" | "steel" | "hay";

/** Metres covered by one texture tile, per kind. */
const TILE_M: Record<SurfaceKind, number> = { hedge: 2, sandbag: 1.2, logs: 1.5, planks: 2, stone: 2, plaster: 3, concrete: 3, earth: 3, steel: 2, hay: 1.5 };

// DESIGN-NOTE: the surface is inferred from the colour the map gives each box (maps only carry a
// colour); the generators use a small palette, so hue/saturation/lightness bands separate them.
/** The generators' named colours (scripts/gen-*.mjs): CONCRETE, STEEL, SANDBAG, LOGS, earth banks. */
const NAMED: Record<string, SurfaceKind> = {
  "#9c988d": "concrete",
  "#3b3a37": "steel",
  "#a89a72": "sandbag",
  "#8f8463": "sandbag",
  "#7d7048": "sandbag",
  "#5b4632": "logs",
  "#4e3b29": "logs",
  "#6e5f3e": "earth",
  "#c2a65a": "hay",
};

export function surfaceFor(color: string, size: [number, number, number]): SurfaceKind {
  const named = NAMED[color.toLowerCase()];
  if (named) return named;
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const { h, s, l } = hsl;
  const minDim = Math.min(...size);
  if (h > 0.2 && h < 0.45 && s > 0.2) return "hedge";
  if (l < 0.25 && s < 0.12) return "steel";
  if (h > 0.1 && h < 0.16 && s > 0.4 && l > 0.45) return "hay";
  if (h > 0.08 && h < 0.17 && s > 0.15 && l > 0.35 && size[1] <= 1.6) return "sandbag";
  if (h > 0.09 && h < 0.14 && s > 0.15 && l < 0.36) return size[1] <= 1.6 || minDim < 1 ? "earth" : "logs";
  if (h < 0.11 && s > 0.2 && l < 0.4) return minDim < 1.2 && Math.max(...size) > 3 ? "logs" : "planks";
  if ((h < 0.04 || h > 0.95) && s > 0.4) return "planks"; // red-painted barns and sheds
  if (l > 0.62) return "plaster";
  if (s < 0.12 && size[1] > 1.9 && minDim > 0.7) return "concrete";
  return "stone";
}

const N = 256;
type Draw = (g: CanvasRenderingContext2D, h: CanvasRenderingContext2D, rnd: () => number) => void;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Soft blobs of light and dark, drawn wrapped so the tile is seamless. */
function blotches(g: CanvasRenderingContext2D, rnd: () => number, count: number, rMin: number, rMax: number, alpha: number, light = "255,255,255", dark = "0,0,0") {
  for (let i = 0; i < count; i++) {
    const x = rnd() * N, y = rnd() * N, r = rMin + rnd() * (rMax - rMin);
    const col = rnd() < 0.5 ? light : dark;
    for (const ox of [-N, 0, N])
      for (const oy of [-N, 0, N]) {
        const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grd.addColorStop(0, `rgba(${col},${alpha})`);
        grd.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = grd;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
  }
}

const DRAW: Record<SurfaceKind, Draw> = {
  hedge: (g, h, rnd) => {
    // Layers of small leaves: dark gaps between, lit tops.
    g.fillStyle = "#6f6f6f";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#404040";
    h.fillRect(0, 0, N, N);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * N, y = rnd() * N, r = 3 + rnd() * 6;
      const v = 120 + Math.floor(rnd() * 135);
      for (const [ox, oy] of [[0, 0], [-N, 0], [N, 0], [0, -N], [0, N]]) {
        g.fillStyle = `rgb(${v},${Math.min(255, v + 10)},${v - 20})`;
        g.beginPath();
        g.ellipse(x + ox, y + oy, r, r * 0.6, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
        h.fillStyle = `rgb(${v},${v},${v})`;
        h.beginPath();
        h.ellipse(x + ox, y + oy, r, r * 0.6, 0, 0, Math.PI * 2);
        h.fill();
      }
    }
  },
  sandbag: (g, h, rnd) => {
    // Courses of bags ~0.15 m high, ~0.55 m long, joints staggered; each bag bulges.
    g.fillStyle = "#5a5a5a";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#000";
    h.fillRect(0, 0, N, N);
    const rows = 8;
    const rh = N / rows;
    const bw = N / 2;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * bw * 0.5;
      for (let k = -1; k < 3; k++) {
        const x = k * bw + off + (rnd() - 0.5) * 6;
        const y = r * rh;
        const v = 200 + Math.floor(rnd() * 45);
        const grd = g.createLinearGradient(0, y, 0, y + rh);
        grd.addColorStop(0, `rgb(${v},${v},${v})`);
        grd.addColorStop(0.7, `rgb(${v - 30},${v - 30},${v - 30})`);
        grd.addColorStop(1, `rgb(${v - 90},${v - 90},${v - 90})`);
        g.fillStyle = grd;
        g.beginPath();
        g.roundRect(x + 2, y + 2, bw - 4, rh - 3, rh * 0.45);
        g.fill();
        const hg = h.createRadialGradient(x + bw / 2, y + rh / 2, 2, x + bw / 2, y + rh / 2, bw * 0.55);
        hg.addColorStop(0, "#fff");
        hg.addColorStop(1, "#222");
        h.fillStyle = hg;
        h.beginPath();
        h.roundRect(x + 2, y + 2, bw - 4, rh - 3, rh * 0.45);
        h.fill();
        // Tied-off end and a crease.
        g.strokeStyle = "rgba(60,60,60,0.5)";
        g.beginPath();
        g.moveTo(x + bw * (0.2 + rnd() * 0.5), y + 4);
        g.lineTo(x + bw * (0.25 + rnd() * 0.5), y + rh - 5);
        g.stroke();
      }
    }
    blotches(g, rnd, 60, 6, 20, 0.08);
  },
  logs: (g, h, rnd) => {
    // Horizontal logs, ~0.25 m thick: rounded shading, bark streaks.
    const rows = 6;
    const rh = N / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const v = 150 + Math.floor(rnd() * 60);
      const grd = g.createLinearGradient(0, y, 0, y + rh);
      grd.addColorStop(0, `rgb(${v - 70},${v - 70},${v - 70})`);
      grd.addColorStop(0.35, `rgb(${v},${v},${v})`);
      grd.addColorStop(1, `rgb(${v - 100},${v - 100},${v - 100})`);
      g.fillStyle = grd;
      g.fillRect(0, y, N, rh);
      const hg = h.createLinearGradient(0, y, 0, y + rh);
      hg.addColorStop(0, "#111");
      hg.addColorStop(0.45, "#fff");
      hg.addColorStop(1, "#111");
      h.fillStyle = hg;
      h.fillRect(0, y, N, rh);
      for (let i = 0; i < 40; i++) {
        g.strokeStyle = `rgba(30,30,30,${0.2 + rnd() * 0.3})`;
        const yy = y + 4 + rnd() * (rh - 8);
        const x0 = rnd() * N;
        g.beginPath();
        g.moveTo(x0, yy);
        g.lineTo(x0 + 10 + rnd() * 40, yy + (rnd() - 0.5) * 3);
        g.stroke();
      }
    }
  },
  planks: (g, h, rnd) => {
    // Vertical boards ~0.2 m wide with dark gaps and grain.
    const cols = 10;
    const cw = N / cols;
    for (let c = 0; c < cols; c++) {
      const v = 175 + Math.floor(rnd() * 60);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(c * cw, 0, cw, N);
      h.fillStyle = "#ccc";
      h.fillRect(c * cw, 0, cw, N);
      g.fillStyle = "rgba(20,20,20,0.8)";
      g.fillRect(c * cw, 0, 2, N);
      h.fillStyle = "#000";
      h.fillRect(c * cw, 0, 2, N);
      for (let i = 0; i < 14; i++) {
        g.strokeStyle = `rgba(40,40,40,${0.15 + rnd() * 0.2})`;
        const x = c * cw + 3 + rnd() * (cw - 6);
        g.beginPath();
        g.moveTo(x, 0);
        g.bezierCurveTo(x + (rnd() - 0.5) * 6, N * 0.3, x + (rnd() - 0.5) * 6, N * 0.7, x, N);
        g.stroke();
      }
    }
    blotches(g, rnd, 30, 10, 40, 0.1);
  },
  stone: (g, h, rnd) => {
    // Coursed rubble stone: irregular blocks, recessed mortar.
    g.fillStyle = "#777";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#000";
    h.fillRect(0, 0, N, N);
    const rows = 6;
    const rh = N / rows;
    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * -20;
      while (x < N) {
        const w = 40 + rnd() * 50;
        const v = 165 + Math.floor(rnd() * 80);
        g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        g.beginPath();
        g.roundRect(x + 2, r * rh + 2, Math.min(w, N - x) - 4, rh - 4, 5);
        g.fill();
        h.fillStyle = `rgb(${200 + rnd() * 55},${200},${200})`;
        h.beginPath();
        h.roundRect(x + 2, r * rh + 2, Math.min(w, N - x) - 4, rh - 4, 5);
        h.fill();
        x += w;
      }
    }
    blotches(g, rnd, 80, 5, 18, 0.12);
  },
  plaster: (g, h, rnd) => {
    g.fillStyle = "#f2f2f2";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#808080";
    h.fillRect(0, 0, N, N);
    blotches(g, rnd, 120, 10, 60, 0.07);
    blotches(h, rnd, 120, 4, 20, 0.2);
    // Damp staining near the bottom of the tile and a few bare patches showing brick.
    for (let i = 0; i < 4; i++) {
      const x = rnd() * N, y = rnd() * N, w = 20 + rnd() * 40, hh = 12 + rnd() * 20;
      g.fillStyle = "rgba(150,110,90,0.35)";
      g.fillRect(x, y, w, hh);
      h.fillStyle = "#333";
      h.fillRect(x, y, w, hh);
    }
  },
  concrete: (g, h, rnd) => {
    // Board-formed concrete: faint horizontal shutter lines, pitting, weathering streaks.
    g.fillStyle = "#e6e6e6";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#808080";
    h.fillRect(0, 0, N, N);
    for (let y = 0; y < N; y += N / 8) {
      g.fillStyle = "rgba(0,0,0,0.08)";
      g.fillRect(0, y, N, 2);
      h.fillStyle = "#606060";
      h.fillRect(0, y, N, 2);
    }
    // A little pitting (air bubbles in the pour).
    for (let i = 0; i < 90; i++) {
      const x = rnd() * N, y = rnd() * N;
      g.fillStyle = "rgba(0,0,0,0.12)";
      g.fillRect(x, y, 1, 1);
      h.fillStyle = "#5a5a5a";
      h.fillRect(x, y, 1, 1);
    }
    for (let i = 0; i < 14; i++) {
      const x = rnd() * N;
      const grd = g.createLinearGradient(0, 0, 0, N);
      grd.addColorStop(0, "rgba(60,60,50,0.18)");
      grd.addColorStop(1, "rgba(60,60,50,0)");
      g.fillStyle = grd;
      g.fillRect(x, 0, 3 + rnd() * 8, N);
    }
    blotches(g, rnd, 50, 15, 50, 0.08);
  },
  earth: (g, h, rnd) => {
    g.fillStyle = "#b0b0b0";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#808080";
    h.fillRect(0, 0, N, N);
    blotches(g, rnd, 200, 4, 24, 0.18);
    blotches(h, rnd, 260, 3, 14, 0.35);
    // Clods and stones.
    for (let i = 0; i < 160; i++) {
      const v = 90 + Math.floor(rnd() * 140);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rnd() * N, rnd() * N, 2 + rnd() * 4, 2 + rnd() * 3);
    }
  },
  steel: (g, h, rnd) => {
    g.fillStyle = "#d0d0d0";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#808080";
    h.fillRect(0, 0, N, N);
    blotches(g, rnd, 90, 6, 30, 0.18, "200,140,90", "40,40,40");
  },
  hay: (g, h, rnd) => {
    g.fillStyle = "#c8c8c8";
    g.fillRect(0, 0, N, N);
    h.fillStyle = "#808080";
    h.fillRect(0, 0, N, N);
    for (let i = 0; i < 1800; i++) {
      const x = rnd() * N, y = rnd() * N, a = (rnd() - 0.5) * 0.8, l = 6 + rnd() * 14;
      const v = 140 + Math.floor(rnd() * 115);
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
      h.strokeStyle = `rgb(${v},${v},${v})`;
      h.beginPath();
      h.moveTo(x, y);
      h.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      h.stroke();
    }
  },
};

/** Height canvas → tangent-space normal map. */
function normalFromHeight(h: CanvasRenderingContext2D, strength: number): THREE.Texture {
  const src = h.getImageData(0, 0, N, N).data;
  const out = document.createElement("canvas");
  out.width = out.height = N;
  const o = out.getContext("2d")!;
  const img = o.createImageData(N, N);
  const at = (x: number, y: number) => src[(((y + N) % N) * N + ((x + N) % N)) * 4] / 255;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * N + x) * 4;
      img.data[i] = (-dx / l) * 127 + 128;
      img.data[i + 1] = (dy / l) * 127 + 128;
      img.data[i + 2] = (1 / l) * 127 + 128;
      img.data[i + 3] = 255;
    }
  o.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const textures = new Map<SurfaceKind, { map: THREE.Texture; normal: THREE.Texture }>();
function texturesFor(kind: SurfaceKind) {
  let t = textures.get(kind);
  if (t) return t;
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    return c.getContext("2d")!;
  };
  const g = mk();
  const h = mk();
  DRAW[kind](g, h, rng(kind.length * 977 + 13));
  const map = new THREE.CanvasTexture(g.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  t = { map, normal: normalFromHeight(h, kind === "hedge" ? 2.5 : kind === "sandbag" || kind === "logs" ? 4 : 2) };
  textures.set(kind, t);
  return t;
}

/** Colour adjustments so the detail texture (mostly below white) lands near the map's colour. */
const LIFT: Partial<Record<SurfaceKind, number>> = { hedge: 2.6, sandbag: 1.45, logs: 1.7, stone: 1.15, earth: 1.3, hay: 1.15 };

const materials = new Map<string, THREE.MeshStandardMaterial>();
export function surfaceMaterial(color: string, kind: SurfaceKind): THREE.MeshStandardMaterial {
  const key = `${color}|${kind}`;
  let m = materials.get(key);
  if (m) return m;
  const t = texturesFor(kind);
  const col = new THREE.Color(color).multiplyScalar(LIFT[kind] ?? 1);
  m = new THREE.MeshStandardMaterial({
    color: col,
    map: t.map,
    normalMap: t.normal,
    normalScale: new THREE.Vector2(1, 1),
    roughness: kind === "steel" ? 0.55 : kind === "concrete" ? 0.9 : 0.97,
    metalness: kind === "steel" ? 0.45 : 0,
  });
  materials.set(key, m);
  return m;
}

/**
 * Re-maps a BoxGeometry's UVs to metres / tile so the texture keeps its real size on every face
 * (BoxGeometry face order: +x, −x, +y, −y, +z, −z; four vertices each).
 */
export function metricBoxUvs(geo: THREE.BufferGeometry, w: number, h: number, d: number, kind: SurfaceKind, offset = 0) {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const tile = TILE_M[kind];
  const faceSize: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faceSize[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * su) / tile + offset, (uv.getY(i) * sv) / tile);
    }
  }
  uv.needsUpdate = true;
}
