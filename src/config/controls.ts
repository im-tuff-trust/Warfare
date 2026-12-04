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
  | "zoomOut";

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
};
