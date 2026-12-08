/**
 * Weather and time of day for a battle (user request: rain, fog, dusk, night with flares). Each
 * entry scales the map's own climate lighting rather than replacing it, so a snowy map at dusk
 * still looks like snow.
 */
export type WeatherId = "clear" | "overcast" | "rain" | "fog";
export type TimeOfDay = "day" | "dusk" | "night";

export const WEATHER_IDS: readonly WeatherId[] = ["clear", "overcast", "rain", "fog"];
export const TIMES: readonly TimeOfDay[] = ["day", "dusk", "night"];

export interface WeatherDef {
  name: string;
  /** Multipliers on the sun and sky fill. */
  sun: number;
  fill: number;
  /** Fog: start and end (m), and its colour (null keeps the climate's). */
  fogNear: number;
  fogFar: number;
  fogColor: number | null;
  /** Hide the sky dome behind a flat grey (the cloud deck / fog). */
  hideSky: boolean;
  /** Rain streaks around the camera. */
  rain: boolean;
  /** How far men can make each other out (multiplier on spotting/engagement range). */
  visibility: number;
}

export const WEATHER: Record<WeatherId, WeatherDef> = {
  clear: { name: "Clear", sun: 1, fill: 1, fogNear: 450, fogFar: 3200, fogColor: null, hideSky: false, rain: false, visibility: 1 },
  overcast: { name: "Overcast", sun: 0.35, fill: 0.9, fogNear: 300, fogFar: 2000, fogColor: 0x9aa0a4, hideSky: true, rain: false, visibility: 0.95 },
  rain: { name: "Rain", sun: 0.25, fill: 0.75, fogNear: 120, fogFar: 1100, fogColor: 0x7c8388, hideSky: true, rain: true, visibility: 0.75 },
  fog: { name: "Fog", sun: 0.3, fill: 0.85, fogNear: 15, fogFar: 260, fogColor: 0xb4b8b8, hideSky: true, rain: false, visibility: 0.45 },
};

export interface TimeDef {
  name: string;
  /** Sun elevation (degrees; below 0 is night: the light is the moon). */
  elevationDeg: number;
  sunColor: number;
  sun: number;
  fill: number;
  /** Fog colour tint (multiplied in) and the renderer's exposure multiplier. */
  tint: number;
  exposure: number;
  visibility: number;
  /** Illumination flares go up over the fighting. */
  flares: boolean;
}

export const TIMES_OF_DAY: Record<TimeOfDay, TimeDef> = {
  day: { name: "Day", elevationDeg: 48, sunColor: 0xffffff, sun: 1, fill: 1, tint: 0xffffff, exposure: 1, visibility: 1, flares: false },
  dusk: { name: "Dusk", elevationDeg: 4, sunColor: 0xff9a5c, sun: 0.65, fill: 0.55, tint: 0xd89a7a, exposure: 1.1, visibility: 0.75, flares: false },
  night: { name: "Night", elevationDeg: -10, sunColor: 0x8a9cc8, sun: 0.22, fill: 0.22, tint: 0x18202e, exposure: 1.5, visibility: 0.4, flares: true },
};
