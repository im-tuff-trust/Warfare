import * as THREE from "three";
import { SoldierBrain, type SquadContext } from "../ai/squadAI";
import type { CoverBox, CoverSpot } from "../ai/tactics";
import type { World } from "../core/World";
import type { Soldier } from "./infantry";
import { BALANCE } from "../config/balance";

interface Hostile {
  soldier: Soldier;
  brain: SoldierBrain;
  /** What they came from (a tank whose hatch was forced), so a respawn can clear them. */
  origin: object | null;
  deadFor: number;
  /** Time not yet simulated (far soldiers update every few ticks). */
  pending: number;
  /** Garrison soldiers come back from their camp and return to their post. */
  respawn?: HostileRespawn;
}

export interface HostileRespawn {
  /** Builds the replacement soldier at the camp. */
  make: () => Soldier;
  /** Where they go back to and hold. */
  post: THREE.Vector3;
  delaySec: number;
  /** The post the map gave them (they may be sent to capture points and back). */
  home?: THREE.Vector3;
}

/**
 * Enemy infantry driven by the same soldier brain as the player's squad (README §9), used for
 * tank crews forced out of their tank and, later, AI paratroopers. They hold where they landed,
 * take cover when suppressed and shoot at whatever enemy they can see.
 */
export class Hostiles {
  private list: Hostile[] = [];
  /** A garrison soldier came back at the camp. */
  onRespawn?: (s: Soldier) => void;
  /** Reinforcements still coming (the chain of command decides). */
  canRespawn: (team: number) => boolean = () => true;
  /** Difficulty: scales the respawn delays. */
  respawnMult = 1;
  private claimedCover = new Map<Soldier, CoverSpot>();
  /** Where the player is: soldiers far from it think and move at a lower rate (README §12.5). */
  focus: THREE.Vector3 | null = null;
  private tickNo = 0;

  constructor(
    private world: World,
    private cover: readonly CoverBox[],
  ) {}

  /** Add a soldier holding a point (default: where they stand) or rushing to it. */
  add(s: Soldier, origin: object | null = null, point?: THREE.Vector3, type: "hold" | "rush" = "hold", respawn?: HostileRespawn) {
    const brain = new SoldierBrain(s);
    this.list.push({ soldier: s, brain, origin, deadFor: 0, pending: 0, respawn });
    brain.setOrder({ type, point: (point ?? s.position).clone(), issuedAt: this.world.time }, this.context(s));
  }

  /** Soldiers still alive from this origin. */
  aliveFrom(origin: object): number {
    return this.list.filter((h) => h.origin === origin && h.soldier.isAlive()).length;
  }

  all(): Soldier[] {
    return this.list.map((h) => h.soldier);
  }

  private context(leader: Soldier): SquadContext {
    return { world: this.world, leader, cover: this.cover, claimedCover: this.claimedCover, callout: () => {} };
  }

  update(dt: number, bodyLifeSec = 30) {
    const L = BALANCE.aiLod;
    this.tickNo++;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const h = this.list[i];
      const s = h.soldier;
      if (!s.isAlive()) {
        h.deadFor += dt;
        // Garrison: a replacement comes up from the camp.
        if (h.respawn && h.deadFor > h.respawn.delaySec * this.respawnMult && this.canRespawn(s.team)) {
          this.claimedCover.delete(s);
          s.dispose();
          this.list.splice(i, 1);
          const r = h.respawn;
          this.add(r.make(), h.origin, r.post, "rush", r);
          this.onRespawn?.(this.list[this.list.length - 1].soldier);
          continue;
        }
        // Bodies stay for a while (their weapons can be picked up), then go.
        if (h.deadFor > bodyLifeSec) {
          this.claimedCover.delete(s);
          s.dispose();
          this.list.splice(i, 1);
        }
        continue;
      }
      // Riding in a vehicle (a helicopter): the vehicle carries them.
      if (s.vehicle) continue;
      // Far from the player: every 2nd or 3rd tick with the time saved up (staggered so the
      // work spreads evenly). Under fire they run every tick again.
      h.pending += dt;
      if (this.focus && s.suppression < 0.05) {
        const d2 = s.position.distanceToSquared(this.focus);
        const every = d2 > L.farM * L.farM ? 3 : d2 > L.midM * L.midM ? 2 : 1;
        if ((this.tickNo + i) % every !== 0) continue;
      }
      const step = Math.min(h.pending, L.maxStepSec);
      h.pending = 0;
      s.update(step, h.brain.update(step, this.context(s)));
    }
  }

  /** Give a soldier a new point to hold or rush (e.g. where the helicopter set them down). */
  repost(s: Soldier, point: THREE.Vector3, type: "hold" | "rush" = "hold") {
    const h = this.list.find((x) => x.soldier === s);
    if (!h) return false;
    h.brain.setOrder({ type, point: point.clone(), issuedAt: this.world.time }, this.context(s));
    return true;
  }

  /** Garrison soldiers (those who come back at their camp), alive or waiting to respawn. */
  garrison(): { soldier: Soldier; post: THREE.Vector3; home: THREE.Vector3 }[] {
    return this.list.filter((h) => h.respawn).map((h) => ({ soldier: h.soldier, post: h.respawn!.post, home: h.respawn!.home ?? h.respawn!.post }));
  }

  /**
   * Give a garrison soldier a new post (a capture point): they rush there now if alive, and their
   * replacement goes there too.
   */
  assign(s: Soldier, point: THREE.Vector3) {
    const h = this.list.find((x) => x.soldier === s);
    if (!h?.respawn) return false;
    h.respawn.home ??= h.respawn.post;
    h.respawn.post = point.clone();
    if (s.isAlive() && !s.vehicle) this.repost(s, point, "rush");
    return true;
  }

  /** Send a soldier back up to the post they came from (after a medevac). */
  sendBack(s: Soldier) {
    const h = this.list.find((x) => x.soldier === s);
    if (h?.respawn) this.repost(s, h.respawn.post, "rush");
  }

  /** Is this soldier one of ours (an AI ally / garrison member)? */
  has(s: Soldier) {
    return this.list.some((x) => x.soldier === s);
  }

  /** Remove everyone from an origin (its tank respawned). */
  clear(origin: object | null = null) {
    this.list = this.list.filter((h) => {
      if (origin !== null && h.origin !== origin) return true;
      this.claimedCover.delete(h.soldier);
      h.soldier.dispose();
      return false;
    });
  }
}
