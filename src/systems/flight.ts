import * as THREE from "three";

/**
 * Arcade-leaning flight model (README §5.4): thrust, drag, gravity along the flight path, lift
 * that falls off below stall speed, control authority that grows with airspeed, ground roll,
 * takeoff and landing checks. No rendering or physics engine — unit tested.
 *
 * Frame: the plane's nose is local -Z, up is +Y, right wing is +X (Three.js convention).
 */

export interface FlightParams {
  /** m/s */
  topSpeed: number;
  stallSpeed: number;
  /** rad/s at full authority */
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  /** Climb rate at full throttle (m/s): sets spare thrust. */
  climbRate: number;
  /** Seconds of fuel at full throttle. */
  fuelSec: number;
  /** Height of the fuselage above the ground when sitting on the gear (m). */
  gearHeight: number;
  gravity: number;
}

/** Damage / loadout effects on the model (1 = normal). */
export interface FlightMods {
  enginePower: number;
  liftMult: number;
  pitchMult: number;
  yawMult: number;
  rollMult: number;
  /** Constant roll input from a damaged wing (-1..1, + = right wing drops). */
  rollBias: number;
  /** Extra drag fraction (e.g. bombs, damage). */
  dragAdd: number;
  /** Extra mass fraction from payload: less climb and acceleration. */
  weightAdd: number;
  /** Extra fuel use (leak), fraction of full-throttle burn per second. */
  fuelLeak: number;
  gearWorks: boolean;
}

export const NO_MODS: FlightMods = {
  enginePower: 1,
  liftMult: 1,
  pitchMult: 1,
  yawMult: 1,
  rollMult: 1,
  rollBias: 0,
  dragAdd: 0,
  weightAdd: 0,
  fuelLeak: 0,
  gearWorks: true,
};

export interface FlightState {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  /** Airspeed along the nose, m/s. */
  speed: number;
  /** Extra downward velocity from missing lift, m/s. */
  sink: number;
  throttle: number;
  fuel: number;
  onGround: boolean;
  gearDown: boolean;
  flaps: boolean;
  engineOn: boolean;
}

export interface FlightControls {
  /** -1..1, + = nose up */
  pitch: number;
  /** -1..1, + = roll right */
  roll: number;
  /** -1..1, + = yaw right */
  yaw: number;
  /** -1..1 throttle change per second */
  throttle: number;
}

export type TouchdownKind = "landed" | "hard" | "belly" | "crash";

export interface FlightEvents {
  touchdown?: { kind: TouchdownKind; verticalSpeed: number; speed: number };
  liftoff?: boolean;
}

export function createFlightState(pos: THREE.Vector3Like, yaw: number, p: FlightParams, airborne = false, speed = 0): FlightState {
  return {
    pos: new THREE.Vector3(pos.x, airborne ? pos.y : p.gearHeight, pos.z),
    quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, "YXZ")),
    speed,
    sink: 0,
    throttle: airborne ? 0.8 : 0,
    fuel: p.fuelSec,
    onGround: !airborne,
    gearDown: !airborne,
    flaps: false,
    engineOn: true,
  };
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const tmpQ = new THREE.Quaternion();

export function forwardOf(q: THREE.Quaternion, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(0, 0, -1).applyQuaternion(q);
}

export function upOf(q: THREE.Quaternion, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(0, 1, 0).applyQuaternion(q);
}

export function rightOf(q: THREE.Quaternion, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(1, 0, 0).applyQuaternion(q);
}

/** Bank angle (rad, + = right wing down) and pitch angle (rad, + = nose up). */
export function attitude(q: THREE.Quaternion): { pitch: number; bank: number; heading: number } {
  const f = forwardOf(q);
  const r = rightOf(q);
  return { pitch: Math.asin(Math.max(-1, Math.min(1, f.y))), bank: Math.asin(Math.max(-1, Math.min(1, -r.y))), heading: Math.atan2(-f.x, -f.z) };
}

export function stallSpeedOf(s: FlightState, p: FlightParams, m: FlightMods): number {
  return (p.stallSpeed * (s.flaps ? 0.8 : 1)) / Math.sqrt(Math.max(0.2, m.liftMult)) * Math.sqrt(1 + m.weightAdd);
}

/** Fraction of weight the wings carry (0 at rest, 1 at and above stall speed). */
export function liftFraction(speed: number, stall: number): number {
  return Math.max(0, Math.min(1, (speed / stall) ** 2));
}

/** Advance the flight model. `groundY` is the terrain height under the plane. */
export function stepFlight(s: FlightState, c: FlightControls, p: FlightParams, m: FlightMods, dt: number, groundY = 0): FlightEvents {
  const ev: FlightEvents = {};
  s.throttle = Math.max(0, Math.min(1, s.throttle + c.throttle * dt * 0.7));
  if (s.fuel <= 0) s.engineOn = false;
  const power = s.engineOn ? s.throttle * m.enginePower : 0;
  s.fuel = Math.max(0, s.fuel - (s.engineOn ? (0.25 + 0.75 * s.throttle) * dt : 0) - m.fuelLeak * p.fuelSec * dt);

  const g = p.gravity;
  const fwd = forwardOf(s.quat);
  // Max thrust: enough to climb at climbRate at ~70% of top speed, and drag balances it at top speed.
  const weight = 1 + m.weightAdd;
  const thrustMax = (g * p.climbRate) / (0.7 * p.topSpeed) + g * 0.35;
  const k = thrustMax / (p.topSpeed * p.topSpeed);
  const drag = k * s.speed * s.speed * (1 + (s.flaps ? 0.5 : 0) + (s.gearDown ? 0.12 : 0) + m.dragAdd);
  const thrust = (thrustMax * power) / weight;
  const stall = stallSpeedOf(s, p, m);
  const lift = liftFraction(s.speed, stall);

  if (!s.onGround) {
    s.speed += (thrust - drag - g * fwd.y) * dt;
    s.speed = Math.max(0, s.speed);

    // Lift: what the wings don't carry becomes sink. Banking steeply carries less.
    const up = upOf(s.quat);
    const support = lift * (up.y > 0 ? 0.55 + 0.45 * up.y : 0.4);
    s.sink += g * (1 - Math.min(1, support)) * dt;
    s.sink *= 1 - Math.min(1, dt * 2.5 * lift);
    s.sink = Math.max(0, Math.min(60, s.sink));

    // Controls: authority grows with airspeed.
    const auth = Math.max(0.15, Math.min(1, s.speed / (stall * 1.4)));
    const pitch = c.pitch * p.pitchRate * m.pitchMult * auth;
    const roll = Math.max(-1, Math.min(1, c.roll + m.rollBias)) * p.rollRate * m.rollMult * auth;
    const yaw = c.yaw * p.yawRate * m.yawMult * auth;
    s.quat.multiply(tmpQ.setFromAxisAngle(X, pitch * dt));
    s.quat.multiply(tmpQ.setFromAxisAngle(Z, -roll * dt));
    s.quat.multiply(tmpQ.setFromAxisAngle(Y, -yaw * dt));
    // A banked plane slips into a turn (arcade coupling so banking alone turns gently).
    const bank = attitude(s.quat).bank;
    s.quat.premultiply(tmpQ.setFromAxisAngle(Y, -Math.sin(bank) * 0.35 * auth * dt));
    // Stalled: the nose falls toward the flight path.
    if (lift < 1) {
      const nose = forwardOf(s.quat);
      const down = new THREE.Vector3(nose.x, 0, nose.z);
      if (down.lengthSq() < 1e-6) down.set(0, 0, -1);
      down.normalize().y = -1.2;
      const axis = new THREE.Vector3().crossVectors(nose, down.normalize());
      if (axis.lengthSq() > 1e-6) s.quat.premultiply(tmpQ.setFromAxisAngle(axis.normalize(), (1 - lift) * 1.2 * dt));
    }
    s.quat.normalize();

    const vel = forwardOf(s.quat).multiplyScalar(s.speed);
    vel.y -= s.sink;
    s.pos.addScaledVector(vel, dt);

    const floor = groundY + p.gearHeight;
    if (s.pos.y <= floor) {
      s.pos.y = floor;
      const vs = Math.max(0, -vel.y);
      const { bank: b, pitch: pt } = attitude(s.quat);
      let kind: TouchdownKind;
      if (vs > 12 || Math.abs(b) > 0.6 || pt < -0.35 || (vs > 6 && s.speed > p.topSpeed * 0.6)) kind = "crash";
      else if (!s.gearDown || !m.gearWorks) kind = "belly";
      else if (vs > 4.5 || Math.abs(b) > 0.26 || pt < -0.08) kind = "hard";
      else kind = "landed";
      ev.touchdown = { kind, verticalSpeed: vs, speed: s.speed };
      s.onGround = true;
      s.sink = 0;
      levelOnGround(s);
    }
  } else {
    // Rolling on the ground: thrust and drag plus rolling resistance; brakes at idle.
    const belly = !s.gearDown || !m.gearWorks;
    const friction = belly ? 7 : s.throttle < 0.05 ? 3.5 : 0.25;
    s.speed += (thrust - drag) * dt;
    s.speed = Math.max(0, s.speed - friction * dt);
    // Steering on the ground with rudder (and a little with roll input).
    const steer = (c.yaw + c.roll * 0.3) * Math.min(1, 0.4 + s.speed / 20) * 0.7;
    s.quat.premultiply(tmpQ.setFromAxisAngle(Y, -steer * dt));
    // Rotate for takeoff: nose-up input once fast enough.
    const { pitch: pt, heading } = attitude(s.quat);
    let newPitch: number;
    if (lift >= 0.85 && c.pitch > 0.1) newPitch = Math.min(0.3, pt + c.pitch * p.pitchRate * 0.5 * dt);
    else newPitch = Math.max(0, pt - 0.6 * dt);
    s.quat.setFromEuler(new THREE.Euler(newPitch, heading, 0, "YXZ"));
    s.pos.addScaledVector(forwardOf(s.quat).setY(0).normalize(), s.speed * dt);
    s.pos.y = groundY + p.gearHeight;
    if (lift >= 1 && newPitch > 0.06 && !belly) {
      s.onGround = false;
      ev.liftoff = true;
    }
  }
  return ev;
}

function levelOnGround(s: FlightState) {
  const { heading } = attitude(s.quat);
  s.quat.setFromEuler(new THREE.Euler(0, heading, 0, "YXZ"));
}

/**
 * Mouse-aim instructor (README §5.4 "plane steers toward the cursor"): turns a desired world
 * direction into stick inputs — roll into the turn and pull, or level the wings when close.
 */
export function mouseAimControls(q: THREE.Quaternion, target: THREE.Vector3): { pitch: number; roll: number; yaw: number } {
  const local = target.clone().normalize().applyQuaternion(q.clone().invert());
  const angleOff = Math.acos(Math.max(-1, Math.min(1, -local.z)));
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const yaw = clamp(local.x * 4);
  const pitch = clamp(local.y * 5);
  const aggressiveRoll = clamp(local.x * 5);
  // Right wing high (right.y > 0) → roll right to level.
  const wingsLevelRoll = clamp(rightOf(q).y * 2.5);
  const t = Math.max(0, Math.min(1, angleOff / (10 * (Math.PI / 180))));
  // Behind us: pull hard rather than wobble.
  const behind = local.z > 0;
  return { pitch: behind ? 1 : pitch, roll: wingsLevelRoll + (aggressiveRoll - wingsLevelRoll) * t, yaw };
}
