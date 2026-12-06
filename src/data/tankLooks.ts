/**
 * How each tank looks (README §7: vehicles should be recognisable). Purely visual: armour,
 * hitboxes and proportions still come from tanks.ts / tankDims. Shapes are built procedurally
 * in render/tankModel.ts from these descriptions.
 */

export type TurretStyle =
  /** Welded box, slight slope (Pz III/IV, KV-1). */
  | "box"
  /** Flat-sided box with vertical walls (Cromwell, Churchill). */
  | "slab"
  /** Horseshoe, near-vertical walls (Tiger I). */
  | "horseshoe"
  /** Long, narrow, steeply sloped sides (Panther). */
  | "wedge"
  /** Hexagonal plan, sloped (T-34/76). */
  | "hex"
  /** Rounded cast turret (Sherman, T-34-85, IS-2, Pershing, Matilda). */
  | "cast"
  /** Small cast French APX with a domed cupola (R35, H39, S35, B1). */
  | "apx"
  /** Fixed casemate superstructure (StuG, SU-100). */
  | "casemate"
  /** Open-topped sloped walls with counterweights (M10). */
  | "open";

export type Suspension =
  /** Large overlapping road wheels (Tiger, Panther). */
  | "interleaved"
  /** Small paired wheels on leaf springs with return rollers (Pz IV). */
  | "leaf"
  /** Medium wheels on torsion bars with return rollers (Pz III, KV, IS, M24, M26). */
  | "torsion"
  /** Big Christie wheels, no return rollers (T-34, Cromwell). */
  | "christie"
  /** Sherman vertical volute bogies. */
  | "vvss"
  /** Sherman horizontal volute bogies with doubled wheels (Easy Eight). */
  | "hvss"
  /** Many small wheels under tall track panniers (Churchill, Char B1). */
  | "pannier"
  /** Suspension hidden behind armoured skirts with mud chutes (Matilda, S35). */
  | "skirted";

export type Mantlet = "box" | "curved" | "saukopf" | "cast" | "rotor";
export type Cupola = "german" | "allround" | "soviet" | "dome" | "split";
export type Brake = "none" | "double" | "single";
export type Extra =
  | "spareTracks"
  | "jerrycans"
  | "fuelDrums"
  | "bins"
  | "exhausts"
  | "verticalExhausts"
  | "hullMg"
  | "schurzen"
  | "toolbox"
  | "logs"
  | "handrails"
  | "hullGun"
  | "tailSkid";

export type Camo = "plain" | "stripes" | "blotches" | "whitewash";

export interface TankLook {
  /** Upper front plate slope from vertical, degrees. */
  glacisDeg: number;
  /** Lower nose plate slope, degrees. */
  noseDeg: number;
  /** Upper hull sides lean in by this fraction at the top. */
  sideSlope: number;
  rearDeg: number;
  /** Upper hull overhangs the tracks. */
  sponsons: boolean;
  /** Upper hull height as a fraction of the hull. */
  upperFrac: number;
  turret: TurretStyle;
  /** Turret size multipliers (width, height, length) on tankDims. */
  turretScale?: [number, number, number];
  /** Rear turret bustle length, fraction of turret length. */
  bustle: number;
  suspension: Suspension;
  wheels: number;
  /** Road wheel radius, metres at 30 t (scaled with the tank). */
  wheelR: number;
  /** Drive sprocket at the front (German, US, French) or the rear (Soviet, British). */
  sprocketFront: boolean;
  mantlet: Mantlet;
  cupola: Cupola;
  brake: Brake;
  extras: Extra[];
  camo: Camo;
  /** Factory base coat (overrides the nation's vehicle colour). */
  paint?: number;
  /** Camouflage colours over the base coat. */
  camoColors?: number[];
  /** Barrel colour, when it differs from the hull (heat-darkened, countershaded, bare steel). */
  barrel?: number;
}

const L = (l: Partial<TankLook> & Pick<TankLook, "turret" | "suspension" | "wheels" | "wheelR">): TankLook => ({
  glacisDeg: 20,
  noseDeg: 55,
  sideSlope: 0,
  rearDeg: 10,
  sponsons: true,
  upperFrac: 0.45,
  bustle: 0,
  sprocketFront: true,
  mantlet: "box",
  cupola: "german",
  brake: "none",
  extras: [],
  camo: "plain",
  ...l,
});

/** Sherman hull: rounded transmission nose, 47° glacis, sponsons. */
const SHERMAN = { glacisDeg: 56, noseDeg: 45, sideSlope: 0.02, rearDeg: 12, upperFrac: 0.55 } as const;
/** T-34 hull: one long sloped glacis, sloped sides, sloped rear. */
const T34 = { glacisDeg: 60, noseDeg: 53, sideSlope: 0.22, rearDeg: 45, upperFrac: 0.6, sprocketFront: false } as const;

export const TANK_LOOKS: Record<string, TankLook> = {
  // Germany: dark yellow with stripes, boxy hulls, front sprockets, German cupolas.
  de_pz3j: L({ turret: "box", bustle: 0.12, suspension: "torsion", wheels: 6, wheelR: 0.3, glacisDeg: 12, extras: ["spareTracks", "toolbox", "exhausts"], camo: "stripes", paint: 0x4b5054, barrel: 0x3a3d40 }),
  de_pz4h: L({ turret: "box", bustle: 0.3, suspension: "leaf", wheels: 8, wheelR: 0.22, glacisDeg: 8, brake: "double", extras: ["spareTracks", "schurzen", "exhausts", "toolbox"], camo: "stripes", paint: 0xb79c5c, camoColors: [0x4c5a2e, 0x6b3f25] }),
  de_panther_g: L({ turret: "wedge", turretScale: [0.95, 1, 1.2], suspension: "interleaved", wheels: 8, wheelR: 0.42, glacisDeg: 55, noseDeg: 55, sideSlope: 0.14, rearDeg: 30, upperFrac: 0.55, mantlet: "curved", brake: "double", extras: ["schurzen", "verticalExhausts", "toolbox"], camo: "blotches", paint: 0x9e7a4f, camoColors: [0x3f4c26, 0xc2a565], barrel: 0xa58a52 }),
  de_tiger1: L({ turret: "horseshoe", turretScale: [1.15, 1, 1.1], suspension: "interleaved", wheels: 8, wheelR: 0.44, glacisDeg: 8, noseDeg: 25, rearDeg: 5, mantlet: "box", brake: "double", extras: ["verticalExhausts", "toolbox", "spareTracks"], camo: "stripes", paint: 0xc4a96b, camoColors: [0x6b4a2a], barrel: 0x34302a }),
  de_stug3g: L({ turret: "casemate", turretScale: [1, 0.85, 1], suspension: "torsion", wheels: 6, wheelR: 0.3, glacisDeg: 10, mantlet: "saukopf", cupola: "german", brake: "double", extras: ["schurzen", "spareTracks", "exhausts"], camo: "blotches", paint: 0xa9955e, camoColors: [0x55603a], barrel: 0x8e7f50 }),
  de_pz2f: L({ turret: "box", turretScale: [0.8, 0.9, 0.85], suspension: "leaf", wheels: 5, wheelR: 0.3, glacisDeg: 10, mantlet: "box", cupola: "german", extras: ["toolbox", "exhausts"], camo: "stripes", paint: 0xb79c5c, camoColors: [0x4c5a2e], barrel: 0x34302a }),
  de_tiger2: L({ turret: "wedge", turretScale: [1.1, 1.05, 1.35], bustle: 0.3, suspension: "interleaved", wheels: 9, wheelR: 0.42, glacisDeg: 50, noseDeg: 50, sideSlope: 0.12, rearDeg: 30, upperFrac: 0.55, mantlet: "saukopf", brake: "double", extras: ["verticalExhausts", "spareTracks", "toolbox"], camo: "blotches", paint: 0xa58a52, camoColors: [0x4a5a2c, 0x6b4a2a], barrel: 0x9a7f4c }),
  de_jagdpz4: L({ turret: "casemate", turretScale: [1.05, 0.8, 1.15], suspension: "leaf", wheels: 8, wheelR: 0.22, glacisDeg: 50, noseDeg: 45, sideSlope: 0.2, mantlet: "saukopf", cupola: "german", extras: ["schurzen", "exhausts"], camo: "blotches", paint: 0xa9955e, camoColors: [0x4c5a2e, 0x6b3f25], barrel: 0x8e7f50 }),
  de_pz1a: L({ turret: "box", turretScale: [0.75, 0.9, 0.75], suspension: "leaf", wheels: 5, wheelR: 0.24, glacisDeg: 20, noseDeg: 40, mantlet: "box", cupola: "german", extras: ["toolbox", "exhausts"], paint: 0x4b5054, barrel: 0x2a2b2c }),
  de_wirbelwind: L({ turret: "open", turretScale: [1.15, 0.75, 1], suspension: "leaf", wheels: 8, wheelR: 0.22, glacisDeg: 8, mantlet: "box", cupola: "german", extras: ["spareTracks", "exhausts", "toolbox"], camo: "stripes", paint: 0xb79c5c, camoColors: [0x4c5a2e], barrel: 0x34302a }),

  // USSR: green, sloped hulls, rear sprockets, external fuel tanks.
  su_t34_76: L({ ...T34, turret: "hex", turretScale: [0.95, 0.9, 0.9], suspension: "christie", wheels: 5, wheelR: 0.42, mantlet: "cast", cupola: "soviet", extras: ["fuelDrums", "handrails", "spareTracks", "logs"], camo: "whitewash", paint: 0x4a5530, camoColors: [0xdcdcd2], barrel: 0x495330 }),
  su_t34_85: L({ ...T34, turret: "cast", turretScale: [1.05, 1, 1.15], bustle: 0.15, suspension: "christie", wheels: 5, wheelR: 0.42, mantlet: "cast", cupola: "allround", extras: ["fuelDrums", "handrails", "spareTracks"], paint: 0x4f5a32 }),
  su_kv1: L({ turret: "box", turretScale: [1.05, 1.1, 1], bustle: 0.15, suspension: "torsion", wheels: 6, wheelR: 0.32, glacisDeg: 30, noseDeg: 30, rearDeg: 20, sprocketFront: false, mantlet: "box", cupola: "soviet", extras: ["fuelDrums", "handrails"], paint: 0x66704a, barrel: 0x45473c }),
  su_is2: L({ turret: "cast", turretScale: [1.05, 1.05, 1.25], bustle: 0.2, suspension: "torsion", wheels: 6, wheelR: 0.32, glacisDeg: 60, noseDeg: 50, sideSlope: 0.12, rearDeg: 30, upperFrac: 0.55, sprocketFront: false, mantlet: "cast", cupola: "allround", brake: "double", extras: ["fuelDrums", "handrails"], paint: 0x3b4629, barrel: 0x2e3324 }),
  su_su100: L({ ...T34, turret: "casemate", turretScale: [1.05, 1, 1.15], suspension: "christie", wheels: 5, wheelR: 0.42, mantlet: "cast", cupola: "allround", extras: ["fuelDrums", "handrails"], paint: 0x6b6b40, camoColors: [0x5a4630], camo: "blotches" }),
  su_t70: L({ turret: "hex", turretScale: [0.8, 0.85, 0.8], suspension: "torsion", wheels: 5, wheelR: 0.26, glacisDeg: 30, noseDeg: 55, sideSlope: 0.1, sprocketFront: true, mantlet: "cast", cupola: "soviet", extras: ["handrails", "fuelDrums"], paint: 0x4f5a32, barrel: 0x3a3f2a }),
  su_isu152: L({ turret: "casemate", turretScale: [1.15, 1.15, 1.2], suspension: "torsion", wheels: 6, wheelR: 0.32, glacisDeg: 30, noseDeg: 35, sideSlope: 0.1, rearDeg: 20, sprocketFront: false, mantlet: "cast", cupola: "allround", brake: "none", extras: ["fuelDrums", "handrails", "logs"], paint: 0x3b4629, barrel: 0x2e3324 }),
  su_t27: L({ turret: "casemate", turretScale: [0.8, 0.9, 0.7], suspension: "leaf", wheels: 4, wheelR: 0.2, glacisDeg: 25, sprocketFront: false, mantlet: "box", cupola: "soviet", paint: 0x4f5a32, barrel: 0x2a2b2c }),
  su_zsu37: L({ turret: "open", turretScale: [1.2, 0.8, 1.3], suspension: "torsion", wheels: 6, wheelR: 0.27, glacisDeg: 30, sprocketFront: false, mantlet: "box", cupola: "soviet", extras: ["handrails"], paint: 0x4f5a32, barrel: 0x3a3f2a }),

  // Britain: green, Christie or Churchill running gear, stowage bins.
  uk_cromwell: L({ turret: "slab", turretScale: [1, 1, 0.95], suspension: "christie", wheels: 5, wheelR: 0.4, glacisDeg: 4, noseDeg: 40, rearDeg: 5, sprocketFront: false, mantlet: "box", cupola: "allround", extras: ["bins", "jerrycans", "exhausts"], paint: 0x4e4c34, barrel: 0x3e3d2c }),
  uk_firefly: L({ ...SHERMAN, turret: "cast", bustle: 0.32, suspension: "vvss", wheels: 6, wheelR: 0.26, mantlet: "rotor", cupola: "split", brake: "single", extras: ["spareTracks", "jerrycans", "bins"], paint: 0x575439, barrel: 0xcfcabb }),
  uk_matilda2: L({ turret: "cast", turretScale: [0.85, 0.9, 0.85], suspension: "skirted", wheels: 10, wheelR: 0.18, glacisDeg: 30, noseDeg: 60, sideSlope: 0.05, sprocketFront: false, mantlet: "cast", cupola: "allround", extras: ["exhausts"], paint: 0xcbbb8b, camoColors: [0x6f8584, 0x55593f], camo: "stripes", barrel: 0xb4a67a }),
  uk_churchill7: L({ turret: "slab", turretScale: [1.05, 1.05, 1], suspension: "pannier", wheels: 11, wheelR: 0.17, glacisDeg: 0, noseDeg: 15, rearDeg: 0, sponsons: false, sprocketFront: false, mantlet: "box", cupola: "allround", extras: ["spareTracks", "bins"], paint: 0x5a4a36, barrel: 0x463a2b }),
  uk_comet: L({ turret: "slab", turretScale: [1.05, 1, 1.1], bustle: 0.3, suspension: "christie", wheels: 5, wheelR: 0.4, glacisDeg: 10, noseDeg: 40, rearDeg: 5, sprocketFront: false, mantlet: "box", cupola: "allround", extras: ["bins", "jerrycans", "exhausts"], paint: 0x4e4c34, barrel: 0x3e3d2c }),
  uk_achilles: L({ ...SHERMAN, turret: "open", turretScale: [1.1, 0.9, 1.1], bustle: 0.25, suspension: "vvss", wheels: 6, wheelR: 0.26, sideSlope: 0.25, glacisDeg: 50, mantlet: "box", cupola: "split", brake: "single", extras: ["jerrycans", "bins"], paint: 0x575439, barrel: 0x575439 }),
  uk_carden_loyd: L({ turret: "open", turretScale: [0.9, 0.6, 0.8], suspension: "leaf", wheels: 4, wheelR: 0.18, glacisDeg: 15, sponsons: false, mantlet: "box", cupola: "allround", extras: ["toolbox"], paint: 0x5a5a3a, barrel: 0x2a2b2c }),
  uk_crusader_aa: L({ turret: "open", turretScale: [1.05, 0.8, 1], suspension: "christie", wheels: 5, wheelR: 0.4, glacisDeg: 25, sprocketFront: false, mantlet: "box", cupola: "allround", extras: ["bins", "jerrycans"], camo: "stripes", paint: 0x5a5a3a, camoColors: [0x2f3524], barrel: 0x2e2e26 }),

  // France: cast hulls and APX turrets, skirts, varied camouflage.
  fr_r35: L({ turret: "apx", turretScale: [0.85, 1.05, 0.85], suspension: "leaf", wheels: 5, wheelR: 0.2, glacisDeg: 35, noseDeg: 45, sideSlope: 0.1, rearDeg: 35, mantlet: "cast", cupola: "dome", extras: ["tailSkid"], camo: "blotches", paint: 0x6b6a45, camoColors: [0xa38b55, 0x5a3f28, 0x3c4a2a] }),
  fr_h39: L({ turret: "apx", turretScale: [0.85, 1.05, 0.85], suspension: "leaf", wheels: 6, wheelR: 0.22, glacisDeg: 40, noseDeg: 40, sideSlope: 0.12, rearDeg: 40, mantlet: "cast", cupola: "dome", extras: ["tailSkid"], camo: "blotches", paint: 0x8b7b51, camoColors: [0x4a5a30, 0x5f4128] }),
  fr_s35: L({ turret: "apx", turretScale: [0.9, 1, 0.95], suspension: "skirted", wheels: 9, wheelR: 0.2, glacisDeg: 35, noseDeg: 50, sideSlope: 0.08, rearDeg: 30, mantlet: "cast", cupola: "dome", extras: ["toolbox"], camo: "blotches", paint: 0x6f7b56, camoColors: [0x2d2c26, 0x9e8858], barrel: 0x3b3a33 }),
  fr_b1bis: L({ turret: "apx", turretScale: [0.85, 1, 0.8], suspension: "pannier", wheels: 12, wheelR: 0.18, glacisDeg: 20, noseDeg: 40, sponsons: false, upperFrac: 0.35, mantlet: "cast", cupola: "dome", extras: ["hullGun"], camo: "blotches", paint: 0x5e5c3e, camoColors: [0x7b5a36, 0x9c946a, 0x353a28] }),
  fr_fcm36: L({ turret: "slab", turretScale: [0.8, 0.95, 0.8], suspension: "skirted", wheels: 9, wheelR: 0.18, glacisDeg: 40, noseDeg: 45, sideSlope: 0.2, rearDeg: 35, mantlet: "box", cupola: "dome", camo: "blotches", paint: 0x6b6a45, camoColors: [0x9e8858, 0x3c4a2a] }),
  fr_d2: L({ turret: "apx", turretScale: [0.9, 1, 0.9], suspension: "skirted", wheels: 12, wheelR: 0.17, glacisDeg: 25, noseDeg: 40, rearDeg: 20, mantlet: "cast", cupola: "dome", extras: ["tailSkid"], camo: "blotches", paint: 0x5e5c3e, camoColors: [0x7b5a36, 0x9c946a] }),
  fr_amr33: L({ turret: "apx", turretScale: [0.75, 0.95, 0.75], suspension: "torsion", wheels: 4, wheelR: 0.26, glacisDeg: 35, noseDeg: 40, mantlet: "cast", cupola: "dome", camo: "blotches", paint: 0x6b6a45, camoColors: [0xa38b55, 0x3c4a2a] }),
  fr_s35_dca: L({ turret: "open", turretScale: [1, 0.8, 1], suspension: "skirted", wheels: 9, wheelR: 0.2, glacisDeg: 35, noseDeg: 50, sideSlope: 0.08, rearDeg: 30, mantlet: "box", cupola: "dome", camo: "blotches", paint: 0x6f7b56, camoColors: [0x2d2c26, 0x9e8858], barrel: 0x3b3a33 }),

  // USA: olive drab, Sherman family and the late torsion-bar tanks.
  us_m24: L({ turret: "cast", turretScale: [1, 0.9, 1], bustle: 0.2, suspension: "torsion", wheels: 5, wheelR: 0.3, glacisDeg: 60, noseDeg: 50, sideSlope: 0.05, rearDeg: 10, mantlet: "box", cupola: "allround", extras: ["jerrycans", "toolbox"], paint: 0x4b5320 }),
  us_m4a3: L({ ...SHERMAN, turret: "cast", bustle: 0.12, suspension: "vvss", wheels: 6, wheelR: 0.26, mantlet: "rotor", cupola: "split", extras: ["spareTracks", "jerrycans", "logs"], paint: 0x56592f, barrel: 0x4a4d29 }),
  us_m4a3e8: L({ ...SHERMAN, turret: "cast", turretScale: [1.05, 1.05, 1.15], bustle: 0.25, suspension: "hvss", wheels: 6, wheelR: 0.27, mantlet: "box", cupola: "allround", brake: "single", extras: ["spareTracks", "jerrycans"], paint: 0x4a4d2a, camoColors: [0x1f1f19], camo: "blotches" }),
  us_m26: L({ turret: "cast", turretScale: [1.1, 1, 1.15], bustle: 0.3, suspension: "torsion", wheels: 6, wheelR: 0.33, glacisDeg: 46, noseDeg: 53, sideSlope: 0.03, rearDeg: 15, mantlet: "box", cupola: "allround", brake: "double", extras: ["toolbox", "jerrycans"], paint: 0x3f4426, barrel: 0x30331f }),
  us_m5a1: L({ turret: "slab", turretScale: [0.85, 0.9, 0.95], bustle: 0.2, suspension: "vvss", wheels: 4, wheelR: 0.3, glacisDeg: 48, noseDeg: 30, sideSlope: 0.1, mantlet: "box", cupola: "split", extras: ["jerrycans", "toolbox"], paint: 0x4b5320, barrel: 0x33361f }),
  us_m18: L({ turret: "open", turretScale: [1.05, 0.85, 1.1], bustle: 0.2, suspension: "torsion", wheels: 5, wheelR: 0.33, glacisDeg: 38, noseDeg: 45, sideSlope: 0.18, mantlet: "box", cupola: "allround", brake: "double", extras: ["jerrycans", "bins"], paint: 0x4b5320, barrel: 0x4b5320 }),
  us_ctls: L({ turret: "box", turretScale: [0.8, 0.9, 0.85], suspension: "vvss", wheels: 4, wheelR: 0.24, glacisDeg: 30, mantlet: "box", cupola: "split", extras: ["jerrycans"], paint: 0x4b5320, barrel: 0x2a2b2c }),
  us_m19: L({ turret: "open", turretScale: [1.1, 0.75, 1.1], suspension: "torsion", wheels: 5, wheelR: 0.3, glacisDeg: 60, noseDeg: 50, sideSlope: 0.05, mantlet: "box", cupola: "allround", extras: ["jerrycans", "toolbox"], paint: 0x4b5320, barrel: 0x33361f }),
  us_m10: L({ ...SHERMAN, turret: "open", turretScale: [1.1, 0.9, 1.1], bustle: 0.25, suspension: "vvss", wheels: 6, wheelR: 0.26, sideSlope: 0.25, glacisDeg: 50, mantlet: "box", cupola: "split", extras: ["jerrycans", "bins"], paint: 0x5d5f37, barrel: 0x5d5f37 }),
};

/** A tank's look, with a generic fallback for anything not described. */
export function tankLook(id: string): TankLook {
  return TANK_LOOKS[id] ?? L({ turret: "box", suspension: "torsion", wheels: 6, wheelR: 0.3 });
}
