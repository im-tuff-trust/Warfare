import { BALANCE } from "../config/balance";
import { CAMPAIGN, type CampaignStage } from "../data/campaign";
import type { NationId } from "../data/nations";

/**
 * Campaign progress (see data/campaign.ts), kept in the browser between sessions. Losses carry
 * over: every man of your squad killed in a battle is a slot gone for the next one (down to a
 * minimum), each victory brings one replacement, and the side's total dead thin out its
 * starting reinforcements.
 * DESIGN-NOTE: a defeat doesn't end the campaign: you fight the same battle again, weaker.
 */
export interface CampaignState {
  nation: NationId;
  stage: number;
  /** Men in your squad for the next battle (you included). */
  squad: number;
  /** Everyone your side has lost so far, and the kills you've made yourself. */
  losses: number;
  kills: number;
  battles: { map: string; won: boolean; kills: number; losses: number }[];
  /** Medals won along the way (ids from data/medals.ts). */
  medals: string[];
  done: boolean;
}

const KEY = "ca44.campaign.v1";

export function newCampaign(nation: NationId): CampaignState {
  return { nation, stage: 0, squad: BALANCE.campaign.squadMax, losses: 0, kills: 0, battles: [], medals: [], done: false };
}

export function currentStage(c: CampaignState): CampaignStage {
  return CAMPAIGN[Math.min(c.stage, CAMPAIGN.length - 1)];
}

/** Fraction of the usual starting tickets this side gets, after its losses. */
export function ticketFraction(c: CampaignState): number {
  const C = BALANCE.campaign;
  return Math.max(C.minTicketFraction, 1 - c.losses * C.ticketLossPerMan);
}

/** What one battle did to the campaign (pure: returns the new state). */
export function applyBattle(c: CampaignState, r: { won: boolean; kills: number; squadLosses: number; friendlyLosses: number; medals?: string[] }): CampaignState {
  const C = BALANCE.campaign;
  const n: CampaignState = { ...c, battles: [...c.battles, { map: currentStage(c).map, won: r.won, kills: r.kills, losses: r.friendlyLosses }], medals: [...c.medals] };
  n.losses += r.friendlyLosses;
  n.kills += r.kills;
  n.squad = Math.max(C.squadMin, Math.min(C.squadMax, c.squad - r.squadLosses + (r.won ? C.replacementsPerWin : 0)));
  for (const m of r.medals ?? []) if (!n.medals.includes(m)) n.medals.push(m);
  if (r.won) {
    n.stage = c.stage + 1;
    if (n.stage >= CAMPAIGN.length) {
      n.stage = CAMPAIGN.length - 1;
      n.done = true;
    }
  }
  return n;
}

export function loadCampaign(): CampaignState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<CampaignState>;
    if (typeof c.stage !== "number" || typeof c.nation !== "string") return null;
    return { ...newCampaign(c.nation as NationId), ...c } as CampaignState;
  } catch {
    return null;
  }
}

export function saveCampaign(c: CampaignState | null) {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c));
    else localStorage.removeItem(KEY);
  } catch {
    /* no storage */
  }
}
