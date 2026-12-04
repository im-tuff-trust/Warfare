import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { NationId } from "../data/nations";
import type { RoleId } from "../data/roles";
import type { FireMode } from "../data/weapons";
import { SoldierBrain, type Order, type SquadContext } from "../ai/squadAI";
import { wedgeSlotPosition, type CoverBox, type CoverSpot, type OrderType } from "../ai/tactics";
import type { Damageable, World } from "../core/World";
import type { Combat } from "./combat";
import { Soldier } from "./infantry";

export interface SquadMemberLoadout {
  role: RoleId;
  fireMode: FireMode;
}

export interface OrderFeedback {
  type: OrderType;
  members: Soldier[];
  point?: THREE.Vector3;
  target?: Damageable;
}

/**
 * The player's squad: commander + up to SQUAD_MAX_MEMBERS soldiers (README §3.1).
 * The player controls exactly one living member; every other member is driven by a SoldierBrain.
 */
export class Squad {
  readonly members: Soldier[] = [];
  readonly brains: SoldierBrain[] = [];
  /** Index of the soldier the player controls. */
  controlled = 0;
  /** Index of the commander, or -1 when the commander is dead and nobody has been picked yet. */
  commander = 0;
  private claimedCover = new Map<Soldier, CoverSpot>();
  /** Last order given to the whole squad (new AI members inherit it). */
  private squadOrder: Order = { type: "follow", issuedAt: 0 };
  onCallout?: (s: Soldier, text: string) => void;

  constructor(
    private world: World,
    combat: Combat,
    nation: NationId,
    loadouts: SquadMemberLoadout[],
    spawn: { pos: THREE.Vector3; yaw: number },
    private cover: readonly CoverBox[],
  ) {
    const count = Math.min(loadouts.length, BALANCE.squad.SQUAD_MAX_MEMBERS + 1);
    for (let i = 0; i < count; i++) {
      const pos = this.spawnPosition(spawn, i);
      const s = new Soldier(world, combat, {
        nation,
        role: loadouts[i].role,
        fireMode: loadouts[i].fireMode,
        team: 0,
        position: pos,
        yaw: spawn.yaw,
        label: i === 0 ? "Commander" : `Soldier ${i + 1}`,
      });
      s.slot = i + 1;
      this.members.push(s);
      const brain = new SoldierBrain(s);
      brain.slot = Math.max(0, i - 1);
      this.brains.push(brain);
    }
    this.base = this.members.length;
  }

  /** Members the squad started with; crew who join later sit after them. */
  get baseSize(): number {
    return this.base;
  }
  private base = 0;

  /**
   * Add a soldier (bailed-out tank crew, README §4.5). They follow the last squad order.
   * DESIGN-NOTE: crew join the player's existing squad rather than forming a separate one, and
   * may take it past SQUAD_MAX_MEMBERS; keys 1–6 reach the first six, Tab reaches everyone.
   */
  addMember(s: Soldier): number {
    s.slot = this.members.length + 1;
    this.members.push(s);
    const brain = new SoldierBrain(s);
    this.brains.push(brain);
    brain.resumeFrom(s.yaw, 0);
    brain.setOrder({ ...this.squadOrder, issuedAt: this.world.time, point: this.squadOrder.point?.clone() }, this.context());
    this.reslot();
    return this.members.length - 1;
  }

  /** Take a living member out of the squad (a crewman climbing back into a tank). Returns false for the controlled soldier. */
  removeMember(s: Soldier): boolean {
    const i = this.members.indexOf(s);
    if (i < 0 || i === this.controlled) return false;
    this.members.splice(i, 1);
    this.brains.splice(i, 1);
    this.claimedCover.delete(s);
    this.deadSeen.delete(s);
    if (this.controlled > i) this.controlled--;
    if (this.commander > i) this.commander--;
    else if (this.commander === i) this.commander = -1;
    if (i < this.base) this.base--;
    this.members.forEach((m, j) => (m.slot = j + 1));
    this.reslot();
    return true;
  }

  /** Drop everyone who joined after the start (redeploy). Returns them for disposal. */
  trimToBase(): Soldier[] {
    const extra = this.members.splice(this.base);
    this.brains.splice(this.base);
    for (const s of extra) {
      this.claimedCover.delete(s);
      this.deadSeen.delete(s);
    }
    return extra;
  }

  private spawnPosition(spawn: { pos: THREE.Vector3; yaw: number }, i: number): THREE.Vector3 {
    if (i === 0) return spawn.pos.clone();
    const p = wedgeSlotPosition({ x: spawn.pos.x, z: spawn.pos.z }, spawn.yaw, i - 1);
    return new THREE.Vector3(p.x, spawn.pos.y, p.z);
  }

  get player(): Soldier {
    return this.members[this.controlled];
  }

  aliveCount(): number {
    return this.members.filter((m) => m.isAlive()).length;
  }

  isMember(d: Damageable | undefined): d is Soldier {
    return !!d && this.members.includes(d as Soldier);
  }

  /** Re-assign wedge slots so the formation stays compact around whoever is leading. */
  private reslot() {
    let slot = 0;
    this.members.forEach((_m, i) => {
      if (i === this.controlled) return;
      this.brains[i].slot = slot++;
    });
  }

  /**
   * Take control of another member. Returns false if that member is dead or already controlled.
   * DESIGN-NOTE: README says "the next soldier the player picks becomes the new commander"; an
   * automatic hand-over after death counts as a pick, so the squad always has a commander.
   */
  switchTo(index: number): boolean {
    const target = this.members[index];
    if (!target || !target.isAlive() || index === this.controlled) return false;
    const prev = this.members[this.controlled];
    const prevBrain = this.brains[this.controlled];
    this.controlled = index;
    if (this.commander < 0 || !this.members[this.commander]?.isAlive()) this.commander = index;
    // The soldier we left returns to AI with the last squad order (README §3.1).
    if (prev.isAlive()) prevBrain.resumeFrom(prev.yaw, prev.pitch);
    this.reslot();
    return true;
  }

  /** Called every tick: if the controlled soldier died, hand control to the nearest living member. */
  handleDeaths(): { switched: boolean; wiped: boolean; died: Soldier[] } {
    const died: Soldier[] = [];
    for (const m of this.members) {
      if (!m.isAlive() && !this.deadSeen.has(m)) {
        this.deadSeen.add(m);
        died.push(m);
        this.claimedCover.delete(m);
      }
    }
    if (died.length > 0) {
      const witness = this.members.find((m) => m.isAlive() && m !== this.player);
      if (witness) this.onCallout?.(witness, witness.nation.callouts.manDown);
    }
    if (this.commander >= 0 && !this.members[this.commander].isAlive()) this.commander = -1;

    if (this.player.isAlive()) return { switched: false, wiped: false, died };
    const from = this.player.position;
    let best = -1;
    let bestD = Infinity;
    this.members.forEach((m, i) => {
      if (!m.isAlive()) return;
      const d = m.position.distanceTo(from);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) return { switched: false, wiped: true, died };
    this.switchTo(best);
    return { switched: true, wiped: false, died };
  }

  private deadSeen = new Set<Soldier>();

  /**
   * Issue an order. With `only` set, it applies to that member alone (aim at a soldier + Q);
   * otherwise to every AI-controlled member.
   */
  issue(type: OrderType, point: THREE.Vector3 | undefined, target: Damageable | undefined, only?: Soldier): OrderFeedback {
    const ctx = this.context();
    const order: Order = { type, point: point?.clone(), target, issuedAt: this.world.time };
    if (!only) this.squadOrder = order;
    const members: Soldier[] = [];
    this.members.forEach((m, i) => {
      if (i === this.controlled || !m.isAlive()) return;
      if (only && m !== only) return;
      this.brains[i].setOrder({ ...order, point: order.point?.clone() }, ctx);
      members.push(m);
    });
    // One soldier answers with their nation's callout.
    const speaker = members[0];
    if (speaker) {
      const c = speaker.nation.callouts;
      const text = { takeCover: c.takeCover, hold: c.hold, fire: c.fire, follow: c.follow, rush: c.rush }[type];
      this.onCallout?.(speaker, text);
    }
    return { type, members, point, target };
  }

  orderOf(index: number): OrderType | null {
    if (index === this.controlled) return null;
    return this.brains[index].order.type;
  }

  private context(): SquadContext {
    return {
      world: this.world,
      leader: this.player,
      cover: this.cover,
      claimedCover: this.claimedCover,
      callout: (s, t) => this.onCallout?.(s, t),
    };
  }

  /** Update every AI-controlled member. The controlled one is updated by the Game with player input. */
  updateAI(dt: number) {
    const ctx = this.context();
    this.members.forEach((m, i) => {
      if (i === this.controlled || !m.isAlive() || m.vehicle) return;
      m.update(dt, this.brains[i].update(dt, ctx));
    });
  }

  private deadFor = new Map<Soldier, number>();

  /**
   * AI members killed while the squad fights on come back at the camp after `delaySec` and rejoin
   * under the last squad order (README §10). Returns the soldiers who came back.
   * DESIGN-NOTE: only the squad as it was picked reinforces; tank crew who joined don't.
   */
  reinforce(dt: number, at: (i: number) => THREE.Vector3, yaw: number, delaySec: number): Soldier[] {
    const back: Soldier[] = [];
    this.members.forEach((m, i) => {
      if (m.isAlive() || i === this.controlled || i >= this.base) return;
      const t = (this.deadFor.get(m) ?? 0) + dt;
      if (t < delaySec) {
        this.deadFor.set(m, t);
        return;
      }
      this.deadFor.delete(m);
      this.deadSeen.delete(m);
      this.claimedCover.delete(m);
      m.respawn(at(i), yaw);
      this.brains[i].resumeFrom(yaw, 0);
      this.brains[i].setOrder({ ...this.squadOrder, issuedAt: this.world.time, point: this.squadOrder.point?.clone() }, this.context());
      back.push(m);
    });
    return back;
  }

  /** Bring the whole squad back at the spawn (redeploy after a wipe). */
  respawn(spawn: { pos: THREE.Vector3; yaw: number }) {
    this.deadSeen.clear();
    this.deadFor.clear();
    this.claimedCover.clear();
    this.members.forEach((m, i) => {
      m.respawn(this.spawnPosition(spawn, i), spawn.yaw);
      this.brains[i].resumeFrom(spawn.yaw, 0);
      this.brains[i].setOrder({ type: "follow", issuedAt: this.world.time }, this.context());
    });
    this.controlled = 0;
    this.commander = 0;
    this.squadOrder = { type: "follow", issuedAt: this.world.time };
    this.reslot();
  }

  get lastSquadOrder(): OrderType {
    return this.squadOrder.type;
  }
}
