import type { MapId } from "./maps";
import type { TimeOfDay, WeatherId } from "./weather";

/**
 * The campaign (user request: Normandy → France → Ardennes, losses carry over). Three battles in
 * order; win one to move on to the next. Each has its own weather and hour.
 */
export interface CampaignStage {
  map: MapId;
  name: string;
  /** The briefing shown on the menu before you go in. */
  brief: string;
  weather: WeatherId;
  timeOfDay: TimeOfDay;
}

export const CAMPAIGN: readonly CampaignStage[] = [
  {
    map: "normandy",
    name: "Over the Beaches",
    brief: "Dawn. The landing craft go in under the guns of the coast. Get off the sand, through the wire and take the bluffs.",
    weather: "overcast",
    timeOfDay: "day",
  },
  {
    map: "france",
    name: "Breakout",
    brief: "Weeks of hedgerow fighting have opened the road inland. Push through the towns before the enemy can dig in again.",
    weather: "clear",
    timeOfDay: "dusk",
  },
  {
    map: "ardennes",
    name: "The Winter Forest",
    brief: "The enemy has struck back in the fog and snow. Hold, then throw them back through the forest.",
    weather: "fog",
    timeOfDay: "day",
  },
];
