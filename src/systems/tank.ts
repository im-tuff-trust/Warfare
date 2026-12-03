import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { NATIONS, type NationDef } from "../data/nations";
import { shellStats, tankDims, type ShellKind, type ShellStats, type TankDef, type TankDims } from "../data/tanks";
import { getWeapon, type WeaponDef } from "../data/weapons";
import { GROUPS, newEntityId, type ArmorHit, type ArmorResult, type Damageable, type World } from "../core/World";
import { TankModel } from "../render/tankModel";
import type { Effects } from "../render/effects";
import {
  armorFacing,
  effectiveArmor,
  facingThickness,
  impactAngleDeg,
  isRicochet,
  randomInCone,
  roundPenetrationAt,
} from "./ballistics";
import type { Combat } from "./combat";
import type { Soldier } from "./infantry";
import { createWeaponState, updateWeapon, reloadProgress, type WeaponState } from "./weaponState";

/** What the tank's commander wants this tick (from player input or, later, AI). */
export interface TankIntent {
  /** -1 (reverse) .. 1 (forward). */
  throttle: number;
  /** -1 (left) .. 1 (right). */
  steer: number;
  /** Desired gun direction in world space (yaw: 0 = -Z, pitch: + = up), or null to hold. */
  aimYaw: number | null;
  aimPitch: number | null;
  fireMain: boolean;
  fireCoax: boolean;
  toggleHatch: boolean;
  selectAmmo: ShellKind | null;
}

export function emptyTankIntent(): TankIntent {
  return { throttle: 0, steer: 0, aimYaw: null, aimPitch: null, fireMain: false, fireCoax: false, toggleHatch: false, selectAmmo: null };
}

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const SHELL_DISPERSION_DEG = 0.06;

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface TankHudState {
  name: string;
  speedKmh: number;
  structure: number;
  ammo: Record<ShellKind, number>;
  selected: ShellKind;
  loaded: ShellKind | null;
  reload: number; // 0..1, 1 = ready
  hatch: "open" | "closed" | "moving";
  exposed: boolean;
  turretYawDeg: number;
  coaxName: string;
  coaxMag: number;
  coaxReserve: number;
  shellVelocity: number;
}

/**
 * A tank (README §4). Kinematic movement with a character controller for collisions, a
 * slewing turret and gun, a hatch that exposes the commander, ballistic shells, a coaxial MG, and
 * armour resolved per part and facing. M4 uses a simple structure-points damage model; crew and
 * component damage replace it in M5.
 */
export class Tank implements Damageable {
  readonly id = newEntityId();
  readonly isVehicle = true;
  readonly label: string;
  readonly nation: NationDef;
  readonly dims: TankDims;
  readonly model: TankModel;
  readonly position = new THREE.Vector3();
  hullYaw = 0;
  /** Turret yaw relative to the hull. */
  turretYaw = 0;
  /** Gun pitch relative to the hull. */
  gunPitch = 0;
  speed = 0;
  hatchOpen = true;
  hatchT = 1;
  structure: number = BALANCE.tank.structure;
  alive = true;
  occupant: Soldier | null = null;
  readonly ammo: Record<ShellKind, number>;
  selectedAmmo: ShellKind = "AP";
  loadedAmmo: ShellKind | null = "AP";
  reloadLeft = 0;
  readonly coax: WeaponState;
  /** Called when the main gun fires (camera shake, stats). */
  onFired?: (t: Tank) => void;

  private body: RAPIER.RigidBody;
  private moveCollider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private turretBody: RAPIER.RigidBody;
  private cmdHead: RAPIER.Collider;
  private cmdTorso: RAPIER.Collider;
  private vy = 0;
  private burnTimer = 0;
  private burnLeft = 0;
  private q = new THREE.Quaternion();
  private tmp = new THREE.Vector3();

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    readonly def: TankDef,
    readonly team: number,
    pos: THREE.Vector3Like,
    yaw: number,
  ) {
    this.nation = NATIONS[def.nation];
    this.label = def.name;
    this.dims = tankDims(def);
    this.position.set(pos.x, pos.y, pos.z);
    this.hullYaw = yaw;

    const total = def.mainGun.ammo;
    const apcr = Math.min(BALANCE.tank.apcrRounds, Math.floor(total * 0.1));
    const he = Math.round(total * BALANCE.tank.heFraction);
    // One AP round starts in the breech.
    this.ammo = { AP: total - he - apcr - 1, HE: he, APCR: apcr };

    const lmg: WeaponDef = getWeapon(this.nation.weapons.lmg);
    this.coax = createWeaponState({ ...lmg, id: `${lmg.id}_coax`, name: `Coax ${lmg.name}`, magazine: 150, reserveMags: 8, reloadSec: 6 });

    this.model = new TankModel(def, this.dims, this.nation);
    world.scene.add(this.model.root);

    // Movement body + collider (blocks soldiers and other tanks; hit by nothing).
    const [hw, hh, hl] = this.dims.hull;
    const bodyH = this.model.hullY + hh / 2;
    this.body = world.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z).setRotation(this.yawQuat(yaw)),
    );
    this.moveCollider = world.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(hw / 2, bodyH / 2 - 0.1, hl / 2).setTranslation(0, bodyH / 2 + 0.1, 0).setCollisionGroups(GROUPS.mover),
      this.body,
    );
    this.controller = world.physics.createCharacterController(0.05);
    this.controller.setUp(UP);
    this.controller.enableSnapToGround(0.5);
    this.controller.setMaxSlopeClimbAngle(32 * DEG);
    this.controller.enableAutostep(0.4, 0.5, false);

    // Armour hitboxes: hull on the main body, turret on its own body that follows the turret.
    const hull = world.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(hw / 2, hh / 2 + hh * 0.12, hl / 2)
        .setTranslation(0, this.model.hullY + hh * 0.1, 0)
        .setSensor(true)
        .setCollisionGroups(GROUPS.hitbox),
      this.body,
    );
    world.registerHitbox(hull, { owner: this, part: "hull" });

    const [tw, th, tl] = this.dims.turret;
    this.turretBody = world.physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const turret = world.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(tw / 2, th / 2, tl / 2).setSensor(true).setCollisionGroups(GROUPS.hitbox),
      this.turretBody,
    );
    world.registerHitbox(turret, { owner: this, part: "turret" });

    // Exposed-commander hitboxes; registered to the occupant soldier when someone mounts.
    const hatchX = tw * 0.15;
    const hatchZ = tl * 0.15;
    this.cmdHead = world.physics.createCollider(
      RAPIER.ColliderDesc.ball(0.14).setTranslation(hatchX, th / 2 + 0.62, hatchZ).setSensor(true).setCollisionGroups(GROUPS.hitbox).setEnabled(false),
      this.turretBody,
    );
    this.cmdTorso = world.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(0.21, 0.22, 0.14).setTranslation(hatchX, th / 2 + 0.28, hatchZ).setSensor(true).setCollisionGroups(GROUPS.hitbox).setEnabled(false),
      this.turretBody,
    );

    world.addDamageable(this);
    this.syncModel();
    this.syncTurretBody(true);
  }

  private yawQuat(yaw: number) {
    return this.q.setFromAxisAngle(UP, yaw).clone();
  }

  isAlive() {
    return this.alive;
  }

  centre(out: THREE.Vector3) {
    return out.copy(this.position).add(this.tmp.set(0, this.model.hullY, 0));
  }

  /** Small-arms AI aims at an exposed commander, otherwise centre mass. */
  aimPoint(out: THREE.Vector3) {
    if (this.commanderExposed()) return this.model.cupola.getWorldPosition(out);
    return this.centre(out);
  }

  commanderExposed(): boolean {
    return !!this.occupant && this.occupant.isAlive() && (this.hatchT > 0.02 || !!this.def.openTop);
  }

  /** Tanks are not hurt by bullets or splash in M4; only armour hits matter. */
  applyHit() {
    return null;
  }

  applyExplosion() {
    return false;
  }

  // ── Crew ────────────────────────────────────────────────────────────────

  canEnter(s: Soldier): boolean {
    return this.alive && !this.occupant && s.team === this.team && s.position.distanceTo(this.position) < BALANCE.tank.enterRangeM + this.dims.hull[2] / 2;
  }

  mount(s: Soldier) {
    this.occupant = s;
    s.setVehicle(this);
    this.world.registerHitbox(this.cmdHead, { owner: s, zone: "head" });
    this.world.registerHitbox(this.cmdTorso, { owner: s, zone: "torso" });
    this.hatchOpen = true;
  }

  /** Put the occupant out beside the tank (left side). */
  dismount(): Soldier | null {
    const s = this.occupant;
    if (!s) return null;
    this.occupant = null;
    this.world.unregisterHitbox(this.cmdHead);
    this.world.unregisterHitbox(this.cmdTorso);
    this.cmdHead.setEnabled(false);
    this.cmdTorso.setEnabled(false);
    const left = new THREE.Vector3(-Math.cos(this.hullYaw), 0, Math.sin(this.hullYaw));
    const exit = this.position.clone().addScaledVector(left, this.dims.hull[0] / 2 + 1.0);
    s.setVehicle(null, exit, this.hullYaw);
    return s;
  }

  // ── Armour ──────────────────────────────────────────────────────────────

  applyArmorHit(hit: ArmorHit): ArmorResult {
    const armor = hit.part === "turret" ? this.def.armor.turret : this.def.armor.hull;
    // Normal into the part's local frame.
    const inv = new THREE.Quaternion();
    if (hit.part === "turret") this.model.turret.getWorldQuaternion(inv);
    else inv.setFromAxisAngle(UP, this.hullYaw);
    const local = hit.normal.clone().applyQuaternion(inv.invert());
    const facing = armorFacing(local);
    const armorMm = facingThickness(armor, facing);
    const angleDeg = impactAngleDeg(hit.dir, hit.normal);
    const penetrationMm = roundPenetrationAt(hit.penetrationMm, hit.distance, hit.heat, hit.extraLossPer100m);
    const effectiveArmorMm = effectiveArmor(armorMm, angleDeg);
    let outcome: ArmorResult["outcome"];
    if (!hit.heat && isRicochet(angleDeg)) outcome = "ricochet";
    else outcome = penetrationMm >= effectiveArmorMm ? "penetrated" : "blocked";
    let killed = false;
    if (outcome === "penetrated" && this.alive) {
      this.structure -= hit.damage;
      if (this.structure <= 0) {
        this.destroy();
        killed = true;
      }
    }
    return { outcome, facing, armorMm, effectiveArmorMm, penetrationMm, angleDeg, killed };
  }

  private destroy() {
    this.alive = false;
    this.structure = 0;
    this.speed = 0;
    this.burnLeft = 12;
    this.model.setDestroyed(true, this.nation.vehicleColor);
    this.effects.explosion(this.centre(new THREE.Vector3()), 4);
    // DESIGN-NOTE: M4 structure model — a knocked-out tank kills whoever is inside.
    // M5 replaces this with per-crew damage and bail-out.
    const s = this.occupant;
    if (s) {
      this.dismount();
      s.applyHit("torso", 1e6);
    }
  }

  /** Restore a knocked-out tank (target respawn). */
  reset(pos: THREE.Vector3Like, yaw: number) {
    this.alive = true;
    this.structure = BALANCE.tank.structure;
    this.burnLeft = 0;
    this.position.set(pos.x, pos.y, pos.z);
    this.hullYaw = yaw;
    this.turretYaw = 0;
    this.gunPitch = 0;
    this.body.setTranslation(this.position, true);
    this.body.setRotation(this.yawQuat(yaw), true);
    this.model.setDestroyed(false, this.nation.vehicleColor);
    this.syncModel();
    this.syncTurretBody(true);
  }

  // ── Gun ─────────────────────────────────────────────────────────────────

  currentShell(): ShellStats {
    return shellStats(this.def.mainGun, this.loadedAmmo ?? this.selectedAmmo, BALANCE.tank);
  }

  gunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.model.gun.getWorldQuaternion(new THREE.Quaternion()));
  }

  gunPivot(out: THREE.Vector3): THREE.Vector3 {
    return this.model.gun.getWorldPosition(out);
  }

  muzzlePosition(out: THREE.Vector3): THREE.Vector3 {
    return this.model.muzzle.getWorldPosition(out);
  }

  private selectAmmo(kind: ShellKind) {
    if (kind === this.selectedAmmo) return;
    this.selectedAmmo = kind;
    // Unload the current round and start loading the new type.
    if (this.loadedAmmo && this.loadedAmmo !== kind) {
      this.ammo[this.loadedAmmo] += 1;
      this.loadedAmmo = null;
    }
    if (!this.loadedAmmo) this.reloadLeft = this.def.mainGun.reloadSec;
  }

  private updateGun(dt: number, intent: TankIntent) {
    if (intent.selectAmmo) this.selectAmmo(intent.selectAmmo);
    if (!this.loadedAmmo) {
      if (this.ammo[this.selectedAmmo] > 0) {
        this.reloadLeft -= dt;
        if (this.reloadLeft <= 0) {
          this.reloadLeft = 0;
          this.ammo[this.selectedAmmo] -= 1;
          this.loadedAmmo = this.selectedAmmo;
        }
      }
    }
    if (intent.fireMain && this.loadedAmmo) {
      const shell = shellStats(this.def.mainGun, this.loadedAmmo, BALANCE.tank);
      const d = randomInCone(this.gunDirection(new THREE.Vector3()), SHELL_DISPERSION_DEG);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      this.combat.fireShell(this, shell, this.def.mainGun.name, this.muzzlePosition(new THREE.Vector3()), dir, this.def.mainGun.caliberMm);
      this.loadedAmmo = null;
      this.reloadLeft = this.def.mainGun.reloadSec;
      this.onFired?.(this);
    }

    const shots = updateWeapon(this.coax, dt, intent.fireCoax);
    for (let i = 0; i < shots; i++) {
      const gunDir = this.gunDirection(new THREE.Vector3());
      const right = new THREE.Vector3().crossVectors(gunDir, UP).normalize();
      const origin = this.gunPivot(new THREE.Vector3()).addScaledVector(right, 0.25).addScaledVector(gunDir, 0.4);
      const d = randomInCone(gunDir, BALANCE.tank.coaxSpreadDeg);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      this.combat.fire(this, this.coax.def, origin, dir, origin.clone().addScaledVector(dir, 0.3));
    }
  }

  /** Slew turret and gun toward a world-space aim direction at the tank's traverse rates. */
  private updateTurret(dt: number, intent: TankIntent) {
    if (intent.aimYaw !== null) {
      let want = wrapAngle(intent.aimYaw - this.hullYaw);
      const lim = this.def.casemateTraverseDeg;
      if (lim !== undefined) want = Math.max(-lim * DEG, Math.min(lim * DEG, want));
      const rate = this.def.turretTraverseDegPerSec * DEG * dt;
      const diff = wrapAngle(want - this.turretYaw);
      this.turretYaw = wrapAngle(this.turretYaw + Math.max(-rate, Math.min(rate, diff)));
    }
    if (intent.aimPitch !== null) {
      const [lo, hi] = this.def.elevationDeg;
      const want = Math.max(lo * DEG, Math.min(hi * DEG, intent.aimPitch));
      const rate = BALANCE.tank.gunElevateDegPerSec * DEG * dt;
      this.gunPitch += Math.max(-rate, Math.min(rate, want - this.gunPitch));
    }
  }

  private updateDrive(dt: number, intent: TankIntent) {
    const T = BALANCE.tank;
    const top = this.def.topSpeedKmh / 3.6;
    const target = intent.throttle >= 0 ? intent.throttle * top : intent.throttle * top * T.reverseSpeedFraction;
    const accel = top / T.accelSec;
    if (Math.abs(target) < 0.01) {
      const dec = T.brakeDecel * 0.5 * dt;
      this.speed = Math.abs(this.speed) <= dec ? 0 : this.speed - Math.sign(this.speed) * dec;
    } else if (Math.sign(target) !== Math.sign(this.speed) && Math.abs(this.speed) > 0.1) {
      const dec = T.brakeDecel * dt;
      this.speed -= Math.sign(this.speed) * dec;
    } else {
      const d = target - this.speed;
      this.speed += Math.max(-accel * dt, Math.min(accel * dt, d));
    }

    const turnBase = T.turnRateDeg[this.def.class] * DEG;
    const speedFrac = Math.min(1, Math.abs(this.speed) / top);
    const turn = intent.steer * turnBase * (1 - (1 - T.turnAtSpeedMult) * speedFrac);
    this.hullYaw = wrapAngle(this.hullYaw - turn * dt);

    const fwd = this.tmp.set(-Math.sin(this.hullYaw), 0, -Math.cos(this.hullYaw));
    this.vy = this.vy + BALANCE.physics.gravity * dt;
    const desired = { x: fwd.x * this.speed * dt, y: this.vy * dt, z: fwd.z * this.speed * dt };
    this.controller.computeColliderMovement(this.moveCollider, desired, undefined, GROUPS.moverQuery);
    const m = this.controller.computedMovement();
    if (this.controller.computedGrounded()) this.vy = -1;
    // Driving into a wall bleeds speed.
    const wanted = Math.hypot(desired.x, desired.z);
    const got = Math.hypot(m.x, m.z);
    if (wanted > 0.001 && got < wanted * 0.5) this.speed *= 0.8;
    this.position.set(this.position.x + m.x, this.position.y + m.y, this.position.z + m.z);
    if (this.position.y < -20) this.position.y = 1;
    this.body.setNextKinematicTranslation(this.position);
    this.body.setNextKinematicRotation(this.yawQuat(this.hullYaw));
    this.model.scrollTracks(got * Math.sign(this.speed));
  }

  private syncModel() {
    const root = this.model.root;
    root.position.copy(this.position);
    root.rotation.y = this.hullYaw;
    this.model.pose(this.turretYaw, this.gunPitch, this.hatchT, !!this.occupant);
    root.updateMatrixWorld(true);
  }

  private syncTurretBody(teleport = false) {
    const p = this.model.turret.getWorldPosition(new THREE.Vector3());
    const q = this.model.turret.getWorldQuaternion(new THREE.Quaternion());
    if (teleport) {
      this.turretBody.setTranslation(p, true);
      this.turretBody.setRotation(q, true);
    } else {
      this.turretBody.setNextKinematicTranslation(p);
      this.turretBody.setNextKinematicRotation(q);
    }
  }

  update(dt: number, intent: TankIntent) {
    if (!this.alive) {
      this.burnLeft -= dt;
      this.burnTimer -= dt;
      if (this.burnLeft > 0 && this.burnTimer <= 0) {
        this.burnTimer = 0.12;
        this.effects.burn(this.centre(new THREE.Vector3()).add(new THREE.Vector3(0, this.dims.hull[1] * 0.5, 0)));
      }
      return;
    }
    if (intent.toggleHatch) this.hatchOpen = !this.hatchOpen;
    const hatchStep = dt / BALANCE.tank.hatchSec;
    this.hatchT = Math.max(0, Math.min(1, this.hatchT + (this.hatchOpen ? hatchStep : -hatchStep)));

    this.updateDrive(dt, intent);
    this.updateTurret(dt, intent);
    this.syncModel();
    this.syncTurretBody();
    this.updateGun(dt, intent);

    const exposed = this.commanderExposed();
    this.cmdHead.setEnabled(exposed);
    this.cmdTorso.setEnabled(exposed);
    if (this.occupant) this.occupant.carryTo(this.position, this.hullYaw);
  }

  hud(): TankHudState {
    return {
      name: this.def.name,
      speedKmh: Math.abs(this.speed) * 3.6,
      structure: this.structure / BALANCE.tank.structure,
      ammo: { ...this.ammo },
      selected: this.selectedAmmo,
      loaded: this.loadedAmmo,
      reload: this.loadedAmmo ? 1 : 1 - this.reloadLeft / this.def.mainGun.reloadSec,
      hatch: this.hatchT >= 1 ? "open" : this.hatchT <= 0 ? "closed" : "moving",
      exposed: this.commanderExposed(),
      turretYawDeg: this.turretYaw / DEG,
      coaxName: this.coax.def.name,
      coaxMag: this.coax.mag,
      coaxReserve: this.coax.reserve,
      shellVelocity: this.currentShell().muzzleVelocity,
    };
  }

  coaxReload(): number {
    return reloadProgress(this.coax);
  }
}
