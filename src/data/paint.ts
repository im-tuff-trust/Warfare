/**
 * Paint shop (README §4.2 Garage): period colours, the tools, and the saved paint job for a tank.
 * Paint jobs are stored as strokes (in the model's paint-atlas UV space), so they're small to save
 * and replay exactly on the tank in battle.
 */

export type PaintTool = "spray" | "brush";

export interface PaintColor {
  name: string;
  hex: number;
}

/** Colours a crew could actually get hold of in 1939–45 (plus some for markings). */
export const PAINT_COLORS: PaintColor[] = [
  { name: "Dunkelgelb", hex: 0xb79c5c },
  { name: "Panzergrau", hex: 0x4b5054 },
  { name: "Olivgrün", hex: 0x4c5a2e },
  { name: "Rotbraun", hex: 0x6b3f25 },
  { name: "Olive drab", hex: 0x4b5320 },
  { name: "4BO green", hex: 0x4f5a32 },
  { name: "SCC 15 olive", hex: 0x4e4c34 },
  { name: "SCC 2 brown", hex: 0x5a4a36 },
  { name: "Light stone", hex: 0xcbbb8b },
  { name: "Silver grey", hex: 0x6f8584 },
  { name: "French ochre", hex: 0xa38b55 },
  { name: "Earth brown", hex: 0x5a3f28 },
  { name: "Winter whitewash", hex: 0xdcdcd2 },
  { name: "Black", hex: 0x1f1f19 },
  { name: "Insignia white", hex: 0xf0eee6 },
  { name: "Signal red", hex: 0xa8372a },
  { name: "Insignia yellow", hex: 0xd8b22a },
  { name: "Sky blue", hex: 0x6f8fb0 },
];

/** Tool sizes in metres on the tank (spray radius / brush width). */
export const TOOL_SIZES: Record<PaintTool, { min: number; max: number; default: number }> = {
  spray: { min: 0.15, max: 0.9, default: 0.4 },
  brush: { min: 0.03, max: 0.25, default: 0.08 },
};

export interface PaintStroke {
  tool: PaintTool;
  color: number;
  /** Metres. */
  size: number;
  /** Atlas cell the stroke started in (strokes are clipped to it so they don't bleed round edges). */
  cell: number;
  /** Flat u, v pairs. */
  pts: number[];
}

export interface TankPaint {
  /** Resprayed base coat (replaces the factory scheme). */
  base?: number;
  barrel?: number;
  strokes: PaintStroke[];
}

export const MAX_STROKES = 500;
const MAX_POINTS = 400;

/** Repair a saved paint job (old schema, hand-edited, or too big). */
export function sanitizePaint(p: unknown): TankPaint | null {
  if (!p || typeof p !== "object") return null;
  const o = p as Partial<TankPaint>;
  const color = (c: unknown) => (typeof c === "number" && Number.isInteger(c) && c >= 0 && c <= 0xffffff ? c : undefined);
  const strokes: PaintStroke[] = [];
  for (const s of Array.isArray(o.strokes) ? o.strokes : []) {
    if (!s || (s.tool !== "spray" && s.tool !== "brush")) continue;
    const c = color(s.color);
    if (c === undefined || !Number.isInteger(s.cell) || s.cell < 0 || s.cell >= 18) continue;
    const pts = Array.isArray(s.pts) ? s.pts.slice(0, MAX_POINTS * 2).filter((v) => typeof v === "number" && v >= 0 && v <= 1) : [];
    if (pts.length < 2 || pts.length % 2) continue;
    const lim = TOOL_SIZES[s.tool];
    const size = Math.min(lim.max, Math.max(lim.min, Number(s.size) || lim.default));
    strokes.push({ tool: s.tool, color: c, size, cell: s.cell, pts });
  }
  return { base: color(o.base), barrel: color(o.barrel), strokes: strokes.slice(-MAX_STROKES) };
}
