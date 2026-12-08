import type { ShoutedOrder } from "../systems/generalOrders";
import { TIMES, WEATHER_IDS, type TimeOfDay, type WeatherId } from "../data/weather";
import { MODES, type GameMode } from "../systems/missions";

export interface SupportHud {
  selected: string;
  left: number;
  all: Record<string, number>;
}
import type { BoatKind } from "../data/boats";
import { DEFAULT_MAP, MAPS, type MapId } from "../data/maps";
import { create } from "zustand";
import type { NationId } from "../data/nations";
import { defaultTank, findTank, type TankDef } from "../data/tanks";
import { DEFAULT_MODULES } from "../data/tankModules";
import { sanitizeLoadout } from "../systems/tankLoadout";
import { sanitizePaint, type TankPaint } from "../data/paint";
import { sanitizePlaneCustom, type PlaneCustom } from "../data/planePaint";
import { defaultPlane, findPlane, type PlaneDef } from "../data/planes";
import { sanitizePlaneLoadout } from "../systems/planeLoadout";
import type { RoleId } from "../data/roles";
import type { FireMode } from "../data/weapons";
import type { TankHudState } from "../systems/tank";
import type { PlaneHud } from "./AirController";
import type { ParaHud } from "./ParaController";

/**
 * Shared state between React UI and the game loop.
 * The game pushes HUD snapshots here at a throttled rate; the UI never drives simulation directly
 * except through `pendingCommands`-style setters (input → commands → simulation).
 */

export type Screen = "menu" | "maps" | "lobby" | "loading" | "playing" | "report";

export type Difficulty = "easy" | "normal" | "hard";

/** After-Action Report (README §10): how the battle went, shown when it ends or the player leaves. */
export interface AfterAction {
  result: { won: boolean; reason: string } | null;
  nation: NationId;
  enemy: NationId;
  difficulty: Difficulty;
  durationSec: number;
  kills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  squadKills: number;
  friendlyLosses: number;
  enemyLosses: number;
  generals: { ours: string; theirs: string };
  /** Tickets left at the end, and the points each side held. */
  tickets: [number, number];
  objectives: { name: string; owner: -1 | 0 | 1 }[];
  mode: GameMode;
  /** Your own squad's dead, kills of aircraft and vehicles, houses brought down, men patched up. */
  squadLosses: number;
  aircraftKills: number;
  vehicleKills: number;
  buildingsDown: number;
  patched: number;
  /** Downed airmen picked up by helicopter. */
  rescued?: number;
  /** Medal ids won (data/medals.ts). */
  medals: string[];
  /** Campaign: where it stands after this battle (a line for the report). */
  campaign?: string;
}
export type Stance = "stand" | "crouch" | "prone";

export interface Settings {
  mouseSensitivity: number;
  invertY: boolean;
  graphics: "low" | "medium" | "high";
  volume: number;
  flightControls: "mouse" | "direct";
  /** Third person: over-the-shoulder shift lock (on) or the free camera (off). */
  shiftLock: boolean;
}

export interface SquadSlotSelection {
  role: RoleId;
  fireMode: FireMode;
}

export type DeployAs = "infantry" | "tank" | "plane" | "para" | "glider" | "sniper" | "heli" | "navy";

/** Default paratrooper drop zone: open fields east of the start line. */
export const DEFAULT_DROP_ZONE: [number, number] = [160, 40];

export interface Selection {
  nation: NationId;
  /** What the player spawns as (README §2): an infantry squad, a tank, or (M7) a plane. */
  deployAs: DeployAs;
  /** Commander first, then up to SQUAD_MAX_MEMBERS soldiers. */
  squad: SquadSlotSelection[];
  /** Paratrooper drop zone (x, z) — checked against the map when deploying. */
  dropZone: [number, number];
  /** Sniper team: just you, or you and a spotter. */
  sniperTeam: 1 | 2;
  /** Chosen sniper nest (index into the map's sniperNests). */
  sniperNest: number;
  /** Camouflage you put on before going out (0..1 each). */
  camo: CamoState;
  /** Helicopter: carry a squad of paratroopers in the back. */
  heliParas: boolean;
  /** Navy: which boat you take out (maps with a sea only). */
  boat: BoatKind;
  /** Navy: which type of that kind (boat id; the nation's first if unset or not theirs). */
  boatModel?: string;
  /** Helicopter: which type (heli id; the nation's first if unset or not theirs). */
  heli?: string;
  /** Who you fight ("auto": a nation other than yours). */
  enemy: NationId | "auto";
  difficulty: Difficulty;
  map: MapId;
  /** Weather and hour of the battle (data/weather.ts). */
  weather: WeatherId;
  timeOfDay: TimeOfDay;
  /** Plain battle, or one of the missions / the campaign (systems/missions.ts). */
  mode: GameMode;
}

export interface HeliHud {
  name: string;
  seat: string;
  speedKmh: number;
  altM: number;
  climb: number;
  health: number;
  rotor: number;
  passengers: number;
  ammo: string | null;
  lost: boolean;
  rescue: boolean;
}

export interface BoatHud {
  name: string;
  kind: BoatKind;
  seat: "captain" | "passenger";
  speedKts: number;
  astern: boolean;
  throttle: number;
  hull: number;
  engine: number;
  depthM: number | null;
  depthState: string | null;
  gun: string | null;
  torpedoes: number | null;
  depthCharges: number | null;
  troops: number;
  beached: boolean;
  ramp: boolean;
  /** Shift held: looking through the gun sight (range to what the crosshair is on, if anything). */
  sight?: boolean;
  sightRangeM?: number | null;
  /** The player has laid the guns on a bearing (they hold it when Shift is let go). */
  gunLaid?: boolean;
}

export interface CamoState {
  face: number;
  leaves: number;
  net: number;
}

export interface SquadMemberHud {
  slot: number;
  role: string;
  weapon: string;
  fireMode: FireMode;
  health: number;
  maxHealth: number;
  alive: boolean;
  order: string | null;
  controlled: boolean;
  commander: boolean;
  suppressed: boolean;
}

export interface WheelOption {
  label: string;
  sub?: string;
  disabled?: boolean;
}

export interface WheelState {
  kind: "order" | "squad";
  title: string;
  options: WheelOption[];
  selected: number;
}

export interface Callout {
  id: number;
  speaker: string;
  text: string;
}

export interface HudState {
  health: number;
  maxHealth: number;
  stamina: number;
  weaponName: string;
  fireMode: FireMode;
  mag: number;
  reserve: number;
  reloading: number; // 0..1 progress, 0 when not reloading
  stance: Stance;
  aiming: boolean;
  scoped: boolean;
  /** Current magnification (scopes and binoculars). */
  zoom: number;
  thirdPerson: boolean;
  shiftLock: boolean;
  /** Breath left (0..1) when it's being used up, else null; and whether you're in water. */
  breath: number | null;
  water: "wade" | "swim" | null;
  /** In a helicopter: what the seat shows. */
  heli: HeliHud | null;
  boat?: BoatHud | null;
  /** Walking around inside a vehicle: where. */
  interior?: string | null;
  /** Sniper-team target marks on screen (fractions of the viewport), with range. */
  marks: { x: number; y: number; dist: number; by: "spotter" | "you"; tank: boolean }[];
  spreadDeg: number;
  medkits: number;
  /** Grenades left: frag, smoke, anti-tank. */
  grenades: { frag: number; smoke: number; at: number };
  medkitProgress: number;
  legWounded: boolean;
  armWounded: boolean;
  kills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  squadKills: number;
  fps: number;
  respawnIn: number;
  suppression: number;
  damageFlash: number;
  mode: "infantry" | "tank" | "plane";
  nearPlane: boolean;
  /** The plane in reach is the enemy's (E commandeers it). */
  nearEnemyPlane: boolean;
  /** A fallen soldier's weapon within reach (E swaps it for yours). */
  nearWeapon: string | null;
  /** Patching up a wounded friend (progress text), and your own soldier's bleed-out seconds. */
  patching: string | null;
  downed: number;
  /** Free fall / parachute after bailing out. */
  chute: "none" | "freefall" | "open";
  /** Standing next to an enterable tank (show "E: enter"). */
  nearTank: boolean;
  /** At a crewed enemy tank: E forces the hatch. */
  nearEnemyTank: boolean;
  /** Riding a transport to the drop zone. */
  para: ParaHud | null;
}

export interface TankHud extends TankHudState {
  view: "commander" | "gunner" | "inside" | "outside";
  slotName: string;
  zoom: number;
  fovDeg: number;
  /** Normalised screen position the gun points at (commander view). */
  gunScreen: { x: number; y: number } | null;
  /** Bail-out hold progress 0..1. */
  bail: number;
  rangeM: number | null;
}

export interface MinimapItem {
  /** -1..1 across the map disc, player-heading up. */
  x: number;
  y: number;
  kind: "self" | "squad" | "ally" | "tank" | "enemy" | "enemyTank" | "enemyPlane" | "objective" | "boat" | "enemyBoat";
  /** Objectives: the point's letter and who holds it. */
  label?: string;
  owner?: -1 | 0 | 1;
}

/** Tickets, the clock and the capture points (README §2). */
export interface BattleHud {
  tickets: [number, number];
  startTickets: number;
  timeLeft: number;
  points: { id: string; name: string; owner: -1 | 0 | 1; control: number; contested: boolean; here: boolean }[];
}

export interface MinimapState {
  /** Radio operator knocked out: no markers (README §4.4). */
  offline: boolean;
  radiusM: number;
  items: MinimapItem[];
}

export interface ShotResult {
  id: number;
  text: string;
  kind: "penetrated" | "ricochet" | "blocked";
  detail: string;
  knockedOut: string[];
}

export interface HitMarker {
  id: number;
  kill: boolean;
  headshot: boolean;
  zone: string;
  distance: number;
}

export interface FeedItem {
  id: number;
  text: string;
}

const SETTINGS_KEY = "ca44.settings.v1";
const SELECTION_KEY = "ca44.selection.v2";
const GARAGE_KEY = "ca44.garage.v1";

/** Garage (README §4.2): which tank each nation deploys with, and saved module loadouts per tank. */
export interface GarageState {
  selected: Partial<Record<NationId, string>>;
  loadouts: Record<string, string[]>;
}

function sanitizeGarage(g: GarageState): GarageState {
  const out: GarageState = { selected: {}, loadouts: {} };
  if (g && typeof g === "object") {
    for (const [nation, id] of Object.entries(g.selected ?? {})) {
      const def = typeof id === "string" ? findTank(id) : undefined;
      if (def && def.nation === nation) out.selected[nation as NationId] = id as string;
    }
    for (const [id, mods] of Object.entries(g.loadouts ?? {})) {
      const def = findTank(id);
      if (def && Array.isArray(mods)) out.loadouts[id] = sanitizeLoadout(mods, def);
    }
  }
  return out;
}

const PAINT_KEY = "ca44.paint.v1";

/** Garage paint shop: saved paint jobs per tank id. */
const PLANE_PAINT_KEY = "ca44.planepaint.v1";
function sanitizePlanePaints(p: Record<string, unknown>): Record<string, PlaneCustom> {
  const out: Record<string, PlaneCustom> = {};
  for (const [id, raw] of Object.entries(p ?? {})) {
    const c = findPlane(id) ? sanitizePlaneCustom(raw) : null;
    if (c) out[id] = c;
  }
  return out;
}

function sanitizePaints(p: Record<string, unknown>): Record<string, TankPaint> {
  const out: Record<string, TankPaint> = {};
  for (const [id, v] of Object.entries(p ?? {})) {
    const clean = findTank(id) ? sanitizePaint(v) : null;
    if (clean) out[id] = clean;
  }
  return out;
}

const HANGAR_KEY = "ca44.hangar.v1";

/** Hangar (README §5.2): which plane each nation flies and saved hardpoint loadouts per plane. */
export interface HangarState {
  selected: Partial<Record<NationId, string>>;
  loadouts: Record<string, string[]>;
}

function sanitizeHangar(h: HangarState): HangarState {
  const out: HangarState = { selected: {}, loadouts: {} };
  if (h && typeof h === "object") {
    for (const [nation, id] of Object.entries(h.selected ?? {})) {
      const def = typeof id === "string" ? findPlane(id) : undefined;
      if (def && def.nation === nation && def.playable) out.selected[nation as NationId] = id as string;
    }
    for (const [id, items] of Object.entries(h.loadouts ?? {})) {
      const def = findPlane(id);
      if (def && def.playable && Array.isArray(items)) out.loadouts[id] = sanitizePlaneLoadout(items, def);
    }
  }
  return out;
}

/** The plane and hardpoint items a nation deploys with. */
export function hangarChoice(h: HangarState, nation: NationId): { plane: PlaneDef; items: string[] } {
  const id = h.selected[nation];
  const plane = (id && findPlane(id)) || defaultPlane(nation);
  return { plane, items: h.loadouts[plane.id] ?? [...plane.defaultItems] };
}

/** The tank and modules a nation deploys with. */
export function garageChoice(g: GarageState, nation: NationId): { tank: TankDef; modules: string[] } {
  const id = g.selected[nation];
  const tank = (id && findTank(id)) || defaultTank(nation);
  return { tank, modules: g.loadouts[tank.id] ?? [...DEFAULT_MODULES] };
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — ignore */
  }
}

const defaultSettings: Settings = {
  mouseSensitivity: 1,
  invertY: false,
  graphics: "medium",
  volume: 0.8,
  flightControls: "mouse",
  shiftLock: true,
};

export const DEFAULT_SQUAD: SquadSlotSelection[] = [
  { role: "regular", fireMode: "semi" },
  { role: "regular", fireMode: "auto" },
  { role: "heavy", fireMode: "auto" },
  { role: "recon", fireMode: "semi" },
  { role: "light", fireMode: "auto" },
  { role: "heavy", fireMode: "semi" },
];

const defaultSelection: Selection = { nation: "usa", deployAs: "infantry", squad: DEFAULT_SQUAD, dropZone: DEFAULT_DROP_ZONE, sniperTeam: 2, sniperNest: 0, camo: { face: 0, leaves: 0, net: 0 }, heliParas: true, boat: "patrol", enemy: "auto", difficulty: "normal", map: DEFAULT_MAP, weather: "clear", timeOfDay: "day", mode: "battle" };

const defaultHud: HudState = {
  health: 100,
  maxHealth: 100,
  stamina: 100,
  weaponName: "",
  fireMode: "semi",
  mag: 0,
  reserve: 0,
  reloading: 0,
  stance: "stand",
  aiming: false,
  scoped: false,
  zoom: 1,
  thirdPerson: true,
  shiftLock: true,
  breath: null,
  water: null,
  heli: null,
  marks: [],
  spreadDeg: 0,
  medkits: 1,
  grenades: { frag: 0, smoke: 0, at: 0 },
  medkitProgress: 0,
  legWounded: false,
  armWounded: false,
  kills: 0,
  headshots: 0,
  shotsFired: 0,
  shotsHit: 0,
  squadKills: 0,
  fps: 0,
  respawnIn: 0,
  suppression: 0,
  damageFlash: 0,
  mode: "infantry",
  nearPlane: false,
  nearEnemyPlane: false,
  nearWeapon: null,
  patching: null,
  downed: 0,
  chute: "none",
  nearTank: false,
  nearEnemyTank: false,
  para: null,
};

interface GameStore {
  screen: Screen;
  paused: boolean;
  pointerLocked: boolean;
  settings: Settings;
  selection: Selection;
  hud: HudState;
  hitMarkers: HitMarker[];
  feed: FeedItem[];
  squadHud: SquadMemberHud[];
  wheel: WheelState | null;
  callouts: Callout[];
  setSquadHud: (s: SquadMemberHud[]) => void;
  tankHud: TankHud | null;
  setTankHud: (t: TankHud | null) => void;
  planeHud: PlaneHud | null;
  setPlaneHud: (p: PlaneHud | null) => void;
  shotResult: ShotResult | null;
  minimap: MinimapState | null;
  setMinimap: (m: MinimapState | null) => void;
  battle: BattleHud | null;
  setBattle: (b: BattleHud | null) => void;
  pushShotResult: (text: string, kind: ShotResult["kind"], detail: string, knockedOut?: string[]) => void;
  setWheel: (w: WheelState | null) => void;
  pushCallout: (speaker: string, text: string) => void;
  setScreen: (s: Screen) => void;
  setPaused: (p: boolean) => void;
  /** In-game Hangar refit overlay (plane stopped on the service pad). */
  hangarOpen: boolean;
  setHangarOpen: (open: boolean) => void;
  setPointerLocked: (p: boolean) => void;
  updateSettings: (s: Partial<Settings>) => void;
  updateSelection: (s: Partial<Selection>) => void;
  garage: GarageState;
  selectTank: (nation: NationId, tankId: string) => void;
  setLoadout: (tankId: string, modules: string[]) => void;
  paints: Record<string, TankPaint>;
  /** Save (or, with null, strip back to the factory finish) a tank's paint job. */
  setPaint: (tankId: string, paint: TankPaint | null) => void;
  planePaints: Record<string, PlaneCustom>;
  /** Save (or, with null, return to the factory scheme) a plane's paint. */
  setPlanePaint: (planeId: string, paint: PlaneCustom | null) => void;
  hangar: HangarState;
  selectPlane: (nation: NationId, planeId: string) => void;
  setPlaneLoadout: (planeId: string, items: string[]) => void;
  setHud: (h: Partial<HudState>) => void;
  pushHitMarker: (m: Omit<HitMarker, "id">) => void;
  pushFeed: (text: string) => void;
  /** How the battle ended (README §10), or null while it goes on. */
  battleResult: { won: boolean; reason: string } | null;
  report: AfterAction | null;
  setReport: (r: AfterAction | null) => void;
  setBattleResult: (r: { won: boolean; reason: string } | null) => void;
  /** The friendly general's latest shouted order (banner at the top of the screen). */
  generalOrder: ShoutedOrder | null;
  /** Photo mode: HUD hidden, battle frozen. */
  photoMode: boolean;
  setPhotoMode: (v: boolean) => void;
  /** The latest intercepted enemy radio line. */
  chatter: { id: number; nation: NationId; said: string; means: string } | null;
  setChatter: (c: { id: number; nation: NationId; said: string; means: string } | null) => void;
  /** A mission's status line (airfield waves, the escort's bombers). */
  mission: string | null;
  setMission: (m: string | null) => void;
  /** Fire support by radio: the selected kind and uses left. */
  support: SupportHud | null;
  setSupport: (s: SupportHud | null) => void;
  setGeneralOrder: (o: ShoutedOrder | null) => void;
}

const VALID_ROLES = ["recon", "heavy", "light", "regular"];

/** Saved data may come from an older schema or be hand-edited: repair anything invalid. */
function sanitizeSelection(s: Selection): Selection {
  const squad = DEFAULT_SQUAD.map((def, i) => {
    const v = Array.isArray(s.squad) ? s.squad[i] : undefined;
    if (!v || !VALID_ROLES.includes(v.role) || (v.fireMode !== "semi" && v.fireMode !== "auto")) return def;
    return { role: v.role, fireMode: v.fireMode };
  });
  const nations = ["germany", "ussr", "uk", "france", "usa"];
  const deployAs: DeployAs = s.deployAs === "tank" || s.deployAs === "plane" || s.deployAs === "para" || s.deployAs === "glider" || s.deployAs === "sniper" || s.deployAs === "heli" || s.deployAs === "navy" ? s.deployAs : "infantry";
  const dz = Array.isArray(s.dropZone) && s.dropZone.length === 2 && s.dropZone.every((v) => Number.isFinite(v)) ? s.dropZone : DEFAULT_DROP_ZONE;
  const c01 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  const camo = { face: c01(s.camo?.face), leaves: c01(s.camo?.leaves), net: c01(s.camo?.net) };
  const sniperNest = Number.isInteger(s.sniperNest) && s.sniperNest >= 0 && s.sniperNest < 32 ? s.sniperNest : 0;
  const nation = nations.includes(s.nation) ? s.nation : "usa";
  const enemy = nations.includes(s.enemy) && s.enemy !== nation ? s.enemy : "auto";
  const difficulty: Difficulty = s.difficulty === "easy" || s.difficulty === "hard" ? s.difficulty : "normal";
  const map: MapId = MAPS.some((m) => m.id === s.map) ? s.map : DEFAULT_MAP;
  const boat: BoatKind = s.boat === "landing" || s.boat === "submarine" || s.boat === "destroyer" ? s.boat : "patrol";
  return { nation, deployAs, squad, dropZone: [dz[0], dz[1]], sniperTeam: s.sniperTeam === 1 ? 1 : 2, sniperNest, camo, heliParas: s.heliParas !== false, boat, boatModel: typeof s.boatModel === "string" ? s.boatModel : undefined, heli: typeof s.heli === "string" ? s.heli : undefined, enemy, difficulty, map, weather: WEATHER_IDS.includes(s.weather as WeatherId) ? (s.weather as WeatherId) : "clear", timeOfDay: TIMES.includes(s.timeOfDay as TimeOfDay) ? (s.timeOfDay as TimeOfDay) : "day", mode: MODES.includes(s.mode as GameMode) ? (s.mode as GameMode) : "battle" };
}

let nextId = 1;

export const useGameStore = create<GameStore>((set, get) => ({
  screen: "menu",
  paused: false,
  pointerLocked: false,
  settings: load(SETTINGS_KEY, defaultSettings),
  selection: sanitizeSelection(load(SELECTION_KEY, defaultSelection)),
  garage: sanitizeGarage(load(GARAGE_KEY, { selected: {}, loadouts: {} })),
  selectTank: (nation, tankId) =>
    set((st) => {
      const garage = { ...st.garage, selected: { ...st.garage.selected, [nation]: tankId } };
      save(GARAGE_KEY, garage);
      return { garage };
    }),
  setLoadout: (tankId, modules) =>
    set((st) => {
      const def = findTank(tankId);
      if (!def) return {};
      const garage = { ...st.garage, loadouts: { ...st.garage.loadouts, [tankId]: sanitizeLoadout(modules, def) } };
      save(GARAGE_KEY, garage);
      return { garage };
    }),
  paints: sanitizePaints(load(PAINT_KEY, {})),
  setPaint: (tankId, paint) =>
    set((st) => {
      const paints = { ...st.paints };
      if (paint) paints[tankId] = paint;
      else delete paints[tankId];
      save(PAINT_KEY, paints);
      return { paints };
    }),
  planePaints: sanitizePlanePaints(load(PLANE_PAINT_KEY, {})),
  setPlanePaint: (planeId, paint) =>
    set((st) => {
      const planePaints = { ...st.planePaints };
      const clean = sanitizePlaneCustom(paint);
      if (clean) planePaints[planeId] = clean;
      else delete planePaints[planeId];
      save(PLANE_PAINT_KEY, planePaints);
      return { planePaints };
    }),
  hangar: sanitizeHangar(load(HANGAR_KEY, { selected: {}, loadouts: {} })),
  selectPlane: (nation, planeId) =>
    set((st) => {
      const hangar = { ...st.hangar, selected: { ...st.hangar.selected, [nation]: planeId } };
      save(HANGAR_KEY, hangar);
      return { hangar };
    }),
  setPlaneLoadout: (planeId, items) =>
    set((st) => {
      const def = findPlane(planeId);
      if (!def) return {};
      const hangar = { ...st.hangar, loadouts: { ...st.hangar.loadouts, [planeId]: sanitizePlaneLoadout(items, def) } };
      save(HANGAR_KEY, hangar);
      return { hangar };
    }),
  hud: defaultHud,
  hitMarkers: [],
  feed: [],
  squadHud: [],
  wheel: null,
  callouts: [],
  setSquadHud: (squadHud) => set({ squadHud }),
  tankHud: null,
  setTankHud: (tankHud) => set({ tankHud }),
  planeHud: null,
  setPlaneHud: (planeHud) => set({ planeHud }),
  shotResult: null,
  minimap: null,
  setMinimap: (minimap) => set({ minimap }),
  battle: null,
  setBattle: (battle) => set({ battle }),
  pushShotResult: (text, kind, detail, knockedOut = []) => {
    const id = nextId++;
    set({ shotResult: { id, text, kind, detail, knockedOut } });
    setTimeout(() => set((st) => (st.shotResult?.id === id ? { shotResult: null } : {})), 2200);
  },
  setWheel: (wheel) => set({ wheel }),
  pushCallout: (speaker, text) => {
    const id = nextId++;
    set((st) => ({ callouts: [...st.callouts.slice(-2), { id, speaker, text }] }));
    setTimeout(() => set((st) => ({ callouts: st.callouts.filter((x) => x.id !== id) })), 2500);
  },
  setScreen: (screen) => set({ screen, battleResult: null }),
  battleResult: null,
  report: null,
  setReport: (report) => set({ report }),
  setBattleResult: (battleResult) => set({ battleResult }),
  generalOrder: null,
  support: null,
  mission: null,
  chatter: null,
  photoMode: false,
  setPhotoMode: (photoMode) => set({ photoMode }),
  setChatter: (chatter) => set({ chatter }),
  setMission: (mission) => {
    if (get().mission !== mission) set({ mission });
  },
  setSupport: (support) => {
    const p = get().support;
    if (p && support && p.selected === support.selected && p.left === support.left) return;
    set({ support });
  },
  setGeneralOrder: (generalOrder) => set({ generalOrder }),
  setPaused: (paused) => set({ paused }),
  hangarOpen: false,
  setHangarOpen: (hangarOpen) => set({ hangarOpen }),
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
  updateSettings: (s) =>
    set((st) => {
      const settings = { ...st.settings, ...s };
      save(SETTINGS_KEY, settings);
      return { settings };
    }),
  updateSelection: (s) =>
    set((st) => {
      const selection = { ...st.selection, ...s };
      save(SELECTION_KEY, selection);
      return { selection };
    }),
  setHud: (h) => set((st) => ({ hud: { ...st.hud, ...h } })),
  pushHitMarker: (m) => {
    const id = nextId++;
    set((st) => ({ hitMarkers: [...st.hitMarkers.slice(-4), { ...m, id }] }));
    setTimeout(() => set((st) => ({ hitMarkers: st.hitMarkers.filter((x) => x.id !== id) })), m.kill ? 900 : 250);
  },
  pushFeed: (text) => {
    const id = nextId++;
    set((st) => ({ feed: [...st.feed.slice(-5), { id, text }] }));
    setTimeout(() => set((st) => ({ feed: st.feed.filter((x) => x.id !== id) })), 4000);
  },
}));
