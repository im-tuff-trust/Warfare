/**
 * Map climates: the colours of the ground, foliage, hills, sky haze and light for each kind of
 * battlefield. A map picks one with `climate` in its map.json (default temperate).
 */
export type ClimateId = "temperate" | "winter" | "desert" | "nordic" | "steppe";

type HSL = [number, number, number];

export interface Climate {
  /** Fog colour (the sky's haze at the horizon): high/medium, low quality. */
  fog: number;
  fogLow: number;
  /** Hemisphere light: sky and ground bounce. */
  hemiSky: number;
  hemiGround: number;
  sun: number;
  sunIntensity: number;
  /** Sky haze (three's Sky shader). */
  turbidity: number;
  rayleigh: number;
  /** Ground variation tints (multipliers): the lusher and drier ends of the large-scale noise. */
  lush: [number, number, number];
  dry: [number, number, number];
  /** Tree crowns and bushes: base HSL (each instance varies a little around it). */
  conifer: HSL;
  broad: HSL;
  bush: HSL;
  /** Grass tufts: root and tip colours; null = no grass (snow). */
  grass: [number, number] | null;
  /** Hills: low slopes, upper slopes, rock, scree; snow above this fraction of the height (1 = none). */
  hill: [number, number, number, number];
  snowLine: number;
  snow: number;
  /** Pines on the hills. */
  pine: number;
}

export const CLIMATES: Record<ClimateId, Climate> = {
  temperate: {
    fog: 0xb8c9d9,
    fogLow: 0xa9b8c4,
    hemiSky: 0xc4d8f2,
    hemiGround: 0x56502f,
    sun: 0xffe9c4,
    sunIntensity: 4.4,
    turbidity: 8,
    rayleigh: 2,
    lush: [0.82, 0.95, 0.8],
    dry: [1.12, 1.04, 0.78],
    conifer: [0.28, 0.35, 0.16],
    broad: [0.22, 0.4, 0.19],
    bush: [0.2, 0.38, 0.17],
    grass: [0x3d5024, 0x869a48],
    hill: [0x56603a, 0x7a7148, 0x77736a, 0x9a958a],
    snowLine: 1,
    snow: 0xeef2f5,
    pine: 0x2c4224,
  },
  // DESIGN-NOTE: winter is overcast and cold-lit (low sun intensity, grey-blue haze); snowy pines
  // are drawn as pale, desaturated crowns rather than adding a second snow mesh per tree.
  winter: {
    fog: 0xc9d1d8,
    fogLow: 0xbcc4cb,
    hemiSky: 0xd4def0,
    hemiGround: 0x9aa0a6,
    sun: 0xe8eefa,
    sunIntensity: 3.2,
    turbidity: 12,
    rayleigh: 1.2,
    lush: [0.94, 0.97, 1.03],
    dry: [1.04, 1.03, 1.0],
    conifer: [0.36, 0.14, 0.42],
    broad: [0.07, 0.12, 0.24],
    bush: [0.08, 0.1, 0.3],
    grass: null,
    hill: [0xdde3e8, 0xd2d8de, 0x5f5d5a, 0x8d8a86],
    snowLine: 0,
    snow: 0xf0f4f7,
    pine: 0x51604f,
  },
  desert: {
    fog: 0xd9cfb8,
    fogLow: 0xcfc4ab,
    hemiSky: 0xd8e2f0,
    hemiGround: 0x8a7550,
    sun: 0xfff0d2,
    sunIntensity: 5,
    turbidity: 10,
    rayleigh: 1.6,
    lush: [0.95, 0.94, 0.9],
    dry: [1.08, 1.04, 0.94],
    conifer: [0.2, 0.25, 0.22],
    broad: [0.17, 0.3, 0.24],
    bush: [0.13, 0.3, 0.3],
    grass: [0x6f6338, 0xb3a56c],
    hill: [0xb09a6a, 0xc2ab78, 0x9a8462, 0xb8a684],
    snowLine: 1,
    snow: 0xeef2f5,
    pine: 0x4a5532,
  },
  // Late-summer steppe: sun-bleached grass, wheat-gold bushes (tall grain to hide in), pale birch.
  steppe: {
    fog: 0xc8d0d4,
    fogLow: 0xbac2c6,
    hemiSky: 0xcbdaf0,
    hemiGround: 0x76703f,
    sun: 0xfff0cc,
    sunIntensity: 4.8,
    turbidity: 7,
    rayleigh: 2.2,
    lush: [0.9, 0.97, 0.82],
    dry: [1.12, 1.05, 0.8],
    conifer: [0.28, 0.3, 0.17],
    broad: [0.2, 0.35, 0.24],
    bush: [0.13, 0.45, 0.42],
    grass: [0x5f6230, 0xbfae62],
    hill: [0x7f7c45, 0x958b55, 0x7a7466, 0x9a958a],
    snowLine: 1,
    snow: 0xeef2f5,
    pine: 0x2c4224,
  },
  nordic: {
    fog: 0xb4c2cf,
    fogLow: 0xa6b3bf,
    hemiSky: 0xc0d2ea,
    hemiGround: 0x4a4d3a,
    sun: 0xfff1da,
    sunIntensity: 4,
    turbidity: 6,
    rayleigh: 2.4,
    lush: [0.86, 0.95, 0.86],
    dry: [1.04, 1.02, 0.9],
    conifer: [0.33, 0.3, 0.15],
    broad: [0.2, 0.3, 0.2],
    bush: [0.22, 0.28, 0.18],
    grass: [0x34452a, 0x6f8248],
    hill: [0x4c5638, 0x6a6a55, 0x6c6a66, 0x8f8d88],
    snowLine: 0.45,
    snow: 0xedf1f4,
    pine: 0x263a24,
  },
};

export const climateOf = (id: string | undefined): Climate => CLIMATES[(id as ClimateId) ?? "temperate"] ?? CLIMATES.temperate;
