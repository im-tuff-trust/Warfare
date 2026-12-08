import { BALANCE } from "../config/balance";
import { GENERALS, ORDER_LINES, type OrderSituation } from "../data/generals";
import type { NationId } from "../data/nations";

/** What the general sees of the battle, about once a second. */
export interface BattleSnapshot {
  points: { name: string; owner: number; contested: boolean }[];
  /** Tickets: ours, theirs (fraction of the start). */
  tickets: [number, number];
  enemyArmour: number;
  enemyAir: number;
  /** Our general still alive? (dead generals don't shout) / theirs just died. */
  ourGeneralAlive: boolean;
  enemyGeneralAlive: boolean;
}

export interface ShoutedOrder {
  id: number;
  rank: string;
  name: string;
  text: string;
}

/**
 * The friendly general's radio (user request: generals yelling orders at the top of the screen).
 * Watches the battle and shouts when something changes (an objective taken or lost, armour or
 * aircraft turning up, the enemy general falling, the tickets swinging), and otherwise a standing
 * order every so often. Each kind of shout has its own cool-down so he doesn't nag.
 */
export class GeneralOrders {
  private prev: BattleSnapshot | null = null;
  private quiet = 0;
  private cool = new Map<OrderSituation, number>();
  private next = 1;
  private n = 0;

  constructor(private nation: NationId) {}

  update(dt: number, s: BattleSnapshot): ShoutedOrder | null {
    const G = BALANCE.generals;
    this.quiet += dt;
    for (const [k, v] of this.cool) this.cool.set(k, v - dt);
    const p = this.prev;
    this.prev = { ...s, points: s.points.map((x) => ({ ...x })) };
    if (!s.ourGeneralAlive) return null;

    const target = s.points.find((x) => x.owner !== 0) ?? s.points[0];
    let pick: { k: OrderSituation; obj?: string } | null = null;
    if (!p) pick = { k: "start", obj: target?.name };
    else {
      const lost = s.points.find((x, i) => p.points[i] && p.points[i].owner === 0 && x.owner !== 0);
      const taken = s.points.find((x, i) => p.points[i] && p.points[i].owner !== 0 && x.owner === 0);
      const hit = s.points.find((x, i) => x.owner === 0 && x.contested && !p.points[i]?.contested);
      if (p.enemyGeneralAlive && !s.enemyGeneralAlive) pick = { k: "generalDown" };
      else if (lost) pick = { k: "lost", obj: lost.name };
      else if (taken) pick = { k: "taken", obj: taken.name };
      else if (hit) pick = { k: "contested", obj: hit.name };
      else if (s.enemyArmour > p.enemyArmour && s.enemyArmour > 0) pick = { k: "armour" };
      else if (s.enemyAir > p.enemyAir && s.enemyAir > 0) pick = { k: "air" };
      else if (this.quiet > G.standingOrderSec) {
        const lead = s.tickets[0] - s.tickets[1];
        pick = lead > G.swing ? { k: "winning" } : lead < -G.swing ? { k: "losing" } : target ? { k: "attack", obj: target.name } : { k: "idle" };
      }
    }
    if (!pick || (this.cool.get(pick.k) ?? 0) > 0 || (this.quiet < G.minGapSec && pick.k !== "start")) return null;
    this.cool.set(pick.k, G.repeatSec);
    this.quiet = 0;
    const lines = ORDER_LINES[pick.k];
    const text = lines[this.n++ % lines.length].replace(/\{obj\}/g, pick.obj ?? "the objective");
    const g = GENERALS[this.nation];
    return { id: this.next++, rank: g.rank, name: g.name, text };
  }

  /** Something said straight away (answering a radio call), outside the usual cool-downs. */
  say(text: string): ShoutedOrder {
    this.quiet = 0;
    const g = GENERALS[this.nation];
    return { id: this.next++, rank: g.rank, name: g.name, text };
  }
}
