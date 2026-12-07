import * as THREE from "three";
import type { Interior } from "../render/interiors";

/**
 * Walking around inside a vehicle (user request). Position, yaw and pitch are in the vehicle's
 * local frame, so you stay put relative to the hull while it drives, flies, rolls or dives; the
 * camera follows the vehicle's world transform. Movement is on one floor, kept inside the rooms
 * and out of the fittings; the ceiling drops your eye when it's low (tank hulls, cockpits).
 */
export class InteriorWalk {
  interior: Interior | null = null;
  private parent: THREE.Object3D | null = null;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  crouch = false;
  private readonly radius = 0.22;

  get active(): boolean {
    return this.interior !== null;
  }

  enter(interior: Interior, parent: THREE.Object3D) {
    if (interior.group.parent !== parent) parent.add(interior.group);
    interior.group.visible = true;
    this.interior = interior;
    this.parent = parent;
    this.pos.copy(interior.spawn);
    this.yaw = interior.spawnYaw;
    this.pitch = 0;
    this.crouch = false;
  }

  exit() {
    if (this.interior) this.interior.group.visible = false;
    this.interior = null;
    this.parent = null;
  }

  look(dx: number, dy: number, sensitivity: number, invertY: boolean) {
    const k = 0.0022 * sensitivity;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k * (invertY ? -1 : 1), -1.45, 1.45);
  }

  /** Move by local input (x = strafe right, z = forward), metres per second scaled. */
  move(dt: number, moveX: number, moveZ: number, sprint: boolean) {
    const it = this.interior;
    if (!it) return;
    const speed = (this.crouch ? 1.1 : sprint ? 3.2 : 2.0) * dt;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    let dx = (fx * moveZ + Math.cos(this.yaw) * moveX) * speed;
    let dz = (fz * moveZ - Math.sin(this.yaw) * moveX) * speed;
    const len = Math.hypot(dx, dz);
    if (len > speed) {
      dx *= speed / len;
      dz *= speed / len;
    }
    // Slide along walls: each axis on its own.
    if (this.free(this.pos.x + dx, this.pos.z)) this.pos.x += dx;
    if (this.free(this.pos.x, this.pos.z + dz)) this.pos.z += dz;
  }

  /** Inside a room (with room for your shoulders) and clear of the fittings. */
  free(x: number, z: number): boolean {
    const it = this.interior!;
    const r = this.radius;
    const inRoom = it.rooms.some((b) => x >= b.min.x + r && x <= b.max.x - r && z >= b.min.z + r && z <= b.max.z - r);
    if (!inRoom) return false;
    const chest = it.floorY + 1.2;
    for (const s of it.solids) {
      if (s.min.y > chest || s.max.y < it.floorY + 0.15) continue;
      if (x > s.min.x - r && x < s.max.x + r && z > s.min.z - r && z < s.max.z + r) return false;
    }
    return true;
  }

  /** Eye height above the floor here: standing (or crouched), under the lowest ceiling over you. */
  private eyeHeight(): number {
    const it = this.interior!;
    let ceiling = -Infinity;
    for (const b of it.rooms) if (this.pos.x >= b.min.x && this.pos.x <= b.max.x && this.pos.z >= b.min.z && this.pos.z <= b.max.z) ceiling = Math.max(ceiling, b.max.y);
    const want = it.eye * (this.crouch ? 0.62 : 1);
    return Math.max(0.45, Math.min(want, ceiling - it.floorY - 0.12));
  }

  private hidden: THREE.Object3D[] = [];

  /**
   * In a closed interior (tank, below decks) the vehicle's own outside would cut through the
   * rooms — the hull deck over the turret basket, the turret round the breech — so it's hidden
   * for the frame. Open ones (cockpits, cabins, the landing craft's well) keep it: wings, rotors.
   */
  hideExterior() {
    const it = this.interior;
    if (!it?.closed || !this.parent) return;
    for (const o of this.parent.children) {
      if (o === it.group || !o.visible) continue;
      o.visible = false;
      this.hidden.push(o);
    }
  }

  showExterior() {
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
  }

  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, "YXZ");

  /** Put the camera at your eyes, in the world. */
  placeCamera(camera: THREE.Camera) {
    if (!this.interior || !this.parent) return;
    this.parent.updateWorldMatrix(true, false);
    const local = new THREE.Vector3(this.pos.x, this.interior.floorY + this.eyeHeight(), this.pos.z);
    camera.position.copy(this.parent.localToWorld(local));
    this.parent.getWorldQuaternion(this.q);
    this.e.set(this.pitch, this.yaw, 0, "YXZ");
    camera.quaternion.copy(this.q).multiply(new THREE.Quaternion().setFromEuler(this.e));
    camera.updateMatrixWorld();
  }
}
