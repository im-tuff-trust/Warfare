import { BALANCE } from "../config/balance";
import type { Input } from "./Input";
import type { InfantryCameraRig } from "./Camera";

/**
 * Shift lock for the third-person camera (shared by single-player and multiplayer clients).
 *  - ON: over the shoulder, the soldier faces where you look (strafing).
 *  - OFF: free camera straight behind; the soldier turns to face where he runs, and turns back
 *    to the camera's aim when you aim or shoot.
 * Toggled with its own key (L by default), or by a clean tap of Shift: pressed and released
 * quickly with no movement key held at any moment of the press, so letting go of Shift as you
 * stop sprinting never flips it. The choice is remembered in the settings.
 */
const MOVE = ["moveForward", "moveBack", "moveLeft", "moveRight"] as const;

export class ShiftLock {
  /** The body's facing this tick (starts from where the soldier actually faces). */
  private yaw = 0;
  /** Turning back to the aim after the free camera (shift lock just switched back on). */
  private swinging = false;
  /** A movement key was held at some point during the current Shift press. */
  private dirtyTap = false;

  /** Call once per rendered frame; returns the new state if it changed. */
  input(inp: Input, rig: InfantryCameraRig, enabled: boolean): boolean | null {
    if (!enabled || !rig.thirdPerson) {
      this.dirtyTap = true;
      return null;
    }
    if (inp.pressedThisFrame("sprint")) this.dirtyTap = false;
    if (MOVE.some((a) => inp.isDown(a))) this.dirtyTap = true;
    let flip = inp.pressedThisFrame("shiftLock");
    if (!flip && inp.tappedThisFrame("sprint", BALANCE.camera.shiftLockTapSec) && !this.dirtyTap) flip = true;
    if (!flip) return null;
    rig.shiftLock = !rig.shiftLock;
    return rig.shiftLock;
  }

  /**
   * Work out the soldier's facing for this tick and rewrite the intent's yaw/pitch/movement
   * when the camera is free. `bodyYaw` is where he faces now.
   */
  apply(i: { yaw: number; pitch: number; moveX: number; moveZ: number; aim: boolean; trigger: boolean; binoculars: boolean }, rig: InfantryCameraRig, bodyYaw: number, canFree: boolean) {
    const C = BALANCE.camera;
    // Always from the body's real facing: no stale angle after a respawn or a soldier switch.
    this.yaw = bodyYaw;
    const step = C.freeTurnRadPerSec / BALANCE.physics.fixedStepHz;
    const turn = (want: number, rate = step) => {
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += Math.max(-rate, Math.min(rate, d));
      return d;
    };
    const free = canFree && rig.thirdPerson && !rig.shiftLock && !i.aim && !i.trigger && !i.binoculars;
    if (free) {
      if (i.moveX !== 0 || i.moveZ !== 0) {
        const cy = rig.yaw;
        const dx = -Math.sin(cy) * i.moveZ + Math.cos(cy) * i.moveX;
        const dz = -Math.cos(cy) * i.moveZ - Math.sin(cy) * i.moveX;
        const d = turn(Math.atan2(-dx, -dz));
        // Run forward once roughly facing the way; slow while turning hard.
        i.moveZ = Math.abs(d) < 1.2 ? 1 : 0.3;
        i.moveX = 0;
      }
      i.yaw = this.yaw;
      i.pitch = 0;
      this.swinging = true;
      return;
    }
    // Locked (or aiming): face the camera's aim. Coming out of the free camera he swings round
    // quickly rather than snapping; aiming or shooting snaps at once so the shot goes true.
    if (!this.swinging || i.aim || i.trigger || i.binoculars) {
      this.swinging = false;
      return;
    }
    const left = turn(i.yaw, step * C.lockSwingMult);
    if (Math.abs(left) < step * C.lockSwingMult) this.swinging = false;
    i.yaw = this.yaw;
  }
}
