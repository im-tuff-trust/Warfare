import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";

export interface Spotter {
  eye: THREE.Vector3;
  /** Multiplier on the base spotting range (role, buttoned-up tank…). */
  rangeMult: number;
}

/**
 * Team spotting for the minimap (README §10): any friendly with line of sight to an enemy inside
 * their spotting range marks it for everyone. Marks fade after `memorySec`.
 */
export class Spotting {
  private lastSeen = new Map<Damageable, number>();
  private timer = 0;
  private tmp = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(
    private world: World,
    private team: number,
  ) {}

  update(dt: number, spotters: readonly Spotter[]) {
    this.timer -= dt;
    if (this.timer > 0) return;
    const S = BALANCE.spotting;
    this.timer = S.intervalSec;
    const now = this.world.time;
    for (const d of this.world.allDamageables()) {
      if (d.team === this.team || !d.isAlive()) continue;
      const target = d.centre(this.tmp);
      // Vehicles are big and loud: seen from further away.
      const sizeMult = d.isVehicle ? S.vehicleRangeMult : 1;
      for (const s of spotters) {
        const range = S.rangeM * s.rangeMult * sizeMult;
        const dist = s.eye.distanceTo(target);
        if (dist > range) continue;
        if (this.world.smokeBlocks(s.eye, target)) continue;
        this.dir.copy(target).sub(s.eye).normalize();
        const block = this.world.raycast(s.eye, this.dir, dist - 0.5, GROUPS.cameraQuery);
        if (block) continue;
        this.lastSeen.set(d, now);
        break;
      }
    }
    for (const [d, t] of this.lastSeen) if (!d.isAlive() || now - t > S.memorySec) this.lastSeen.delete(d);
  }

  /** Enemies currently marked. */
  spotted(): Damageable[] {
    return [...this.lastSeen.keys()];
  }

  clear() {
    this.lastSeen.clear();
  }
}
