import type { NationId } from "./nations";

/**
 * The generals at each side's headquarters and what they shout over the radio (user request:
 * "generals should yell orders at the top"). Lines are grouped by situation; `{obj}` is filled
 * with an objective's name.
 * DESIGN-NOTE: the generals are fictional, so no real officer is put in the game's mouth.
 */
export interface GeneralDef {
  rank: string;
  name: string;
}

export const GENERALS: Record<NationId, GeneralDef> = {
  usa: { rank: "Maj. Gen.", name: "Hollis Brannagh" },
  uk: { rank: "Maj. Gen.", name: "Alistair Pemberton" },
  ussr: { rank: "General", name: "Pyotr Voronin" },
  france: { rank: "Général", name: "Henri Lacombe" },
  germany: { rank: "Generalmajor", name: "Konrad Adler" },
};

export type OrderSituation = "start" | "attack" | "taken" | "lost" | "contested" | "armour" | "air" | "winning" | "losing" | "generalDown" | "idle";

export const ORDER_LINES: Record<OrderSituation, string[]> = {
  start: [
    "All units, this is HQ! Move out — take {obj} and hold it!",
    "Listen up! Objective is {obj}! Get moving, and keep your heads down!",
    "Go, go, go! I want {obj} in our hands before the hour's out!",
  ],
  attack: [
    "Push on {obj}! Don't stop in the open — move, move!",
    "Every squad on {obj}! Flank them through the hedgerows!",
    "{obj} is the target! Smoke and go — get in there!",
  ],
  taken: [
    "{obj} is ours! Dig in, they'll counter-attack! Good work!",
    "We've got {obj}! Consolidate — machine guns on the flanks!",
  ],
  lost: [
    "We've lost {obj}! Get it back — NOW!",
    "They've taken {obj}! All units, counter-attack!",
  ],
  contested: [
    "They're hitting {obj}! Reinforce it, double time!",
    "Hold {obj}! Nobody falls back!",
  ],
  armour: [
    "Enemy armour spotted! Anti-tank teams forward!",
    "Tanks! Get the bazookas up — hit them in the side!",
  ],
  air: [
    "Enemy aircraft overhead! Take cover and get those AA guns firing!",
    "Fighters! Scramble everything we've got!",
  ],
  winning: [
    "They're breaking! Keep the pressure on — don't let up!",
    "We've got them on the run! Forward!",
  ],
  losing: [
    "We're bleeding men out there! Hold the line, damn it!",
    "Fall back to cover and regroup — then hit them again!",
  ],
  generalDown: [
    "The enemy general is dead! Their line is cracking — attack!",
  ],
  idle: [
    "What are you waiting for? Move up!",
    "Keep moving! A stationary soldier is a dead soldier!",
    "Watch your sectors and keep the radio clear!",
  ],
};
