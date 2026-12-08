import { BALANCE } from "../config/balance";

/**
 * Game modes beyond the plain battle (user request). Pure bookkeeping: Game feeds in what is
 * happening and acts on what comes back, so the rules can be tested on their own.
 */
export type GameMode = "battle" | "airfield" | "escort" | "campaign";
export const MODES: readonly GameMode[] = ["battle", "airfield", "escort", "campaign"];
export const MODE_NAMES: Record<GameMode, string> = { battle: "Battle", airfield: "Defend the airfield", escort: "Bomber escort", campaign: "Campaign" };
export const MODE_BRIEFS: Record<GameMode, string> = {
  battle: "Take and hold the objectives until the enemy runs out of reinforcements.",
  airfield: "Enemy paratroopers will drop in waves around our airfield. Hold it until the last wave is beaten.",
  escort: "Fly escort for our bombers. Keep the enemy fighters off them until their bombs are away.",
  campaign: "Three battles in a row, Normandy to the Ardennes. Your losses carry over.",
};

export type MissionOutcome = { won: boolean; reason: string } | null;

/** Defend the airfield: waves of paratroopers; lose if they overrun it, win once they're beaten. */
export class AirfieldDefense {
  wave = 0;
  private next: number = BALANCE.missions.airfield.firstSec;
  private overrun = 0;
  private sinceLast = 0;
  result: MissionOutcome = null;

  get waves(): number {
    return BALANCE.missions.airfield.waves;
  }

  /** Seconds to the next wave (null when they've all come). */
  nextIn(): number | null {
    return this.wave >= this.waves ? null : Math.max(0, this.next);
  }

  /**
   * Advance; `atField` counts enemy and friendly soldiers at the field, `paratroopersLeft` the
   * enemy paratroopers still alive anywhere. Returns how many transports to send now (0 = none).
   */
  update(dt: number, s: { enemiesAtField: number; friendsAtField: number; paratroopersLeft: number }): number {
    const A = BALANCE.missions.airfield;
    if (this.result) return 0;
    let send = 0;
    if (this.wave < A.waves) {
      this.next -= dt;
      if (this.next <= 0) {
        this.wave++;
        this.next = A.intervalSec;
        send = A.transportsBase + Math.floor((this.wave - 1) / 2);
      }
    } else this.sinceLast += dt;
    const losing = s.enemiesAtField >= A.overrunCount && s.enemiesAtField > s.friendsAtField;
    this.overrun = losing ? this.overrun + dt : Math.max(0, this.overrun - dt * 0.5);
    if (this.overrun >= A.overrunSec) this.result = { won: false, reason: "The enemy overran the airfield" };
    else if (this.wave >= A.waves && send === 0 && (s.paratroopersLeft === 0 || this.sinceLast >= A.graceSec))
      this.result = { won: true, reason: `The airfield held against all ${A.waves} waves of paratroopers` };
    return send;
  }

  /** 0..1: how close the field is to being overrun. */
  danger(): number {
    return Math.min(1, this.overrun / BALANCE.missions.airfield.overrunSec);
  }
}

/** Bomber escort: our raid must get its bombs away; the enemy sends fighters at it. */
export class EscortMission {
  launched = false;
  private t = 0;
  private interceptWave = 0;
  private nextIntercept: number = BALANCE.missions.escort.firstInterceptSec;
  result: MissionOutcome = null;

  /**
   * Advance. `raid` is our bomber formation's state (null before it's launched or once it's
   * gone). Returns what to do now: launch the raid, and/or send enemy fighters at it.
   */
  update(dt: number, raid: { alive: number; total: number; dropped: boolean; home: boolean } | null): { launch: boolean; intercept: number } {
    const E = BALANCE.missions.escort;
    const out = { launch: false, intercept: 0 };
    if (this.result) return out;
    this.t += dt;
    if (!this.launched) {
      if (this.t >= E.raidAtSec) {
        this.launched = true;
        out.launch = true;
      }
      return out;
    }
    if (!raid) {
      // Gone from the sky: either it came home (judged below) or it never got going.
      this.result ??= { won: false, reason: "The bomber formation was lost" };
      return out;
    }
    if (raid.alive === 0) {
      this.result = { won: false, reason: raid.dropped ? "The bombers dropped, but none made it home" : "Every bomber was shot down before reaching the target" };
      return out;
    }
    if (raid.dropped && raid.home) {
      this.result = { won: true, reason: `Bombs away — ${raid.alive} of ${raid.total} bombers turned for home` };
      return out;
    }
    if (!raid.dropped && this.interceptWave < E.interceptWaves) {
      this.nextIntercept -= dt;
      if (this.nextIntercept <= 0) {
        this.interceptWave++;
        this.nextIntercept = E.interceptEverySec;
        out.intercept = E.interceptors + this.interceptWave - 1;
      }
    }
    return out;
  }
}
