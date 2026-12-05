import { BALANCE } from "../config/balance";

/** A capture point as the map defines it. */
export interface ObjectiveDef {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Capture radius (m). */
  r: number;
  /** Who holds it at the start (-1 neutral). */
  owner?: -1 | 0 | 1;
}

export interface ObjectiveState extends ObjectiveDef {
  owner: -1 | 0 | 1;
  /**
   * Control, -1..1: team 0 pushes it toward +1, team 1 toward -1. A point is taken at ±1 and
   * goes neutral when control crosses back through 0 from its owner's side.
   */
  control: number;
  /** Men of each side inside the radius at the last update. */
  present: [number, number];
}

export type BattleEvent =
  | { kind: "captured"; team: 0 | 1; point: ObjectiveState }
  | { kind: "neutralised"; team: 0 | 1; point: ObjectiveState; from: 0 | 1 }
  | { kind: "tickets-low"; team: 0 | 1 }
  | { kind: "end"; winner: 0 | 1; reason: string };

/**
 * Skirmish rules (README §2): each side starts with tickets; deaths and vehicle losses cost
 * tickets; holding more capture points than the enemy bleeds theirs. A side at zero tickets
 * loses, and when the clock runs out the side holding more points wins (tickets break a tie).
 */
export class Battle {
  readonly points: ObjectiveState[];
  readonly tickets: [number, number];
  timeLeft: number;
  result: { winner: 0 | 1; reason: string } | null = null;
  onEvent?: (e: BattleEvent) => void;
  private lowWarned: [boolean, boolean] = [false, false];

  constructor(defs: readonly ObjectiveDef[], tickets: number = BALANCE.battle.startingTickets, timeLimitSec: number = BALANCE.objectives.timeLimitSec) {
    this.points = defs.map((d) => {
      const owner = d.owner ?? -1;
      return { ...d, owner, control: owner === 0 ? 1 : owner === 1 ? -1 : 0, present: [0, 0] };
    });
    this.tickets = [tickets, tickets];
    this.timeLeft = timeLimitSec;
  }

  /** Points each side holds. */
  held(team: 0 | 1): number {
    return this.points.filter((p) => p.owner === team).length;
  }

  /** Lose tickets (a death, a tank or a plane lost). */
  spend(team: 0 | 1, n: number) {
    if (this.result || n <= 0) return;
    this.tickets[team] = Math.max(0, this.tickets[team] - n);
    if (!this.lowWarned[team] && this.tickets[team] <= BALANCE.battle.startingTickets * 0.2) {
      this.lowWarned[team] = true;
      this.onEvent?.({ kind: "tickets-low", team });
    }
    if (this.tickets[team] <= 0) this.finish((1 - team) as 0 | 1, `${team === 0 ? "Our" : "The enemy's"} reinforcements are exhausted`);
  }

  /**
   * Advance the clock. `strength(point, team)` is how many of that side's fighting men are inside
   * the point's radius (a crewed tank counts as several).
   */
  update(dt: number, strength: (p: ObjectiveState, team: 0 | 1) => number) {
    if (this.result) return;
    const O = BALANCE.objectives;
    for (const p of this.points) {
      const a = strength(p, 0);
      const b = strength(p, 1);
      p.present = [a, b];
      // Contested (both sides inside): nothing moves. Otherwise the side alone there pushes,
      // faster with more men (up to a cap).
      if (a > 0 && b > 0) continue;
      const n = Math.min(O.maxCapturers, Math.max(a, b));
      if (n === 0) continue;
      const dir = a > 0 ? 1 : -1;
      const team: 0 | 1 = a > 0 ? 0 : 1;
      // One man takes captureSec to swing a point from neutral to held.
      const rate = (1 / O.captureSec) * (1 + (n - 1) * O.extraCapturerRate);
      p.control = Math.max(-1, Math.min(1, p.control + dir * rate * dt));
      // The holder's control pushed back through zero: the point goes neutral.
      if ((p.owner === 0 && p.control <= 0) || (p.owner === 1 && p.control >= 0)) {
        const from = p.owner;
        p.owner = -1;
        this.onEvent?.({ kind: "neutralised", team, point: p, from });
      }
      if (p.owner !== team && Math.abs(p.control) >= 1) {
        p.owner = team;
        this.onEvent?.({ kind: "captured", team, point: p });
      }
    }
    // Holding more points bleeds the other side.
    const diff = this.held(0) - this.held(1);
    if (diff !== 0) {
      const loser: 0 | 1 = diff > 0 ? 1 : 0;
      this.bleed[loser] += Math.abs(diff) * O.bleedPerPointPerSec * dt;
      const whole = Math.floor(this.bleed[loser]);
      if (whole > 0) {
        this.bleed[loser] -= whole;
        this.spend(loser, whole);
      }
    }
    if (this.result) return;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft === 0) {
      const h0 = this.held(0);
      const h1 = this.held(1);
      if (h0 !== h1) this.finish(h0 > h1 ? 0 : 1, `Time — ${h0 > h1 ? "we" : "the enemy"} held more objectives (${Math.max(h0, h1)} to ${Math.min(h0, h1)})`);
      else this.finish(this.tickets[0] >= this.tickets[1] ? 0 : 1, `Time — objectives split, ${this.tickets[0] >= this.tickets[1] ? "we" : "the enemy"} had more tickets left`);
    }
  }

  private bleed: [number, number] = [0, 0];

  finish(winner: 0 | 1, reason: string) {
    if (this.result) return;
    this.result = { winner, reason };
    this.onEvent?.({ kind: "end", winner, reason });
  }
}
