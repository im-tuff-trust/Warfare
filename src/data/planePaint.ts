import type { PlaneCamo, PlaneLook } from "./planeLooks";

/**
 * Hangar paint shop for aircraft: the player's overrides on top of the factory look
 * (planeLooks.ts). Saved per plane id. Insignia stay national (README §7); the player can add
 * squadron code letters but no emblems.
 */
export interface PlaneCustom {
  camo?: PlaneCamo;
  /** Upper colours: base, second, third. */
  top?: number[];
  under?: number;
  spinner?: number;
  /** null clears the factory band. */
  noseBand?: number | null;
  tailBand?: number | null;
  stripes?: boolean;
  propTips?: boolean;
  gloss?: boolean;
  /** Squadron code letters on the fuselage sides (A–Z, 0–9, up to 4). */
  code?: string;
}

export const PLANE_COLORS: { name: string; hex: number }[] = [
  { name: "RLM 70 black-green", hex: 0x2d3a2b },
  { name: "RLM 71 dark green", hex: 0x45513a },
  { name: "RLM 74 grey-green", hex: 0x575e60 },
  { name: "RLM 75 grey-violet", hex: 0x6f7476 },
  { name: "RLM 76 light blue", hex: 0xa9b8c2 },
  { name: "RLM 79 sand", hex: 0xb2925c },
  { name: "RAF dark green", hex: 0x3d4a2e },
  { name: "RAF dark earth", hex: 0x6b5638 },
  { name: "Ocean grey", hex: 0x5c6264 },
  { name: "Sky", hex: 0xbac6a7 },
  { name: "Medium sea grey", hex: 0x9ca1a2 },
  { name: "Olive drab", hex: 0x4a4c34 },
  { name: "Neutral grey", hex: 0x8c8f8a },
  { name: "Glossy sea blue", hex: 0x1d2840 },
  { name: "Intermediate blue", hex: 0x4a5f78 },
  { name: "Bare metal", hex: 0xb9bec2 },
  { name: "AMT-4 green", hex: 0x4c5b30 },
  { name: "AMT-11 blue-grey", hex: 0x6f7c82 },
  { name: "French khaki", hex: 0x6f6b48 },
  { name: "Winter white", hex: 0xdedcd2 },
  { name: "Black", hex: 0x1c1c1c },
  { name: "White", hex: 0xeeeeea },
  { name: "Yellow", hex: 0xd8b22a },
  { name: "Red", hex: 0xb2342a },
  { name: "Insignia blue", hex: 0x1f3f8f },
  { name: "Medium green", hex: 0x5f6b3a },
];

export const PLANE_CAMOS: { id: PlaneCamo; name: string; colours: number }[] = [
  { id: "plain", name: "Plain", colours: 1 },
  { id: "splinter", name: "Splinter", colours: 2 },
  { id: "mottle", name: "Mottle", colours: 3 },
  { id: "wave", name: "Wave", colours: 2 },
  { id: "blotch", name: "Blotch", colours: 3 },
  { id: "metal", name: "Bare metal", colours: 1 },
];

/** Ready-made schemes the player can start from. */
export const PLANE_PRESETS: { name: string; paint: PlaneCustom }[] = [
  { name: "Desert", paint: { camo: "wave", top: [0xb2925c, 0x6b5638], under: 0x9cb4c8, noseBand: null, stripes: false } },
  { name: "Winter", paint: { camo: "blotch", top: [0xdedcd2, 0x4c5b30, 0xdedcd2], under: 0xa9b8c2, stripes: false } },
  { name: "Night", paint: { camo: "plain", top: [0x1c1c1c], under: 0x1c1c1c, spinner: 0x1c1c1c, noseBand: null, tailBand: null, stripes: false, gloss: false } },
  { name: "Naval blue", paint: { camo: "plain", top: [0x1d2840], under: 0x1d2840, spinner: 0x1d2840, gloss: true } },
  { name: "Bare metal", paint: { camo: "metal", top: [0xb9bec2, 0xb9bec2], under: 0xb9bec2, gloss: true } },
  { name: "Invasion", paint: { stripes: true } },
];

const isColour = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 0xffffff;

/** Keep only well-formed fields (saved data may be old or hand-edited). */
export function sanitizePlaneCustom(raw: unknown): PlaneCustom | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: PlaneCustom = {};
  if (PLANE_CAMOS.some((c) => c.id === r.camo)) out.camo = r.camo as PlaneCamo;
  if (Array.isArray(r.top) && r.top.length >= 1 && r.top.length <= 3 && r.top.every(isColour)) out.top = r.top.slice();
  for (const k of ["under", "spinner"] as const) if (isColour(r[k])) out[k] = r[k] as number;
  for (const k of ["noseBand", "tailBand"] as const) if (r[k] === null || isColour(r[k])) out[k] = r[k] as number | null;
  for (const k of ["stripes", "propTips", "gloss"] as const) if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  if (typeof r.code === "string") out.code = r.code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  return Object.keys(out).length ? out : null;
}

/** The factory look with the player's paint applied. */
export function paintedLook(base: PlaneLook, custom: PlaneCustom | null | undefined): PlaneLook {
  if (!custom) return base;
  const look: PlaneLook = { ...base };
  if (custom.camo) look.camo = custom.camo;
  if (custom.top) look.top = custom.top;
  if (custom.under !== undefined) look.under = custom.under;
  if (custom.spinner !== undefined) look.spinner = custom.spinner;
  if (custom.noseBand !== undefined) look.noseBand = custom.noseBand ?? undefined;
  if (custom.tailBand !== undefined) look.tailBand = custom.tailBand ?? undefined;
  if (custom.stripes !== undefined) look.stripes = custom.stripes;
  if (custom.propTips !== undefined) look.propTips = custom.propTips;
  if (custom.gloss !== undefined) look.gloss = custom.gloss;
  if (custom.code) look.code = custom.code;
  return look;
}
