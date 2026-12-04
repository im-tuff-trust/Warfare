import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";
import type { Soldier } from "./infantry";

/** A target the team has marked: shown on screen and on the minimap until it fades. */
export interface SniperMark {
  target: Damageable;
  until: number;
  by: "spotter" | "you";
}

const DIRS = ["dead ahead", "half right", "right", "far right", "behind", "far left", "left", "half left"];

/**
 * Sniper team (README §10, sniper option): the spotter lies beside the sniper, glassing the
 * ground with binoculars and calling out targets (kind, range, bearing from where you look) which
 * get marked for you; the sniper can mark targets too by holding the binoculars on them.
 */
export class SniperTeam {
  readonly marks: SniperMark[] = [];
  private scanIn = 2;
  private called = new Map<Damageable, number>();
  private glassOn: { d: Damageable; t: number } | null = null;
  onCallout: ((s: Soldier, text: string) => void) | null = null;

  constructor(private world: World) {}

  /** Mark a target (refreshes an existing mark). */
  mark(d: Damageable, by: SniperMark["by"]) {
    const until = this.world.time + BALANCE.sniper.markSec;
    const m = this.marks.find((x) => x.target === d);
    if (m) m.until = Math.max(m.until, until);
    else this.marks.push({ target: d, until, by });
  }

  private visible(eye: THREE.Vector3, d: Damageable): boolean {
    const c = d.centre(new THREE.Vector3());
    const dir = c.clone().sub(eye);
    const dist = dir.length();
    if (this.world.smokeBlocks(eye, c)) return false;
    return !this.world.raycast(eye, dir.divideScalar(dist), dist - 0.5, GROUPS.cameraQuery);
  }

  update(dt: number, sniper: Soldier, spotter: Soldier | null, lookYaw: number) {
    const S = BALANCE.sniper;
    const now = this.world.time;
    for (let i = this.marks.length - 1; i >= 0; i--) if (this.marks[i].until < now || !this.marks[i].target.isAlive()) this.marks.splice(i, 1);

    // The sniper glassing with binoculars (or through the scope): hold on a target to mark it.
    if (sniper.isAlive() && sniper.isScoped()) {
      const eye = sniper.eye(new THREE.Vector3());
      const fwd = new THREE.Vector3(-Math.sin(sniper.yaw) * Math.cos(sniper.pitch), Math.sin(sniper.pitch), -Math.cos(sniper.yaw) * Math.cos(sniper.pitch));
      let best: Damageable | null = null;
      let bestA = (S.glassConeDeg * Math.PI) / 180;
      for (const d of this.world.allDamageables()) {
        if (d.team === sniper.team || !d.isAlive() || d.isAircraft) continue;
        const to = d.centre(new THREE.Vector3()).sub(eye);
        if (to.length() > S.markRangeM) continue;
        const a = fwd.angleTo(to);
        if (a < bestA && this.visible(eye, d)) {
          best = d;
          bestA = a;
        }
      }
      if (best && this.glassOn?.d === best) {
        this.glassOn.t += dt;
        if (this.glassOn.t >= S.glassHoldSec) this.mark(best, "you");
      } else this.glassOn = best ? { d: best, t: 0 } : null;
    } else this.glassOn = null;

    // The spotter: lie down when you do, keep the binoculars up, and call out what he sees.
    if (!spotter || !spotter.isAlive() || spotter.vehicle) return;
    if (sniper.stance === "prone" && spotter.stance !== "prone") spotter.forceStance("prone");
    if (sniper.stance !== "prone" && spotter.stance === "prone" && sniper.stance === "stand") spotter.forceStance("crouch");
    this.scanIn -= dt;
    if (this.scanIn > 0) return;
    this.scanIn = S.scanSec;
    const eye = spotter.eye(new THREE.Vector3());
    let best: Damageable | null = null;
    let bestScore = Infinity;
    for (const d of this.world.allDamageables()) {
      if (d.team === spotter.team || !d.isAlive() || d.isAircraft) continue;
      const dist = d.centre(new THREE.Vector3()).distanceTo(eye);
      if (dist > S.spotterRangeM * (d.isVehicle ? 1.5 : 1)) continue;
      const last = this.called.get(d) ?? -1e9;
      if (now - last < S.recallSec) continue;
      // Nearest threats first; vehicles matter more.
      const score = dist * (d.isVehicle ? 0.6 : 1);
      if (score < bestScore && this.visible(eye, d)) {
        best = d;
        bestScore = score;
      }
    }
    if (!best) return;
    this.called.set(best, now);
    this.mark(best, "spotter");
    const c = best.centre(new THREE.Vector3());
    const dist = Math.round(c.distanceTo(sniper.position) / 25) * 25;
    // Bearing relative to where the sniper is looking.
    const bearing = Math.atan2(-(c.x - sniper.position.x), -(c.z - sniper.position.z));
    let rel = bearing - lookYaw;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const dir = DIRS[(Math.round(-rel / (Math.PI / 4)) + 8) % 8];
    const kind = best.isVehicle ? "Tank" : (best as Damageable & { role?: { name: string } }).role?.name ?? "Enemy";
    this.onCallout?.(spotter, `${kind}, ${dist} metres, ${dir}`);
  }

  clear() {
    this.marks.length = 0;
    this.called.clear();
  }
}
