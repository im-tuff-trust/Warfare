/**
 * How each aircraft looks (README §0: data, not code). The plane model reads this to build a
 * distinct silhouette (engine, wing planform, canopy, fin, gear) and paint scheme per type.
 * Colours are period camouflage approximations; markings are national insignia only (README §7).
 */
export type PlaneEngine = "inline" | "radial" | "twin_inline" | "twin_radial" | "tri_radial" | "quad_radial" | "none";
export type PlaneWing = "elliptic" | "taper" | "rect" | "invgull";
export type PlaneCamo = "plain" | "splinter" | "mottle" | "wave" | "blotch" | "metal";

export interface PlaneLook {
  engine: PlaneEngine;
  wing: PlaneWing;
  /** Tip chord / root chord for tapered wings. */
  taper?: number;
  /** Tip sweep-back as a fraction of the root chord. */
  sweep?: number;
  /** Degrees. */
  dihedral?: number;
  wingPos: "low" | "mid" | "high";
  canopy: "bubble" | "framed" | "long" | "cabin" | "glazed_nose";
  fin: "round" | "square" | "twin";
  gear: "retract" | "spats" | "fixed" | "tricycle" | "skid";
  radiator?: "belly" | "chin" | "wing";
  /** P-38: engines on two booms, tail between them. */
  twinBoom?: boolean;
  /** Fuselage girth multiplier. */
  fat?: number;
  blades: 2 | 3 | 4;
  camo: PlaneCamo;
  /** Upper-surface colours: base, second and (for blotch) third. */
  top: number[];
  under: number;
  spinner: number;
  /** Cowl ring colour (theatre / unit band). */
  noseBand?: number;
  /** Rear fuselage band (RAF sky band, Reich defence band). */
  tailBand?: number;
  /** Black-and-white identification stripes (June 1944). */
  stripes?: boolean;
  /** Fin colours: RAF fin flash at the front, French rudder stripes at the back. */
  flash?: "raf" | "french";
  /** Ju 52 corrugated skin. */
  corrugated?: boolean;
  /** Yellow propeller tips. */
  propTips?: boolean;
  /** Glossy finish (US Navy sea blue, polished metal). */
  gloss?: boolean;
  /** Squadron code letters on the fuselage sides (paint shop). */
  code?: string;
}

// Paint references (approximate).
const RLM = { c70: 0x2d3a2b, c71: 0x45513a, c65: 0x8fa7b6, c74: 0x575e60, c75: 0x6f7476, c76: 0xa9b8c2, c02: 0x6d6f58 };
const RAF = { green: 0x3d4a2e, earth: 0x6b5638, ocean: 0x5c6264, seaGrey: 0x9ca1a2, sky: 0xbac6a7 };
const VVS = { green: 0x4c5b30, black: 0x24261f, blueGrey: 0x6f7c82, darkGrey: 0x484d51, light: 0x9cbccd };
const US = { od: 0x4a4c34, grey: 0x8c8f8a, metal: 0xb9bec2 };
const FR = { khaki: 0x6f6b48, green: 0x3e4b2f, brown: 0x6a5039, blueGrey: 0x5f6c75, under: 0xa1b2bd };

const fighterIn = { engine: "inline", wingPos: "low", fin: "round", gear: "retract", blades: 3 } as const;
const fighterRad = { engine: "radial", wingPos: "low", fin: "round", gear: "retract", blades: 3 } as const;
const transport = { engine: "twin_radial", wing: "taper", taper: 0.4, dihedral: 6, wingPos: "low", canopy: "cabin", fin: "round", gear: "retract", blades: 3, fat: 1.45 } as const;
const glider = { engine: "none", wing: "rect", dihedral: 2, wingPos: "high", canopy: "cabin", fin: "square", gear: "skid", blades: 2, fat: 1.5 } as const;

export const PLANE_LOOKS: Record<string, PlaneLook> = {
  // Germany: grey mottle on the fighters, black-green splinter on the bombers.
  de_bf109g: { ...fighterIn, wing: "taper", taper: 0.55, dihedral: 6, canopy: "framed", radiator: "wing", camo: "mottle", top: [RLM.c74, RLM.c75, RLM.c02], under: RLM.c76, spinner: 0x22281f, noseBand: 0xd2ac2c },
  de_fw190a: { ...fighterRad, wing: "taper", taper: 0.5, dihedral: 6, canopy: "bubble", camo: "mottle", top: [RLM.c75, RLM.c74, RLM.c02], under: RLM.c76, spinner: 0x1f2220, tailBand: 0xb3332c, fat: 1.12 },
  de_ju87d: { ...fighterIn, wing: "invgull", taper: 0.55, canopy: "long", fin: "square", gear: "spats", radiator: "chin", camo: "splinter", top: [RLM.c70, RLM.c71], under: RLM.c65, spinner: 0x2d3a2b, fat: 1.1 },
  de_fw190r8: { ...fighterRad, wing: "taper", taper: 0.5, dihedral: 6, canopy: "bubble", camo: "mottle", top: [RLM.c75, RLM.c74, RLM.c02], under: RLM.c76, spinner: 0x1f2220, tailBand: 0x2f5a9a, noseBand: 0x1f2220, fat: 1.18 },
  de_ta152h: { ...fighterIn, wing: "taper", taper: 0.45, dihedral: 6, canopy: "bubble", radiator: "chin", blades: 3, camo: "mottle", top: [RLM.c75, 0x5c6348, RLM.c02], under: RLM.c76, spinner: 0x1f2220, tailBand: 0xb3332c, fat: 1.05 },
  de_hs129b: { ...fighterRad, engine: "twin_radial", wing: "taper", taper: 0.5, dihedral: 4, canopy: "framed", fin: "square", camo: "splinter", top: [RLM.c70, RLM.c71], under: RLM.c65, spinner: 0x2d3a2b, fat: 0.9 },
  de_ju52: { ...transport, engine: "tri_radial", wing: "taper", taper: 0.45, fin: "square", gear: "fixed", camo: "splinter", top: [RLM.c70, RLM.c71], under: RLM.c65, spinner: 0x2d3a2b, corrugated: true, fat: 1.35 },
  // USSR: two-tone greys on fighters, green/black on the Il-2.
  su_yak9: { ...fighterIn, wing: "taper", taper: 0.5, dihedral: 7, canopy: "framed", radiator: "belly", camo: "wave", top: [VVS.blueGrey, VVS.darkGrey], under: VVS.light, spinner: 0xa62e25 },
  su_la5: { ...fighterRad, wing: "taper", taper: 0.5, dihedral: 6, canopy: "framed", camo: "wave", top: [VVS.blueGrey, VVS.darkGrey], under: VVS.light, spinner: 0xe8e4d8, noseBand: 0xa62e25, fat: 1.05 },
  su_il2: { ...fighterIn, wing: "taper", taper: 0.45, sweep: 0.25, dihedral: 5, canopy: "long", radiator: "chin", camo: "blotch", top: [VVS.green, VVS.black, 0x5e5a3a], under: VVS.light, spinner: 0x24261f, fat: 1.2 },
  su_i16: { ...fighterRad, wing: "taper", taper: 0.6, dihedral: 5, canopy: "framed", fin: "round", blades: 2, camo: "plain", top: [VVS.green], under: VVS.light, spinner: 0xa62e25, noseBand: 0xa62e25, fat: 1.45 },
  su_yak3: { ...fighterIn, wing: "taper", taper: 0.5, dihedral: 7, canopy: "bubble", radiator: "belly", camo: "wave", top: [VVS.blueGrey, VVS.darkGrey], under: VVS.light, spinner: 0xe8e4d8, noseBand: 0xa62e25 },
  su_pe2: { ...fighterIn, engine: "twin_inline", wing: "taper", taper: 0.45, dihedral: 6, canopy: "long", fin: "twin", camo: "wave", top: [VVS.green, VVS.black], under: VVS.light, spinner: 0x24261f, fat: 1.1 },
  su_li2: { ...transport, camo: "blotch", top: [VVS.green, VVS.black, 0x5e5a3a], under: VVS.light, spinner: 0x24261f },
  // Britain: dark green / ocean grey with sky bands and invasion stripes.
  uk_spitfire9: { ...fighterIn, wing: "elliptic", dihedral: 6, canopy: "framed", radiator: "wing", blades: 4, camo: "wave", top: [RAF.green, RAF.ocean], under: RAF.seaGrey, spinner: RAF.sky, tailBand: RAF.sky, stripes: true, flash: "raf", propTips: true, fat: 0.92 },
  uk_hurricane2: { ...fighterIn, wing: "taper", taper: 0.6, dihedral: 6, canopy: "framed", radiator: "belly", camo: "wave", top: [RAF.green, RAF.earth], under: RAF.seaGrey, spinner: RAF.sky, tailBand: RAF.sky, flash: "raf", propTips: true, fat: 1.15 },
  uk_typhoon: { ...fighterIn, wing: "taper", taper: 0.55, dihedral: 5, canopy: "bubble", radiator: "chin", blades: 4, camo: "wave", top: [RAF.green, RAF.ocean], under: RAF.seaGrey, spinner: RAF.sky, tailBand: RAF.sky, stripes: true, flash: "raf", propTips: true, fat: 1.2 },
  uk_hurricane1r: { ...fighterIn, wing: "taper", taper: 0.6, dihedral: 6, canopy: "framed", radiator: "belly", camo: "wave", top: [RAF.green, RAF.earth], under: 0x1a1a1a, spinner: 0x1a1a1a, flash: "raf", propTips: true, fat: 1.15 },
  uk_tempest5: { ...fighterIn, wing: "elliptic", dihedral: 5, canopy: "bubble", radiator: "chin", blades: 4, camo: "wave", top: [RAF.green, RAF.ocean], under: RAF.seaGrey, spinner: RAF.sky, tailBand: RAF.sky, stripes: true, flash: "raf", propTips: true, fat: 1.15 },
  uk_mosquito6: { ...fighterIn, engine: "twin_inline", wing: "taper", taper: 0.45, dihedral: 4, wingPos: "mid", canopy: "framed", camo: "wave", top: [RAF.green, RAF.ocean], under: RAF.seaGrey, spinner: RAF.sky, stripes: true, flash: "raf", propTips: true, fat: 1.1 },
  uk_dakota: { ...transport, camo: "wave", top: [RAF.green, RAF.earth], under: RAF.seaGrey, spinner: 0x222222, stripes: true, flash: "raf", propTips: true },
  // France: three-tone khaki / green / brown, tricolour rudders.
  fr_d520: { ...fighterIn, wing: "taper", taper: 0.5, dihedral: 6, canopy: "framed", radiator: "belly", camo: "blotch", top: [FR.khaki, FR.green, FR.brown], under: FR.under, spinner: FR.blueGrey, flash: "french", fat: 0.95 },
  fr_ms406: { ...fighterIn, wing: "taper", taper: 0.6, dihedral: 7, canopy: "long", fin: "square", radiator: "belly", camo: "blotch", top: [FR.green, FR.khaki, FR.blueGrey], under: FR.under, spinner: FR.khaki, flash: "french" },
  fr_mb152: { ...fighterRad, wing: "rect", taper: 0.8, dihedral: 6, canopy: "framed", fin: "square", camo: "blotch", top: [FR.khaki, FR.brown, FR.green], under: FR.under, spinner: FR.brown, flash: "french", fat: 1.1 },
  fr_br693: { ...fighterRad, engine: "twin_radial", wing: "taper", taper: 0.5, dihedral: 5, canopy: "glazed_nose", fin: "twin", camo: "blotch", top: [FR.green, FR.brown, FR.blueGrey], under: FR.under, spinner: FR.blueGrey, flash: "french" },
  fr_vg33r: { ...fighterIn, wing: "taper", taper: 0.5, dihedral: 6, canopy: "framed", radiator: "belly", camo: "blotch", top: [FR.green, FR.brown, FR.khaki], under: FR.under, spinner: FR.brown, noseBand: 0xc9c9c0, flash: "french" },
  fr_h75: { ...fighterRad, wing: "taper", taper: 0.55, dihedral: 6, canopy: "framed", camo: "blotch", top: [FR.khaki, FR.green, FR.brown], under: FR.under, spinner: FR.khaki, flash: "french" },
  fr_ln411: { ...fighterRad, wing: "invgull", taper: 0.6, canopy: "framed", fin: "square", gear: "retract", camo: "blotch", top: [FR.blueGrey, FR.green, FR.khaki], under: FR.under, spinner: FR.blueGrey, flash: "french", fat: 1.05 },
  fr_mb220: { ...transport, camo: "blotch", top: [FR.khaki, FR.green, FR.brown], under: FR.under, spinner: 0x222222, flash: "french" },
  // USA: olive drab over neutral grey, bare metal Mustang and Lightning.
  us_p51d: { ...fighterIn, wing: "taper", taper: 0.45, dihedral: 6, canopy: "bubble", radiator: "belly", fin: "square", blades: 4, camo: "metal", top: [US.metal, US.metal], under: US.metal, spinner: 0xb2342a, noseBand: 0xd5b52d, stripes: true, propTips: true },
  us_p47d: { ...fighterRad, wing: "elliptic", dihedral: 5, canopy: "bubble", blades: 4, camo: "plain", top: [US.od], under: US.grey, spinner: 0xe6e3d8, noseBand: 0xe6e3d8, stripes: true, propTips: true, fat: 1.3 },
  us_p38l: { ...fighterIn, engine: "twin_inline", twinBoom: true, wing: "taper", taper: 0.45, dihedral: 3, canopy: "bubble", fin: "twin", gear: "tricycle", camo: "metal", top: [US.metal, US.metal], under: US.metal, spinner: US.metal, noseBand: 0x2a2a2a, stripes: true, propTips: true },
  us_f6f5: { ...fighterRad, wing: "taper", taper: 0.6, dihedral: 7, wingPos: "mid", canopy: "framed", fin: "round", blades: 3, camo: "plain", top: [0x1d2840], under: 0x1d2840, spinner: 0x1d2840, gloss: true, fat: 1.35 },
  us_p39q: { ...fighterIn, wing: "taper", taper: 0.55, dihedral: 4, canopy: "framed", fin: "round", gear: "tricycle", radiator: "wing", camo: "plain", top: [US.od], under: US.grey, spinner: US.od, noseBand: 0xb2342a, propTips: true, fat: 1.05 },
  us_f4u1d: { ...fighterRad, wing: "invgull", taper: 0.55, canopy: "bubble", fin: "round", blades: 3, camo: "plain", top: [0x1d2840], under: 0x1d2840, spinner: 0x1d2840, gloss: true, fat: 1.25 },
  us_p40n: { ...fighterIn, wing: "taper", taper: 0.5, dihedral: 6, canopy: "framed", radiator: "chin", camo: "plain", top: [US.od], under: US.grey, spinner: 0xe6e3d8, noseBand: 0xe6e3d8, propTips: true, fat: 1.05 },
  // Natural-metal B-17G with an olive-drab anti-glare panel ahead of the cockpit.
  us_b17g: { engine: "quad_radial", wing: "taper", taper: 0.42, dihedral: 4.5, wingPos: "low", canopy: "glazed_nose", fin: "square", gear: "retract", blades: 3, camo: "metal", top: [US.metal], under: US.metal, spinner: 0x2a2a2a, noseBand: 0x4a4c34, gloss: true, fat: 1.2 },
  us_c47: { ...transport, camo: "plain", top: [US.od], under: US.grey, spinner: 0x222222, stripes: true, propTips: true },
  // Gliders.
  us_cg4a: { ...glider, camo: "plain", top: [US.od], under: US.grey, spinner: 0, stripes: true },
  uk_horsa: { ...glider, wing: "taper", taper: 0.6, camo: "wave", top: [RAF.green, RAF.earth], under: 0x262626, spinner: 0, stripes: true, flash: "raf" },
  de_dfs230: { ...glider, camo: "splinter", top: [RLM.c70, RLM.c71], under: RLM.c65, spinner: 0, fat: 1.1 },
  su_a7: { ...glider, camo: "plain", top: [VVS.green], under: VVS.light, spinner: 0, fat: 1.1 },
  fr_cg4a: { ...glider, camo: "blotch", top: [FR.khaki, FR.green, FR.brown], under: FR.under, spinner: 0, flash: "french" },
};

const FALLBACK: PlaneLook = { ...fighterIn, wing: "taper", taper: 0.55, canopy: "framed", camo: "plain", top: [0x4b5320], under: 0x8c8f8a, spinner: 0x222222 };

export function planeLook(id: string): PlaneLook {
  return PLANE_LOOKS[id] ?? FALLBACK;
}
