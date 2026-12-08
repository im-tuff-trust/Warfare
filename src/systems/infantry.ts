import RAPIER from "@dimforge/rapier3d-compat";
import type { GrenadeKind } from "../data/grenades";
import type { Boat } from "./boat";
import type { Helicopter } from "./helicopter";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { NATIONS, type NationDef, type NationId } from "../data/nations";
import { ROLES, resolveLoadout, type RoleId, type SoldierRoleDef } from "../data/roles";
import { getWeapon, type FireMode, type WeaponDef } from "../data/weapons";
import { GROUPS, newEntityId, type Damageable, type World } from "../core/World";
import type { HudState, Stance } from "../core/store";
import { SoldierModel } from "../render/models";
import { randomInCone } from "./ballistics";
import type { Combat } from "./combat";
import {
  applyInfantryHit,
  applyRawDamage,
  createHealth,
  extraSpreadFromWounds,
  healFraction,
  speedMultiplierFromWounds,
  tickHealthEffects,
  type HitZone,
  type InfantryHealth,
} from "./damage";
import { Hitboxes } from "./hitboxes";
import type { Tank } from "./tank";
import type { Plane } from "./plane";

/** Free fall / parachute state after bailing out of an aircraft (README §5.6). */
export type ChuteState = "none" | "freefall" | "open";
import { cancelReload, createWeaponState, reloadProgress, startReload, updateWeapon, type WeaponState } from "./weaponState";

/**
 * What a soldier wants to do this tick. Produced by the player's Input or by AI (M3+),
 * consumed by the simulation. This is the "commands" layer between input and simulation.
 */
export interface SoldierIntent {
  /** Local move axes: x = strafe right, z = forward. Range -1..1. */
  moveX: number;
  moveZ: number;
  sprint: boolean;
  jump: boolean;
  toggleCrouch: boolean;
  toggleProne: boolean;
  aim: boolean;
  trigger: boolean;
  reload: boolean;
  /** -1 / +1 to cycle weapons, 0 = none. */
  switchWeapon: number;
  medkit: boolean;
  binoculars: boolean;
  /** AI only: set this stance directly instead of toggling. */
  stance?: Stance;
  /** Throw a grenade of this kind this tick (if any are left). */
  grenade?: GrenadeKind | null;
  /** AI: the throw's unit direction (else along yaw/pitch, lifted a little). */
  throwDir?: THREE.Vector3;
  yaw: number;
  pitch: number;
  /** Optional camera ray used to find the aim point (third-person aiming). */
  aimOrigin?: THREE.Vector3;
  aimDir?: THREE.Vector3;
}

export function emptyIntent(): SoldierIntent {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jump: false,
    toggleCrouch: false,
    toggleProne: false,
    aim: false,
    trigger: false,
    reload: false,
    switchWeapon: 0,
    medkit: false,
    binoculars: false,
    yaw: 0,
    pitch: 0,
  };
}

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const SWITCH_TIME = 0.45;

export class Soldier implements Damageable {
  readonly id = newEntityId();
  readonly team: number;
  readonly nation: NationDef;
  readonly role: SoldierRoleDef;
  readonly label: string;
  readonly model: SoldierModel;
  readonly health: InfantryHealth;
  readonly weapons: WeaponState[] = [];
  readonly position = new THREE.Vector3();
  weaponIndex = 0;
  stance: Stance = "stand";
  stamina: number = BALANCE.infantry.staminaMax;
  yaw = 0;
  pitch = 0;
  aiming = false;
  sprinting = false;
  usingBinoculars = false;
  medkits: number;
  /** 0..1, raised by near misses; widens spread and makes AI seek cover. */
  suppression = 0;
  /** Where the last suppressing fire came from. */
  readonly lastThreat = new THREE.Vector3();
  lastThreatTime = -Infinity;
  /** Squad slot (1-based key) for display. */
  slot = 1;
  /** The vehicle this soldier is crewing, if any. */
  vehicle: Tank | Plane | Helicopter | Boat | null = null;
  chute: ChuteState = "none";
  /** Self-applied camouflage (sniper prep): face paint, foliage, scrim net, each 0..1. */
  camo = { face: 0, leaves: 0, net: 0 };
  /** Water at the soldier's feet (m), and whether he's out of his depth and swimming. */
  waterDepth = 0;
  swimming = false;
  /** Seconds of breath left (drowning when it runs out). */
  breath: number = BALANCE.water.breathSec;
  /** How far the model and hitboxes sit below the position (in water). */
  private sink = 0;
  /** performance.now() of the last round fired (gives the position away). */
  lastShotAt = -1e9;
  private jumpGrace = 0;
  /** performance.now() of the last jump (animation). */
  jumpedAt = -1e9;
  /** Static line: seconds until the chute opens by itself (paratroopers). */
  private staticLine = 0;
  /** Touched down under a chute, with what it landed in. */
  onChuteLanding?: (s: Soldier, hazard: "tree" | "water" | null) => void;
  /** Called for every round fired (camera recoil, view model kick, stats). */
  onFired?: (s: Soldier, recoilDeg: number) => void;

  private body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private hitboxes: Hitboxes;
  private vy = 0;
  private grounded = false;
  private height: number = BALANCE.infantry.standHeight;
  private switchTimer = 0;
  private medkitTimer = 0;
  private horizVel = new THREE.Vector3();
  private scopeOnPrimary: boolean;
  /** Scope / binocular magnification the player has dialled in (× base power). */
  scopeZoomMult = 1;
  /** Weapons picked up in the field (front of the list); dropped on respawn. */
  private extraWeapons = 0;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  constructor(
    private world: World,
    private combat: Combat,
    opts: { nation: NationId; role: RoleId; fireMode: FireMode; team: number; position: THREE.Vector3Like; yaw?: number; label?: string },
  ) {
    this.team = opts.team;
    this.nation = NATIONS[opts.nation];
    this.role = ROLES[opts.role];
    this.label = opts.label ?? `${this.nation.adjective} ${this.role.name}`;
    this.health = createHealth(this.role.health);
    this.medkits = this.role.equipment.medkit ?? 0;
    this.grenades = { frag: this.role.equipment.grenade ?? 0, smoke: this.role.equipment.smoke ?? 0, at: this.role.equipment.at_grenades ?? 0 };
    this.scopeOnPrimary = (this.role.equipment.scope ?? 0) > 0 && opts.fireMode === "semi";

    const loadout = resolveLoadout(opts.nation, opts.role, opts.fireMode);
    this.weapons.push(createWeaponState(getWeapon(loadout.primary)));
    if (loadout.secondary) this.weapons.push(createWeaponState(getWeapon(loadout.secondary)));
    if (loadout.pistol !== loadout.primary) this.weapons.push(createWeaponState(getWeapon(loadout.pistol)));

    this.position.set(opts.position.x, opts.position.y, opts.position.z);
    this.yaw = opts.yaw ?? 0;

    const { radius, standHeight } = BALANCE.infantry;
    this.body = world.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.position.x, this.position.y, this.position.z),
    );
    this.collider = world.physics.createCollider(
      RAPIER.ColliderDesc.capsule(standHeight / 2 - radius, radius)
        .setTranslation(0, standHeight / 2, 0)
        .setCollisionGroups(GROUPS.mover),
      this.body,
    );
    this.controller = world.physics.createCharacterController(0.02);
    this.controller.setUp(UP);
    this.controller.enableAutostep(0.45, 0.25, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);

    this.hitboxes = new Hitboxes(world, this, this.position);
    this.model = new SoldierModel(this.nation, { role: this.role.id });
    world.scene.add(this.model.root);
    this.model.setWeaponClass(this.weapon.def.class, this.scopeOnPrimary && this.weaponIndex === 0);
    world.addDamageable(this);
  }

  get weapon(): WeaponState {
    return this.weapons[this.weaponIndex];
  }

  isAlive() {
    return this.health.alive;
  }

  get suppressionMult() {
    return this.role.suppressionMult;
  }

  addSuppression(amount: number, from: THREE.Vector3, time: number) {
    if (!this.health.alive) return;
    this.suppression = Math.min(1, this.suppression + amount);
    this.lastThreat.copy(from);
    this.lastThreatTime = time;
  }

  /** Record a threat without suppression (e.g. after being hit). */
  noteThreat(from: THREE.Vector3, time: number) {
    this.lastThreat.copy(from);
    this.lastThreatTime = time;
  }

  centre(out: THREE.Vector3) {
    return out.copy(this.position).add(this.tmpA.set(0, this.height * 0.55, 0));
  }

  currentHeight() {
    return this.height;
  }

  /** Change stance directly (used by AI and on switching control). */
  forceStance(s: Stance) {
    this.setStance(s);
  }

  eye(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + this.height - BALANCE.infantry.eyeOffsetFromTop - this.sink, this.position.z);
  }

  /** Current aim zoom factor for the camera. */
  zoom(): number {
    if (this.usingBinoculars) return BALANCE.weapons.scopeZoom * this.scopeZoomMult;
    if (!this.aiming) return 1;
    if (this.scopeOnPrimary && this.weaponIndex === 0) return ((this.role.equipment.scope ?? 0) >= 2 ? BALANCE.weapons.sniperScopeZoom : BALANCE.weapons.scopeZoom) * this.scopeZoomMult;
    return this.weapon.def.aimZoom;
  }

  /** Wind the scope / binoculars in (dir < 0, wheel up or +) or out. */
  zoomScope(dir: number) {
    const [lo, hi] = BALANCE.weapons.scopeZoomRange;
    const k = BALANCE.weapons.scopeZoomStep;
    this.scopeZoomMult = Math.max(lo, Math.min(hi, this.scopeZoomMult * (dir < 0 ? k : 1 / k)));
  }

  /** Scope glint source: the lens position and the way it points (see render/glint.ts). */
  glass(pos: THREE.Vector3, dir: THREE.Vector3): "scope" | "binos" | "carried" | null {
    if (!this.isAlive() || this.vehicle) return null;
    const scopeOut = this.scopeOnPrimary && this.weaponIndex === 0;
    if (!scopeOut && !this.usingBinoculars) return null;
    dir.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    this.eye(pos).addScaledVector(dir, 0.35);
    return this.usingBinoculars ? "binos" : this.aiming ? "scope" : "carried";
  }

  isScoped(): boolean {
    return this.usingBinoculars || (this.aiming && this.scopeOnPrimary && this.weaponIndex === 0);
  }

  applyHit(zone: HitZone, damage: number) {
    const wasDown = this.downed > 0;
    const r = applyInfantryHit(this.health, zone, damage);
    if (r.killed && !wasDown && zone !== "head" && this.goDown()) return { ...r, killed: false };
    if (r.killed) this.die();
    else this.model.hit();
    return r;
  }

  /**
   * Wounded and down (user request: medics and wounded): seconds until he bleeds out, 0 when he's
   * on his feet. He lies there, crawls a little and calls for a medic; a friend beside him patches
   * him up. Shot again, he dies.
   */
  downed = 0;
  /** Seconds a friend has spent patching him up. */
  patching = 0;
  /** May this soldier be wounded instead of killed (not in vehicles, chutes or water)? */
  woundable = true;
  private medicCall = 0;

  private goDown(): boolean {
    const W = BALANCE.wounded;
    if (!this.woundable || this.vehicle || this.chute !== "none" || this.waterDepth > 0.4 || this.position.y > 3 || Math.random() >= W.chance) return false;
    this.health.alive = true;
    this.health.health = 1;
    this.downed = W.bleedOutSec;
    this.patching = 0;
    this.medicCall = 0.5;
    this.aiming = false;
    this.setStance("prone");
    this.model.hit();
    this.onDowned?.(this);
    return true;
  }

  /** Patched up: back on his feet with some of his health. */
  revive() {
    if (this.downed <= 0 || !this.health.alive) return;
    this.downed = 0;
    this.patching = 0;
    this.health.health = Math.max(this.health.health, this.health.maxHealth * BALANCE.wounded.reviveHealth);
    this.setStance("crouch");
  }

  /** Called when he goes down (the "Medic!" callout). */
  onDowned?: (s: Soldier) => void;
  onMedicCall?: (s: Soldier) => void;

  /** Bleeding: crawl only, no shooting, calls for help; dies when time runs out. */
  private tickDowned(dt: number, intent: SoldierIntent) {
    this.downed -= dt;
    if (this.downed <= 0) {
      this.health.health = 0;
      this.health.alive = false;
      this.downed = 0;
      this.die();
      return;
    }
    this.medicCall -= dt;
    if (this.medicCall <= 0) {
      this.medicCall = BALANCE.wounded.callEverySec * (0.7 + Math.random() * 0.6);
      this.model.shout(1.2);
      this.onMedicCall?.(this);
    }
    if (this.stance !== "prone") this.setStance("prone");
    intent.trigger = false;
    intent.aim = false;
    intent.sprint = false;
    intent.jump = false;
    intent.grenade = null;
    intent.reload = false;
    intent.medkit = false;
    intent.toggleCrouch = false;
    intent.toggleProne = false;
    intent.stance = undefined;
    intent.moveX *= BALANCE.wounded.crawlMult;
    intent.moveZ *= BALANCE.wounded.crawlMult;
  }

  /** Seconds this soldier still burns (incendiary rounds, a burning patch of ground). */
  burning = 0;
  private burnBy = -1;
  private burnPuff = 0;

  /** Hit by an incendiary round (or walked into flames): may catch alight. */
  incendiaryHit(attackerId: number, component?: string) {
    if (!this.health.alive || this.vehicle || this.waterDepth > 0.4) return;
    if (component !== "flames" && Math.random() >= BALANCE.incendiary.soldierFireChance) return;
    if (this.burning <= 0) this.burnPuff = 0;
    this.burning = BALANCE.incendiary.soldierBurnSec;
    this.burnBy = attackerId;
  }

  /** Burning: hurts until it goes out; wading in puts it out at once. */
  private tickBurning(dt: number) {
    if (this.burning <= 0) return;
    if (this.waterDepth > 0.4 || this.vehicle) {
      this.burning = 0;
      return;
    }
    this.burning -= dt;
    this.burnPuff -= dt;
    if (this.burnPuff <= 0) {
      this.burnPuff = 0.25;
      this.combat.effects.flames(this.tmpB.copy(this.position).setY(this.position.y + this.height * 0.45), 0.55);
    }
    this.combat.burnDamage(this, this.burnBy, BALANCE.incendiary.soldierBurnDps * dt);
  }

  applyExplosion(damage: number) {
    const wasDown = this.downed > 0;
    let killed = applyRawDamage(this.health, damage);
    if (killed && !wasDown && damage < this.health.maxHealth * 1.5 && this.goDown()) killed = false;
    else if (killed) this.die();
    else if (damage > 1) this.model.hit();
    return killed;
  }

  private die() {
    this.hitboxes.setEnabled(false);
    this.collider.setEnabled(false);
    this.model.setDead(true);
    this.aiming = false;
    // Killed in the air: the canopy collapses and comes away; the body drops.
    if (this.chute !== "none" && !this.vehicle) {
      if (this.chute === "open") this.model.dropCanopy();
      this.chute = "none";
      this.model.setParachute(false);
    }
    if (!this.vehicle && this.position.y > 0.3) {
      this.corpseVy = Math.min(0, this.vy);
      Soldier.falling.add(this);
    }
  }

  /** Bodies killed in the air, falling to the ground. */
  private static falling = new Set<Soldier>();
  private corpseVy = 0;

  /** Drop bodies killed in mid-air (call once per tick). */
  static tickFalling(dt: number) {
    for (const s of Soldier.falling) {
      if (s.vehicle || s.health.alive) {
        Soldier.falling.delete(s);
        continue;
      }
      s.corpseVy = Math.max(-55, s.corpseVy + BALANCE.physics.gravity * dt);
      const from = s.position.clone().add(new THREE.Vector3(0, 0.3, 0));
      const hit = s.world.raycast(from, new THREE.Vector3(0, -1, 0), 0.3 - s.corpseVy * dt + 0.05, GROUPS.cameraQuery);
      const floor = hit ? Math.max(0, hit.point.y) : 0;
      s.position.y += s.corpseVy * dt;
      if (s.position.y <= floor) {
        s.position.y = floor;
        Soldier.falling.delete(s);
      }
      s.body.setNextKinematicTranslation(s.position);
      s.model.root.position.copy(s.position);
    }
  }

  /** Current cone half-angle in degrees. */
  spreadDeg(): number {
    const W = BALANCE.weapons;
    const def = this.weapon.def;
    let s = this.aiming ? def.spreadAimDeg : def.spreadHipDeg;
    const speed = this.horizVel.length();
    if (!this.grounded) s *= W.spreadAirMult;
    else if (this.sprinting) s *= W.spreadSprintMult;
    else if (speed > 0.5) s *= W.spreadMoveMult;
    if (this.stance === "crouch") s *= W.spreadCrouchMult;
    if (this.stance === "prone") s *= W.spreadProneMult;
    s *= 1 + this.suppression * BALANCE.infantry.suppressionSpreadMult;
    return s + this.weapon.bloomDeg + extraSpreadFromWounds(this.health);
  }

  private setStance(next: Stance) {
    if (next === this.stance) return;
    this.stance = next;
    this.hitboxes.setStance(next);
    this.model.setStance(next);
  }

  update(dt: number, intent: SoldierIntent) {
    if (!this.health.alive) return;
    const I = BALANCE.infantry;
    tickHealthEffects(this.health, dt);
    if (this.downed > 0) {
      this.tickDowned(dt, intent);
      if (!this.health.alive) return;
    }
    this.yaw = intent.yaw;
    this.pitch = intent.pitch;

    // ── Stance ──
    this.suppression = Math.max(0, this.suppression - BALANCE.infantry.suppressionDecayPerSec * dt);
    if (intent.stance) this.setStance(intent.stance);
    if (intent.toggleCrouch) this.setStance(this.stance === "crouch" ? "stand" : "crouch");
    if (intent.toggleProne) this.setStance(this.stance === "prone" ? "stand" : "prone");

    // ── Water: wading slows you; out of your depth you swim (no weapons) and can drown ──
    const Wt = BALANCE.water;
    const onLow = this.chute === "none" && !this.vehicle && this.position.y < 0.6;
    this.waterDepth = onLow ? Math.max(0, this.world.waterDepth(this.position.x, this.position.z) - this.position.y) : 0;
    this.swimming = this.waterDepth >= Wt.swimDepthM;
    if (this.swimming && this.stance !== "stand") this.setStance("stand");
    if (this.swimming) this.stamina = Math.max(0, this.stamina - (Wt.swimStaminaPerSec / this.role.staminaMult) * dt);
    // Head under: swimming with no strength left, or lying / crouching in deep enough water.
    const under =
      (this.swimming && this.stamina <= 0) || (this.stance === "prone" && this.waterDepth > Wt.proneHeadM) || (this.stance === "crouch" && this.waterDepth > Wt.crouchHeadM);
    if (under) this.breath = Math.max(0, this.breath - dt);
    else this.breath = Math.min(Wt.breathSec, this.breath + dt * Wt.breathRegenPerSec);
    if (this.breath <= 0 && this.isAlive()) this.applyExplosion(Wt.drownDps * dt);
    this.tickBurning(dt);
    if (!this.health.alive) return;
    const sinkTo = this.swimming ? Wt.swimSinkM + (this.stamina <= 0 ? 0.35 : 0) : Math.min(this.waterDepth, Wt.swimDepthM) * 0.9;
    this.sink += (sinkTo - this.sink) * Math.min(1, dt * 4);

    const canSprint = intent.sprint && intent.moveZ > 0.1 && this.stamina > I.staminaMinToSprint && !intent.aim && this.medkitTimer <= 0 && this.waterDepth < Wt.wadeDepthM;
    if (canSprint && this.stance !== "stand") this.setStance("stand");
    this.sprinting = canSprint && this.grounded;

    // Stamina
    if (this.sprinting) this.stamina = Math.max(0, this.stamina - (I.staminaDrainPerSec / this.role.staminaMult) * dt);
    else this.stamina = Math.min(I.staminaMax, this.stamina + I.staminaRegenPerSec * this.role.staminaMult * dt);

    // Capsule height follows stance smoothly.
    const targetH = this.stance === "stand" ? I.standHeight : this.stance === "crouch" ? I.crouchHeight : I.proneHeight;
    this.height += (targetH - this.height) * Math.min(1, I.stanceLerpPerSec * dt);
    const r = Math.min(I.radius, this.height / 2);
    const shape = this.collider.shape as RAPIER.Capsule;
    if (Math.abs(shape.halfHeight - (this.height / 2 - r)) > 0.005) {
      this.collider.setRadius(r);
      this.collider.setHalfHeight(Math.max(0.001, this.height / 2 - r));
      this.collider.setTranslationWrtParent({ x: 0, y: this.height / 2, z: 0 });
    }

    // ── Movement ──
    let speed = this.stance === "prone" ? I.proneSpeed : this.stance === "crouch" ? I.crouchSpeed : I.walkSpeed;
    if (this.sprinting) speed = I.sprintSpeed * this.role.sprintMult;
    speed *= this.role.moveSpeedMult * speedMultiplierFromWounds(this.health);
    if (this.aiming) speed *= I.aimMoveMult;
    if (this.medkitTimer > 0) speed *= 0.4;
    if (this.swimming) speed = Wt.swimSpeed * this.role.moveSpeedMult;
    else if (this.waterDepth > 0.05) speed *= 1 - (1 - Wt.wadeSpeedMult) * Math.min(1, this.waterDepth / Wt.wadeDepthM);

    const fwd = this.tmpA.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = this.tmpB.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3().addScaledVector(fwd, intent.moveZ).addScaledVector(right, intent.moveX);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(speed);
    const A = BALANCE.air;
    const fallSpeed = -this.vy;
    if (this.chute === "freefall") {
      // Space opens the chute; it opens by itself low down (README §5.6).
      if (this.staticLine > 0) this.staticLine -= dt;
      if (intent.jump || this.position.y < A.chuteAutoOpenM || (this.staticLine < 0 && this.staticLine > -1)) this.chute = "open";
      this.horizVel.multiplyScalar(1 - Math.min(1, dt * 0.25));
      this.vy = Math.max(-A.freefallTerminal, this.vy + BALANCE.physics.gravity * dt);
    } else if (this.chute === "open") {
      // Steer the canopy with WASD; drift settles to a gentle descent.
      const steer = wish.clone().normalize().multiplyScalar(speed > 0 && wish.lengthSq() > 0 ? A.chuteSteerSpeed : 0);
      this.horizVel.lerp(steer, Math.min(1, dt * 0.8));
      this.vy += (-A.chuteFallSpeed - this.vy) * Math.min(1, dt * 1.5);
    } else if (this.grounded) this.horizVel.copy(wish);
    else this.horizVel.lerp(wish, Math.min(1, I.airControl * dt * 4));

    if (this.jumpGrace > 0) this.jumpGrace -= dt;
    if (this.chute === "none") {
      if (this.grounded) {
        this.vy = -1;
        // Space jumps (from a crouch it stands up first).
        if (intent.jump && this.stance !== "prone") {
          if (this.stance === "crouch") this.setStance("stand");
          this.vy = I.jumpVelocity;
          this.grounded = false;
          // Snap-to-ground would pull us straight back down, and the first ticks of a jump
          // still touch the ground: ignore it briefly.
          this.jumpGrace = 0.15;
          this.controller.disableSnapToGround();
          this.jumpedAt = performance.now();
        }
      } else {
        this.vy += BALANCE.physics.gravity * dt;
      }
    }

    // Performance (§12.5): a soldier standing still on the ground has nowhere to go, so the
    // character controller (the costliest thing a soldier does) only re-checks the footing now and then.
    // Moved by something else (respawn, dismount, teleport) since the last step: not still.
    const still =
      this.grounded && this.chute === "none" && this.vy <= 0 && this.horizVel.lengthSq() < 1e-4 && Math.abs(this.height - targetH) < 0.01 && this.position.equals(this.stillAt);
    this.idleFor = still ? this.idleFor + dt : 0;
    if (!still || this.idleFor >= BALANCE.perf.idleSoldierRecheckSec) {
      this.idleFor = 0;
      this.move(dt, fallSpeed);
    } else this.body.setNextKinematicTranslation(this.position);
    this.stillAt.copy(this.position);
    this.hitboxes.follow(this.sink > 0.01 ? this.tmpA.copy(this.position).setY(this.position.y - this.sink) : this.position, this.yaw);
    this.model.setParachute(this.chute === "open");

    // ── Equipment ──
    this.usingBinoculars = intent.binoculars && (this.role.equipment.binoculars ?? 0) > 0 && !this.sprinting;
    this.aiming = intent.aim && !this.sprinting && this.switchTimer <= 0 && !this.usingBinoculars && !this.swimming;

    if (intent.medkit && this.medkits > 0 && this.medkitTimer <= 0 && this.health.health < this.health.maxHealth) {
      this.medkitTimer = I.medkitUseSec;
      cancelReload(this.weapon);
    }
    if (this.medkitTimer > 0) {
      this.medkitTimer -= dt;
      if (this.medkitTimer <= 0) {
        this.medkitTimer = 0;
        this.medkits -= 1;
        healFraction(this.health, I.medkitHealFraction);
      }
    }

    // ── Weapons ──
    if (intent.switchWeapon !== 0 && this.weapons.length > 1 && this.medkitTimer <= 0) {
      cancelReload(this.weapon);
      this.weaponIndex = (this.weaponIndex + intent.switchWeapon + this.weapons.length) % this.weapons.length;
      this.switchTimer = SWITCH_TIME;
      this.model.setWeaponClass(this.weapon.def.class, this.scopeOnPrimary && this.weaponIndex === 0);
    }
    this.switchTimer = Math.max(0, this.switchTimer - dt);

    // ── Grenades ──
    this.throwCooldown = Math.max(0, this.throwCooldown - dt);
    if (intent.grenade) this.throwGrenade(intent.grenade, intent.throwDir);

    const w = this.weapon;
    if (intent.reload && this.medkitTimer <= 0) startReload(w);
    const canFire = !this.sprinting && this.switchTimer <= 0 && this.medkitTimer <= 0 && !this.usingBinoculars && !this.swimming;
    const shots = updateWeapon(w, dt, intent.trigger && canFire);
    if (shots > 0) this.lastShotAt = performance.now();
    w.bloomDeg = Math.max(0, w.bloomDeg - BALANCE.weapons.spreadBloomRecoverPerSec * dt);
    for (let i = 0; i < shots; i++) this.fireOne(intent);

    // ── Visuals ──
    this.model.root.position.copy(this.position);
    this.model.root.position.y -= this.sink;
    this.model.root.rotation.y = this.yaw;
    this.model.setAimPitch(this.pitch);
    const an = this.model.anim;
    an.velX = this.horizVel.x;
    an.velZ = this.horizVel.z;
    an.vy = this.vy;
    an.grounded = this.grounded;
    an.sprinting = this.sprinting;
    an.aiming = this.aiming || intent.trigger;
    an.reloading = this.weapon.reloading;
    an.chute = this.chute;
  }

  // ── Multiplayer: remote players' soldiers on the host ────────────────

  private lastRemoteShot = 0;

  /**
   * A remote player's soldier on the host: placed where their client says it is (their own
   * browser runs the movement), posed for everyone else to see, hitboxes following.
   */
  applyRemote(st: { p: [number, number, number]; yaw: number; pitch: number; stance: Stance; vx: number; vz: number; vy: number; grounded: boolean; sprint: boolean; aim: boolean; reload: boolean; weapon: number }) {
    if (!this.health.alive || this.vehicle) return;
    this.position.set(st.p[0], st.p[1], st.p[2]);
    this.yaw = st.yaw;
    this.pitch = st.pitch;
    if (st.stance !== this.stance) this.setStance(st.stance);
    this.horizVel.set(st.vx, 0, st.vz);
    this.vy = st.vy;
    this.grounded = st.grounded;
    this.sprinting = st.sprint;
    this.aiming = st.aim;
    if (st.weapon !== this.weaponIndex && st.weapon >= 0 && st.weapon < this.weapons.length) {
      this.weaponIndex = st.weapon;
      this.model.setWeaponClass(this.weapon.def.class, this.scopeOnPrimary && this.weaponIndex === 0);
    }
    this.body.setNextKinematicTranslation(this.position);
    this.hitboxes.follow(this.position, this.yaw);
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.yaw;
    this.model.setAimPitch(this.pitch);
    const an = this.model.anim;
    an.velX = st.vx;
    an.velZ = st.vz;
    an.vy = st.vy;
    an.grounded = st.grounded;
    an.sprinting = st.sprint;
    an.aiming = st.aim;
    an.reloading = st.reload;
  }

  /** Per-tick upkeep for a remote soldier (bleeding, suppression wearing off). */
  tickRemote(dt: number) {
    if (!this.health.alive) return;
    tickHealthEffects(this.health, dt);
    this.suppression = Math.max(0, this.suppression - BALANCE.infantry.suppressionDecayPerSec * dt);
  }

  /**
   * A remote player fired: resolve the shot on the host from what their client aimed. Shots
   * faster than the weapon can fire are dropped.
   */
  fireRemote(origin: THREE.Vector3, dir: THREE.Vector3, muzzle: THREE.Vector3) {
    if (!this.health.alive || this.vehicle) return false;
    const def = this.weapon.def;
    const now = this.world.time;
    if (now - this.lastRemoteShot < (60 / def.rpm) * 0.7) return false;
    // The origin must be at the soldier (a few metres of slack for lag).
    if (origin.distanceTo(this.position) > 4) return false;
    this.lastRemoteShot = now;
    this.combat.fire(this, def, origin, dir.clone().normalize(), muzzle);
    this.model.fired();
    return true;
  }

  private fireOne(intent: SoldierIntent) {
    const def = this.weapon.def;
    // Opening up after a lull: sometimes with a yell.
    if (performance.now() - this.lastShotAt > 3000 && Math.random() < BALANCE.soldierLife.shoutOnFireChance) this.model.shout(1.2);
    const eye = this.eye(new THREE.Vector3());
    // Find the aim point along the camera ray, then fire from the soldier's eye toward it.
    let dir: THREE.Vector3;
    if (intent.aimOrigin && intent.aimDir) {
      const hit = this.world.raycast(intent.aimOrigin, intent.aimDir, BALANCE.weapons.bulletMaxRangeM, undefined, { owner: this });
      const target = hit ? hit.point : intent.aimOrigin.clone().addScaledVector(intent.aimDir, BALANCE.weapons.bulletMaxRangeM);
      dir = target.sub(eye).normalize();
      // If the target point is behind the eye (camera clipped past a wall), fall back to camera dir.
      if (dir.dot(intent.aimDir) < 0.2) dir = intent.aimDir.clone();
    } else {
      dir = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    }
    const spread = this.spreadDeg();
    const d = randomInCone(dir, spread);
    const shotDir = new THREE.Vector3(d.x, d.y, d.z).normalize();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const muzzle = eye.clone().addScaledVector(right, 0.18).add(new THREE.Vector3(0, -0.15, 0)).addScaledVector(shotDir, 0.7);
    this.combat.fire(this, def, eye, shotDir, muzzle);

    const W = BALANCE.weapons;
    if (def.fireMode === "auto") this.weapon.bloomDeg = Math.min(W.spreadBloomMaxDeg, this.weapon.bloomDeg + W.spreadBloomPerShotDeg);
    let recoil = def.recoilDeg;
    if (this.stance === "crouch") recoil *= 0.8;
    if (this.stance === "prone") recoil *= 0.55;
    this.model.fired();
    this.onFired?.(this, recoil);
  }

  /**
   * Enter or leave a vehicle. While mounted the soldier has no body, hitboxes or model of its own;
   * the vehicle positions it and owns any exposed-crew hitboxes.
   */
  /**
   * Rapier's character controller ignores colliders it already overlaps, so a soldier who dips
   * into the ground keeps sinking. Lift the feet back onto whatever surface they're in (ground,
   * roof, box top — up to a step's height) every tick.
   */
  /** Grenades left (frag, smoke, anti-tank). */
  grenades = { frag: 0, smoke: 0, at: 0 };
  private throwCooldown = 0;
  /** Told when a grenade leaves the hand (first-person arm swing). */
  onThrew?: (s: Soldier, kind: GrenadeKind) => void;

  /** Throw one: along the aim, lifted a little (or along `dir`, for the AI's lobs). */
  throwGrenade(kind: GrenadeKind, dir?: THREE.Vector3): boolean {
    const G = BALANCE.grenades;
    if (!this.health.alive || this.vehicle || this.swimming || this.chute !== "none" || this.medkitTimer > 0 || this.throwCooldown > 0) return false;
    if (this.grenades[kind] <= 0) return false;
    this.grenades[kind] -= 1;
    this.throwCooldown = G.throwCooldownSec;
    const lift = (G.throwLiftDeg * Math.PI) / 180;
    const p = Math.min(Math.PI / 2 - 0.05, this.pitch + lift);
    const d = dir?.clone() ?? new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(p), Math.sin(p), -Math.cos(this.yaw) * Math.cos(p));
    let speed = G.throwSpeed * (this.stance === "prone" ? G.proneSpeedMult : 1) * (kind === "at" ? G.atSpeedMult : 1);
    if (dir) speed = dir.length() > 1.01 ? dir.length() : speed;
    d.normalize();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const origin = this.eye(new THREE.Vector3()).addScaledVector(right, 0.2).addScaledVector(d, 0.45);
    const vel = d.multiplyScalar(speed).addScaledVector(this.horizVel, 0.5);
    this.combat.throwGrenade(this, this.nation.id, kind, origin, vel);
    this.model.threw();
    this.lastShotAt = performance.now();
    this.onThrew?.(this, kind);
    return true;
  }

  /** How long this soldier has stood still (see update: the controller is skipped meanwhile). */
  private idleFor = 0;
  private stillAt = new THREE.Vector3(NaN, 0, 0);

  /** One step of the character controller along the current velocity. */
  private move(dt: number, fallSpeed: number) {
    const desired = { x: this.horizVel.x * dt, y: this.vy * dt, z: this.horizVel.z * dt };
    this.controller.computeColliderMovement(this.collider, desired, undefined, GROUPS.moverQuery);
    const m = this.controller.computedMovement();
    const wasAirborne = !this.grounded;
    this.grounded = this.controller.computedGrounded() && this.jumpGrace <= 0 && this.vy <= 0.5;
    if (this.grounded && wasAirborne) {
      this.controller.enableSnapToGround(0.3);
      this.land(fallSpeed);
    }
    if (!this.grounded && this.vy > 0 && desired.y > 0 && m.y < desired.y * 0.3) this.vy = 0; // bumped head
    this.position.set(this.position.x + m.x, this.position.y + m.y, this.position.z + m.z);
    if (this.position.y < -20) this.position.set(0, 2, 0); // fell out of the world
    this.depenetrate(fallSpeed);
    this.body.setNextKinematicTranslation(this.position);
  }

  private depenetrate(fallSpeed: number) {
    if (this.vy > 0.5 || this.vehicle) return;
    const p = this.position;
    const reach = 0.4;
    const hit = this.world.raycast(this.tmpA.set(p.x, p.y + reach, p.z), DOWN, reach + 0.02, GROUPS.cameraQuery);
    let floor = hit && hit.distance > 0.001 ? hit.point.y : -Infinity;
    // The map's ground plane is flat at y = 0.
    floor = Math.max(floor, 0);
    if (p.y < floor - 0.002) {
      p.y = floor;
      if (!this.grounded) {
        this.grounded = true;
        this.controller.enableSnapToGround(0.3);
        if (this.chute !== "none" || fallSpeed > 1) this.land(fallSpeed);
      }
      if (this.vy < -1) this.vy = -1;
    }
  }

  /** Touching down: the chute packs away; a hard fall hurts or kills. */
  private land(fallSpeed: number) {
    const chuted = this.chute !== "none";
    this.chute = "none";
    this.staticLine = 0;
    this.model.setParachute(false);
    if (chuted) {
      // Landing in trees or water hurts (README §6.1).
      const hazard = this.world.hazardAt(this.position.x, this.position.z);
      const P = BALANCE.para;
      const dmg = hazard === "tree" ? P.treeLandingDamage : hazard === "water" ? P.waterLandingDamage : 0;
      if (dmg > 0 && applyRawDamage(this.health, dmg)) this.die();
      this.onChuteLanding?.(this, hazard);
    }
    const fatal = BALANCE.air.fatalFallSpeed;
    if (fallSpeed > fatal) {
      if (applyRawDamage(this.health, 1e6)) this.die();
    } else if (fallSpeed > fatal * 0.6) {
      if (applyRawDamage(this.health, ((fallSpeed - fatal * 0.6) / (fatal * 0.4)) * 80)) this.die();
    }
  }

  /**
   * How hard this soldier is to see: a multiplier on enemy detection range. Lying still in good
   * camouflage is best; moving, standing up and firing give you away (README §10).
   */
  private bushAt = new THREE.Vector3(NaN, 0, 0);
  private bushHere = false;
  /** In a bush? Remembered until the soldier moves (asked by every enemy weighing targets). */
  private inBushHere(): boolean {
    if (this.position.x !== this.bushAt.x || this.position.z !== this.bushAt.z) {
      this.bushAt.copy(this.position);
      this.bushHere = this.world.inBush(this.position.x, this.position.z);
    }
    return this.bushHere;
  }

  concealment(): number {
    const C = BALANCE.camouflage;
    let m = this.stance === "prone" ? C.proneMult : this.stance === "crouch" ? C.crouchMult : 1;
    // In a bush (lying or crouched in it hides you best).
    if (this.inBushHere()) m *= this.stance === "stand" ? C.bushStandMult : C.bushLowMult;
    const c = this.camo;
    m *= 1 - (c.face * C.faceWeight + c.leaves * C.leavesWeight + c.net * C.netWeight) * C.maxCut;
    // Movement and muzzle flash undo it.
    m += (1 - m) * Math.min(1, this.horizVel.length() / C.movingFullSpeed);
    if (performance.now() - this.lastShotAt < C.shotRevealSec * 1000) m = Math.max(m, C.shotRevealMult);
    // Glass up: the sun flashes off the lens.
    if (this.isScoped()) m = Math.max(m, C.glassRevealMult);
    return m;
  }

  /** Apply camouflage (and show it on the model). */
  setCamo(c: { face: number; leaves: number; net: number }) {
    this.camo = { ...c };
    this.model.setCamo(c, this.nation.id);
  }

  /** Thrown clear of an aircraft with this velocity: free fall until the chute opens. */
  launch(vel: THREE.Vector3, staticLineSec = 0) {
    this.chute = "freefall";
    this.staticLine = staticLineSec;
    this.vy = vel.y;
    this.horizVel.set(vel.x, 0, vel.z);
    this.grounded = false;
  }

  setVehicle(v: Tank | Plane | Helicopter | Boat | null, exitAt?: THREE.Vector3Like, yaw?: number) {
    this.vehicle = v;
    const on = v === null;
    this.collider.setEnabled(on && this.health.alive);
    this.hitboxes.setEnabled(on && this.health.alive);
    this.model.setVisible(on);
    this.aiming = false;
    this.sprinting = false;
    if (on && exitAt) {
      this.position.set(exitAt.x, exitAt.y, exitAt.z);
      this.body.setTranslation(this.position, true);
      this.hitboxes.follow(this.position, yaw ?? this.yaw);
      if (yaw !== undefined) this.yaw = yaw;
      this.vy = 0;
      this.setStance("stand");
    }
  }

  /** Called by a vehicle each tick to carry its crew along. */
  carryTo(pos: THREE.Vector3Like, yaw: number) {
    this.position.set(pos.x, pos.y, pos.z);
    this.yaw = yaw;
    this.body.setNextKinematicTranslation(this.position);
  }

  /** Teleport, restoring full health/ammo (used for respawn). */
  respawn(pos: THREE.Vector3Like, yaw: number) {
    Object.assign(this.health, createHealth(this.role.health));
    this.weapons.splice(0, this.extraWeapons);
    this.extraWeapons = 0;
    for (let i = 0; i < this.weapons.length; i++) this.weapons[i] = createWeaponState(this.weapons[i].def);
    this.weaponIndex = 0;
    this.medkits = this.role.equipment.medkit ?? 0;
    this.stamina = BALANCE.infantry.staminaMax;
    this.breath = BALANCE.water.breathSec;
    this.sink = 0;
    this.suppression = 0;
    this.vehicle = null;
    this.chute = "none";
    this.model.setParachute(false);
    this.model.setVisible(true);
    this.position.set(pos.x, pos.y, pos.z);
    this.body.setTranslation(this.position, true);
    this.yaw = yaw;
    this.vy = 0;
    this.setStance("stand");
    this.downed = 0;
    this.patching = 0;
    this.collider.setEnabled(true);
    this.hitboxes.setEnabled(true);
    this.model.setDead(false);
    this.model.setWeaponClass(this.weapon.def.class, this.scopeOnPrimary && this.weaponIndex === 0);
  }

  /** Set health to a fraction of maximum (crew leaving a tank wounded). */
  setHealthFraction(f: number) {
    this.health.health = Math.max(1, Math.min(1, f) * this.health.maxHealth);
  }

  /**
   * Swap the weapon in hand for the one a fallen soldier dropped (user request: pick up weapons).
   * The body is left holding ours. Returns the name of what was picked up.
   * DESIGN-NOTE: the magazine and reserve come with it as they were; an empty gun is still a gun.
   */
  takeWeaponFrom(body: Soldier): string | null {
    if (body.isAlive() || !this.isAlive() || body === this) return null;
    const theirs = body.weapons[body.weaponIndex];
    const mine = this.weapons[this.weaponIndex];
    if (!theirs || !mine || theirs.def.id === mine.def.id) return null;
    this.weapons[this.weaponIndex] = theirs;
    body.weapons[body.weaponIndex] = mine;
    this.model.setWeaponClass(theirs.def.class, false);
    body.model.setWeaponClass(mine.def.class, false);
    return theirs.def.name;
  }

  /**
   * Carry an extra weapon with a given number of rounds (a dismounted tank MG, README §4.5).
   * It becomes the selected weapon.
   */
  addCarriedWeapon(def: WeaponDef, rounds: number) {
    const w = createWeaponState(def);
    w.mag = Math.min(def.magazine, rounds);
    w.reserve = Math.max(0, rounds - w.mag);
    this.weapons.unshift(w);
    this.extraWeapons++;
    this.weaponIndex = 0;
    this.model.setWeaponClass(def.class);
  }

  /** Remove from the world for good. */
  dispose() {
    // A body killed in mid-air and removed before it lands (respawn, battle end): its rigid body
    // is gone, and moving it would crash the physics engine.
    Soldier.falling.delete(this);
    this.world.removeDamageable(this);
    this.hitboxes.dispose();
    this.world.physics.removeRigidBody(this.body);
    this.world.scene.remove(this.model.root);
    this.model.dispose();
  }

  medkitProgress(): number {
    return this.medkitTimer > 0 ? 1 - this.medkitTimer / BALANCE.infantry.medkitUseSec : 0;
  }

  movingAmount(): number {
    return Math.min(1, this.horizVel.length() / BALANCE.infantry.walkSpeed);
  }

  hud(): Partial<HudState> {
    const w = this.weapon;
    return {
      health: this.health.health,
      maxHealth: this.health.maxHealth,
      stamina: this.stamina,
      breath: this.breath < BALANCE.water.breathSec - 0.05 ? this.breath / BALANCE.water.breathSec : null,
      water: this.swimming ? "swim" : this.waterDepth > 0.3 ? "wade" : null,
      weaponName: w.def.name,
      fireMode: w.def.fireMode,
      mag: w.mag,
      reserve: w.reserve,
      reloading: reloadProgress(w),
      stance: this.stance,
      aiming: this.aiming || this.usingBinoculars,
      scoped: this.isScoped(),
      zoom: this.zoom(),
      spreadDeg: this.spreadDeg(),
      medkits: this.medkits,
      grenades: { ...this.grenades },
      medkitProgress: this.medkitProgress(),
      legWounded: this.health.legSlowSec > 0,
      armWounded: this.health.armSwaySec > 0,
      suppression: this.suppression,
    };
  }
}
