import { BALANCE } from "../config/balance";

export type HitZone = "head" | "torso" | "arm" | "leg";

export interface InfantryHealth {
  health: number;
  maxHealth: number;
  alive: boolean;
  /** Seconds remaining of leg-hit slowdown. */
  legSlowSec: number;
  /** Seconds remaining of arm-hit sway. */
  armSwaySec: number;
}

export function createHealth(maxHealth: number): InfantryHealth {
  return { health: maxHealth, maxHealth, alive: true, legSlowSec: 0, armSwaySec: 0 };
}

export interface HitResult {
  zone: HitZone;
  damage: number;
  killed: boolean;
  headshot: boolean;
}

/** Apply a hit to an infantry target. Head hits are an instant kill (README §3.6). */
export function applyInfantryHit(state: InfantryHealth, zone: HitZone, baseDamage: number): HitResult {
  if (!state.alive) return { zone, damage: 0, killed: false, headshot: false };
  const headshot = zone === "head";
  const dmg = headshot ? state.health : baseDamage * BALANCE.damage.zoneMultiplier[zone];
  state.health = Math.max(0, state.health - dmg);
  if (zone === "leg") state.legSlowSec = BALANCE.infantry.legHitSlowSec;
  if (zone === "arm") state.armSwaySec = BALANCE.infantry.armHitSwaySec;
  const killed = state.health <= 0;
  if (killed) state.alive = false;
  return { zone, damage: dmg, killed, headshot };
}

/** Non-zonal damage (explosions). */
export function applyRawDamage(state: InfantryHealth, damage: number): boolean {
  if (!state.alive) return false;
  state.health = Math.max(0, state.health - damage);
  if (state.health <= 0) {
    state.alive = false;
    return true;
  }
  return false;
}

export function tickHealthEffects(state: InfantryHealth, dt: number): void {
  state.legSlowSec = Math.max(0, state.legSlowSec - dt);
  state.armSwaySec = Math.max(0, state.armSwaySec - dt);
}

/** Medkit: heals a fraction of max health. No regeneration otherwise. */
export function healFraction(state: InfantryHealth, fraction: number): number {
  if (!state.alive) return 0;
  const before = state.health;
  state.health = Math.min(state.maxHealth, state.health + state.maxHealth * fraction);
  return state.health - before;
}

export function speedMultiplierFromWounds(state: InfantryHealth): number {
  return state.legSlowSec > 0 ? BALANCE.infantry.legHitSpeedMult : 1;
}

export function extraSpreadFromWounds(state: InfantryHealth): number {
  return state.armSwaySec > 0 ? BALANCE.infantry.armHitExtraSpreadDeg : 0;
}
