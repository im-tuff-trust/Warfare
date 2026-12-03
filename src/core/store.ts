import { create } from "zustand";
import type { NationId } from "../data/nations";
import type { RoleId } from "../data/roles";
import type { FireMode } from "../data/weapons";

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

export interface Selection {
  nation: NationId;
  role: RoleId;
  fireMode: FireMode;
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
  fps: number;
  respawnIn: number;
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
const SELECTION_KEY = "ca44.selection.v1";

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

const defaultSelection: Selection = { nation: "usa", role: "regular", fireMode: "semi" };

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
  fps: 0,
  respawnIn: 0,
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
  setScreen: (s: Screen) => void;
  setPaused: (p: boolean) => void;
  setPointerLocked: (p: boolean) => void;
  updateSettings: (s: Partial<Settings>) => void;
  updateSelection: (s: Partial<Selection>) => void;
  setHud: (h: Partial<HudState>) => void;
  pushHitMarker: (m: Omit<HitMarker, "id">) => void;
  pushFeed: (text: string) => void;
}

let nextId = 1;

export const useGameStore = create<GameStore>((set) => ({
  screen: "menu",
  paused: false,
  pointerLocked: false,
  settings: load(SETTINGS_KEY, defaultSettings),
  selection: load(SELECTION_KEY, defaultSelection),
  hud: defaultHud,
  hitMarkers: [],
  feed: [],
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
