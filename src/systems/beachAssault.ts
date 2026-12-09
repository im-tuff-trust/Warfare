import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { AssaultData } from "../maps/loader";
import type { Boat } from "./boat";
import type { Soldier } from "./infantry";
import type { Navy } from "./navy";
import type { Tank } from "./tank";
import { boatsOf } from "../data/boats";
import type { NationId } from "../data/nations";

/**
 * Beach assault (user request: in Normandy everyone on the attacking side starts in a landing
 * craft, and Germany defends the coast with bunkers). Attacking soldiers — at the start and
 * every reinforcement after — are put into landing craft forming up offshore on the lanes; a
 * craft sails when it's full or has waited long enough, beaches, drops its ramp and backs off.
 */
export class BeachAssault {
  /** The craft forming up on each lane. */
  private forming: { boat: Boat; wait: number }[] = [];
  private nextLane = 0;
  private perLane: number[];
  /** Craft carrying a tank, waiting to sail. */
  private tankCraft: { boat: Boat; wait: number }[] = [];
  private tanksSent = 0;

  constructor(
    private navy: Navy,
    readonly data: AssaultData,
    readonly attacker: 0 | 1,
  ) {
    this.perLane = data.lanes.map(() => 0);
  }

  get defender(): 0 | 1 {
    return this.attacker === 0 ? 1 : 0;
  }

  /** Where a new craft on lane k forms up (spaced out so they don't sit on each other). */
  private startOf(k: number): THREE.Vector3 {
    const l = this.data.lanes[k];
    const n = this.perLane[k]++ % 4;
    const S = BALANCE.beachAssault.spacingM;
    return new THREE.Vector3(l.start[0] - (n % 2) * S, 0, l.start[1] + (n < 2 ? -1 : 1) * S * 0.6);
  }

  private newCraft(): { boat: Boat; wait: number } {
    const k = this.nextLane++ % this.data.lanes.length;
    const l = this.data.lanes[k];
    const boat = this.navy.spawnLandingRun(this.attacker, this.startOf(k), new THREE.Vector3(l.beach[0], 0, l.beach[1]));
    const f = { boat, wait: BALANCE.beachAssault.formSec };
    this.forming.push(f);
    return f;
  }

  /** One soldier into whichever craft is forming up (a new one if none has room). */
  embark(s: Soldier) {
    let f: { boat: Boat; wait: number } | undefined;
    for (const x of this.forming) if (x.boat.alive && x.boat.room > 0) f = x;
    f ??= this.newCraft();
    f.boat.board(s, false);
    if (f.boat.room <= 0) this.sail(f.boat);
  }

  /** A whole squad into a craft of its own that sails at once (the player's). */
  embarkGroup(group: readonly Soldier[]): Boat {
    const f = this.newCraft();
    for (const s of group) if (s.isAlive()) f.boat.board(s, false);
    f.wait = 2;
    return f.boat;
  }

  /**
   * A tank into a landing craft of its own (the nation's biggest), which sails after `wait`
   * seconds, beaches on a lane and lets it drive off the ramp (user request: in Normandy the
   * attackers' infantry and tanks come from the sea).
   */
  embarkTank(t: Tank, nation: NationId, wait: number = BALANCE.beachAssault.formSec): Boat {
    const k = this.tanksSent++;
    const lane = k % this.data.lanes.length;
    const l = this.data.lanes[lane];
    const across = ((Math.floor(k / this.data.lanes.length) % 3) - 1) * 16;
    const craft = boatsOf(nation, "landing").reduce<{ id: string; lengthM: number } | null>((a, b) => (!a || b.lengthM > a.lengthM ? b : a), null);
    const start = this.startOf(lane);
    const boat = this.navy.spawnLandingRun(this.attacker, start.setZ(start.z + across), new THREE.Vector3(l.beach[0], 0, l.beach[1] + across), craft?.id);
    boat.cargo = t;
    t.carrier = boat;
    t.ride(boat.deckPoint(new THREE.Vector3()), boat.yaw);
    this.tankCraft.push({ boat, wait });
    return boat;
  }

  /** Where attacker k heads once ashore. */
  exit(k: number): THREE.Vector3 {
    const e = this.data.exits[k % this.data.exits.length];
    return new THREE.Vector3(e[0], 0, e[1]);
  }

  private sail(b: Boat) {
    this.navy.launch(b);
    this.forming = this.forming.filter((f) => f.boat !== b);
  }

  tick(dt: number) {
    this.tankCraft = this.tankCraft.filter((f) => {
      f.wait -= dt;
      if (!f.boat.alive) return false;
      if (f.wait > 0) return true;
      this.navy.launch(f.boat);
      return false;
    });
    this.forming = this.forming.filter((f) => f.boat.alive);
    for (const f of [...this.forming]) {
      f.wait -= dt;
      if (f.wait <= 0 && f.boat.passengers.length > 0) this.sail(f.boat);
    }
  }
}
