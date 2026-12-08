import { describe, expect, it } from "vitest";
import type { Action } from "../src/config/controls";
import type { InfantryCameraRig } from "../src/core/Camera";
import type { Input } from "../src/core/Input";
import { ShiftLock } from "../src/core/shiftLock";

/** A fake keyboard: which actions are held, pressed, or tapped this frame. */
function keys(state: { down?: Action[]; pressed?: Action[]; tapped?: Action[] }) {
  return {
    isDown: (a: Action) => !!state.down?.includes(a),
    pressedThisFrame: (a: Action) => !!state.pressed?.includes(a),
    tappedThisFrame: (a: Action) => !!state.tapped?.includes(a),
  } as unknown as Input;
}
const rig = () => ({ thirdPerson: true, shiftLock: true, yaw: 0 }) as InfantryCameraRig;
const intent = (yaw = 0) => ({ yaw, pitch: 0.2, moveX: 0, moveZ: 0, aim: false, trigger: false, binoculars: false });

describe("shift lock", () => {
  it("toggles with its own key", () => {
    const s = new ShiftLock();
    const r = rig();
    expect(s.input(keys({ pressed: ["shiftLock"] }), r, true)).toBe(false);
    expect(r.shiftLock).toBe(false);
    expect(s.input(keys({ pressed: ["shiftLock"] }), r, true)).toBe(true);
  });

  it("a clean tap of Shift toggles; letting go of Shift as you stop running doesn't", () => {
    const s = new ShiftLock();
    const r = rig();
    s.input(keys({ pressed: ["sprint"] }), r, true);
    expect(s.input(keys({ tapped: ["sprint"] }), r, true)).toBe(false);
    // Sprinting: Shift and W held together, both let go at once.
    s.input(keys({ pressed: ["sprint"], down: ["sprint", "moveForward"] }), r, true);
    expect(s.input(keys({ tapped: ["sprint"] }), r, true)).toBeNull();
    expect(r.shiftLock).toBe(false);
  });

  it("does nothing in first person or in a vehicle", () => {
    const s = new ShiftLock();
    const r = rig();
    expect(s.input(keys({ pressed: ["shiftLock"] }), r, false)).toBeNull();
    r.thirdPerson = false;
    expect(s.input(keys({ pressed: ["shiftLock"] }), r, true)).toBeNull();
    expect(r.shiftLock).toBe(true);
  });

  it("locked: the soldier faces the aim at once", () => {
    const s = new ShiftLock();
    const i = intent(1.2);
    s.apply(i, rig(), 0, true);
    expect(i.yaw).toBe(1.2);
    expect(i.pitch).toBe(0.2);
  });

  it("free: he turns to run where you steer, then swings back (not snaps) when locked again", () => {
    const s = new ShiftLock();
    const r = rig();
    r.shiftLock = false;
    // Camera looking north (yaw 0), pressing D: he turns toward the right, running forward.
    let body = 0;
    for (let k = 0; k < 60; k++) {
      const i = { ...intent(0), moveX: 1 };
      s.apply(i, r, body, true);
      body = i.yaw;
      expect(i.moveX).toBe(0);
      expect(i.pitch).toBe(0);
    }
    expect(body).toBeCloseTo(-Math.PI / 2, 1);
    r.shiftLock = true;
    const first = intent(0);
    s.apply(first, r, body, true);
    expect(first.yaw).toBeGreaterThan(body);
    expect(first.yaw).toBeLessThan(0);
    for (let k = 0; k < 60; k++) {
      const i = intent(0);
      s.apply(i, r, body, true);
      body = i.yaw;
    }
    expect(body).toBeCloseTo(0, 5);
  });

  it("aiming in the free camera snaps him to the aim so the shot goes true", () => {
    const s = new ShiftLock();
    const r = rig();
    r.shiftLock = false;
    const i = { ...intent(0.8), aim: true };
    s.apply(i, r, -1, true);
    expect(i.yaw).toBe(0.8);
  });
});
