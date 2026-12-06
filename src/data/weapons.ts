import type { NationId } from "./nations";

export type WeaponClass = "rifle" | "carbine" | "smg" | "assault_rifle" | "lmg" | "anti_tank" | "pistol";
export type FireMode = "semi" | "auto";
export type ProjectileKind = "bullet" | "rocket";

export interface WeaponDef {
  /** Aircraft guns: calibre, for the sound (cannon or machine gun). */
  caliberMm?: number;
  id: string;
  nation: NationId;
  name: string;
  class: WeaponClass;
  fireMode: FireMode;
  projectile: ProjectileKind;
  /** Tracer look: "fire" draws burning incendiary streaks (RAF de Wilde rounds). */
  tracer?: "fire";
  /** Incendiary rounds: hits can set planes, boats, tanks, soldiers and the ground on fire. */
  incendiary?: boolean;
  /** Damage to a torso hit inside effective range. */
  damage: number;
  /** Rounds per minute (for semi: max cyclic rate of trigger pulls). */
  rpm: number;
  magazine: number;
  /** Spare magazines carried at spawn. */
  reserveMags: number;
  reloadSec: number;
  effectiveRangeM: number;
  /** Cone half-angle in degrees. */
  spreadHipDeg: number;
  spreadAimDeg: number;
  /** Camera kick per shot in degrees. */
  recoilDeg: number;
  /** 0..1 suppression applied to targets near the bullet path. */
  suppression: number;
  /** Muzzle velocity in m/s (rockets travel as projectiles; bullets are hitscan). */
  muzzleVelocity: number;
  /** Rockets only: splash radius in metres. */
  splashRadiusM?: number;
  /** Aim-down-sights zoom factor (1 = none). */
  aimZoom: number;
  /** Armour penetration in mm for anti-tank use (used from M4 on). */
  penetrationMm?: number;
  // DESIGN-NOTE: some historical weapons were bolt-action (Lee-Enfield, PTRD); README §3.4 says
  // treat them as "semi" for balance, so they use fireMode "semi" with a slower rpm.
  historicalNote?: string;
}

const w = (d: WeaponDef): WeaponDef => d;

export const WEAPONS: WeaponDef[] = [
  // ── Germany ──────────────────────────────────────────────
  w({ id: "de_g43", nation: "germany", name: "Gewehr 43", class: "rifle", fireMode: "semi", projectile: "bullet", damage: 55, rpm: 300, magazine: 10, reserveMags: 6, reloadSec: 2.6, effectiveRangeM: 400, spreadHipDeg: 2.2, spreadAimDeg: 0.15, recoilDeg: 2.2, suppression: 0.25, muzzleVelocity: 746, aimZoom: 1.6 }),
  w({ id: "de_mp40", nation: "germany", name: "MP 40", class: "smg", fireMode: "auto", projectile: "bullet", damage: 24, rpm: 550, magazine: 32, reserveMags: 6, reloadSec: 2.3, effectiveRangeM: 100, spreadHipDeg: 2.6, spreadAimDeg: 0.9, recoilDeg: 0.7, suppression: 0.12, muzzleVelocity: 400, aimZoom: 1.25 }),
  w({ id: "de_stg44", nation: "germany", name: "StG 44", class: "assault_rifle", fireMode: "auto", projectile: "bullet", damage: 32, rpm: 550, magazine: 30, reserveMags: 5, reloadSec: 2.5, effectiveRangeM: 250, spreadHipDeg: 2.8, spreadAimDeg: 0.5, recoilDeg: 0.95, suppression: 0.18, muzzleVelocity: 685, aimZoom: 1.4 }),
  w({ id: "de_mg42", nation: "germany", name: "MG 42", class: "lmg", fireMode: "auto", projectile: "bullet", damage: 34, rpm: 1200, magazine: 50, reserveMags: 4, reloadSec: 5.0, effectiveRangeM: 600, spreadHipDeg: 4.5, spreadAimDeg: 0.9, recoilDeg: 0.6, suppression: 0.4, muzzleVelocity: 740, aimZoom: 1.3 }),
  w({ id: "de_panzerschreck", nation: "germany", name: "Panzerschreck", class: "anti_tank", fireMode: "semi", projectile: "rocket", damage: 250, rpm: 12, magazine: 1, reserveMags: 4, reloadSec: 4.5, effectiveRangeM: 150, spreadHipDeg: 3.0, spreadAimDeg: 0.6, recoilDeg: 4, suppression: 0.9, muzzleVelocity: 110, splashRadiusM: 4, aimZoom: 1.3, penetrationMm: 200 }),
  w({ id: "de_p38", nation: "germany", name: "Walther P38", class: "pistol", fireMode: "semi", projectile: "bullet", damage: 28, rpm: 400, magazine: 8, reserveMags: 3, reloadSec: 1.6, effectiveRangeM: 40, spreadHipDeg: 2.0, spreadAimDeg: 0.8, recoilDeg: 1.6, suppression: 0.05, muzzleVelocity: 365, aimZoom: 1.15 }),

  // ── USSR ─────────────────────────────────────────────────
  w({ id: "su_svt40", nation: "ussr", name: "SVT-40", class: "rifle", fireMode: "semi", projectile: "bullet", damage: 55, rpm: 300, magazine: 10, reserveMags: 6, reloadSec: 2.7, effectiveRangeM: 400, spreadHipDeg: 2.3, spreadAimDeg: 0.17, recoilDeg: 2.4, suppression: 0.25, muzzleVelocity: 840, aimZoom: 1.6 }),
  w({ id: "su_ppsh41", nation: "ussr", name: "PPSh-41", class: "smg", fireMode: "auto", projectile: "bullet", damage: 22, rpm: 900, magazine: 71, reserveMags: 3, reloadSec: 3.0, effectiveRangeM: 100, spreadHipDeg: 3.0, spreadAimDeg: 1.1, recoilDeg: 0.6, suppression: 0.15, muzzleVelocity: 488, aimZoom: 1.25 }),
  w({ id: "su_dp28", nation: "ussr", name: "DP-28", class: "lmg", fireMode: "auto", projectile: "bullet", damage: 36, rpm: 550, magazine: 47, reserveMags: 4, reloadSec: 4.2, effectiveRangeM: 600, spreadHipDeg: 4.0, spreadAimDeg: 0.8, recoilDeg: 0.8, suppression: 0.35, muzzleVelocity: 840, aimZoom: 1.3 }),
  w({ id: "su_ptrd", nation: "ussr", name: "PTRD-41", class: "anti_tank", fireMode: "semi", projectile: "bullet", damage: 200, rpm: 10, magazine: 1, reserveMags: 15, reloadSec: 3.5, effectiveRangeM: 500, spreadHipDeg: 5.0, spreadAimDeg: 0.2, recoilDeg: 6, suppression: 0.6, muzzleVelocity: 1012, aimZoom: 2.0, penetrationMm: 35, historicalNote: "Single-shot bolt action anti-tank rifle." }),
  w({ id: "su_tt33", nation: "ussr", name: "TT-33", class: "pistol", fireMode: "semi", projectile: "bullet", damage: 28, rpm: 400, magazine: 8, reserveMags: 3, reloadSec: 1.6, effectiveRangeM: 40, spreadHipDeg: 2.0, spreadAimDeg: 0.8, recoilDeg: 1.7, suppression: 0.05, muzzleVelocity: 420, aimZoom: 1.15 }),

  // ── United Kingdom ───────────────────────────────────────
  w({ id: "uk_lee_enfield", nation: "uk", name: "Lee-Enfield No. 4", class: "rifle", fireMode: "semi", projectile: "bullet", damage: 70, rpm: 90, magazine: 10, reserveMags: 6, reloadSec: 3.0, effectiveRangeM: 500, spreadHipDeg: 2.0, spreadAimDeg: 0.1, recoilDeg: 2.8, suppression: 0.28, muzzleVelocity: 744, aimZoom: 1.7, historicalNote: "Bolt action; fast bolt treated as semi for balance." }),
  w({ id: "uk_sten", nation: "uk", name: "Sten Mk II", class: "smg", fireMode: "auto", projectile: "bullet", damage: 23, rpm: 540, magazine: 32, reserveMags: 6, reloadSec: 2.3, effectiveRangeM: 90, spreadHipDeg: 2.8, spreadAimDeg: 1.0, recoilDeg: 0.7, suppression: 0.12, muzzleVelocity: 365, aimZoom: 1.25 }),
  w({ id: "uk_bren", nation: "uk", name: "Bren", class: "lmg", fireMode: "auto", projectile: "bullet", damage: 38, rpm: 520, magazine: 30, reserveMags: 6, reloadSec: 3.2, effectiveRangeM: 600, spreadHipDeg: 3.6, spreadAimDeg: 0.6, recoilDeg: 0.75, suppression: 0.35, muzzleVelocity: 743, aimZoom: 1.35 }),
  w({ id: "uk_piat", nation: "uk", name: "PIAT", class: "anti_tank", fireMode: "semi", projectile: "rocket", damage: 230, rpm: 10, magazine: 1, reserveMags: 4, reloadSec: 5.0, effectiveRangeM: 100, spreadHipDeg: 3.5, spreadAimDeg: 0.8, recoilDeg: 5, suppression: 0.9, muzzleVelocity: 76, splashRadiusM: 3.5, aimZoom: 1.3, penetrationMm: 100 }),
  w({ id: "uk_enfield2", nation: "uk", name: "Enfield No. 2", class: "pistol", fireMode: "semi", projectile: "bullet", damage: 32, rpm: 300, magazine: 6, reserveMags: 4, reloadSec: 2.4, effectiveRangeM: 35, spreadHipDeg: 2.2, spreadAimDeg: 0.9, recoilDeg: 2.0, suppression: 0.05, muzzleVelocity: 190, aimZoom: 1.15 }),

  // ── France ───────────────────────────────────────────────
  w({ id: "fr_rsc1917", nation: "france", name: "RSC Mle 1917", class: "rifle", fireMode: "semi", projectile: "bullet", damage: 60, rpm: 240, magazine: 5, reserveMags: 10, reloadSec: 2.4, effectiveRangeM: 400, spreadHipDeg: 2.4, spreadAimDeg: 0.18, recoilDeg: 2.9, suppression: 0.27, muzzleVelocity: 700, aimZoom: 1.6 }),
  w({ id: "fr_mas38", nation: "france", name: "MAS-38", class: "smg", fireMode: "auto", projectile: "bullet", damage: 21, rpm: 600, magazine: 32, reserveMags: 6, reloadSec: 2.2, effectiveRangeM: 90, spreadHipDeg: 2.4, spreadAimDeg: 0.9, recoilDeg: 0.55, suppression: 0.1, muzzleVelocity: 350, aimZoom: 1.25 }),
  w({ id: "fr_fm2429", nation: "france", name: "FM 24/29", class: "lmg", fireMode: "auto", projectile: "bullet", damage: 36, rpm: 480, magazine: 25, reserveMags: 7, reloadSec: 3.0, effectiveRangeM: 600, spreadHipDeg: 3.6, spreadAimDeg: 0.65, recoilDeg: 0.75, suppression: 0.33, muzzleVelocity: 820, aimZoom: 1.35 }),
  w({ id: "fr_vb", nation: "france", name: "VB rifle grenade", class: "anti_tank", fireMode: "semi", projectile: "rocket", damage: 180, rpm: 15, magazine: 1, reserveMags: 6, reloadSec: 3.5, effectiveRangeM: 120, spreadHipDeg: 3.5, spreadAimDeg: 1.0, recoilDeg: 4, suppression: 0.8, muzzleVelocity: 70, splashRadiusM: 5, aimZoom: 1.3, penetrationMm: 40, historicalNote: "Viven-Bessières rifle grenade; weakest AT option." }),
  w({ id: "fr_mas1935", nation: "france", name: "MAS 1935", class: "pistol", fireMode: "semi", projectile: "bullet", damage: 24, rpm: 400, magazine: 8, reserveMags: 3, reloadSec: 1.6, effectiveRangeM: 35, spreadHipDeg: 2.0, spreadAimDeg: 0.8, recoilDeg: 1.4, suppression: 0.05, muzzleVelocity: 345, aimZoom: 1.15 }),

  // ── USA ──────────────────────────────────────────────────
  w({ id: "us_m1_garand", nation: "usa", name: "M1 Garand", class: "rifle", fireMode: "semi", projectile: "bullet", damage: 58, rpm: 300, magazine: 8, reserveMags: 8, reloadSec: 2.1, effectiveRangeM: 450, spreadHipDeg: 2.1, spreadAimDeg: 0.14, recoilDeg: 2.3, suppression: 0.26, muzzleVelocity: 853, aimZoom: 1.6 }),
  w({ id: "us_m1_carbine", nation: "usa", name: "M1 Carbine", class: "carbine", fireMode: "semi", projectile: "bullet", damage: 38, rpm: 400, magazine: 15, reserveMags: 6, reloadSec: 1.9, effectiveRangeM: 250, spreadHipDeg: 1.8, spreadAimDeg: 0.3, recoilDeg: 1.2, suppression: 0.15, muzzleVelocity: 607, aimZoom: 1.4 }),
  w({ id: "us_thompson", nation: "usa", name: "M1 Thompson", class: "smg", fireMode: "auto", projectile: "bullet", damage: 27, rpm: 700, magazine: 30, reserveMags: 6, reloadSec: 2.6, effectiveRangeM: 100, spreadHipDeg: 2.7, spreadAimDeg: 0.95, recoilDeg: 0.85, suppression: 0.14, muzzleVelocity: 285, aimZoom: 1.25 }),
  w({ id: "us_bar", nation: "usa", name: "BAR M1918", class: "lmg", fireMode: "auto", projectile: "bullet", damage: 45, rpm: 500, magazine: 20, reserveMags: 8, reloadSec: 2.8, effectiveRangeM: 550, spreadHipDeg: 3.4, spreadAimDeg: 0.6, recoilDeg: 1.0, suppression: 0.32, muzzleVelocity: 860, aimZoom: 1.35 }),
  w({ id: "us_bazooka", nation: "usa", name: "M1 Bazooka", class: "anti_tank", fireMode: "semi", projectile: "rocket", damage: 230, rpm: 12, magazine: 1, reserveMags: 5, reloadSec: 4.0, effectiveRangeM: 140, spreadHipDeg: 3.0, spreadAimDeg: 0.6, recoilDeg: 3.5, suppression: 0.9, muzzleVelocity: 83, splashRadiusM: 4, aimZoom: 1.3, penetrationMm: 100 }),
  w({ id: "us_m1911", nation: "usa", name: "M1911", class: "pistol", fireMode: "semi", projectile: "bullet", damage: 34, rpm: 380, magazine: 7, reserveMags: 3, reloadSec: 1.7, effectiveRangeM: 40, spreadHipDeg: 2.1, spreadAimDeg: 0.85, recoilDeg: 2.0, suppression: 0.06, muzzleVelocity: 253, aimZoom: 1.15 }),
];

const BY_ID = new Map(WEAPONS.map((x) => [x.id, x]));

export function getWeapon(id: string): WeaponDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Unknown weapon id: ${id}`);
  return def;
}

export function hasWeapon(id: string): boolean {
  return BY_ID.has(id);
}
