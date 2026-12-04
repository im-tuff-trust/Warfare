import { DEFAULT_BINDINGS, type Action } from "../config/controls";

/**
 * Keyboard/mouse → logical actions. The simulation only reads actions, never raw keys,
 * which keeps input → commands → simulation separate (README §2, future networking).
 */
export class Input {
  private keys = new Set<string>();
  private pressedEdges = new Set<string>();
  private releasedEdges = new Set<string>();
  /** Edges consumed once per rendered frame (UI-level actions), independent of sim ticks. */
  private framePressed = new Set<string>();
  private frameReleased = new Set<string>();
  private codeToActions = new Map<string, Action[]>();
  private mouseButtons = new Set<number>();
  private mousePressedEdges = new Set<number>();
  private mouseDX = 0;
  private mouseDY = 0;
  private wheel = 0;
  private wheelEdge = 0;
  pointerLocked = false;
  onPointerLockChange?: (locked: boolean) => void;

  constructor(private element: HTMLElement) {
    for (const [action, codes] of Object.entries(DEFAULT_BINDINGS) as [Action, string[]][]) {
      for (const code of codes) {
        const list = this.codeToActions.get(code) ?? [];
        list.push(action);
        this.codeToActions.set(code, list);
      }
    }
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    element.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    element.addEventListener("wheel", this.onWheel, { passive: true });
    element.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", this.onLockChange);
  }

  dispose() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.element.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.element.removeEventListener("wheel", this.onWheel);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  requestLock() {
    if (!this.pointerLocked) {
      const p = this.element.requestPointerLock() as unknown;
      if (p instanceof Promise) p.catch(() => undefined);
    }
  }

  /** Is any key bound to this action held? */
  isDown(action: Action): boolean {
    for (const code of DEFAULT_BINDINGS[action]) if (this.keys.has(code)) return true;
    return false;
  }

  /** Was this action pressed since the last tick? */
  wasPressed(action: Action): boolean {
    for (const code of DEFAULT_BINDINGS[action]) if (this.pressedEdges.has(code)) return true;
    return false;
  }

  wasReleased(action: Action): boolean {
    for (const code of DEFAULT_BINDINGS[action]) if (this.releasedEdges.has(code)) return true;
    return false;
  }

  /** Pressed since the last rendered frame (for frame-level actions like wheels and view toggle). */
  pressedThisFrame(action: Action): boolean {
    for (const code of DEFAULT_BINDINGS[action]) if (this.framePressed.has(code)) return true;
    return false;
  }

  releasedThisFrame(action: Action): boolean {
    for (const code of DEFAULT_BINDINGS[action]) if (this.frameReleased.has(code)) return true;
    return false;
  }

  private downAt = new Map<string, number>();
  private prevDownAt = new Map<string, number>();

  /** Pressed this tick, and the press before it came less than `maxSec` earlier (timed from the key events). */
  doubleTapped(action: Action, maxSec: number): boolean {
    for (const code of DEFAULT_BINDINGS[action])
      if (this.pressedEdges.has(code) && (this.downAt.get(code) ?? 0) - (this.prevDownAt.get(code) ?? -1e9) < maxSec * 1000) return true;
    return false;
  }
  private heldMs = new Map<string, number>();

  /** Released this frame after being held for less than `maxSec` (a tap), timed from the key events. */
  tappedThisFrame(action: Action, maxSec: number): boolean {
    for (const code of DEFAULT_BINDINGS[action]) if (this.frameReleased.has(code) && (this.heldMs.get(code) ?? 1e9) < maxSec * 1000) return true;
    return false;
  }

  /** Call at the end of each rendered frame. */
  endFrame() {
    this.framePressed.clear();
    this.frameReleased.clear();
  }

  /** 0 = left, 2 = right. */
  mouseDown(button: number): boolean {
    return this.mouseButtons.has(button);
  }

  mousePressed(button: number): boolean {
    return this.mousePressedEdges.has(button);
  }

  /** Mouse wheel steps since last tick (+1 down / -1 up). */
  wheelSteps(): number {
    return this.wheelEdge;
  }

  /** Consumed once per rendered frame for camera look. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  /** Clear one-shot edges. Call after each simulation tick. */
  endTick() {
    this.pressedEdges.clear();
    this.releasedEdges.clear();
    this.mousePressedEdges.clear();
    this.wheelEdge = 0;
  }

  /** Call once per frame before ticks: collect wheel into an edge. */
  beginFrame() {
    if (this.wheel !== 0) {
      this.wheelEdge += Math.sign(this.wheel);
      this.wheel = 0;
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.codeToActions.has(e.code) && this.pointerLocked) e.preventDefault();
    if (e.code === "Tab" || /^F[1-5]$/.test(e.code)) e.preventDefault();
    if (!this.keys.has(e.code)) {
      this.pressedEdges.add(e.code);
      this.framePressed.add(e.code);
      this.prevDownAt.set(e.code, this.downAt.get(e.code) ?? -1e9);
      this.downAt.set(e.code, e.timeStamp);
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    this.heldMs.set(e.code, e.timeStamp - (this.downAt.get(e.code) ?? -1e9));
    this.releasedEdges.add(e.code);
    this.frameReleased.add(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
    this.mouseButtons.clear();
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.pointerLocked) {
      this.requestLock();
      return;
    }
    this.mouseButtons.add(e.button);
    this.mousePressedEdges.add(e.button);
  };

  private onMouseUp = (e: MouseEvent) => {
    this.mouseButtons.delete(e.button);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.pointerLocked) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.pointerLocked) return;
    this.wheel += e.deltaY;
  };

  private onLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.element;
    if (!this.pointerLocked) {
      this.keys.clear();
      this.mouseButtons.clear();
    }
    this.onPointerLockChange?.(this.pointerLocked);
  };
}
