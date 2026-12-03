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

  update(dt: number, eye: THREE.Vector3, world: World) {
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
      const right = this.tmp.set(Math.cos(this.aimYaw()), 0, -Math.sin(this.aimYaw()));
      const desired = new THREE.Vector3()
        .copy(eye)
        .addScaledVector(right, o.right)
        .add(new THREE.Vector3(0, o.up, 0));
      // Pull the camera back along -forward, stopping short of walls.
      const back = fwd.clone().negate();
      const hit = world.raycast(desired, back, o.back, GROUPS.cameraQuery);
      const dist = hit ? Math.max(0.3, hit.distance - 0.2) : o.back;
      cam.position.copy(desired).addScaledVector(back, dist);
    }
    cam.lookAt(this.tmp.copy(cam.position).add(fwd));
  }
}
