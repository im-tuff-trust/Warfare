import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, newEntityId, type Damageable, type World } from "../core/World";
import type { HeliDef } from "../data/helicopters";
import { NATIONS, type NationDef } from "../data/nations";
import { getWeapon, type WeaponDef } from "../data/weapons";
import type { Effects } from "../render/effects";
import { HeliModel } from "../render/heliModel";
import { randomInCone } from "./ballistics";
import type { Combat } from "./combat";
import type { Soldier } from "./infantry";
import { createWeaponState, updateWeapon, type WeaponState } from "./weaponState";

export type HeliSeat = "pilot" | "copilot" | "gunner";
export const HELI_SEATS: HeliSeat[] = ["pilot", "copilot", "gunner"];

/** Flying it: move relative to the heading, climb/descend, turn. All -1..1. */
export interface HeliIntent {
  forward: number;
  strafe: number;
  climb: number;
  yaw: number;
  /** Co-pilot's nose gun / door gunner's MG, and where the gunner aims (world direction). */
  fireNose: boolean;
  fireDoor: boolean;
  doorDir: THREE.Vector3 | null;
}

export function emptyHeliIntent(): HeliIntent {
  return { forward: 0, strafe: 0, climb: 0, yaw: 0, fireNose: false, fireDoor: false, doorDir: null };
}

type Component = "airframe" | "rotor" | "tail" | "cockpit";

/**
 * A helicopter (deploy option / rescue). Arcade flight: it hovers by itself, moves relative to
 * its heading, tilts into the move. A crew of three in seats (pilot, co-pilot on the nose gun,
 * door gunner) and passengers in the back. With nobody flying it holds a hover, or flies an
 * autopilot route (the rescue helicopter). Rotor or tail shot away, or the airframe wrecked:
 * it goes down.
 */
export class Helicopter implements Damageable {
  readonly id = newEntityId();
  readonly label: string;
  readonly isAircraft = true;
  readonly nation: NationDef;
  readonly model: HeliModel;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  /** Visual tilt. */
  private pitch = 0;
  private roll = 0;
  rotor = 0;
  alive = true;
  /** Out of control (rotor/tail gone, pilot dead): spinning down. */
  lost = false;
  readonly seats: Record<HeliSeat, Soldier | null> = { pilot: null, copilot: null, gunner: null };
  readonly passengers: Soldier[] = [];
  health: Record<Component, number>;
  private nose: WeaponState;
  private door: WeaponState;
  doorYaw = 0;
  doorPitch = 0;
  /** Autopilot: fly to this point (x, z) at this height above ground, then hover / land. */
  auto: { to: THREE.Vector3; alt: number; land: boolean } | null = null;
  private body: RAPIER.RigidBody;
  lastAttacker = -1;
  onEvent?: (h: Helicopter, text: string) => void;
  onDestroyed?: (h: Helicopter, attackerId: number) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    readonly def: HeliDef,
    readonly team: number,
    at: THREE.Vector3Like,
    yaw: number,
  ) {
    this.nation = NATIONS[def.nation];
    this.label = def.name;
    this.pos.set(at.x, at.y, at.z);
    this.yaw = yaw;
    this.health = this.fullHealth();
    const lmg: WeaponDef = getWeapon(this.nation.weapons.lmg);
    this.nose = createWeaponState({ ...lmg, id: `${lmg.id}_heli_nose`, name: `Nose ${lmg.name}`, magazine: 250, reserveMags: 6, reloadSec: 4 });
    this.door = createWeaponState({ ...lmg, id: `${lmg.id}_heli_door`, name: `Door ${lmg.name}`, magazine: 200, reserveMags: 8, reloadSec: 5 });
    this.model = new HeliModel(def, this.nation);
    world.scene.add(this.model.root);
    this.body = world.physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z));
    const L = def.lengthM;
    const box = (c: Component, hx: number, hy: number, hz: number, x: number, y: number, z: number) => {
      const col = world.physics.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setSensor(true).setCollisionGroups(GROUPS.hitbox), this.body);
      world.registerHitbox(col, { owner: this, component: c });
    };
    box("cockpit", 0.95, 0.9, 0.9, 0, 1.8, -L * 0.22);
    box("airframe", 1.0, 1.0, L * 0.18, 0, 1.6, L * 0.02);
    box("tail", 0.4, 0.6, L * 0.25, 0, 2.2, L * 0.4);
    box("rotor", def.layout === "twin" ? def.rotorR * 2 : def.rotorR * 0.8, 0.2, def.layout === "twin" ? 1.2 : def.rotorR * 0.8, 0, 3.4, 0);
    world.addDamageable(this);
    this.sync();
  }

  private fullHealth(): Record<Component, number> {
    const H = BALANCE.heli;
    return { airframe: this.def.health, rotor: H.rotorHealth, tail: H.tailHealth, cockpit: H.cockpitHealth };
  }

  isAlive() {
    return this.alive;
  }
  centre(out: THREE.Vector3) {
    return out.copy(this.pos).setY(this.pos.y + 1.6);
  }

  /** Who's aboard (seats first, then the back). */
  aboard(): Soldier[] {
    return [...HELI_SEATS.map((s) => this.seats[s]).filter((s): s is Soldier => !!s), ...this.passengers];
  }
  seatOf(s: Soldier): HeliSeat | "passenger" | null {
    for (const k of HELI_SEATS) if (this.seats[k] === s) return k;
    return this.passengers.includes(s) ? "passenger" : null;
  }
  board(s: Soldier, seat: HeliSeat | "passenger") {
    if (seat === "passenger") this.passengers.push(s);
    else this.seats[seat] = s;
    s.setVehicle(this);
  }
  /** Take a soldier off (dropping out, landing). */
  unboard(s: Soldier) {
    for (const k of HELI_SEATS) if (this.seats[k] === s) this.seats[k] = null;
    const i = this.passengers.indexOf(s);
    if (i >= 0) this.passengers.splice(i, 1);
  }

  /** Height above the ground under it. */
  agl(): number {
    return this.pos.y - this.world.terrainHeight(this.pos.x, this.pos.z);
  }
  get landed(): boolean {
    return this.agl() < 0.15 && this.vel.lengthSq() < 1;
  }

  /** World point of a seat / the side door (for camera and firing). */
  seatPoint(seat: HeliSeat | "door", out: THREE.Vector3): THREE.Vector3 {
    const L = this.def.lengthM;
    const local = seat === "door" ? new THREE.Vector3(1.2, 1.85, -0.2) : seat === "pilot" ? new THREE.Vector3(-0.4, 2.2, -L * 0.22) : new THREE.Vector3(0.4, 2.2, -L * 0.22);
    return out.copy(local).applyQuaternion(this.quat()).add(this.pos);
  }
  quat(): THREE.Quaternion {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, "YXZ"));
  }
  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.quat());
  }

  applyHit(_zone: unknown, damage: number, attackerId: number) {
    this.damage("airframe", damage, attackerId);
    return null;
  }
  applyComponentHit(component: string, damage: number, attackerId: number): boolean {
    this.damage(component as Component, damage, attackerId);
    return !this.alive;
  }
  applyExplosion(damage: number, attackerId: number) {
    this.damage("airframe", damage, attackerId);
    if (Math.random() < 0.4) this.damage("rotor", damage * 0.5, attackerId);
    return !this.alive;
  }

  private damage(c: Component, dmg: number, attackerId: number) {
    if (!this.alive) return;
    this.lastAttacker = attackerId;
    this.health[c] = Math.max(0, this.health[c] - dmg);
    if (c === "cockpit") {
      // Rounds through the glazing hit whoever is up front.
      const who = Math.random() < 0.5 ? this.seats.pilot : this.seats.copilot;
      who?.applyHit("torso", dmg * 0.8);
      if (this.seats.pilot && !this.seats.pilot.isAlive() && !this.auto) this.loseControl("pilot killed");
    }
    if (this.health.rotor <= 0) this.loseControl("rotor shot away");
    if (this.health.tail <= 0) this.loseControl("tail rotor shot away");
    if (this.health.airframe <= 0) this.destroy();
  }

  /** Lost a mid-air collision: the rotor is smashed and it falls (its crew can't bail out). */
  rammedBy(byId: number, byName: string) {
    if (!this.alive) return;
    this.effects.explosion(this.pos.clone().setY(this.pos.y + 2), 4);
    this.damage("rotor", 1e6, byId);
    this.loseControl(`collided with a ${byName}`);
  }

  private loseControl(why: string) {
    if (this.lost) return;
    this.lost = true;
    this.onEvent?.(this, `${this.def.name} going down — ${why}!`);
  }

  private destroy() {
    if (!this.alive) return;
    this.alive = false;
    this.effects.explosion(this.pos.clone().setY(this.pos.y + 1.5), 9);
    for (const s of this.aboard()) {
      s.applyExplosion(1e6);
      this.unboard(s);
      s.setVehicle(null, this.pos.clone().setY(this.world.terrainHeight(this.pos.x, this.pos.z) + 0.3));
    }
    this.model.setDestroyed(true);
    this.onDestroyed?.(this, this.lastAttacker);
  }

  /** Flown by someone in the pilot seat (intent), or by the autopilot / hover hold. */
  update(dt: number, intent: HeliIntent | null) {
    const H = BALANCE.heli;
    if (!this.alive) {
      this.sync();
      return;
    }
    const ground = this.world.terrainHeight(this.pos.x, this.pos.z);
    const pilotOk = !!this.seats.pilot?.isAlive() || !!this.auto;
    let i = intent ?? this.autopilot(ground);
    if (this.lost || !pilotOk) i = { ...emptyHeliIntent(), climb: -1, yaw: this.lost && this.health.tail <= 0 ? 1 : 0 };
    this.rotor = Math.min(1, this.rotor + dt * 0.5);

    // Horizontal: accelerate toward the wanted velocity (relative to heading).
    const max = (this.def.maxSpeedKmh / 3.6) * (this.agl() < 0.5 ? 0 : 1);
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const want = fwd.multiplyScalar(i.forward * max).addScaledVector(right, i.strafe * max * 0.5);
    const dv = want.sub(new THREE.Vector3(this.vel.x, 0, this.vel.z));
    const acc = Math.min(dv.length(), H.accel * dt);
    if (dv.lengthSq() > 1e-6) dv.setLength(acc);
    this.vel.x += dv.x;
    this.vel.z += dv.z;
    // Vertical: collective. Lost: falls (autorotation slows it a bit).
    const wantVy = this.lost ? -H.lostFallMs : i.climb * this.def.climbMs;
    this.vel.y += (wantVy - this.vel.y) * Math.min(1, dt * (this.lost ? 0.8 : 2.5));
    this.yaw += i.yaw * this.def.yawRate * (this.lost ? 3 : 1) * dt;

    this.pos.addScaledVector(this.vel, dt);
    // Ground: skids touch down; a hard landing (or crashing) hurts.
    if (this.pos.y < ground) {
      const impact = -this.vel.y;
      this.pos.y = ground;
      if (impact > H.crashSpeedMs || this.lost) {
        this.destroy();
        return;
      }
      if (impact > H.hardLandingMs) this.damage("airframe", (impact - H.hardLandingMs) * 40, -1);
      this.vel.y = Math.max(0, this.vel.y);
      this.vel.x *= 0.8;
      this.vel.z *= 0.8;
    }
    // Ceiling.
    if (this.pos.y > ground + H.ceilingM) this.vel.y = Math.min(0, this.vel.y);

    // Tilt into the movement.
    const lv = new THREE.Vector3(this.vel.x, 0, this.vel.z);
    const fSpeed = lv.dot(new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)));
    const sSpeed = lv.dot(right);
    this.pitch += (-fSpeed * 0.012 - this.pitch) * Math.min(1, dt * 3);
    this.roll += (-sSpeed * 0.02 + (this.lost ? Math.sin(performance.now() / 300) * 0.3 : 0) - this.roll) * Math.min(1, dt * 3);

    // Weapons: co-pilot's nose gun along the heading, door gunner where he aims.
    const copilot = this.seats.copilot?.isAlive();
    const gunner = this.seats.gunner?.isAlive();
    const nShots = updateWeapon(this.nose, dt, i.fireNose && !!copilot);
    for (let k = 0; k < nShots; k++) {
      const o = this.seatPoint("copilot", new THREE.Vector3()).add(new THREE.Vector3(0, -1, 0));
      const d = randomInCone(this.forward(new THREE.Vector3()), 0.8);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      this.combat.fire(this, this.nose.def, o.clone().addScaledVector(dir, 2), dir, o.clone().addScaledVector(dir, 2.2));
    }
    if (i.doorDir) {
      const local = i.doorDir.clone().applyQuaternion(this.quat().invert());
      // The door gun swivels through the right-hand side only.
      this.doorYaw = THREE.MathUtils.clamp(Math.atan2(-local.x, -local.z), -Math.PI * 0.95, -Math.PI * 0.05);
      this.doorPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(local.y, -1, 1)), -1.2, 0.5);
    }
    const dShots = updateWeapon(this.door, dt, i.fireDoor && !!gunner && !!i.doorDir);
    for (let k = 0; k < dShots; k++) {
      const o = this.seatPoint("door", new THREE.Vector3());
      const dirL = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.doorPitch, this.doorYaw, 0, "YXZ")).applyQuaternion(this.quat());
      const d = randomInCone(dirL, 1.2);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      this.combat.fire(this, this.door.def, o.clone().addScaledVector(dir, 0.8), dir, o.clone().addScaledVector(dir, 0.9));
    }
    this.sync();
    this.model.update(dt, this.rotor, this.doorYaw, this.doorPitch);
    for (const s of this.aboard()) s.carryTo(this.seatPoint("pilot", new THREE.Vector3()).setY(this.pos.y + 0.5), this.yaw);
  }

  /** Autopilot: hold a hover, or fly to the target point and (if asked) land there. */
  private autopilot(ground: number): HeliIntent {
    const i = emptyHeliIntent();
    if (!this.auto) {
      // Hover hold: stop and keep height.
      i.climb = -this.vel.y * 0.3;
      return i;
    }
    const to = this.auto.to;
    const dx = to.x - this.pos.x;
    const dz = to.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const want = Math.atan2(-dx, -dz);
    let d = want - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    i.yaw = THREE.MathUtils.clamp(d * 2, -1, 1);
    i.forward = dist > 30 ? (Math.abs(d) < 0.6 ? 1 : 0.2) : THREE.MathUtils.clamp(dist / 30, 0, 1) * (Math.abs(d) < 1 ? 0.6 : 0);
    // Height: cruise altitude, then down to land when over the spot.
    const targetGround = this.world.terrainHeight(to.x, to.z);
    const cruise = Math.max(ground, targetGround) + this.auto.alt;
    const tgtY = this.auto.land && dist < 12 ? targetGround : cruise;
    const err = tgtY - this.pos.y;
    i.climb = THREE.MathUtils.clamp(err * 0.25, -1, 1);
    if (this.auto.land && dist < 12 && this.agl() < 6) i.climb = Math.max(-0.25, i.climb);
    return i;
  }

  private sync() {
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.set(0, this.yaw, 0);
    this.model.body.rotation.set(this.pitch, 0, this.roll, "YXZ");
    this.body.setNextKinematicTranslation(this.pos);
    this.body.setNextKinematicRotation(this.quat());
  }

  /** Ammo / state for the HUD. */
  hud(seat: HeliSeat | "passenger") {
    const w = seat === "copilot" ? this.nose : seat === "gunner" ? this.door : null;
    return {
      name: this.def.name,
      seat,
      speedKmh: Math.round(Math.hypot(this.vel.x, this.vel.z) * 3.6),
      altM: Math.round(this.agl()),
      climb: Math.round(this.vel.y * 10) / 10,
      health: this.health.airframe / this.def.health,
      rotor: this.health.rotor / BALANCE.heli.rotorHealth,
      passengers: this.passengers.length,
      ammo: w ? `${w.mag}/${w.reserve}` : null,
      lost: this.lost,
    };
  }

  reset(at: THREE.Vector3Like, yaw: number) {
    this.pos.set(at.x, at.y, at.z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = this.roll = 0;
    this.alive = true;
    this.lost = false;
    this.rotor = 0;
    this.auto = null;
    this.health = this.fullHealth();
    this.nose = createWeaponState(this.nose.def);
    this.door = createWeaponState(this.door.def);
    this.model.setDestroyed(false);
    this.sync();
  }

  dispose() {
    this.world.removeDamageable(this);
    for (let k = 0; k < this.body.numColliders(); k++) this.world.unregisterHitbox(this.body.collider(k));
    this.world.physics.removeRigidBody(this.body);
    this.model.root.removeFromParent();
  }
}
