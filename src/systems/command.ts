import { BALANCE } from "../config/balance";
import type { Soldier } from "./infantry";

/** 0: the general commands · 1: a colonel took over (no more reinforcements) · 2: nobody left. */
export type CommandStage = 0 | 1 | 2;

export interface CommandState {
  team: number;
  stage: CommandStage;
  /** Who is in command now. */
  commander: Soldier | null;
  /** 1 normal; lower after the general falls (worse aim, quicker to break). */
  morale: number;
  deaths: number;
  surrendered: boolean;
}

export type CommandEvent =
  | { kind: "general-killed"; team: number; successor: Soldier | null }
  | { kind: "successor-killed"; team: number; fightOn: boolean }
  | { kind: "surrender"; team: number }
  | { kind: "wiped"; team: number };

/**
 * Chain of command (README §10). Each side has a general at its headquarters. While he lives,
 * the fallen come back at the camp. Kill him and morale drops, reinforcements stop and the
 * senior survivor takes over; kill that one too and the side fights to the last man, unless its
 * losses are already too heavy, in which case it surrenders. The first side wiped out (or
 * surrendering) loses.
 */
export class Command {
  readonly sides: [CommandState, CommandState] = [
    { team: 0, stage: 0, commander: null, morale: 1, deaths: 0, surrendered: false },
    { team: 1, stage: 0, commander: null, morale: 1, deaths: 0, surrendered: false },
  ];
  result: { winner: number; reason: string } | null = null;
  onEvent?: (e: CommandEvent) => void;

  setGeneral(team: number, s: Soldier) {
    this.sides[team].commander = s;
  }

  /** Reinforcements (garrison respawns, squad replacements, redeploys, new tanks) allowed? */
  canReinforce(team: number) {
    return this.sides[team].stage === 0 && !this.result;
  }

  /** The battle ended some other way (tickets, the clock). */
  end(winner: number, reason: string) {
    this.result ??= { winner, reason };
  }

  morale(team: number) {
    return this.sides[team]?.morale ?? 1;
  }

  /** Men alive at the last check, per side: those missing now have fallen. */
  private seen: [Set<Soldier>, Set<Soldier>] = [new Set(), new Set()];

  /** Count the fallen since the last check (bullets, blasts, crashes alike). */
  private countLosses(team: number, men: Soldier[]) {
    const now = new Set(men);
    for (const s of this.seen[team]) if (!now.has(s) || !s.isAlive()) this.sides[team].deaths++;
    this.seen[team] = now;
  }

  /**
   * Once a second or so. `alive(team)` lists that side's fighting men (for picking a successor and
   * for the wipe-out check); `fighting(team)` adds anything else still fighting (crewed tanks).
   */
  update(alive: (team: number) => Soldier[], fighting: (team: number) => number) {
    if (this.result) return;
    const C = BALANCE.command;
    for (const side of this.sides) this.countLosses(side.team, alive(side.team));
    for (const side of this.sides) {
      const c = side.commander;
      if (side.stage < 2 && c && !c.isAlive()) {
        if (side.stage === 0) {
          // Senior survivor: the nearest man to the headquarters takes over.
          const men = alive(side.team).sort((a, b) => a.position.distanceTo(c.position) - b.position.distanceTo(c.position));
          side.stage = 1;
          side.morale = C.moraleAfterGeneral;
          side.commander = men[0] ?? null;
          this.onEvent?.({ kind: "general-killed", team: side.team, successor: side.commander });
          if (!side.commander) side.stage = 2;
        } else {
          side.stage = 2;
          side.commander = null;
          side.morale = C.moraleLeaderless;
          const men = alive(side.team).length;
          const lossFrac = side.deaths / Math.max(1, side.deaths + men);
          const fightOn = lossFrac < C.surrenderLossFraction;
          this.onEvent?.({ kind: "successor-killed", team: side.team, fightOn });
          if (!fightOn) {
            side.surrendered = true;
            this.onEvent?.({ kind: "surrender", team: side.team });
            this.result = { winner: 1 - side.team, reason: `${side.team === 0 ? "Our" : "The enemy"} side surrendered after losing its commanders and ${Math.round(lossFrac * 100)}% of its men` };
            return;
          }
        }
      }
      // With no reinforcements coming, the first side with nobody left loses.
      if (side.stage > 0 && alive(side.team).length + fighting(side.team) === 0) {
        this.onEvent?.({ kind: "wiped", team: side.team });
        this.result = { winner: 1 - side.team, reason: `${side.team === 0 ? "Our" : "The enemy"} force was wiped out` };
        return;
      }
    }
  }
}
