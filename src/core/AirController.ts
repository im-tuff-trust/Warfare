import { PlaneBrain } from "../ai/planeAI";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { NationId } from "../data/nations";
import { planesOf, type PlaneDef } from "../data/planes";
import type { Effects } from "../render/effects";
import type { Combat } from "../systems/combat";
import { attitude, forwardOf, mouseAimControls } from "../systems/flight";
import type { Soldier } from "../systems/infantry";
import { Plane, emptyPlaneIntent, type PlaneHudState, type PlaneIntent } from "../systems/plane";
import type { Input } from "./Input";
import type { PlaneCustom } from "../data/planePaint";
import type { World } from "./World";

export interface AirstripData {
  runway: { x: number; z: number; length: number; width: number; yaw: number };
  pad: { x: number; z: number; radius: number };
  planeSpawn: { pos: [number, number, number]; yaw: number };
  pilotSpawn: { pos: [number, number, number]; yaw: number };
}

export interface TargetOrbit {
  centre: [number, number, number];
  radius: number;
}

interface PlaneSlot {
  plane: Plane;
  spawn: { pos: THREE.Vector3; yaw: number };
  airborne: boolean;
  orbit?: TargetOrbit;
  respawnIn: number;
  /** AI pilot (enemy planes). */
  brain?: PlaneBrain;
}

export interface PlaneHud extends PlaneHudState {
  /** Normalised screen positions of the aim point and where the guns point. */
  aimScreen: { x: number; y: number } | null;
  noseScreen: { x: number; y: number } | null;
  /** Gyro gunsight: where to aim to hit the nearest enemy plane ahead. */
  leadScreen: { x: number; y: number } | null;
  /** Bearing to the home airstrip relative to the camera heading, degrees (0 = ahead). */
  homeBearingDeg: number;
  homeDistM: number;
  service: number;
  onPad: boolean;
  bail: number;
  freeLook: boolean;
  scheme: "mouse" | "direct";
}

/**
 * Aircraft play (README §5): the player's plane at the airstrip, enemy target planes, the
 * chase camera with mouse-aim, the service pad, and bail-out.
 */
export class AirController {
  readonly slots: PlaneSlot[] = [];
  /** Aim direction (mouse-aim) — where the plane is asked to fly. */
  private aimYaw = 0;
  private aimPitch = 0;
  /** Camera direction while free-looking (C). */
  private lookYaw = 0;
  private lookPitch = 0;
  private freeLook = false;
  /** Direct scheme: virtual stick from mouse movement. */
  private stick = { x: 0, y: 0 };
  private intent: PlaneIntent = emptyPlaneIntent();
  private bailHeld = 0;
  private serviceT = 0;
  private camPos = new THREE.Vector3();
  private camInit = false;
  private input!: Input;
  setInput(i: Input) {
    this.input = i;
  }
  onShotDown?: (p: Plane, attackerId: number, cause: string) => void;
  onEvent?: (p: Plane, text: string) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    private camera: THREE.PerspectiveCamera,
    readonly airstrip: AirstripData | undefined,
  ) {
    if (airstrip) this.drawAirstrip(airstrip);
  }

  /** The player's plane at the airstrip pad. */
  addPlayerPlane(def: PlaneDef, items: readonly string[], paint: PlaneCustom | null = null) {
    const a = this.airstrip;
    if (!a) return;
    const pos = new THREE.Vector3(...a.planeSpawn.pos);
    this.add(new Plane(this.world, this.combat, this.effects, def, 0, pos, a.planeSpawn.yaw, items, false, paint), { pos, yaw: a.planeSpawn.yaw }, false);
  }

  /** Whether the player's plane is stopped on the service pad (the Hangar can refit it). */
  playerOnPad(): boolean {
    const p = this.playerPlaneSlot()?.plane;
    return !!p && p.alive && this.onPad(p);
  }

  /**
   * Hangar refit on the pad (README §5.3 "optionally change loadout"): swap in a new airframe
   * or loadout where the old one stands, fully serviced, with the pilot still aboard.
   */
  refitPlayerPlane(def: PlaneDef, items: readonly string[], paint: PlaneCustom | null = null): Plane | null {
    const slot = this.playerPlaneSlot();
    if (!slot || !this.playerOnPad()) return null;
    const old = slot.plane;
    const same = old.baseDef.id === def.id && old.items.join(",") === items.join(",") && old.paint === paint;
    if (same) return old;
    const pilot = old.occupant;
    old.occupant = null;
    const pos = old.state.pos.clone();
    const yaw = attitude(old.state.quat).heading;
    old.dispose();
    const plane = new Plane(this.world, this.combat, this.effects, def, 0, pos, yaw, items, false, paint);
    plane.onDestroyed = (p, by, cause) => this.onShotDown?.(p, by, cause);
    plane.onEvent = (p, t) => this.onEvent?.(p, t);
    slot.plane = plane;
    if (pilot) plane.mount(pilot);
    this.serviceT = 0;
    return plane;
  }

  /** Enemy target planes circling over the range. */
  addTargets(nation: NationId, orbits: readonly TargetOrbit[]) {
    const roster = planesOf(nation, true);
    orbits.forEach((o, i) => {
      const def = roster[i % roster.length];
      const pos = new THREE.Vector3(o.centre[0] + o.radius, o.centre[1], o.centre[2]);
      // They fight now (M10): the roster's default loadout, an AI pilot, and when shot down a
      // replacement flies in from behind the enemy lines.
      const plane = new Plane(this.world, this.combat, this.effects, def, 1, pos, 0, def.defaultItems, true);
      const back = new THREE.Vector3(o.centre[0], o.centre[1], o.centre[2] - BALANCE.planeAI.respawnBackM);
      this.add(plane, { pos: back, yaw: Math.PI }, true, o);
      const slot = this.slots[this.slots.length - 1];
      plane.aiPilot = true;
      slot.brain = new PlaneBrain(plane, this.world, { centre: new THREE.Vector3(...o.centre), radius: o.radius });
    });
  }

  /**
   * Friendly AI planes (the player's side): they patrol over the front, intercept enemy aircraft
   * and make ground-attack runs on the enemy, and a replacement flies in from behind the friendly
   * lines when one is lost.
   */
  addFriendlies(nation: NationId, orbits: readonly TargetOrbit[]) {
    const roster = planesOf(nation, true);
    const n = BALANCE.planeAI.friendlyCount;
    for (let i = 0; i < n && orbits.length > 0; i++) {
      const o = orbits[i % orbits.length];
      // Skip the plane the player usually flies first so the sky has some variety.
      const def = roster[(i + 1) % roster.length];
      const pos = new THREE.Vector3(o.centre[0] - o.radius, o.centre[1], o.centre[2] + i * 80);
      const plane = new Plane(this.world, this.combat, this.effects, def, 0, pos, Math.PI, def.defaultItems, true);
      const back = new THREE.Vector3(o.centre[0], o.centre[1], o.centre[2] + BALANCE.planeAI.respawnBackM);
      this.add(plane, { pos: back, yaw: 0 }, true, o);
      const slot = this.slots[this.slots.length - 1];
      plane.aiPilot = true;
      slot.brain = new PlaneBrain(plane, this.world, { centre: new THREE.Vector3(...o.centre), radius: o.radius });
    }
  }

  private add(plane: Plane, spawn: { pos: THREE.Vector3; yaw: number }, airborne: boolean, orbit?: TargetOrbit) {
    plane.onDestroyed = (p, by, cause) => this.onShotDown?.(p, by, cause);
    plane.onEvent = (p, t) => this.onEvent?.(p, t);
    this.slots.push({ plane, spawn, airborne, orbit, respawnIn: 0 });
  }

  playerPlaneSlot(): PlaneSlot | undefined {
    return this.slots.find((s) => s.plane.team === 0 && !s.brain);
  }

  nearPlane(s: Soldier): Plane | null {
    return this.slots.map((x) => x.plane).find((p) => p.canEnter(s)) ?? null;
  }

  enter(s: Soldier, p: Plane) {
    p.mount(s);
    const { heading, pitch } = attitude(p.state.quat);
    this.aimYaw = this.lookYaw = heading;
    this.aimPitch = this.lookPitch = pitch;
    this.bailHeld = 0;
    this.camInit = false;
  }

  /** Per-frame mouse movement. */
  look(dx: number, dy: number, sensitivity: number, invertY: boolean, scheme: "mouse" | "direct") {
    const k = 0.0022 * sensitivity;
    const sy = invertY ? -1 : 1;
    this.freeLook = this.input.isDown("crouch");
    if (this.freeLook) {
      this.lookYaw -= dx * k;
      this.lookPitch = Math.max(-1.4, Math.min(1.4, this.lookPitch - dy * k * sy));
      return;
    }
    if (scheme === "direct") {
      this.stick.x = Math.max(-1, Math.min(1, this.stick.x + dx * 0.02));
      this.stick.y = Math.max(-1, Math.min(1, this.stick.y - dy * 0.02 * sy));
      return;
    }
    this.aimYaw -= dx * k;
    this.aimPitch = Math.max(-1.45, Math.min(1.45, this.aimPitch - dy * k * sy));
    this.lookYaw = this.aimYaw;
    this.lookPitch = this.aimPitch;
  }

  private aimDir(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.aimYaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), -Math.cos(this.aimYaw) * Math.cos(this.aimPitch));
  }

  private buildIntent(p: Plane, scheme: "mouse" | "direct"): PlaneIntent {
    const inp = this.input;
    const i = this.intent;
    const yawKeys = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    if (scheme === "mouse") {
      const c = mouseAimControls(p.state.quat, this.aimDir());
      i.pitch = c.pitch;
      i.roll = c.roll;
      i.yaw = yawKeys !== 0 ? yawKeys : c.yaw;
    } else {
      i.pitch = this.stick.y;
      i.roll = this.stick.x;
      i.yaw = yawKeys;
    }
    i.throttle = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    i.fireGuns = inp.mouseDown(0) || inp.mousePressed(0);
    i.fireRockets = inp.mouseDown(2);
    i.dropBomb = inp.wasPressed("jump");
    i.dropMarker = inp.wasPressed("hatch");
    i.toggleGear = inp.wasPressed("grenade");
    i.toggleFlaps = inp.wasPressed("repair");
    return i;
  }

  /**
   * Fixed-step update. Returns the soldier that bailed out this tick (if any) so the Game can
   * hand control back to infantry.
   */
  tick(dt: number, player: Soldier, scheme: "mouse" | "direct"): Soldier | null {
    let bailed: Soldier | null = null;
    const mine = player.vehicle instanceof Plane && player.vehicle.occupant === player ? player.vehicle : null;
    if (mine) {
      mine.update(dt, this.buildIntent(mine, scheme));
      if (scheme === "direct") {
        this.stick.x *= 1 - Math.min(1, dt * 3);
        this.stick.y *= 1 - Math.min(1, dt * 3);
      }
      this.bailHeld = this.input.isDown("binoculars") && mine.occupant ? this.bailHeld + dt : 0;
      if (this.bailHeld >= BALANCE.air.bailHoldSec) {
        this.bailHeld = 0;
        bailed = mine.dismount();
      }
      this.updateService(dt, mine);
    } else this.bailHeld = 0;

    for (const slot of this.slots) {
      const p = slot.plane;
      if (p !== mine) p.update(dt, slot.brain && p.alive ? slot.brain.update(dt) : slot.orbit && p.alive ? this.orbitIntent(p, slot.orbit) : emptyPlaneIntent());
      const ai = p.team === 1 || !!slot.brain;
      if (!p.alive || (ai && !p.occupant && p.state.onGround)) {
        if (slot.respawnIn <= 0) slot.respawnIn = BALANCE.air.targetPlaneRespawnSec;
        slot.respawnIn -= dt;
        if (slot.respawnIn <= 0 && ai) {
          slot.respawnIn = 0;
          p.reset(slot.spawn.pos, slot.spawn.yaw, slot.airborne);
          slot.brain?.reset();
          if (slot.brain) slot.plane.aiPilot = true;
        }
      }
    }
    return bailed;
  }

  /** Target planes fly a lazy circle, leading the point on the circle ahead of them. */
  private orbitIntent(p: Plane, o: TargetOrbit): PlaneIntent {
    const i = emptyPlaneIntent();
    if (p.lost) return i;
    const [cx, cy, cz] = o.centre;
    const pos = p.state.pos;
    const a = Math.atan2(pos.z - cz, pos.x - cx) + 0.45;
    const target = new THREE.Vector3(cx + Math.cos(a) * o.radius, cy, cz + Math.sin(a) * o.radius);
    const c = mouseAimControls(p.state.quat, target.sub(pos));
    i.pitch = c.pitch;
    i.roll = c.roll;
    i.yaw = c.yaw;
    i.throttle = p.state.throttle < 0.75 ? 1 : 0;
    return i;
  }

  /** Stopped on the pad: repair, rearm and refuel (README §5.3). */
  private updateService(dt: number, p: Plane) {
    const a = this.airstrip;
    if (!a || !p.alive) return;
    const onPad = this.onPad(p);
    if (onPad) {
      this.serviceT += dt;
      if (this.serviceT >= BALANCE.air.repairSec) {
        this.serviceT = 0;
        p.service();
        this.onEvent?.(p, "Repaired, rearmed and refuelled");
      }
    } else this.serviceT = 0;
  }

  private onPad(p: Plane): boolean {
    const a = this.airstrip;
    if (!a || !p.state.onGround || p.state.speed > 1.5) return false;
    return Math.hypot(p.state.pos.x - a.pad.x, p.state.pos.z - a.pad.z) < a.pad.radius;
  }

  /** Chase camera behind the aim (mouse) or the nose (direct), free-look with C. */
  updateCamera(dt: number, p: Plane, scheme: "mouse" | "direct") {
    const A = BALANCE.air;
    const st = p.state;
    let dir: THREE.Vector3;
    if (this.freeLook || scheme === "mouse") {
      const yaw = this.freeLook ? this.lookYaw : this.aimYaw;
      const pitch = this.freeLook ? this.lookPitch : this.aimPitch;
      dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    } else {
      dir = forwardOf(st.quat);
      this.aimYaw = Math.atan2(-dir.x, -dir.z);
      this.aimPitch = Math.asin(dir.y);
    }
    if (!this.freeLook) {
      this.lookYaw = this.aimYaw;
      this.lookPitch = this.aimPitch;
    }
    const want = st.pos.clone().addScaledVector(dir, -A.camDist).add(new THREE.Vector3(0, A.camHeight, 0));
    if (want.y < 0.8) want.y = 0.8;
    if (!this.camInit) {
      this.camPos.copy(want);
      this.camInit = true;
    } else this.camPos.lerp(want, Math.min(1, dt * 12));
    this.camera.position.copy(this.camPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(st.pos.clone().addScaledVector(dir, 60));
    const fov = BALANCE.camera.fovDeg + Math.min(10, st.speed / 25);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3);
    this.camera.updateProjectionMatrix();
  }

  private project(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  /** Lead for the nearest enemy plane within the sight's cone and range. */
  private leadPoint(p: Plane): { x: number; y: number } | null {
    const fwd = forwardOf(p.state.quat);
    const muzzle = (p.def.guns[0]?.gun.muzzleVelocity ?? 800) + p.state.speed;
    let best: Plane | null = null;
    let bestD: number = BALANCE.air.gunRangeM;
    for (const s of this.slots) {
      const t = s.plane;
      if (t === p || t.team === p.team || !t.alive) continue;
      const to = t.state.pos.clone().sub(p.state.pos);
      const d = to.length();
      if (d < bestD && to.normalize().dot(fwd) > Math.cos((35 * Math.PI) / 180)) {
        best = t;
        bestD = d;
      }
    }
    if (!best) return null;
    // Two passes: time of flight to the predicted point.
    const aim = best.state.pos.clone();
    for (let i = 0; i < 2; i++) aim.copy(best.state.pos).addScaledVector(best.velocity, aim.distanceTo(p.state.pos) / muzzle);
    return this.project(aim);
  }

  hud(p: Plane, scheme: "mouse" | "direct"): PlaneHud {
    const st = p.state;
    const a = this.airstrip;
    const aim = st.pos.clone().addScaledVector(this.aimDir(), 500);
    const nose = st.pos.clone().addScaledVector(forwardOf(st.quat), BALANCE.air.gunConvergenceM);
    let bearing = 0;
    let dist = 0;
    if (a) {
      const camFwd = new THREE.Vector3();
      this.camera.getWorldDirection(camFwd);
      const camYaw = Math.atan2(-camFwd.x, -camFwd.z);
      const toHome = Math.atan2(-(a.pad.x - st.pos.x), -(a.pad.z - st.pos.z));
      bearing = ((((toHome - camYaw) * 180) / Math.PI + 540) % 360) - 180;
      dist = Math.hypot(a.pad.x - st.pos.x, a.pad.z - st.pos.z);
    }
    return {
      ...p.hud(),
      aimScreen: scheme === "mouse" ? this.project(aim) : null,
      noseScreen: this.project(nose),
      leadScreen: p.spec.gunsight ? this.leadPoint(p) : null,
      homeBearingDeg: -bearing,
      homeDistM: dist,
      service: this.serviceT / BALANCE.air.repairSec,
      onPad: this.onPad(p),
      bail: this.bailHeld / BALANCE.air.bailHoldSec,
      freeLook: this.freeLook,
      scheme,
    };
  }

  /** Redeploy: the player's plane is replaced at the pad. */
  resetPlayerPlane() {
    const s = this.playerPlaneSlot();
    if (s) s.plane.reset(s.spawn.pos, s.spawn.yaw, false);
  }

  /** Runway, pad, hangars and a windsock (no colliders on the flat surfaces). */
  private drawAirstrip(a: AirstripData) {
    const scene = this.world.scene;
    const r = a.runway;
    const runway = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.length), new THREE.MeshStandardMaterial({ color: 0x5f5d55, roughness: 1 }));
    runway.rotation.x = -Math.PI / 2;
    runway.rotation.z = r.yaw;
    runway.position.set(r.x, 0.03, r.z);
    runway.receiveShadow = true;
    scene.add(runway);
    // Centre line dashes.
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xe8e4d4 });
    for (let z = -r.length / 2 + 20; z < r.length / 2 - 20; z += 40) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(1, 16), dashMat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(r.x, 0.05, r.z + z);
      scene.add(d);
    }
    const pad = new THREE.Mesh(new THREE.CircleGeometry(a.pad.radius, 40), new THREE.MeshStandardMaterial({ color: 0x6d6a5e, roughness: 1 }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(a.pad.x, 0.04, a.pad.z);
    scene.add(pad);
    const ring = new THREE.Mesh(new THREE.RingGeometry(a.pad.radius - 1, a.pad.radius, 48), new THREE.MeshBasicMaterial({ color: 0xd8c25a }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(a.pad.x, 0.06, a.pad.z);
    scene.add(ring);
    // Hangars beside the pad.
    const hangarMat = new THREE.MeshStandardMaterial({ color: 0x7a7565, roughness: 0.9 });
    for (const dx of [-75, 75]) {
      this.world.addStaticBox({ x: a.pad.x + dx, y: 5, z: a.pad.z + 10 }, { x: 30, y: 10, z: 26 }, hangarMat);
    }
    // Windsock.
    this.world.addStaticBox({ x: a.pad.x + 45, y: 4, z: a.pad.z - 30 }, { x: 0.3, y: 8, z: 0.3 }, hangarMat);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3, 8, 1, true).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe46a2a, side: THREE.DoubleSide }));
    sock.position.set(a.pad.x + 46.5, 7.6, a.pad.z - 30);
    scene.add(sock);
  }
}
