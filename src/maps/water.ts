import * as THREE from "three";

/** A river: a smooth curve through control points, deepest along its middle (README §8). */
export interface RiverData {
  name?: string;
  points: [number, number][];
  /** Surface width, m. */
  width: number;
  /** Depth at the middle, m. */
  depth: number;
}

/** A bridge or ford: no deep water inside this circle (bridges also get a deck). */
export interface CrossingData {
  x: number;
  z: number;
  r: number;
  kind: "bridge" | "ford";
  /** Deck direction for bridges (radians, along the road). */
  yaw?: number;
}

/**
 * A stretch of sea along one edge of the map (boats and submarines). The coast is a line of
 * (x, z) points ordered by z; the sea lies on the -x side of it. Depth grows from the beach
 * across a shallow shelf, then falls away to `maxDepthM`.
 */
export interface SeaData {
  name?: string;
  coast: [number, number][];
  /** Depth at the edge of the shelf (m) and how far out the shelf runs (m). */
  shelfDepthM: number;
  shelfM: number;
  maxDepthM: number;
  /** Docks: one per side, where boats are kept and players board. */
  docks?: { team: number; x: number; z: number; yaw: number }[];
}

/** How far out to sea (m) a point is: + at sea, − inland. */
export function seaDistance(sea: SeaData, x: number, z: number): number {
  const c = sea.coast;
  let cx = c[0][0];
  if (z >= c[c.length - 1][1]) cx = c[c.length - 1][0];
  else
    for (let i = 0; i + 1 < c.length; i++) {
      const [ax, az] = c[i];
      const [bx, bz] = c[i + 1];
      if (z >= az && z <= bz) {
        cx = ax + ((bx - ax) * (z - az)) / Math.max(1e-6, bz - az);
        break;
      }
    }
  return cx - x;
}

/** Sea depth at (x, z): a gentle shelf off the beach, then deep water. */
export function seaDepth(sea: SeaData, x: number, z: number): number {
  const d = seaDistance(sea, x, z);
  if (d <= 0) return 0;
  if (d <= sea.shelfM) return (sea.shelfDepthM * d) / sea.shelfM;
  return Math.min(sea.maxDepthM, sea.shelfDepthM + (d - sea.shelfM) * 0.06);
}

const CELL = 40;

/**
 * Water depth lookup: the rivers are sampled into short segments bucketed on a grid, so asking
 * "how deep is it here" is cheap enough to do for every soldier and tank every tick.
 */
export class WaterMap {
  readonly samples: { river: RiverData; pts: THREE.Vector2[] }[] = [];
  private grid = new Map<string, { a: THREE.Vector2; b: THREE.Vector2; half: number; depth: number }[]>();

  constructor(
    rivers: readonly RiverData[],
    private ponds: readonly { x: number; z: number; r: number }[],
    private crossings: readonly CrossingData[],
    readonly sea: SeaData | null = null,
  ) {
    for (const r of rivers) {
      const curve = new THREE.CatmullRomCurve3(r.points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
      const n = Math.max(8, Math.ceil(curve.getLength() / 10));
      const pts = curve.getSpacedPoints(n).map((p) => new THREE.Vector2(p.x, p.z));
      this.samples.push({ river: r, pts });
      const half = r.width / 2;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const seg = { a, b, half, depth: r.depth };
        const x0 = Math.floor((Math.min(a.x, b.x) - half) / CELL);
        const x1 = Math.floor((Math.max(a.x, b.x) + half) / CELL);
        const z0 = Math.floor((Math.min(a.y, b.y) - half) / CELL);
        const z1 = Math.floor((Math.max(a.y, b.y) + half) / CELL);
        for (let cx = x0; cx <= x1; cx++)
          for (let cz = z0; cz <= z1; cz++) {
            const k = `${cx},${cz}`;
            const list = this.grid.get(k) ?? [];
            list.push(seg);
            this.grid.set(k, list);
          }
      }
    }
  }

  /** Water depth at (x, z): 0 on dry land, bridges and fords. */
  depth(x: number, z: number): number {
    for (const c of this.crossings) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return c.kind === "ford" ? Math.min(0.5, this.raw(x, z)) : 0;
    return this.raw(x, z);
  }

  private raw(x: number, z: number): number {
    let best = this.sea ? seaDepth(this.sea, x, z) : 0;
    for (const p of this.ponds) {
      const d = Math.hypot(x - p.x, z - p.z) / p.r;
      if (d < 1) best = Math.max(best, 2.2 * (1 - d * d));
    }
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return best;
    for (const s of list) {
      const abx = s.b.x - s.a.x;
      const abz = s.b.y - s.a.y;
      const t = Math.max(0, Math.min(1, ((x - s.a.x) * abx + (z - s.a.y) * abz) / (abx * abx + abz * abz)));
      const d = Math.hypot(x - (s.a.x + abx * t), z - (s.a.y + abz * t)) / s.half;
      if (d < 1) best = Math.max(best, s.depth * (1 - d * d));
    }
    return best;
  }

  /** Distance from (x, z) to the nearest river bank or pond edge, negative inside (for placing trees). */
  clearance(x: number, z: number): number {
    let best = this.sea ? -seaDistance(this.sea, x, z) : Infinity;
    for (const p of this.ponds) best = Math.min(best, Math.hypot(x - p.x, z - p.z) - p.r);
    for (const { river, pts } of this.samples)
      for (const p of pts) {
        const d = Math.hypot(x - p.x, z - p.y) - river.width / 2;
        if (d < best) best = d;
      }
    return best;
  }
}
