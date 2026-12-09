import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { TankPaint } from "../data/paint";
import { BALANCE } from "../config/balance";
import { NATIONS, type NationDef } from "../data/nations";
import {
  COMPONENT_NAMES,
  DEFAULT_COMPONENTS as DEFAULT_LAYOUT,
  CREW_NAMES,
  shellStats,
  tankDims,
  type ComponentId,
  type CrewRole,
  type ShellKind,
  type ShellStats,
  type TankDef,
  type TankDims,
} from "../data/tanks";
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
import type { Boat } from "./boat";
import { createWeaponState, updateWeapon, reloadProgress, type WeaponState } from "./weaponState";
import { applyModules, type TankLoadoutSpec } from "./tankLoadout";
import {
  allCrewOut,
  applyDamage,
  componentOf,
  createDamageState,
  crewOut,
  exitDistance,
  levelOf,
  needsRepair,
  nextCommander,
  partSpheres,
  repairComponents,
  tankModifiers,
  traceShell,
  type DamageLevel,
  type DamageState,
  type TankModifiers,
  type TraceHit,
} from "./tankDamage";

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
  /** Pintle MG (commander, hatch open): fire toward this world direction. */
  firePintle: boolean;
  pintleDir: THREE.Vector3 | null;
  fireRockets: boolean;
  /** Pressed: fire a smoke salvo. */
  smoke: boolean;
  /** Held: repair with a spare parts kit (or put out a fire with the extinguisher). */
  repair: boolean;
}

export function emptyTankIntent(): TankIntent {
  return { throttle: 0, steer: 0, aimYaw: null, aimPitch: null, fireMain: false, fireCoax: false, toggleHatch: false, selectAmmo: null, repair: false, firePintle: false, pintleDir: null, fireRockets: false, smoke: false };
}

/** Why a tank was knocked out. */
export type KnockoutCause = "ammo" | "crew" | "fire" | "wreck";

export interface CrewHud {
  role: CrewRole;
  name: string;
  level: DamageLevel;
  absent: boolean;
  /** Normalised hull position for the silhouette (x right, z back). */
  x: number;
  z: number;
}

export interface ComponentHud {
  id: ComponentId;
  name: string;
  level: DamageLevel;
  /** Spheres in normalised hull space for the silhouette. */
  spots: { x: number; z: number; r: number }[];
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
  crew: CrewHud[];
  components: ComponentHud[];
  onFire: boolean;
  extinguishers: number;
  repairKits: number;
  /** 0..1 while repairing. */
  repair: number;
  canRepair: boolean;
  minimap: boolean;
  buttonedOnly: boolean;
  immobile: boolean;
  turretJammed: boolean;
  gunBroken: boolean;
  hullMg: string | null;
  pintle: string | null;
  rockets: { name: string; left: number } | null;
  smoke: number | null;
  weightTonnes: number;
  ammo: Record<ShellKind, number>;
  selected: ShellKind;
  loaded: ShellKind | null;
  reload: number; // 0..1, 1 = ready
  hatch: "open" | "closed" | "moving";
  exposed: boolean;
  turretYawDeg: number;
  /** Tankette: the machine guns are the main weapon (no shells). */
  mgOnly: boolean;
  coaxName: string;
  coaxMag: number;
  coaxReserve: number;
  shellVelocity: number;
}

/**
 * A tank (README §4). Kinematic movement with a character controller for collisions, a
 * slewing turret and gun, a hatch that exposes the commander, ballistic shells, coaxial and hull
 * MGs, armour resolved per part and facing, and crew & component damage (README §4.4): a
 * penetrating shell is traced through the hull and wounds whoever and whatever it passes.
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
  /** Pintle MG: 0 stowed → 1 on the mount; aim relative to the turret. */
  pintleT = 0;
  private pintleHold = 0;
  private pintleYaw = 0;
  private pintlePitch = 0;
  hatchT = 1;
  alive = true;
  /** The soldier in the commander's seat (player-controlled). */
  occupant: Soldier | null = null;
  damage: DamageState;
  mods: TankModifiers;
  /** Commander killed; a crewman moved up and Commander View is lost (README §4.4). */
  commanderReplaced = false;
  /** Crew bailed out; the tank stays on the map and can be re-entered or destroyed. */
  abandoned = false;
  extinguishers: number = BALANCE.tankDamage.defaultExtinguishers;
  repairKits: number = BALANCE.tankDamage.defaultRepairKits;
  repairProgress = 0;
  knockoutCause: KnockoutCause | null = null;
  readonly hullMg: WeaponState | null;
  /** Commander's pintle MG (Garage module). */
  readonly pintle: WeaponState | null;
  /** Garage loadout folded into the tank's numbers (README §4.2). */
  readonly spec: TankLoadoutSpec;
  /** Base tank data; `def` is the effective one with modules applied. */
  readonly baseDef: TankDef;
  readonly def: TankDef;
  rocketsLeft = 0;
  smokeLeft = 0;
  private rocketCooldown = 0;
  /** Fired when the tank is knocked out (immediately on a hit, or later by fire). */
  onKnockedOut?: (t: Tank, attackerId: number, cause: KnockoutCause) => void;
  /** Crew / component news for the player's feed. */
  onDamageEvent?: (t: Tank, text: string) => void;
  readonly ammo: Record<ShellKind, number>;
  selectedAmmo: ShellKind = "AP";
  loadedAmmo: ShellKind | null = "AP";
  reloadLeft = 0;
  /** SPAAG: rounds left in the clip (0 for battle tanks). */
  aaClip = 0;
  private aaBarrel = 0;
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
  /**
   * Beach assault: the landing craft carrying this tank in. While aboard the tracks are idle (the
   * turret and guns still work); the craft puts it ashore with `landAt`.
   */
  carrier: Boat | null = null;
  /** Put ashore off a landing craft (the AI crew picks up its orders from there). */
  onLanded?: (t: Tank) => void;
  private burnTimer = 0;
  private burnLeft = 0;
  private swayT = 0;
  private reloadTotal = 0;
  private lastAttackerId = -1;
  private fireCommanderDmg = 0;
  private readonly commanderSeat: number;
  private q = new THREE.Quaternion();
  private tmp = new THREE.Vector3();

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    baseDef: TankDef,
    readonly team: number,
    pos: THREE.Vector3Like,
    yaw: number,
    modules: readonly string[] = [],
    paint: TankPaint | null = null,
  ) {
    this.baseDef = baseDef;
    this.spec = applyModules(baseDef, modules, { ...BALANCE.modules, ...BALANCE.tank, ...BALANCE.tankDamage });
    const def = this.spec.def;
    this.def = def;
    this.nation = NATIONS[def.nation];
    this.label = def.name;
    this.dims = tankDims(def);
    this.position.set(pos.x, pos.y, pos.z);
    this.hullYaw = yaw;

    // One AP round starts in the breech.
    this.ammo = { ...this.spec.ammo };

    const M = BALANCE.modules;
    const lmg: WeaponDef = getWeapon(this.nation.weapons.lmg);
    const up = this.spec.coaxUpgrade;
    const mg = def.mg;
    // A tankette's machine-gun mount is its main weapon: one belt-fed state firing every gun in turn.
    this.coax = mg ? createWeaponState({
      ...lmg,
      id: `${lmg.id}_mount`,
      name: mg.name,
      magazine: mg.belt,
      reserveMags: mg.spareBelts,
      reloadSec: mg.reloadSec,
      rpm: mg.rpm * mg.count,
      muzzleVelocity: def.mainGun.muzzleVelocity,
    }) : createWeaponState({
      ...lmg,
      id: `${lmg.id}_coax`,
      name: `Coax ${lmg.name}`,
      magazine: up ? M.coaxUpgradeMagazine : 150,
      reserveMags: up ? Math.round((8 * 150 * M.coaxUpgradeReserveMult) / M.coaxUpgradeMagazine) : 8,
      reloadSec: 6,
      rpm: lmg.rpm * (up ? M.coaxUpgradeRpmMult : 1),
    });
    this.hullMg = this.spec.hullMg
      ? createWeaponState({ ...lmg, id: `${lmg.id}_hull`, name: `Hull ${lmg.name}`, magazine: 150, reserveMags: 6 * this.spec.hullMgReserveMult, reloadSec: 6 })
      : null;
    this.pintle = this.spec.pintleMg ? createWeaponState({ ...lmg, id: `${lmg.id}_pintle`, name: `Pintle ${lmg.name}`, magazine: 100, reserveMags: 6, reloadSec: 5 }) : null;
    this.rocketsLeft = this.spec.rockets?.count ?? 0;
    this.smokeLeft = this.spec.smokeCharges;
    this.extinguishers = this.spec.extinguishers;
    this.repairKits = this.spec.repairKits;
    this.reloadTotal = def.mainGun.reloadSec;
    this.armAA();

    this.damage = createDamageState(def, BALANCE.tankDamage);
    this.commanderSeat = def.crew.findIndex((c) => c.role === "commander");
    this.mods = this.computeMods();

    this.model = new TankModel(def, this.dims, this.nation, this.spec.visuals, this.spec.gunLengthMult, paint);
    world.scene.add(this.model.root);

    // Movement body + collider (blocks soldiers and other tanks; hit by nothing).
    const [hw, hh, hl] = this.dims.hull;
    const bodyH = this.model.hullY + hh / 2;
    this.body = world.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z).setRotation(this.yawQuat(yaw)),
    );
    this.moveCollider = world.physics.createCollider(
      // Bottom just under the origin: with the controller's 5 cm skin the tracks rest on the
      // ground instead of sinking 20 cm into it (which buried the small tankettes).
      RAPIER.ColliderDesc.cuboid(hw / 2, bodyH / 2 - 0.05, hl / 2).setTranslation(0, bodyH / 2 - 0.1, 0).setCollisionGroups(GROUPS.mover),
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

  /** Bullets and splash never get through armour; only armour hits matter (exposed crew have their own hitboxes). */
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

  /** An enemy soldier at a crewed tank can climb up and force the hatch open. */
  canForceHatch(s: Soldier): boolean {
    return (
      this.alive &&
      !this.abandoned &&
      !this.occupant &&
      s.team !== this.team &&
      !allCrewOut(this.damage) &&
      s.position.distanceTo(this.position) < BALANCE.tank.enterRangeM + this.dims.hull[2] / 2
    );
  }

  /**
   * The hatch is forced: every crewman still able to fight climbs out to take on the intruder.
   * The tank is left abandoned. Returns the crew who got out.
   */
  forceHatch(): { role: CrewRole; health: number }[] {
    const crew: { role: CrewRole; health: number }[] = [];
    for (const c of this.damage.crew) {
      if (!crewOut(c)) crew.push({ role: c.role, health: c.health / BALANCE.tankDamage.crewHealth });
      c.absent = true;
    }
    this.abandoned = true;
    this.hatchOpen = true;
    this.speed = 0;
    this.mods = this.computeMods();
    return crew;
  }

  /**
   * Put a soldier in the commander's seat. `promoted` means a crewman moved up after the
   * commander was killed: the hatch stays shut from then on.
   */
  mount(s: Soldier, promoted = false) {
    this.occupant = s;
    s.setVehicle(this);
    this.world.registerHitbox(this.cmdHead, { owner: s, zone: "head" });
    this.world.registerHitbox(this.cmdTorso, { owner: s, zone: "torso" });
    const cmd = this.damage.crew[this.commanderSeat];
    if (cmd) {
      cmd.absent = false;
      cmd.health = BALANCE.tankDamage.crewHealth;
    }
    this.commanderReplaced = promoted;
    this.abandoned = false;
    this.hatchOpen = !promoted;
    if (promoted) this.hatchT = Math.min(this.hatchT, 0.99);
    this.mods = this.computeMods();
  }

  /** Living crew who could move up into the commander's seat. */
  canPromote(): boolean {
    return this.alive && nextCommander(this.damage) >= 0;
  }

  /**
   * The commander is dead: the next crewman takes over. Their seat is left empty (that role is
   * lost). Returns the role and health fraction of the crewman who moved up.
   */
  promoteCrew(): { role: CrewRole; health: number } | null {
    const i = nextCommander(this.damage);
    if (i < 0) return null;
    const c = this.damage.crew[i];
    const health = c.health / BALANCE.tankDamage.crewHealth;
    c.absent = true;
    this.onDamageEvent?.(this, `${CREW_NAMES[c.role]} takes command — Commander View lost`);
    return { role: c.role, health };
  }

  /** A crewman climbs back into an empty seat (re-crewing an abandoned tank). */
  reseat(role: CrewRole, healthFrac: number): boolean {
    const c = this.damage.crew.find((x) => x.role === role && x.absent);
    if (!c) return false;
    c.absent = false;
    c.health = Math.max(1, healthFrac * BALANCE.tankDamage.crewHealth);
    this.mods = this.computeMods();
    return true;
  }

  /**
   * Bail out (README §4.5): the occupant and every crewman still able to move leave. The tank is
   * abandoned but stays on the map. Returns the crewmen who got out (besides the occupant).
   */
  bailOut(): { soldier: Soldier | null; crew: { role: CrewRole; health: number }[] } {
    const crew: { role: CrewRole; health: number }[] = [];
    this.damage.crew.forEach((c, i) => {
      if (i === this.commanderSeat) return;
      if (!crewOut(c)) crew.push({ role: c.role, health: c.health / BALANCE.tankDamage.crewHealth });
      c.absent = true;
    });
    const cmd = this.damage.crew[this.commanderSeat];
    if (cmd) cmd.absent = true;
    const soldier = this.dismount();
    this.abandoned = true;
    this.repairProgress = 0;
    this.mods = this.computeMods();
    return { soldier, crew };
  }

  /** Rounds left for the MG a crewman can carry out (coax, else hull MG). */
  dismountableMg(): { def: WeaponDef; rounds: number } | null {
    const mg = this.coax.mag + this.coax.reserve > 0 ? this.coax : this.hullMg;
    if (!mg) return null;
    const rounds = mg.mag + mg.reserve;
    if (rounds <= 0) return null;
    mg.mag = 0;
    mg.reserve = 0;
    return { def: getWeapon(this.nation.weapons.lmg), rounds };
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
    // DESIGN-NOTE: infantry anti-tank weapons (Bazooka, Panzerschreck, PIAT, VB, PTRD) punch
    // through any armour, at any angle (user request) — the armour model still decides for guns.
    if (hit.antiTank) outcome = "penetrated";
    else if (!hit.heat && isRicochet(angleDeg)) outcome = "ricochet";
    else outcome = penetrationMm >= effectiveArmorMm ? "penetrated" : "blocked";
    let killed = false;
    let knockedOut: string[] = [];
    if (this.alive) {
      this.lastAttackerId = hit.attackerId;
      if (outcome === "penetrated") {
        knockedOut = this.penetrate(hit, Math.max(penetrationMm - effectiveArmorMm, hit.antiTank ? 60 : 0));
        // Anti-tank rounds that get inside usually finish it: ammunition or fuel goes up.
        const K = BALANCE.tankDamage;
        if (hit.antiTank && this.alive && Math.random() < (hit.heat ? K.atRocketKillChance : K.atRifleKillChance)) {
          this.knockOut(hit.attackerId, Math.random() < 0.5 ? "ammo" : "fire");
          knockedOut = [...knockedOut, "TANK DESTROYED"];
        }
      } else if ((hit.splashRadiusM ?? 0) > 0) {
        // HE that doesn't get through can still break a track.
        knockedOut = this.blastTracks(hit);
      }
      killed = !this.alive;
    }
    return { outcome, facing, armorMm, effectiveArmorMm, penetrationMm, angleDeg, killed, knockedOut };
  }

  /** Convert a world point into the hull frame used by the damage model. */
  private toHull(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(p).sub(this.position).applyAxisAngle(UP, -this.hullYaw);
  }

  /**
   * A rifle-calibre round on the armour: it can't get through, but it chips the outside. Any gun
   * can shoot a track off (user request), a few points a hit; a sniper's aimed round also chips
   * the engine deck, the gun and the ammunition stowage, and now and then finds a vision slit.
   */
  // DESIGN-NOTE: deliberately small — around 14 sniper hits or 34 machine-gun hits wreck a track,
  // and only slit shots hurt the crew — so small arms can cripple a careless tank, not kill it.
  applySmallArmsHit(point: THREE.Vector3, attackerId: number, sniper: boolean): string | null {
    if (!this.alive) return null;
    const K = BALANCE.tankDamage;
    const at = this.toHull(point, new THREE.Vector3());
    const parts = partSpheres(this.def, this.dims, this.model.hullY, this.turretYaw);
    const nearest = (kind: "crew" | "component") => {
      let best: (typeof parts)[number] | null = null;
      let bestD = Infinity;
      for (const p of parts) {
        if (p.key.kind !== kind) continue;
        if (p.key.kind === "crew" && crewOut(this.damage.crew[p.key.index])) continue;
        const d = Math.hypot(p.centre.x - at.x, p.centre.y - at.y, p.centre.z - at.z) - p.radius;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best ? { part: best, dist: bestD } : null;
    };
    if (sniper && Math.random() < K.sniperSlitChance) {
      const c = nearest("crew");
      if (c) {
        const out = this.applyTrace([{ key: c.part.key, damage: K.sniperSlitDamage, direct: true }], attackerId);
        return out.length ? out.join(", ") : "Vision slit — crewman wounded";
      }
    }
    const n = nearest("component");
    if (!n || n.part.key.kind !== "component") return null;
    const id = n.part.key.id;
    const track = id === "trackL" || id === "trackR";
    // Ordinary guns only hurt a track, and only when the round strikes right by it.
    if (!sniper && (!track || n.dist > K.trackHitReachM)) return null;
    // Chip damage starts no fires and sets off no ammunition.
    const comp = componentOf(this.damage, id);
    if (!comp || comp.health <= 0) return null;
    comp.health = Math.max(0, comp.health - (sniper ? K.sniperChipDamage : K.trackChipDamage));
    this.mods = this.computeMods();
    if (comp.health <= 0) {
      const name = COMPONENT_NAMES[id];
      this.onDamageEvent?.(this, `${name} knocked out`);
      this.checkKnockout(attackerId);
      return `${name} knocked out`;
    }
    return `${COMPONENT_NAMES[id]} chipped (${Math.round(comp.health)}%)`;
  }

  private penetrate(hit: ArmorHit, excessMm: number): string[] {
    const K = BALANCE.tankDamage;
    const entry = this.toHull(hit.point, new THREE.Vector3());
    const dir = hit.dir.clone().applyAxisAngle(UP, -this.hullYaw).normalize();
    const parts = partSpheres(this.def, this.dims, this.model.hullY, this.turretYaw);
    // A buttoned-up commander is only reached through the turret (README §4.4).
    const skipCrew = hit.part === "turret" || this.commanderExposed() || this.commanderSeat < 0 ? [] : [this.commanderSeat];
    const he = (hit.splashRadiusM ?? 0) > 0;
    // The shell stops at the far wall: no reaching the far track through the hull.
    const [hw, hh, hl] = this.dims.hull;
    const top = this.model.turretY + this.dims.turret[1] / 2;
    const inside = exitDistance(
      { x: -hw / 2 + 0.05, y: this.model.hullY - hh / 2, z: -hl / 2 },
      { x: hw / 2 - 0.05, y: top, z: hl / 2 },
      entry,
      dir,
    );
    const hits = traceShell(parts, entry, dir, {
      damage: hit.damage,
      length: Math.min(inside, K.traceBaseM + Math.max(0, excessMm) / K.traceExcessDivisor),
      spallRadius: K.spallRadiusM + (hit.penetrationMm > 150 ? 0.15 : 0),
      spallFraction: K.spallFraction,
      crewDirectMult: K.crewDirectMult,
      componentDirectMult: K.componentDirectMult,
      burst: he ? { radius: K.heInsideRadiusM } : undefined,
      skipCrew,
    });
    return this.applyTrace(hits, hit.attackerId);
  }

  private blastTracks(hit: ArmorHit): string[] {
    const local = this.toHull(hit.point, new THREE.Vector3());
    const parts = partSpheres(this.def, this.dims, this.model.hullY, this.turretYaw).filter(
      (p) => p.key.kind === "component" && (p.key.id === "trackL" || p.key.id === "trackR"),
    );
    const r = (hit.splashRadiusM ?? 0) * 0.5;
    const hits: TraceHit[] = [];
    for (const p of parts) {
      const d = local.distanceTo(new THREE.Vector3(p.centre.x, p.centre.y, p.centre.z)) - p.radius;
      if (d < r) hits.push({ key: p.key, damage: hit.damage * 1.2 * (1 - Math.max(0, d) / r), direct: d <= 0 });
    }
    // Only the nearest sphere of each track counts.
    const best = new Map<string, TraceHit>();
    for (const h of hits) {
      const id = h.key.kind === "component" ? h.key.id : "";
      if (!best.has(id) || best.get(id)!.damage < h.damage) best.set(id, h);
    }
    return this.applyTrace([...best.values()], hit.attackerId);
  }

  private applyTrace(hits: TraceHit[], attackerId: number): string[] {
    const K = BALANCE.tankDamage;
    const occupant = this.occupant;
    const ammoBefore = componentOf(this.damage, "ammoRack")?.health ?? 0;
    const res = applyDamage(this.damage, hits, occupant ? (dmg) => !!occupant.applyHit("torso", dmg)?.killed : undefined);

    // Fires and ammo.
    const directIds = new Set(hits.filter((h) => h.direct && h.key.kind === "component").map((h) => (h.key as { id: ComponentId }).id));
    if (res.hitComponents.includes("engine") && Math.random() < K.engineFireChance * (directIds.has("engine") ? 1 : 0.4)) this.startFire();
    if (res.hitComponents.includes("fuel") && Math.random() < K.fuelFireChance * (directIds.has("fuel") ? 1 : 0.4)) this.startFire();
    if (res.hitComponents.includes("ammoRack")) {
      const chance = K.ammoRackDetonateChance * (directIds.has("ammoRack") ? 1 : 0.35);
      if (Math.random() < chance) {
        this.knockOut(attackerId, "ammo");
        return [...res.knockedOut, "AMMO RACK DETONATION"];
      }
      const rack = componentOf(this.damage, "ammoRack");
      if (rack && ammoBefore > 0 && rack.health <= 0) {
        // A wrecked rack that didn't go up still loses half the stowed rounds.
        for (const k of ["AP", "HE", "APCR"] as ShellKind[]) this.ammo[k] = Math.floor(this.ammo[k] / 2);
      }
    }
    for (const name of res.knockedOut) this.onDamageEvent?.(this, `${name} knocked out`);
    this.mods = this.computeMods();
    this.checkKnockout(attackerId);
    return res.knockedOut;
  }

  /** Incendiary rounds on the outside: now and then the engine deck catches. */
  incendiaryHit() {
    if (this.alive && Math.random() < BALANCE.incendiary.tankFireChance) this.startFire();
  }

  private startFire() {
    if (this.damage.onFire) return;
    this.damage.onFire = true;
    this.damage.fireLeft = BALANCE.tankDamage.fireDurationSec;
    this.onDamageEvent?.(this, "FIRE! — press F to extinguish");
  }

  private checkKnockout(attackerId: number) {
    if (!this.alive) return;
    if (this.abandoned) {
      // An empty tank is wrecked once its engine or ammo is gone.
      const engine = componentOf(this.damage, "engine");
      if (engine && engine.health <= 0) this.knockOut(attackerId, "wreck");
      return;
    }
    // The commander seat's health mirrors the soldier in it.
    if (this.occupant && !this.occupant.isAlive()) {
      const cmd = this.damage.crew[this.commanderSeat];
      if (cmd) cmd.health = 0;
    }
    if (allCrewOut(this.damage)) this.knockOut(attackerId, this.damage.onFire ? "fire" : "crew");
  }

  private computeMods(): TankModifiers {
    return tankModifiers(this.damage, this.def, BALANCE.tankDamage, this.commanderReplaced);
  }

  private knockOut(attackerId: number, cause: KnockoutCause) {
    if (!this.alive) return;
    this.alive = false;
    this.knockoutCause = cause;
    this.speed = 0;
    this.burnLeft = cause === "ammo" ? 25 : 14;
    this.damage.onFire = false;
    for (const c of this.damage.crew) c.health = 0;
    this.model.setDestroyed(true, this.nation.vehicleColor);
    // It goes up: a fireball and a pall of black smoke (the ammunition blows the hatches out).
    const centre = this.centre(new THREE.Vector3());
    const big = cause === "ammo" || cause === "fire";
    this.effects.explosion(centre, cause === "ammo" ? 10 : big ? 7 : 4);
    if (cause === "ammo") this.effects.explosion(this.model.turret.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.5, 0)), 6);
    if (big) {
      this.effects.burn(centre.clone());
      this.effects.smokeCloud(centre.clone().add(new THREE.Vector3(0, 2, 0)), 5, 25, 0x1c1b1a);
    }
    const s = this.occupant;
    if (s) {
      this.dismount();
      if (s.isAlive()) s.applyHit("torso", 1e6);
    }
    this.mods = this.computeMods();
    this.onKnockedOut?.(this, attackerId, cause);
  }

  /** Restore a tank as new (target respawn / redeploy). */
  reset(pos: THREE.Vector3Like, yaw: number) {
    if (this.occupant) this.dismount();
    if (this.carrier?.cargo === this) this.carrier.cargo = null;
    this.carrier = null;
    this.alive = true;
    this.abandoned = false;
    this.commanderReplaced = false;
    this.knockoutCause = null;
    this.damage = createDamageState(this.def, BALANCE.tankDamage);
    this.mods = this.computeMods();
    this.extinguishers = this.spec.extinguishers;
    this.repairKits = this.spec.repairKits;
    this.rocketsLeft = this.spec.rockets?.count ?? 0;
    this.smokeLeft = this.spec.smokeCharges;
    this.repairProgress = 0;
    this.burnLeft = 0;
    this.speed = 0;
    this.hatchOpen = true;
    this.hatchT = 1;
    this.position.set(pos.x, pos.y, pos.z);
    this.hullYaw = yaw;
    this.turretYaw = 0;
    this.gunPitch = 0;
    Object.assign(this.ammo, this.spec.ammo);
    this.selectedAmmo = "AP";
    this.loadedAmmo = "AP";
    this.reloadLeft = 0;
    this.armAA();
    for (const mg of [this.coax, this.hullMg, this.pintle]) if (mg) Object.assign(mg, createWeaponState(mg.def));
    this.body.setTranslation(this.position, true);
    this.body.setRotation(this.yawQuat(yaw), true);
    this.model.setDestroyed(false, this.nation.vehicleColor);
    this.syncModel();
    this.syncTurretBody(true);
  }

  /** Carried along in a landing craft's well (called by the craft as she moves). */
  ride(at: THREE.Vector3, yaw: number) {
    this.position.copy(at);
    this.hullYaw = yaw;
    this.speed = 0;
    this.vy = 0;
    this.body.setNextKinematicTranslation(this.position);
    this.body.setNextKinematicRotation(this.yawQuat(yaw));
    this.syncModel();
  }

  /** Off the ramp onto the sand. */
  landAt(at: THREE.Vector3, yaw: number) {
    this.carrier = null;
    this.position.set(at.x, this.world.terrainHeight(at.x, at.z) + 0.3, at.z);
    this.hullYaw = yaw;
    this.speed = 0;
    this.vy = 0;
    this.body.setTranslation(this.position, true);
    this.body.setRotation(this.yawQuat(yaw), true);
    this.syncModel();
    this.syncTurretBody(true);
    this.onLanded?.(this);
  }

  /** The landing craft carrying it sank: the tank goes to the bottom, crew and all. */
  sinkWith(attackerId: number) {
    this.carrier = null;
    this.knockOut(attackerId, "wreck");
  }

  // ── Fire & repair ─────────────────────────────────────────────────────

  private updateFire(dt: number) {
    const K = BALANCE.tankDamage;
    const d = this.damage;
    if (!d.onFire) return;
    d.fireLeft -= dt;
    const engine = componentOf(d, "engine");
    if (engine) engine.health = Math.max(0, engine.health - K.fireEngineDps * dt);
    // Fire spreads to the crew (README §4.4).
    d.crew.forEach((c, i) => {
      if (crewOut(c)) return;
      if (i === this.commanderSeat && this.occupant) return;
      c.health = Math.max(0, c.health - K.fireCrewDps * dt);
      if (c.health <= 0) this.onDamageEvent?.(this, `${CREW_NAMES[c.role]} killed by the fire`);
    });
    if (this.occupant && this.occupant.isAlive()) {
      this.fireCommanderDmg += K.fireCrewDps * dt;
      if (this.fireCommanderDmg >= 5) {
        this.occupant.applyHit("torso", this.fireCommanderDmg);
        this.fireCommanderDmg = 0;
      }
    }
    this.burnTimer -= dt;
    if (this.burnTimer <= 0) {
      this.burnTimer = 0.15;
      const back = new THREE.Vector3(0, this.dims.hull[1] * 0.6, this.dims.hull[2] * 0.3).applyAxisAngle(UP, this.hullYaw);
      this.effects.burn(this.centre(new THREE.Vector3()).add(back));
    }
    if (Math.random() < K.fireCookOffChancePerSec * dt) {
      this.knockOut(this.lastAttackerId, "ammo");
      return;
    }
    if (d.fireLeft <= 0) {
      d.onFire = false;
      this.onDamageEvent?.(this, "The fire has burned out");
    }
    this.mods = this.computeMods();
    this.checkKnockout(this.lastAttackerId);
  }

  private updateRepair(dt: number, repairHeld: boolean) {
    const K = BALANCE.tankDamage;
    if (!repairHeld) return;
    // Extinguisher first: one press puts the fire out.
    if (this.damage.onFire) {
      if (this.extinguishers > 0) {
        this.extinguishers--;
        this.damage.onFire = false;
        this.onDamageEvent?.(this, "Fire extinguished");
      }
      return;
    }
    if (this.repairKits <= 0 || !needsRepair(this.damage, K) || Math.abs(this.speed) > 0.5) return;
    this.repairProgress += dt / K.repairSec;
    if (this.repairProgress >= 1) {
      this.repairProgress = 0;
      this.repairKits--;
      const fixed = repairComponents(this.damage, K);
      this.mods = this.computeMods();
      this.onDamageEvent?.(this, `Repaired: ${fixed.map((id) => COMPONENT_NAMES[id]).join(", ")}`);
    }
  }

  // ── Gun ─────────────────────────────────────────────────────────────────

  currentShell(): ShellStats {
    return this.shell(this.loadedAmmo ?? this.selectedAmmo);
  }

  /** Shell stats for this gun with its modules (short barrel → bigger HE burst). */
  shell(kind: ShellKind): ShellStats {
    const s = shellStats(this.def.mainGun, kind, BALANCE.tank);
    return { ...s, splashRadiusM: s.splashRadiusM * this.spec.heSplashMult };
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
    if (!this.loadedAmmo) this.startReload();
  }

  private startReload() {
    // SPAAG: round to round within a clip, then a clip change.
    const clipChange = !!this.def.aa && this.aaClip <= 0;
    this.reloadTotal = (clipChange ? this.def.aa!.clipReloadSec : this.def.mainGun.reloadSec) * this.mods.reloadMult;
    this.reloadLeft = this.reloadTotal;
  }

  /** A SPAAG starts with flak up the spout and a full clip; a tankette has no shells at all. */
  private armAA() {
    if (this.def.mg) {
      this.ammo.AP = this.ammo.HE = this.ammo.APCR = 0;
      this.loadedAmmo = null;
      return;
    }
    const a = this.def.aa;
    if (!a) return;
    this.aaClip = a.clip;
    if (this.loadedAmmo === "AP" && this.ammo.HE > 0) {
      this.ammo.AP += 1;
      this.ammo.HE -= 1;
      this.loadedAmmo = "HE";
    }
    this.selectedAmmo = "HE";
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
          if (this.def.aa && this.aaClip <= 0) this.aaClip = this.def.aa.clip;
        }
      }
    }
    if (intent.fireMain && this.loadedAmmo && this.mods.canFireMain) {
      const shell = this.shell(this.loadedAmmo);
      const a = this.def.aa;
      const d = randomInCone(this.gunDirection(new THREE.Vector3()), a ? BALANCE.tank.aaDispersionDeg : SHELL_DISPERSION_DEG);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      const muzzle = this.muzzlePosition(new THREE.Vector3());
      if (a) {
        // The barrels fire in turn.
        const k = this.aaBarrel++ % a.barrels;
        const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.model.gun.getWorldQuaternion(new THREE.Quaternion()));
        muzzle.addScaledVector(side, (k - (a.barrels - 1) / 2) * a.spacingM);
        this.aaClip -= 1;
      }
      if (a && this.loadedAmmo === "HE") this.combat.fireFlak(this, a, this.def.mainGun.name, muzzle, dir, shell.muzzleVelocity, this.def.mainGun.caliberMm);
      else this.combat.fireShell(this, shell, this.def.mainGun.name, muzzle, dir, this.def.mainGun.caliberMm);
      this.loadedAmmo = null;
      this.startReload();
      this.onFired?.(this);
    }

    const mg = this.def.mg;
    const shots = updateWeapon(this.coax, dt, intent.fireCoax || (!!mg && intent.fireMain && this.mods.canFireMain));
    if (mg) {
      // Tankette: the guns fire in turn from the mount at the muzzle.
      for (let i = 0; i < shots; i++) {
        const gunDir = this.gunDirection(new THREE.Vector3());
        const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.model.gun.getWorldQuaternion(new THREE.Quaternion()));
        const k = this.aaBarrel++ % mg.count;
        const origin = this.muzzlePosition(new THREE.Vector3()).addScaledVector(side, (k - (mg.count - 1) / 2) * 0.18);
        const d = randomInCone(gunDir, BALANCE.tank.coaxSpreadDeg);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        this.combat.fire(this, this.coax.def, origin.clone().addScaledVector(dir, -0.3), dir, origin);
      }
    }
    for (let i = 0; i < (mg ? 0 : shots); i++) {
      const gunDir = this.gunDirection(new THREE.Vector3());
      const right = new THREE.Vector3().crossVectors(gunDir, UP).normalize();
      const origin = this.gunPivot(new THREE.Vector3()).addScaledVector(right, 0.25).addScaledVector(gunDir, 0.4);
      const d = randomInCone(gunDir, BALANCE.tank.coaxSpreadDeg);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      this.combat.fire(this, this.coax.def, origin, dir, origin.clone().addScaledVector(dir, 0.3));
    }

    // Hull MG: fires with the coax when the gun points inside its arc (README §4.4: needs the radio operator).
    const hm = this.hullMg;
    if (hm) {
      const gunDir = this.gunDirection(new THREE.Vector3());
      const rel = wrapAngle(Math.atan2(-gunDir.x, -gunDir.z) - this.hullYaw);
      const arc = BALANCE.tankDamage.hullMgArcDeg * DEG;
      // An extra hull MG on a tank without a radio operator is worked by the driver.
      const manned = this.spec.hullMgNeedsRadio ? this.mods.hullMg : !this.damage.crew.some((c) => c.role === "driver" && crewOut(c));
      const can = manned && Math.abs(rel) <= arc;
      const n = updateWeapon(hm, dt, intent.fireCoax && can);
      for (let i = 0; i < n; i++) {
        const [hw, hh, hl] = this.dims.hull;
        const origin = new THREE.Vector3(hw * 0.22, this.model.hullY + hh * 0.3, -hl / 2 - 0.2).applyAxisAngle(UP, this.hullYaw).add(this.position);
        const d = randomInCone(gunDir, BALANCE.tank.coaxSpreadDeg * 1.6);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        this.combat.fire(this, hm.def, origin, dir, origin.clone().addScaledVector(dir, 0.3));
      }
    }
  }

  private updateModules(dt: number, intent: TankIntent) {
    // Pintle MG: commander only, hatch open (README §4.2).
    const p = this.pintle;
    if (p) {
      const usable = this.commanderExposed() && !this.def.openTop ? this.hatchT > 0.9 : this.commanderExposed();
      // The commander has to take the MG out of its stowage and onto the mount before it fires;
      // it stays up for a while after the last burst, then goes back down.
      const B = BALANCE.modules;
      const want = intent.firePintle && usable && !!intent.pintleDir;
      if (want) this.pintleHold = B.pintleHoldSec;
      else this.pintleHold = Math.max(0, this.pintleHold - dt);
      const up = usable && this.pintleHold > 0;
      this.pintleT = Math.max(0, Math.min(1, this.pintleT + (up ? dt / B.pintleDeploySec : -dt / B.pintleStowSec)));
      if (intent.pintleDir) {
        // Aim relative to the turret, eased toward the look direction.
        const local = intent.pintleDir.clone().applyQuaternion(this.model.turret.getWorldQuaternion(new THREE.Quaternion()).invert());
        const yaw = Math.atan2(-local.x, -local.z);
        const pitch = Math.asin(Math.max(-1, Math.min(1, local.y)));
        const k = Math.min(1, dt * 12);
        this.pintleYaw += Math.atan2(Math.sin(yaw - this.pintleYaw), Math.cos(yaw - this.pintleYaw)) * k;
        this.pintlePitch += (Math.max(-0.35, Math.min(1.1, pitch)) - this.pintlePitch) * k;
      }
      this.model.setPintle(this.pintleT, this.pintleYaw, this.pintlePitch);
      const n = updateWeapon(p, dt, want && this.pintleT >= 1);
      for (let i = 0; i < n; i++) {
        const origin = this.model.cupola.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.25, 0));
        const d = randomInCone(intent.pintleDir!, BALANCE.tank.coaxSpreadDeg * 2);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        this.combat.fire(this, p.def, origin.clone().addScaledVector(dir, 0.6), dir, origin.clone().addScaledVector(dir, 0.7));
      }
    }

    // Rockets from the gunner's position, along the gun.
    this.rocketCooldown = Math.max(0, this.rocketCooldown - dt);
    const r = this.spec.rockets;
    if (r && intent.fireRockets && this.rocketsLeft > 0 && this.rocketCooldown <= 0) {
      this.rocketsLeft--;
      this.rocketCooldown = r.intervalSec;
      const gunDir = this.gunDirection(new THREE.Vector3());
      const side = this.rocketsLeft % 2 === 0 ? 1 : -1;
      const right = new THREE.Vector3().crossVectors(gunDir, UP).normalize();
      const origin = this.model.turret
        .getWorldPosition(new THREE.Vector3())
        .addScaledVector(right, side * (this.dims.turret[0] / 2 + 0.3))
        .addScaledVector(gunDir, 0.8);
      const d = randomInCone(gunDir, r.spreadDeg);
      this.combat.fireRocket(this, r, origin, new THREE.Vector3(d.x, d.y, d.z).normalize());
    }

    // Smoke salvo: a screen a short way ahead of the turret.
    if (intent.smoke && this.smokeLeft > 0) {
      this.smokeLeft--;
      const M = BALANCE.modules;
      const gunDir = this.gunDirection(new THREE.Vector3());
      gunDir.y = 0;
      gunDir.normalize();
      const at = this.position.clone().addScaledVector(gunDir, M.smokeDistanceM);
      this.world.addSmoke(at.clone().add(new THREE.Vector3(0, M.smokeRadiusM * 0.5, 0)), M.smokeRadiusM, M.smokeDurationSec);
      this.effects.smokeCloud(at, M.smokeRadiusM, M.smokeDurationSec);
    }
  }

  /** Slew turret and gun toward a world-space aim direction at the tank's traverse rates. */
  private updateTurret(dt: number, intent: TankIntent) {
    if (intent.aimYaw !== null) {
      let want = wrapAngle(intent.aimYaw - this.hullYaw);
      const lim = this.def.casemateTraverseDeg;
      if (lim !== undefined) want = Math.max(-lim * DEG, Math.min(lim * DEG, want));
      const rate = this.mods.turretJammed ? 0 : this.def.turretTraverseDegPerSec * this.mods.traverseMult * DEG * dt;
      const diff = wrapAngle(want - this.turretYaw);
      this.turretYaw = wrapAngle(this.turretYaw + Math.max(-rate, Math.min(rate, diff)));
    }
    if (intent.aimPitch !== null) {
      const [lo, hi] = this.def.elevationDeg;
      const want = Math.max(lo * DEG, Math.min(hi * DEG, intent.aimPitch));
      const rate = (this.def.aa?.elevateDegPerSec ?? BALANCE.tank.gunElevateDegPerSec) * DEG * dt;
      this.gunPitch += Math.max(-rate, Math.min(rate, want - this.gunPitch));
    }
  }

  private updateDrive(dt: number, intent: TankIntent) {
    const T = BALANCE.tank;
    // Rivers: ford at a crawl, deep water barely at all.
    const W = BALANCE.water;
    const depth = this.position.y < 0.6 ? this.world.waterDepth(this.position.x, this.position.z) : 0;
    const waterMult = depth <= 0.2 ? 1 : depth <= W.tankFordM ? W.tankFordSpeedMult : W.tankDeepSpeedMult;
    const top = (this.def.topSpeedKmh / 3.6) * this.mods.speedMult * waterMult;
    const throttle = this.mods.immobile ? 0 : intent.throttle;
    const target = throttle >= 0 ? throttle * top : throttle * top * T.reverseSpeedFraction;
    const accel = (top / T.accelSec) * this.spec.accelMult;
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

    const turnBase = this.mods.immobile ? 0 : T.turnRateDeg[this.def.class] * this.mods.turnMult * DEG;
    const speedFrac = Math.min(1, Math.abs(this.speed) / Math.max(0.1, top));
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
    // A wounded gunner can't hold the gun steady (README §4.4).
    const sway = this.mods.swayDeg * DEG;
    const sy = sway * Math.sin(this.swayT * 1.3);
    const sp = sway * 0.6 * Math.sin(this.swayT * 1.9 + 1);
    this.model.pose(this.turretYaw + sy, this.gunPitch + sp, this.hatchT, !!this.occupant);
    // Perf: only this object and its parents, not the whole model (crew, guns, details): the
    // renderer updates the rest once per frame; in-tick readers (getWorldPosition, localToWorld
    // on the root) only need this.
    root.updateWorldMatrix(true, false);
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
    this.swayT += dt;
    if (this.mods.buttonedOnly) this.hatchOpen = false;
    else if (intent.toggleHatch) this.hatchOpen = !this.hatchOpen;
    const hatchStep = dt / BALANCE.tank.hatchSec;
    this.hatchT = Math.max(0, Math.min(1, this.hatchT + (this.hatchOpen ? hatchStep : -hatchStep)));

    if (!this.carrier) this.updateDrive(dt, intent);
    this.updateTurret(dt, intent);
    this.syncModel();
    this.syncTurretBody();
    this.updateGun(dt, intent);
    this.updateModules(dt, intent);
    this.updateRepair(dt, intent.repair);
    if (!this.alive) return;
    this.updateFire(dt);
    if (!this.alive) return;
    this.checkKnockout(this.lastAttackerId);
    if (!this.alive) return;

    const exposed = this.commanderExposed();
    this.cmdHead.setEnabled(exposed);
    this.cmdTorso.setEnabled(exposed);
    if (this.occupant) this.occupant.carryTo(this.position, this.hullYaw);
  }

  hud(): TankHudState {
    return {
      name: this.def.name,
      speedKmh: Math.abs(this.speed) * 3.6,
      ...this.damageHud(),
      ammo: { ...this.ammo },
      selected: this.selectedAmmo,
      loaded: this.loadedAmmo,
      reload: this.loadedAmmo ? 1 : 1 - this.reloadLeft / Math.max(0.01, this.reloadTotal),
      hatch: this.hatchT >= 1 ? "open" : this.hatchT <= 0 ? "closed" : "moving",
      exposed: this.commanderExposed(),
      turretYawDeg: this.turretYaw / DEG,
      mgOnly: !!this.def.mg,
      coaxName: this.coax.def.name,
      coaxMag: this.coax.mag,
      coaxReserve: this.coax.reserve,
      shellVelocity: this.currentShell().muzzleVelocity,
    };
  }

  private damageHud() {
    const K = BALANCE.tankDamage;
    const crew: CrewHud[] = this.damage.crew.map((c, i) => {
      const seat = this.def.crew[i];
      let health = c.health;
      if (i === this.commanderSeat && this.occupant) health = (100 * this.occupant.health.health) / this.occupant.health.maxHealth;
      return {
        role: c.role,
        name: CREW_NAMES[c.role],
        level: c.absent ? "out" : levelOf(health, K.crewHealth),
        absent: c.absent,
        x: seat.position[0],
        z: seat.position[2],
      };
    });
    const layout = this.def.components;
    const components: ComponentHud[] = this.damage.components.map((c) => {
      const slot = (layout ?? DEFAULT_LAYOUT).find((s) => s.id === c.id)!;
      return {
        id: c.id,
        name: COMPONENT_NAMES[c.id],
        level: levelOf(c.health, K.componentHealth),
        spots: slot.spheres.map((sp) => ({
          x: sp.position[0],
          z: slot.inTurret ? sp.position[2] + this.dims.turretZ / this.dims.hull[2] : sp.position[2],
          r: sp.radius / this.dims.hull[0],
        })),
      };
    });
    return {
      crew,
      components,
      onFire: this.damage.onFire,
      extinguishers: this.extinguishers,
      repairKits: this.repairKits,
      repair: this.repairProgress,
      canRepair: this.repairKits > 0 && needsRepair(this.damage, K),
      minimap: this.mods.minimap,
      buttonedOnly: this.mods.buttonedOnly,
      immobile: this.mods.immobile,
      turretJammed: this.mods.turretJammed,
      gunBroken: !this.mods.canFireMain,
      hullMg: this.hullMg ? `${this.hullMg.mag + this.hullMg.reserve}` : null,
      pintle: this.pintle ? `${this.pintle.mag}/${this.pintle.reserve}` : null,
      rockets: this.spec.rockets ? { name: this.spec.rockets.name, left: this.rocketsLeft } : null,
      smoke: this.spec.smokeCharges > 0 ? this.smokeLeft : null,
      weightTonnes: this.baseDef.massTonnes + this.spec.addedWeightTonnes,
    };
  }

  coaxReload(): number {
    return reloadProgress(this.coax);
  }
}
