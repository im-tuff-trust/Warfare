import { BALANCE } from "../config/balance";
import { CHATTER, type ChatterKind, type ChatterLine } from "../data/radioVoices";
import type { NationId } from "../data/nations";

/**
 * Enemy radio traffic picked up by our sets (user request: enemy chatter). Things happening to
 * the enemy (a point lost, our shells landing, their wounded) prompt a line about them; otherwise
 * routine contact reports every minute or so. Never two lines within a few seconds.
 */
export class EnemyRadio {
  private quiet = 0;
  private routine: number = BALANCE.chatter.everySec * 0.5;
  private n = 0;
  private id = 1;

  constructor(readonly nation: NationId) {}

  /** Advance; `events` are what just happened to them, most urgent first. */
  update(dt: number, events: ChatterKind[]): (ChatterLine & { id: number; kind: ChatterKind }) | null {
    const C = BALANCE.chatter;
    this.quiet += dt;
    this.routine -= dt;
    if (this.quiet < C.minGapSec) return null;
    let kind: ChatterKind | undefined = events[0];
    if (!kind && this.routine <= 0) kind = "contact";
    if (!kind) return null;
    this.quiet = 0;
    this.routine = C.everySec * (0.7 + Math.random() * 0.6);
    const lines = CHATTER[this.nation][kind];
    const line = lines[this.n++ % lines.length];
    return { ...line, id: this.id++, kind };
  }
}
