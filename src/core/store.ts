import { create } from "zustand";
import type { NationId } from "../data/nations";
import type { RoleId } from "../data/roles";
import type { FireMode } from "../data/weapons";
import type { TankHudState } from "../systems/tank";

/**
 * Shared state between React UI and the game loop.
 * The game pushes HUD snapshots here at a throttled rate; the UI never drives simulation directly
 * except through `pendingCommands`-style setters (input → commands → simulation).
 */

export type Screen = "menu" | "loading" | "playing";
export type Stance = "stand" | "crouch" | "prone";

export interface Settings {
  mouseSensitivity: number;
  invertY: boolean;
  graphics: "low" | "medium" | "high";
  volume: number;
  flightControls: "mouse" | "direct";
}

export interface SquadSlotSelection {
  role: RoleId;
  fireMode: FireMode;
}

export interface Selection {
  nation: NationId;
  /** Commander first, then up to SQUAD_MAX_MEMBERS soldiers. */
  squad: SquadSlotSelection[];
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
  thirdPerson: boolean;
  spreadDeg: number;
  medkits: number;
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
  mode: "infantry" | "tank";
  /** Standing next to an enterable tank (show "E: enter"). */
  nearTank: boolean;
}

export interface TankHud extends TankHudState {
  view: "commander" | "gunner" | "inside";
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
  kind: "self" | "squad" | "tank" | "enemy" | "enemyTank";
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
};

export const DEFAULT_SQUAD: SquadSlotSelection[] = [
  { role: "regular", fireMode: "semi" },
  { role: "regular", fireMode: "auto" },
  { role: "heavy", fireMode: "auto" },
  { role: "recon", fireMode: "semi" },
  { role: "light", fireMode: "auto" },
  { role: "heavy", fireMode: "semi" },
];

const defaultSelection: Selection = { nation: "usa", squad: DEFAULT_SQUAD };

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
  thirdPerson: true,
  spreadDeg: 0,
  medkits: 1,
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
  nearTank: false,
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
  shotResult: ShotResult | null;
  minimap: MinimapState | null;
  setMinimap: (m: MinimapState | null) => void;
  pushShotResult: (text: string, kind: ShotResult["kind"], detail: string, knockedOut?: string[]) => void;
  setWheel: (w: WheelState | null) => void;
  pushCallout: (speaker: string, text: string) => void;
  setScreen: (s: Screen) => void;
  setPaused: (p: boolean) => void;
  setPointerLocked: (p: boolean) => void;
  updateSettings: (s: Partial<Settings>) => void;
  updateSelection: (s: Partial<Selection>) => void;
  setHud: (h: Partial<HudState>) => void;
  pushHitMarker: (m: Omit<HitMarker, "id">) => void;
  pushFeed: (text: string) => void;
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
  return { nation: nations.includes(s.nation) ? s.nation : "usa", squad };
}

let nextId = 1;

export const useGameStore = create<GameStore>((set) => ({
  screen: "menu",
  paused: false,
  pointerLocked: false,
  settings: load(SETTINGS_KEY, defaultSettings),
  selection: sanitizeSelection(load(SELECTION_KEY, defaultSelection)),
  hud: defaultHud,
  hitMarkers: [],
  feed: [],
  squadHud: [],
  wheel: null,
  callouts: [],
  setSquadHud: (squadHud) => set({ squadHud }),
  tankHud: null,
  setTankHud: (tankHud) => set({ tankHud }),
  shotResult: null,
  minimap: null,
  setMinimap: (minimap) => set({ minimap }),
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
  setScreen: (screen) => set({ screen }),
  setPaused: (paused) => set({ paused }),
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
