/**
 * Medals for the After-Action Report (user request). Invented, generic awards: no real
 * decorations and no national or party emblems; each is drawn as a ribbon bar of plain stripes.
 */
export interface MedalDef {
  id: string;
  name: string;
  why: string;
  /** Ribbon stripes, left to right (CSS colours). */
  ribbon: string[];
}

export const MEDALS: readonly MedalDef[] = [
  { id: "valour", name: "Cross of Valour", why: "15 or more kills in a victory", ribbon: ["#8a1c1c", "#e8d9a8", "#8a1c1c"] },
  { id: "marksman", name: "Marksman's Badge", why: "5 headshots with 40% accuracy or better", ribbon: ["#2c4a7a", "#d8d8d8", "#2c4a7a", "#d8d8d8", "#2c4a7a"] },
  { id: "wound", name: "Wound Stripe", why: "Wounded in action and patched up", ribbon: ["#5a1a4a", "#ffffff", "#5a1a4a"] },
  { id: "medic", name: "Lifesaver's Clasp", why: "Patched up 2 or more wounded men", ribbon: ["#ffffff", "#b01e1e", "#ffffff"] },
  { id: "ace", name: "Air Ace Wings", why: "5 or more aircraft shot down", ribbon: ["#5a86b8", "#e0c060", "#5a86b8"] },
  { id: "tankbuster", name: "Armour Breaker", why: "3 or more vehicles destroyed", ribbon: ["#3a3a3a", "#c0782a", "#3a3a3a"] },
  { id: "demolition", name: "Sapper's Bar", why: "Brought down 2 or more buildings", ribbon: ["#6a5a3a", "#a89a70", "#6a5a3a", "#a89a70"] },
  { id: "headhunter", name: "Order of the Broken Staff", why: "Killed the enemy general yourself", ribbon: ["#1a1a1a", "#c8a040", "#1a1a1a"] },
  { id: "unbroken", name: "Unbroken Squad", why: "Won without losing a man of your squad", ribbon: ["#2a5a2a", "#e8e0c0", "#2a5a2a"] },
  { id: "rescue", name: "Search and Rescue Wings", why: "Picked up 3 or more downed airmen by helicopter", ribbon: ["#c8a040", "#2a4a7a", "#c8a040"] },
  { id: "airfield", name: "Airfield Defence Clasp", why: "Held the airfield against every wave", ribbon: ["#4a6a8a", "#8a9a5a", "#4a6a8a"] },
  { id: "escort", name: "Escort Wings", why: "Brought the bombers through to the target", ribbon: ["#6a8ab0", "#ffffff", "#6a8ab0"] },
  { id: "campaign", name: "Campaign Star", why: "Fought the campaign through to the end", ribbon: ["#2a3a6a", "#c8a040", "#8a1c1c", "#c8a040", "#2a3a6a"] },
];

export interface MedalStats {
  won: boolean;
  mode: string;
  kills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  aircraftKills: number;
  vehicleKills: number;
  buildingsDown: number;
  patched: number;
  timesWounded: number;
  killedGeneral: boolean;
  squadLosses: number;
  campaignDone: boolean;
  /** Downed airmen picked up by helicopter. */
  rescued?: number;
}

/** Which medals a battle earned (ids, in MEDALS order). */
export function awardMedals(s: MedalStats): string[] {
  const acc = s.shotsFired > 0 ? s.shotsHit / s.shotsFired : 0;
  const got: Record<string, boolean> = {
    valour: s.won && s.kills >= 15,
    marksman: s.headshots >= 5 && acc >= 0.4,
    wound: s.timesWounded > 0,
    medic: s.patched >= 2,
    ace: s.aircraftKills >= 5,
    tankbuster: s.vehicleKills >= 3,
    demolition: s.buildingsDown >= 2,
    headhunter: s.killedGeneral,
    unbroken: s.won && s.squadLosses === 0 && s.mode !== "escort",
    rescue: (s.rescued ?? 0) >= 3,
    airfield: s.won && s.mode === "airfield",
    escort: s.won && s.mode === "escort",
    campaign: s.campaignDone,
  };
  return MEDALS.filter((m) => got[m.id]).map((m) => m.id);
}
