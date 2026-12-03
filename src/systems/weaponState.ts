import type { WeaponDef } from "../data/weapons";

/** Runtime state for one carried weapon. Pure logic, no rendering. */
export interface WeaponState {
  def: WeaponDef;
  mag: number;
  reserve: number;
  /** Seconds until the next shot is allowed. */
  cooldown: number;
  reloading: boolean;
  reloadLeft: number;
  /** For semi-auto: trigger must be released between shots. */
  triggerWasDown: boolean;
  /** Consecutive shots for spread bloom. */
  bloomDeg: number;
  /** Semi-auto: seconds left on a trigger pull made during cooldown (fires when ready). */
  bufferedPull: number;
}

/** How long an early semi-auto trigger pull is remembered. */
export const SEMI_BUFFER_SEC = 0.2;

export function createWeaponState(def: WeaponDef): WeaponState {
  return {
    def,
    mag: def.magazine,
    reserve: def.magazine * def.reserveMags,
    cooldown: 0,
    reloading: false,
    reloadLeft: 0,
    triggerWasDown: false,
    bloomDeg: 0,
    bufferedPull: 0,
  };
}

export function startReload(s: WeaponState): boolean {
  if (s.reloading || s.mag >= s.def.magazine || s.reserve <= 0) return false;
  s.reloading = true;
  s.reloadLeft = s.def.reloadSec;
  return true;
}

export function cancelReload(s: WeaponState): void {
  s.reloading = false;
  s.reloadLeft = 0;
}

/**
 * Advance timers and decide whether a shot fires this step.
 * Returns the number of shots fired this step (0 or more for very high rpm at low tick rates).
 */
export function updateWeapon(s: WeaponState, dt: number, triggerDown: boolean, reloadMultiplier = 1): number {
  // Cooldown may go negative within this step: that "banked" time lets fast weapons fire several
  // rounds in one long step. It is clamped back to 0 at the end when not firing.
  s.cooldown -= dt;

  if (s.reloading) {
    s.reloadLeft -= dt / reloadMultiplier;
    if (s.reloadLeft <= 0) {
      const need = s.def.magazine - s.mag;
      const take = Math.min(need, s.reserve);
      s.mag += take;
      s.reserve -= take;
      s.reloading = false;
      s.reloadLeft = 0;
    }
    s.triggerWasDown = triggerDown;
    s.cooldown = Math.max(0, s.cooldown);
    return 0;
  }

  const interval = 60 / s.def.rpm;
  let shots = 0;
  const pulled = triggerDown && !s.triggerWasDown;
  if (s.def.fireMode === "semi" && pulled && s.cooldown > 0) s.bufferedPull = SEMI_BUFFER_SEC;
  else s.bufferedPull = Math.max(0, s.bufferedPull - dt);
  const bufferedReady = s.def.fireMode === "semi" && s.bufferedPull > 0 && s.cooldown <= 0;
  const wantsShot = (triggerDown && (s.def.fireMode === "auto" || pulled)) || bufferedReady;
  if (bufferedReady) s.bufferedPull = 0;
  if (wantsShot) {
    if (s.mag <= 0) {
      // Auto-reload on an empty trigger pull.
      startReload(s);
    } else {
      // Allow several shots in one long step for very high cyclic rates (e.g. MG 42 at low fps).
      while (s.cooldown <= 0 && s.mag > 0) {
        s.mag -= 1;
        s.cooldown += interval;
        shots += 1;
        if (s.def.fireMode === "semi") break;
      }
    }
  }
  s.triggerWasDown = triggerDown;
  s.cooldown = Math.max(0, s.cooldown);
  return shots;
}

export function reloadProgress(s: WeaponState): number {
  if (!s.reloading) return 0;
  return 1 - s.reloadLeft / s.def.reloadSec;
}
