import type { NationId } from "./nations";

/**
 * Hand grenades (user request: add grenades). Each nation's fragmentation, smoke and anti-tank
 * grenade. Numbers carried come from the role's equipment (roles.ts: grenade, smoke, at_grenades);
 * blast, fuse and throw tunables are in BALANCE.grenades.
 */
export type GrenadeKind = "frag" | "smoke" | "at";

/** Model shape (render/grenadeModel.ts). */
export type GrenadeShape = "stick" | "egg" | "pineapple" | "can" | "atStick" | "atBag";

export interface GrenadeDef {
  name: string;
  shape: GrenadeShape;
  /** Body colour. */
  color: number;
}

export interface NationGrenades {
  frag: GrenadeDef;
  smoke: GrenadeDef;
  /** Anti-tank grenade: impact fuse; penetration on a direct hit. */
  at: GrenadeDef & { penetrationMm: number };
}

export const GRENADES: Record<NationId, NationGrenades> = {
  germany: {
    frag: { name: "Stielhandgranate 24", shape: "stick", color: 0x4c5249 },
    smoke: { name: "Nebelhandgranate 39", shape: "stick", color: 0x8e8a7a },
    at: { name: "Panzerwurfmine (L)", shape: "atStick", color: 0x5d5f4f, penetrationMm: 150 },
  },
  ussr: {
    frag: { name: "F-1", shape: "pineapple", color: 0x4f5a32 },
    smoke: { name: "RDG-1", shape: "can", color: 0x6e6f63 },
    at: { name: "RPG-43", shape: "atStick", color: 0x4f5a32, penetrationMm: 75 },
  },
  uk: {
    frag: { name: "No. 36 Mills bomb", shape: "egg", color: 0x4e4c34 },
    smoke: { name: "No. 77 WP grenade", shape: "can", color: 0x8b8f80 },
    at: { name: "No. 82 Gammon bomb", shape: "atBag", color: 0x7a6f55, penetrationMm: 45 },
  },
  france: {
    frag: { name: "F1 défensive", shape: "pineapple", color: 0x5a5c45 },
    smoke: { name: "Grenade fumigène", shape: "can", color: 0x8a8775 },
    at: { name: "Grenade AC", shape: "atBag", color: 0x6b6a45, penetrationMm: 40 },
  },
  usa: {
    frag: { name: "Mk 2 fragmentation", shape: "pineapple", color: 0x55582f },
    smoke: { name: "AN-M8 HC smoke", shape: "can", color: 0x5c5f40 },
    at: { name: "No. 82 Gammon bomb (US issue)", shape: "atBag", color: 0x6b6644, penetrationMm: 45 },
  },
};
