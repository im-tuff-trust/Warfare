/** Logical actions the game understands. Input.ts maps physical keys to these. */
export type Action =
  | "moveForward"
  | "moveBack"
  | "moveLeft"
  | "moveRight"
  | "sprint"
  | "jump"
  | "crouch"
  | "prone"
  | "reload"
  | "grenade"
  | "smoke"
  | "interact"
  | "orderWheel"
  | "toggleView"
  | "medkit"
  | "binoculars"
  | "squadWheel"
  | "soldier1"
  | "soldier2"
  | "soldier3"
  | "soldier4"
  | "soldier5"
  | "soldier6"
  | "orderTakeCover"
  | "orderHold"
  | "orderFire"
  | "orderFollow"
  | "orderRush"
  | "hatch"
  | "repair"
  | "pause"
  | "rescue"
  | "zoomIn"
  | "zoomOut"
  | "interior"
  | "radioSelect"
  | "radio"
  | "photo"
  | "shiftLock"
  | "photoShot";

/** Default key bindings, as KeyboardEvent.code values. */
export const DEFAULT_BINDINGS: Record<Action, string[]> = {
  moveForward: ["KeyW", "ArrowUp"],
  moveBack: ["KeyS", "ArrowDown"],
  moveLeft: ["KeyA", "ArrowLeft"],
  moveRight: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"],
  jump: ["Space"],
  crouch: ["KeyC"],
  prone: ["KeyZ"],
  reload: ["KeyR"],
  grenade: ["KeyG"],
  smoke: ["KeyT"],
  interact: ["KeyE"],
  orderWheel: ["KeyQ"],
  toggleView: ["KeyV"],
  medkit: ["KeyH"],
  binoculars: ["KeyB"],
  repair: ["KeyF"],
  squadWheel: ["Tab"],
  soldier1: ["Digit1"],
  soldier2: ["Digit2"],
  soldier3: ["Digit3"],
  soldier4: ["Digit4"],
  soldier5: ["Digit5"],
  soldier6: ["Digit6"],
  orderTakeCover: ["F1"],
  orderHold: ["F2"],
  orderFire: ["F3"],
  orderFollow: ["F4"],
  orderRush: ["F5"],
  hatch: ["KeyX"],
  pause: ["Escape", "KeyP"],
  rescue: ["KeyY"],
  zoomIn: ["Equal", "NumpadAdd"],
  zoomOut: ["Minus", "NumpadSubtract"],
  interior: ["KeyI"],
  radioSelect: ["KeyJ"],
  radio: ["KeyK"],
  photo: ["KeyO"],
  shiftLock: ["KeyL"],
  photoShot: ["Enter"],
};

/** What each action is called in the key-binding menu. */
export const ACTION_LABELS: Record<Action, string> = {
  moveForward: "Move forward / throttle up",
  moveBack: "Move back / throttle down",
  moveLeft: "Move left",
  moveRight: "Move right",
  sprint: "Sprint",
  jump: "Jump / bomb / climb",
  crouch: "Crouch",
  prone: "Prone",
  reload: "Reload",
  grenade: "Grenade / gear",
  smoke: "Smoke",
  interact: "Interact / enter vehicle",
  orderWheel: "Order wheel",
  toggleView: "Toggle view",
  medkit: "Medkit",
  binoculars: "Binoculars / bail out (hold)",
  repair: "Repair / flaps",
  squadWheel: "Squad wheel",
  soldier1: "Soldier 1",
  soldier2: "Soldier 2",
  soldier3: "Soldier 3",
  soldier4: "Soldier 4",
  soldier5: "Soldier 5",
  soldier6: "Soldier 6",
  orderTakeCover: "Order: take cover",
  orderHold: "Order: hold",
  orderFire: "Order: fire at will",
  orderFollow: "Order: follow",
  orderRush: "Order: rush",
  hatch: "Hatch",
  pause: "Pause",
  rescue: "Call rescue helicopter",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  interior: "Walk around inside your vehicle",
  radioSelect: "Radio: choose fire support",
  radio: "Radio: call fire support at crosshair",
  photo: "Photo mode (free camera, battle frozen)",
  shiftLock: "Shift lock on / off (or tap Shift standing still)",
  photoShot: "Photo mode: save picture",
};

const BINDINGS_KEY = "ca44.bindings.v1";

function loadBindings(): Record<Action, string[]> {
  const out = Object.fromEntries(Object.entries(DEFAULT_BINDINGS).map(([a, c]) => [a, [...c]])) as Record<Action, string[]>;
  try {
    const saved = JSON.parse(localStorage.getItem(BINDINGS_KEY) ?? "{}") as Partial<Record<Action, unknown>>;
    for (const a of Object.keys(out) as Action[]) {
      const v = saved[a];
      if (Array.isArray(v) && v.length && v.every((c) => typeof c === "string" && c.length < 32)) out[a] = v as string[];
    }
  } catch {
    /* no storage, or junk in it: defaults */
  }
  return out;
}

/** The live key bindings (README §10 settings: key bindings). Input reads these when a game starts. */
export const BINDINGS: Record<Action, string[]> = loadBindings();

function saveBindings() {
  try {
    localStorage.setItem(BINDINGS_KEY, JSON.stringify(BINDINGS));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Bind `code` as the action's main key (any second key stays). The key is taken off whatever
 * else used it, so one key never does two things by accident.
 */
export function setBinding(action: Action, code: string) {
  for (const a of Object.keys(BINDINGS) as Action[]) if (a !== action) BINDINGS[a] = BINDINGS[a].filter((c) => c !== code);
  const rest = BINDINGS[action].slice(1).filter((c) => c !== code);
  BINDINGS[action] = [code, ...rest];
  saveBindings();
}

export function resetBindings() {
  for (const a of Object.keys(DEFAULT_BINDINGS) as Action[]) BINDINGS[a] = [...DEFAULT_BINDINGS[a]];
  saveBindings();
}

/** "KeyW" → "W", "ShiftLeft" → "L-Shift", "Digit1" → "1". */
export function keyLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`;
  if (code.startsWith("Arrow")) return `${code.slice(5)} arrow`;
  const m = code.match(/^(Shift|Control|Alt|Meta)(Left|Right)$/);
  if (m) return `${m[2] === "Left" ? "L" : "R"}-${m[1] === "Control" ? "Ctrl" : m[1]}`;
  return { Equal: "=", Minus: "-", Space: "Space", Escape: "Esc" }[code] ?? code;
}
