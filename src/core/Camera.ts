import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, type World } from "./World";

const DEG = Math.PI / 180;

/**
 * Camera rig for infantry: first-person or over-the-shoulder third-person.
 * Yaw/pitch are owned here and read by the controlled soldier for aiming.
 */
export class InfantryCameraRig {
  yaw = 0;
  pitch = 0;
  /** Recoil offset applied on top of pitch/yaw; decays over time. */
  recoilPitch = 0;
  recoilYaw = 0;
  thirdPerson = true;
  /**
   * Shift lock (tap Shift): over-the-shoulder camera with the soldier facing where you look.
   * Unlocked, the camera sits straight behind and the soldier turns to face where he runs.
   */
  shiftLock = true;
  /** 0..1 blends for the shoulder offset and the third-person aim (tucked-in) camera. */
  private shoulderT = 1;
  private aimT = 0;
  private sprintT = 0;
  /** Extra pull-back (m) — e.g. under a parachute so the canopy is in view. */
  extraBack = 0;
  private targetFov: number = BALANCE.camera.fovDeg;
  private tmp = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  look(dx: number, dy: number, sensitivity: number, invertY: boolean, zoom: number) {
    const k = (0.0022 * sensitivity) / zoom;
    this.yaw -= dx * k;
    this.pitch -= dy * k * (invertY ? -1 : 1);
    const lim = BALANCE.camera.pitchLimitDeg * DEG;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  addRecoil(deg: number) {
    this.recoilPitch += deg * DEG;
    this.recoilYaw += (Math.random() - 0.5) * 2 * deg * BALANCE.weapons.recoilYawJitter * DEG;
  }

  setZoom(zoom: number) {
    this.targetFov = BALANCE.camera.fovDeg / zoom;
  }

  /** Effective aim angles including recoil. */
  aimPitch() {
    return this.pitch + this.recoilPitch;
  }
  aimYaw() {
    return this.yaw + this.recoilYaw;
  }

  /** Forward direction for aiming (unit vector). */
  forward(out: THREE.Vector3): THREE.Vector3 {
    const p = this.aimPitch();
    const y = this.aimYaw();
    return out.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  }

  update(dt: number, eye: THREE.Vector3, world: World, state: { aiming?: boolean; sprinting?: boolean } = {}) {
    const k = Math.min(1, dt * 8);
    this.shoulderT += ((this.shiftLock || state.aiming ? 1 : 0) - this.shoulderT) * k;
    this.aimT += ((state.aiming ? 1 : 0) - this.aimT) * k;
    this.sprintT += ((state.sprinting ? 1 : 0) - this.sprintT) * Math.min(1, dt * 4);
    // Recoil recovery: pull the kick back toward zero; most of it is "recovered", some remains as drift.
    const rec = Math.min(1, BALANCE.weapons.recoilRecoverPerSec * dt);
    this.recoilPitch -= this.recoilPitch * rec;
    this.recoilYaw -= this.recoilYaw * rec;

    const cam = this.camera;
    const fovK = Math.min(1, BALANCE.camera.aimFovLerpPerSec * dt);
    cam.fov += (this.targetFov - cam.fov) * fovK;
    cam.updateProjectionMatrix();

    const fwd = this.forward(this.tmpDir);
    if (!this.thirdPerson) {
      cam.position.copy(eye);
    } else {
      const o = BALANCE.camera.thirdPersonOffset;
      const a = BALANCE.camera.thirdPersonAim;
      const lerp = (x: number, y: number, t: number) => x + (y - x) * t;
      const right = this.tmp.set(Math.cos(this.aimYaw()), 0, -Math.sin(this.aimYaw()));
      // Aiming tucks the camera in over the right shoulder so the shouldered weapon stays in view.
      const side = lerp(o.right, a.right, this.aimT) * this.shoulderT;
      const up = lerp(o.up, a.up, this.aimT);
      const desired = new THREE.Vector3()
        .copy(eye)
        .addScaledVector(right, side)
        .add(new THREE.Vector3(0, up + this.extraBack * 0.35, 0));
      // Pull the camera back along -forward, stopping short of walls.
      const back = fwd.clone().negate();
      const want = lerp(o.back, a.back, this.aimT) + o.sprintBack * this.sprintT + this.extraBack;
      const hit = world.raycast(desired, back, want, GROUPS.cameraQuery);
      const dist = hit ? Math.max(0.3, hit.distance - 0.2) : want;
      cam.position.copy(desired).addScaledVector(back, dist);
    }
    cam.lookAt(this.tmp.copy(cam.position).add(fwd));
  }
}

/**
 * "outside": external orbit camera while buttoned up (V). DESIGN-NOTE: an arcade concession on top
 * of README §4.3 — the commander stays protected; only the camera is outside.
 */
export type TankView = "commander" | "gunner" | "inside" | "outside";

/** Vision slot directions relative to the turret, in order: front, right, rear, left. */
export const VISION_SLOTS = [
  { name: "Front", yaw: 0 },
  { name: "Right", yaw: -Math.PI / 2 },
  { name: "Rear", yaw: Math.PI },
  { name: "Left", yaw: Math.PI / 2 },
] as const;

export interface TankCameraTarget {
  /** World pivot above the turret (commander's head when turned out). */
  cupola: THREE.Vector3;
  /** World position and direction of the gun sight. */
  gunPivot: THREE.Vector3;
  gunDir: THREE.Vector3;
  /** World yaw of the turret. */
  turretWorldYaw: number;
}

/**
 * Tank camera (README §4.3):
 * - commander: third-person orbit around the turret with a full 360° free look,
 * - gunner: zoomed sight that follows the actual gun (it lags while the turret traverses),
 * - inside: buttoned-up view through one vision slot at a time.
 */
export class TankCameraRig {
  /** Free-look / desired aim direction (world). */
  yaw = 0;
  pitch = 0;
  view: TankView = "commander";
  /** Buttoned up: show the external camera instead of the vision slots (toggle with V). */
  outside = false;
  slot = 0;
  /** Look offset inside the current slot (radians). */
  slotYaw = 0;
  slotPitch = 0;
  gunnerZoom: number = BALANCE.tank.gunnerZoom[0];
  /** Gunner sight zoom limits (improved optics raise the maximum). */
  zoomRange: [number, number] = [BALANCE.tank.gunnerZoom[0], BALANCE.tank.gunnerZoom[1]];
  /** A knocked-out gunner reduces sight magnification (README §4.4). */
  zoomMult = 1;
  private shake = 0;
  private tmp = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  look(dx: number, dy: number, sensitivity: number, invertY: boolean) {
    const zoom = this.view === "gunner" ? this.gunnerZoom * this.zoomMult : 1;
    const k = (0.0022 * sensitivity) / zoom;
    const sy = invertY ? -1 : 1;
    if (this.view === "inside") {
      const lim = BALANCE.tank.slotLookDeg * DEG;
      this.slotYaw -= dx * k;
      this.slotPitch = Math.max(-10 * DEG, Math.min(12 * DEG, this.slotPitch - dy * k * sy));
      // Looking past the edge of a slot moves to the neighbouring slot (cycle with the mouse).
      if (this.slotYaw > lim + 6 * DEG) this.cycleSlot(-1);
      else if (this.slotYaw < -lim - 6 * DEG) this.cycleSlot(1);
      return;
    }
    this.yaw -= dx * k;
    this.pitch = Math.max(-35 * DEG, Math.min(45 * DEG, this.pitch - dy * k * sy));
  }

  cycleSlot(dir: number) {
    this.slot = (this.slot + dir + VISION_SLOTS.length) % VISION_SLOTS.length;
    this.slotYaw = dir > 0 ? BALANCE.tank.slotLookDeg * DEG * 0.8 : -BALANCE.tank.slotLookDeg * DEG * 0.8;
  }

  zoomStep(dir: number) {
    const lo = this.zoomRange[0] * BALANCE.tank.gunnerZoomRangeMult[0];
    const hi = this.zoomRange[1] * BALANCE.tank.gunnerZoomRangeMult[1];
    this.gunnerZoom = Math.max(lo, Math.min(hi, this.gunnerZoom * (dir < 0 ? 1.25 : 0.8)));
  }

  kick(amount: number) {
    this.shake = Math.min(1, this.shake + amount);
  }

  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  update(dt: number, t: TankCameraTarget) {
    const cam = this.camera;
    const T = BALANCE.tank;
    this.shake = Math.max(0, this.shake - dt * 3);
    let fov: number = BALANCE.camera.fovDeg;
    const jitter = new THREE.Vector3((Math.random() - 0.5) * this.shake * 0.15, (Math.random() - 0.5) * this.shake * 0.15, 0);

    if (this.view === "commander" || this.view === "outside") {
      const fwd = this.forward(this.tmp);
      const pivot = t.cupola.clone().add(new THREE.Vector3(0, 1.2, 0));
      cam.position.copy(pivot).addScaledVector(fwd, -T.commanderCamDist).add(new THREE.Vector3(0, T.commanderCamHeight - 1.2, 0));
      if (cam.position.y < 0.6) cam.position.y = 0.6;
      cam.position.add(jitter);
      cam.lookAt(pivot.addScaledVector(fwd, 30));
    } else if (this.view === "gunner") {
      fov = BALANCE.camera.fovDeg / (this.gunnerZoom * this.zoomMult);
      cam.position.copy(t.gunPivot).add(new THREE.Vector3(0, 0.18, 0)).addScaledVector(t.gunDir, 0.5).add(jitter.multiplyScalar(0.3));
      cam.lookAt(this.tmp.copy(cam.position).add(t.gunDir));
    } else {
      fov = T.slotFovDeg;
      const s = VISION_SLOTS[this.slot];
      const yaw = t.turretWorldYaw + s.yaw + this.slotYaw;
      const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(this.slotPitch), Math.sin(this.slotPitch), -Math.cos(yaw) * Math.cos(this.slotPitch));
      cam.position.copy(t.cupola).addScaledVector(dir, 0.35).add(jitter.multiplyScalar(0.3));
      cam.lookAt(this.tmp.copy(cam.position).add(dir));
    }
    cam.fov += (fov - cam.fov) * Math.min(1, BALANCE.camera.aimFovLerpPerSec * dt);
    cam.updateProjectionMatrix();
  }
}
