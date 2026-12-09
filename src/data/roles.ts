import { NATIONS, type NationId, type NationWeaponSet } from "./nations";
import type { FireMode } from "./weapons";

export type RoleId = "recon" | "heavy" | "light" | "regular" | "crew" | "pilot" | "sniper" | "spotter";

/**
 * How a role picks a weapon from its nation's weapon set.
 * Each entry is an ordered preference list of nation slots; the first one the nation fills is used.
 */
export interface WeaponSlotRule {
  primary: (keyof NationWeaponSet)[];
  /** Optional secondary weapon slot (e.g. anti-tank launcher for Heavy semi). */
  secondary?: keyof NationWeaponSet;
}

export type EquipmentId = "binoculars" | "scope" | "at_launcher" | "at_grenades" | "grenade" | "smoke" | "medkit";

export interface SoldierRoleDef {
  id: RoleId;
  name: string;
  description: string;
  moveSpeedMult: number;
  sprintMult: number;
  staminaMult: number;
  health: number;
  spotRangeMult: number;
  /** Multiplier on suppression this soldier's shots apply. */
  suppressionMult: number;
  weapons: { semi: WeaponSlotRule; auto: WeaponSlotRule };
  equipment: Partial<Record<EquipmentId, number>>;
  /** AI behaviour for this role (default: ordinary infantry). */
  ai?: {
    /** Engages out to this range (m) instead of the weapon-based default. */
    engageRangeM: number;
    /** Multiplier on aim error. */
    aimMult: number;
    /** Extra seconds between shots (taking aim). */
    shotDelaySec: number;
    /** Lies down to shoot. */
    prone: boolean;
  };
}

export const ROLES: Record<RoleId, SoldierRoleDef> = {
  recon: {
    id: "recon",
    name: "Recon",
    description: "Spots enemies at 1.5× distance. Binoculars. Lower health.",
    moveSpeedMult: 1.0,
    sprintMult: 1.0,
    staminaMult: 1.0,
    health: 80,
    spotRangeMult: 1.5,
    suppressionMult: 1.0,
    // DESIGN-NOTE: README asks for a "scoped semi-auto rifle". We reuse the nation's semi rifle and
    // give the role a "scope" item that raises aim zoom, instead of duplicating every rifle entry.
    weapons: { semi: { primary: ["semiRifle"] }, auto: { primary: ["smg"] } },
    equipment: { binoculars: 1, scope: 1, grenade: 1, medkit: 1 },
  },
  heavy: {
    id: "heavy",
    name: "Heavy",
    description: "Slow. Anti-tank weapon. Stronger suppression.",
    moveSpeedMult: 0.82,
    sprintMult: 0.9,
    staminaMult: 0.8,
    health: 110,
    spotRangeMult: 1.0,
    suppressionMult: 1.5,
    weapons: {
      semi: { primary: ["semiRifle"], secondary: "antiTank" },
      auto: { primary: ["lmg"] },
    },
    equipment: { at_grenades: 2, medkit: 1 },
  },
  light: {
    id: "light",
    name: "Light",
    description: "Fastest movement, longest stamina. Extra grenades. Lowest armour.",
    moveSpeedMult: 1.15,
    sprintMult: 1.15,
    staminaMult: 1.5,
    health: 85,
    spotRangeMult: 1.0,
    suppressionMult: 1.0,
    weapons: { semi: { primary: ["carbine", "semiRifle"] }, auto: { primary: ["smg"] } },
    equipment: { grenade: 4, medkit: 1 },
  },
  regular: {
    id: "regular",
    name: "Regular",
    description: "Balanced line infantry. 2 grenades, 1 smoke.",
    moveSpeedMult: 1.0,
    sprintMult: 1.0,
    staminaMult: 1.0,
    health: 100,
    spotRangeMult: 1.0,
    suppressionMult: 1.0,
    weapons: { semi: { primary: ["semiRifle"] }, auto: { primary: ["assaultRifle", "smg"] } },
    equipment: { grenade: 2, smoke: 1, medkit: 1 },
  },
  crew: {
    id: "crew",
    name: "Tank crew",
    description: "Bailed-out tank crew (README §4.5): nation's semi-auto rifle, no grenades.",
    moveSpeedMult: 1.0,
    sprintMult: 1.0,
    staminaMult: 0.9,
    health: 100,
    spotRangeMult: 1.0,
    suppressionMult: 1.0,
    // DESIGN-NOTE: every nation's data has a semi-auto rifle, so no crew falls back to a pistol.
    weapons: { semi: { primary: ["semiRifle"] }, auto: { primary: ["semiRifle"] } },
    equipment: {},
  },
  pilot: {
    id: "pilot",
    name: "Pilot",
    description: "Aircrew: only the nation's pistol (README §5.6).",
    moveSpeedMult: 1.0,
    sprintMult: 1.0,
    staminaMult: 1.0,
    health: 100,
    spotRangeMult: 1.0,
    suppressionMult: 1.0,
    weapons: { semi: { primary: ["pistol"] }, auto: { primary: ["pistol"] } },
    equipment: {},
  },
  sniper: {
    id: "sniper",
    name: "Sniper",
    description: "Sniper team marksman: high-power scope (scope 2), binoculars, sees far.",
    moveSpeedMult: 0.95,
    sprintMult: 1.0,
    staminaMult: 1.0,
    health: 85,
    spotRangeMult: 1.6,
    suppressionMult: 1.0,
    // DESIGN-NOTE: no separate sniper rifle data: the nation's semi rifle with a stronger scope
    // (equipment scope 2 = BALANCE.weapons.sniperScopeZoom) and a steadier hold when prone.
    weapons: { semi: { primary: ["semiRifle"] }, auto: { primary: ["semiRifle"] } },
    equipment: { scope: 2, binoculars: 1, grenade: 1, medkit: 1 },
    ai: { engageRangeM: 650, aimMult: 0.22, shotDelaySec: 2.5, prone: true },
  },
  spotter: {
    id: "spotter",
    name: "Spotter",
    description: "Sniper team's second: watches through binoculars and calls out targets; SMG for close defence.",
    moveSpeedMult: 1.0,
    sprintMult: 1.0,
    staminaMult: 1.0,
    health: 90,
    spotRangeMult: 2.2,
    suppressionMult: 1.0,
    weapons: { semi: { primary: ["smg", "semiRifle"] }, auto: { primary: ["smg", "semiRifle"] } },
    equipment: { binoculars: 1, grenade: 2, smoke: 1, medkit: 1 },
  },
};

/** Roles the player can pick for squad slots ("crew" only appears after a tank bail-out). */
export const ROLE_IDS: readonly RoleId[] = ["recon", "heavy", "light", "regular"];

export interface ResolvedLoadout {
  primary: string;
  secondary?: string;
  pistol: string;
}

/** Resolve the concrete weapon ids a soldier carries for a nation/role/fire-mode choice. */
export function resolveLoadout(nation: NationId, role: RoleId, mode: FireMode): ResolvedLoadout {
  const set = NATIONS[nation].weapons;
  const rule = ROLES[role].weapons[mode];
  const primarySlot = rule.primary.find((slot) => set[slot] !== undefined);
  if (!primarySlot) throw new Error(`No primary weapon for ${nation}/${role}/${mode}`);
  const primary = set[primarySlot] as string;
  const secondary = rule.secondary ? set[rule.secondary] : undefined;
  return { primary, secondary, pistol: set.pistol };
}

/**
 * Fire modes for a batch of AI soldiers, so each role mostly carries its signature weapon: machine
 * gunners the LMG (every third one the semi-auto rifle and anti-tank launcher instead, so the AI
 * can still fight tanks), light troops the SMG, recon and snipers the scoped rifle, regulars a
 * mix of rifle and assault rifle/SMG. Before this, the mode simply alternated man by man, so half
 * of every role had the plain semi-auto rifle and looked and fought like a regular (user report:
 * "german soldiers all deploy as regulars").
 * Call the returned function once per soldier, in order.
 */
export function aiFireModes(): (role: RoleId) => FireMode {
  const seen: Partial<Record<RoleId, number>> = {};
  return (role) => {
    const n = (seen[role] = (seen[role] ?? -1) + 1);
    switch (role) {
      case "heavy":
        return n % 3 === 2 ? "semi" : "auto";
      case "light":
      case "spotter":
        return "auto";
      case "regular":
        return n % 2 === 1 ? "semi" : "auto";
      default:
        return "semi";
    }
  };
}
