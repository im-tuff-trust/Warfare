import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { NATIONS, type NationDef } from "../data/nations";
import { bombStats, payloadWeightKg, type GunGroup, type PlaneDef, type RocketDef, type TurretDef } from "../data/planes";
import type { WeaponDef } from "../data/weapons";
import { GROUPS, newEntityId, type Damageable, type World } from "../core/World";
import type { Effects } from "../render/effects";
import { PlaneModel } from "../render/planeModel";
import type { PlaneCustom } from "../data/planePaint";
import { randomInCone } from "./ballistics";
import type { Combat } from "./combat";
import { applyPlaneItems, type PlaneLoadoutSpec } from "./planeLoadout";
import {
  attitude,
  createFlightState,
  forwardOf,
  stallSpeedOf,
  stepFlight,
  type FlightControls,
  type FlightMods,
  type FlightParams,
  type FlightState,
  type TouchdownKind,
} from "./flight";
import type { Soldier } from "./infantry";

export type PlaneComponent = "engine" | "wingL" | "wingR" | "tail" | "fuel" | "pilot" | "gear" | "guns";

export const PLANE_COMPONENT_NAMES: Record<PlaneComponent, string> = {
  engine: "Engine",
  wingL: "Left wing",
  wingR: "Right wing",
  tail: "Tail",
  fuel: "Fuel tank",
  pilot: "Pilot",
  gear: "Landing gear",
  guns: "Guns",
};

export interface PlaneIntent extends FlightControls {
  fireGuns: boolean;
  fireRockets: boolean;
  /** Pressed this tick. */
  dropBomb: boolean;
  /** Pressed this tick: drop a smoke marker. */
  dropMarker: boolean;
  toggleGear: boolean;
  toggleFlaps: boolean;
}

export function emptyPlaneIntent(): PlaneIntent {
  return { pitch: 0, roll: 0, yaw: 0, throttle: 0, fireGuns: false, fireRockets: false, dropBomb: false, dropMarker: false, toggleGear: false, toggleFlaps: false };
}

interface GunState {
  group: GunGroup;
  weapon: WeaponDef;
  ammo: number;
  cooldown: number;
  next: number;
}

export interface PlaneHudState {
  name: string;
  speedKmh: number;
  altitudeM: number;
  climbMps: number;
  throttle: number;
  fuel: number;
  gearDown: boolean;
  flaps: boolean;
  onGround: boolean;
  stall: boolean;
  engineOn: boolean;
  onFire: boolean;
  lost: boolean;
  guns: { name: string; ammo: number }[];
  rockets: number;
  bombs: number[];
  markers: number;
  gunsight: boolean;
  components: { id: PlaneComponent; name: string; health: number }[];
  pilotHealth: number;
}

const DEG = Math.PI / 180;

/** A manned turret in flight: where it points (local yaw/pitch, radians), its target and ammo. */
interface TurretState {
  def: TurretDef;
  weapon: WeaponDef;
  ammo: number;
  yaw: number;
  pitch: number;
  target: Damageable | null;
  rescanIn: number;
  cooldown: number;
  /** Bursts: firing while > 0, pausing while < 0 (seconds). */
  burst: number;
}

/** The weapon a gun group fires as (one hitscan salvo per cycle carrying the group's damage). */
function airGunWeapon(nation: PlaneDef["nation"], group: GunGroup): WeaponDef {
  return {
    id: `air_${group.gun.name}`,
    nation,
    name: group.gun.name,
    caliberMm: group.gun.caliberMm,
    class: "lmg",
    fireMode: "auto",
    projectile: "bullet",
    // DESIGN-NOTE: each gun group fires as one hitscan salvo per cycle carrying the whole
    // group's damage, so eight .50s cost one ray, not eight.
    damage: group.gun.damage * group.count,
    rpm: group.gun.rpm,
    magazine: 1,
    reserveMags: 0,
    reloadSec: 0,
    effectiveRangeM: 450,
    spreadHipDeg: 0,
    spreadAimDeg: 0,
    recoilDeg: 0,
    suppression: 0.6,
    muzzleVelocity: group.gun.muzzleVelocity,
    aimZoom: 1,
    penetrationMm: group.gun.penetrationMm,
    tracer: group.incendiary ? "fire" : undefined,
    incendiary: group.incendiary,
  };
}

/** Wraps an angle (radians) into [-π, π). */
const wrap = (a: number) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;

/** Whether a local yaw/pitch (radians) is inside a turret's arc (degrees, yaw may run past ±180). */
function inArc(t: TurretDef, yaw: number, pitch: number): boolean {
  const p = pitch / DEG;
  if (p < t.pitch[0] || p > t.pitch[1]) return false;
  const y = yaw / DEG;
  return [y, y + 360, y - 360].some((v) => v >= t.yaw[0] && v <= t.yaw[1]);
}

/**
 * An aircraft (README §5): flight model, forward guns, rockets and bombs, component damage,
 * landing / crash handling. The occupant soldier rides along with no body of their own.
 */
export class Plane implements Damageable {
  readonly id = newEntityId();
  readonly isVehicle = true;
  readonly isAircraft = true;
  readonly label: string;
  readonly nation: NationDef;
  readonly model: PlaneModel;
  readonly params: FlightParams;
  state: FlightState;
  alive = true;
  /** Uncontrollable (wing torn off, tail shot away, pilot gone) — bail out or ride it down. */
  lost = false;
  onFire = false;
  occupant: Soldier | null = null;
  /** Flown by an AI pilot (enemy planes): controls and weapons work with nobody in the seat. */
  aiPilot = false;
  health: Record<PlaneComponent, number>;
  guns: GunState[] = [];
  rockets: RocketDef[] = [];
  bombs: number[] = [];
  /** Defensive turrets and their gunners (heavy bombers). */
  turrets: TurretState[] = [];
  /** The player manning a turret: it follows his aim (world direction) and fires on his trigger. */
  manned: { id: string; dir: THREE.Vector3; fire: boolean } | null = null;
  markers = 0;
  /** Effective plane: the base airframe with its Hangar items fitted. */
  readonly def: PlaneDef;
  readonly spec: PlaneLoadoutSpec;
  /** Fired when it's destroyed (crash, explosion). */
  onDestroyed?: (p: Plane, attackerId: number, cause: string) => void;
  onEvent?: (p: Plane, text: string) => void;
  /** World velocity this tick (for bombs, bail-out and effects). */
  readonly velocity = new THREE.Vector3();

  private body: RAPIER.RigidBody;
  private payloadWeight = 0;
  private fireLeft = 0;
  private rocketCooldown = 0;
  private bombCooldown = 0;
  /** Seconds the bomb-bay doors stay open after the last release. */
  private bayOpen = 0;
  private lastAttacker = -1;
  /** Brought down by a collision (the crash is reported as a ramming). */
  private rammed = false;
  private burnTimer = 0;
  private wreckLeft = 0;
  private mods: FlightMods;
  /**
   * Multi-engined aircraft (user request: engine-by-engine damage): each engine's health (0..1).
   * One out costs its share of the power and pulls the nose towards that side; its prop stops and
   * it trails smoke. Single-engined planes keep the one "engine" component.
   */
  engines: number[] = [];
  private engineSmoke = 0;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    readonly baseDef: PlaneDef,
    /** Mutable: a commandeered plane changes sides. */
    public team: number,
    pos: THREE.Vector3Like,
    yaw: number,
    readonly items: readonly string[] = baseDef.defaultItems,
    airborne = false,
    readonly paint: PlaneCustom | null = null,
  ) {
    this.spec = applyPlaneItems(baseDef, items, BALANCE.planeItems);
    const def = (this.def = this.spec.def);
    this.nation = NATIONS[def.nation];
    this.label = def.name;
    const A = BALANCE.air;
    this.params = {
      topSpeed: def.topSpeedKmh / 3.6,
      stallSpeed: def.stallKmh / 3.6,
      pitchRate: def.pitchRateDeg * DEG,
      rollRate: def.rollRateDeg * DEG,
      yawRate: A.yawRateDeg * DEG,
      climbRate: def.climbMps,
      fuelSec: def.fuelMinutes * 60,
      gearHeight: A.gearHeightM,
      gravity: -BALANCE.physics.gravity,
    };
    this.state = createFlightState(pos, yaw, this.params, airborne, airborne ? this.params.topSpeed * 0.7 : 0);
    if (airborne) this.state.pos.y = pos.y;
    // Gliders land on fixed skids.
    if (def.role === "glider") this.state.gearDown = true;
    this.health = this.fullHealth();
    this.rearm();
    this.engines = new Array(def.fourEngine ? 4 : def.twinEngine ? 2 : 0).fill(1);
    this.mods = this.computeMods();

    this.model = new PlaneModel(def, this.nation, this.spec.visuals, paint);
    world.scene.add(this.model.root);
    this.syncPayloadModel();

    // Hit volumes on one kinematic body that follows the plane.
    this.body = world.physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z));
    const L = def.lengthM;
    const S = def.wingspanM;
    const fw = 0.55 + def.massKg / 12000;
    const box = (c: PlaneComponent, hx: number, hy: number, hz: number, x: number, y: number, z: number) => {
      const col = world.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setSensor(true).setCollisionGroups(GROUPS.hitbox),
        this.body,
      );
      world.registerHitbox(col, { owner: this, component: c });
    };
    box("engine", fw * 0.6, fw * 0.6, L * 0.14, 0, 0, -L * 0.36);
    // Cockpit: the pilot sits in it (big enough to aim for).
    box("pilot", fw * 0.55, fw * 0.75, L * 0.11, 0, fw * 0.35, -L * 0.08);
    box("fuel", fw * 0.55, fw * 0.5, L * 0.09, 0, -fw * 0.1, -L * 0.2);
    box("tail", fw * 0.5, fw * 0.9, L * 0.2, 0, fw * 0.3, L * 0.3);
    box("wingL", S * 0.24, 0.25, L * 0.12, -S * 0.27, -fw * 0.3, -L * 0.12);
    box("wingR", S * 0.24, 0.25, L * 0.12, S * 0.27, -fw * 0.3, -L * 0.12);
    world.addDamageable(this);
    this.syncModel(0);
  }

  private fullHealth(): Record<PlaneComponent, number> {
    const c = BALANCE.air.componentHealth;
    return { engine: c, wingL: c, wingR: c, tail: c, fuel: c, pilot: BALANCE.air.pilotHealth, gear: c, guns: c };
  }

  /** Reload guns, rockets and bombs from the payload. */
  rearm() {
    this.guns = this.def.guns.map((group) => ({ group, weapon: airGunWeapon(this.def.nation, group), ammo: group.ammo, cooldown: 0, next: 0 }));
    this.turrets = (this.def.turrets ?? []).map((def) => ({
      def,
      weapon: airGunWeapon(this.def.nation, { gun: def.gun, count: def.count, ammo: def.ammo }),
      ammo: def.ammo,
      yaw: ((def.yaw[0] + def.yaw[1]) / 2) * DEG,
      pitch: ((def.pitch[0] + def.pitch[1]) / 2) * DEG,
      target: null,
      rescanIn: Math.random() * 0.3,
      cooldown: 0,
      burst: 0,
    }));
    this.rockets = [];
    this.bombs = [];
    this.markers = this.spec.smokeMarkers;
    for (const it of this.spec.payload) {
      if (it.kind === "rocket") for (let i = 0; i < it.count; i++) this.rockets.push(it.rocket);
      else for (let i = 0; i < it.count; i++) this.bombs.push(it.kg);
    }
    if (this.def.bombBay) for (let i = 0; i < this.def.bombBay.count; i++) this.bombs.push(this.def.bombBay.kg);
    this.bombs.sort((a, b) => b - a);
    this.updatePayloadWeight();
  }

  private updatePayloadWeight() {
    this.payloadWeight = payloadWeightKg([
      ...this.bombs.map((kg) => ({ kind: "bomb" as const, kg, count: 1 })),
      ...this.rockets.map((rocket) => ({ kind: "rocket" as const, rocket, count: 1 })),
    ]);
  }

  private syncPayloadModel() {
    this.model.setPayload(this.bombs, this.rockets.length);
  }

  // ── Damageable ─────────────────────────────────────────────────────────

  isAlive() {
    return this.alive;
  }

  centre(out: THREE.Vector3) {
    return out.copy(this.state.pos);
  }

  applyHit() {
    return null;
  }

  /** Flak / splash: shrapnel into a few components. */
  applyExplosion(damage: number, attackerId: number) {
    if (!this.alive) return false;
    const parts: PlaneComponent[] = ["engine", "wingL", "wingR", "tail", "fuel", "gear"];
    for (let i = 0; i < 3; i++) this.damage(parts[Math.floor(Math.random() * parts.length)], damage * 0.5, attackerId, 0);
    return !this.alive;
  }

  applyComponentHit(component: string, damage: number, attackerId: number, penetrationMm: number): boolean {
    if (!this.alive) return false;
    // Big airframes soak up more: a heavy bomber takes a fraction of what a fighter would.
    damage *= Math.min(1, Math.sqrt(BALANCE.air.toughRefKg / this.def.massKg));
    this.damage(component as PlaneComponent, damage, attackerId, penetrationMm);
    // Rounds into the nose or the fuselage tank can carry on into the cockpit.
    if ((component === "engine" || component === "fuel") && Math.random() < BALANCE.air.pilotPassChance) this.damage("pilot", damage * 0.7, attackerId, penetrationMm * 0.6);
    // Stray rounds through the airframe hit the gear and guns now and then.
    if (Math.random() < 0.08) this.damage("gear", damage * 0.5, attackerId, penetrationMm);
    if (Math.random() < 0.06 && (component === "wingL" || component === "wingR")) this.damage("guns", damage * 0.5, attackerId, penetrationMm);
    return !this.alive;
  }

  /** A hit on one of several engines (`side` -1 left, 1 right, 0 either). */
  private damageEngine(side: number, dmg: number) {
    const n = this.engines.length;
    const half = n / 2;
    const pool = [...Array(n).keys()].filter((i) => (side < 0 ? i < half : side > 0 ? i >= half : true) && this.engines[i] > 0);
    if (!pool.length) return;
    const i = pool[Math.floor(Math.random() * pool.length)];
    const before = this.engines[i];
    this.engines[i] = Math.max(0, before - dmg / BALANCE.air.componentHealth);
    if (before > 0 && this.engines[i] <= 0) {
      this.model.setEngineOut(i, true);
      this.onEvent?.(this, `Engine ${i + 1} out`);
    }
    // The airframe's engine health is the average (HUD silhouette, fire); all dead: no engines.
    this.health.engine = (this.engines.reduce((a, e) => a + e, 0) / n) * BALANCE.air.componentHealth;
    if (this.engines.every((e) => e <= 0)) this.state.engineOn = false;
    this.mods = this.computeMods();
  }

  private damage(c: PlaneComponent, dmg: number, attackerId: number, penetrationMm: number) {
    const A = BALANCE.air;
    if (!(c in this.health)) return;
    // Multi-engined: engine hits (and some wing hits) land on a particular engine.
    if (this.engines.length > 1 && (c === "engine" || ((c === "wingL" || c === "wingR") && Math.random() < A.wingHitsEngine))) {
      this.lastAttacker = attackerId;
      this.damageEngine(c === "wingL" ? -1 : c === "wingR" ? 1 : 0, dmg);
      if (c === "engine") {
        if (Math.random() < A.engineFireChance * 0.5) this.ignite();
        return;
      }
    }
    this.lastAttacker = attackerId;
    // Armour protects the pilot and engine from rounds that don't get through it.
    const armour = c === "pilot" ? this.spec.pilotArmorMm : c === "engine" ? this.spec.engineArmorMm : 0;
    if (armour > 0 && penetrationMm < armour) dmg *= 1 - A.armorBlockFraction;
    const before = this.health[c];
    if (before <= 0) return;
    this.health[c] = Math.max(0, before - dmg);
    const after = this.health[c];
    const max = c === "pilot" ? A.pilotHealth : A.componentHealth;

    if (c === "pilot" && this.occupant) {
      this.occupant.applyHit("torso", dmg);
      if (!this.occupant.isAlive()) this.health.pilot = 0;
    }
    if (c === "engine" && after < max * 0.3 && Math.random() < A.engineFireChance) this.ignite();
    if (c === "fuel" && Math.random() < A.fuelFireChance) this.ignite();
    if (after <= 0) {
      this.onEvent?.(this, `${PLANE_COMPONENT_NAMES[c]} destroyed`);
      if (c === "wingL" || c === "wingR") this.loseControl("wing torn off");
      if (c === "tail") this.loseControl("tail shot away");
      if (c === "pilot") {
        this.loseControl("pilot killed");
        // AI-flown: nobody left to fly it.
        this.aiPilot = false;
      }
      if (c === "engine") this.state.engineOn = false;
    }
    this.mods = this.computeMods();
  }

  /** Lost a mid-air collision (README §5): a wing sheared off, it falls; the crash is credited to the rammer. */
  rammedBy(byId: number, byName: string) {
    if (!this.alive) return;
    this.lastAttacker = byId;
    this.rammed = true;
    this.effects.explosion(this.state.pos.clone(), 4);
    this.onEvent?.(this, `Collided with a ${byName}!`);
    this.damage(Math.random() < 0.5 ? "wingL" : "wingR", 1e6, byId, 999);
    if (Math.random() < 0.5) this.ignite();
  }

  /** Incendiary rounds: the fuel tanks and engine catch readily, the rest now and then. */
  incendiaryHit(_attackerId: number, component?: string) {
    if (!this.alive) return;
    const I = BALANCE.incendiary;
    const chance = component === "fuel" ? I.planeFuelFireChance : component === "engine" ? I.planeEngineFireChance : I.planeOtherFireChance;
    if (Math.random() < chance) this.ignite();
  }

  private ignite() {
    if (this.onFire) return;
    this.onFire = true;
    this.fireLeft = BALANCE.air.fireSec;
    this.onEvent?.(this, "ON FIRE");
  }

  private loseControl(why: string) {
    if (this.lost) return;
    this.lost = true;
    this.onEvent?.(this, `Plane lost — ${why}. Hold B to bail out!`);
  }

  private computeMods(): FlightMods {
    const A = BALANCE.air;
    const h = (c: PlaneComponent) => this.health[c] / A.componentHealth;
    const wl = h("wingL");
    const wr = h("wingR");
    const engine = h("engine");
    // Several engines: each counts for its share, a damaged one runs rough, a dead one gives nothing.
    const one = (e: number) => (e <= 0 ? 0 : e < A.engineLeakBelow ? 0.55 + 0.45 * e : 1);
    const multi = this.engines.length > 1;
    const power = multi ? this.engines.reduce((a, e) => a + one(e), 0) / this.engines.length : one(engine);
    const half = this.engines.length / 2;
    const asym = multi ? (this.engines.slice(half).reduce((a, e) => a + one(e), 0) - this.engines.slice(0, half).reduce((a, e) => a + one(e), 0)) / this.engines.length : 0;
    return {
      enginePower: power,
      liftMult: 0.55 + 0.45 * Math.min(wl, wr),
      pitchMult: 0.35 + 0.65 * h("tail"),
      yawMult: 0.35 + 0.65 * h("tail"),
      rollMult: 1,
      // The weaker wing drops.
      // Engines out on one side swing the nose (and drop the wing) towards it.
      rollBias: this.lost ? (wl < wr ? -0.9 : 0.9) : (wr - wl) * 0.35 + asym * BALANCE.air.engineOutRoll,
      dragAdd: this.payloadWeight * A.payloadDragPerKg + (2 - wl - wr) * 0.25,
      weightAdd: this.payloadWeight / this.def.massKg,
      fuelLeak: h("fuel") < 0.7 ? A.fuelLeakPerSec * (1 - h("fuel")) : 0,
      gearWorks: h("gear") > 0,
    };
  }

  // ── Crew ──────────────────────────────────────────────────────────────

  canEnter(s: Soldier): boolean {
    return this.alive && !this.occupant && this.state.onGround && this.state.speed < 1 && s.position.distanceTo(this.state.pos) < this.def.wingspanM * 0.5 + 9;
  }

  /**
   * Commandeer an enemy plane standing on the ground (user request): its pilot is turned out, it
   * changes sides and is the soldier's to fly.
   */
  commandeer(s: Soldier) {
    this.team = s.team;
    this.aiPilot = false;
    this.manned = null;
    this.onEvent?.(this, `Commandeered an enemy ${this.def.name}!`);
  }

  mount(s: Soldier) {
    this.occupant = s;
    s.setVehicle(this);
  }

  /** The occupant leaves: beside the plane on the ground, or into the air (bail out). */
  dismount(): Soldier | null {
    const s = this.occupant;
    if (!s) return null;
    this.occupant = null;
    const st = this.state;
    if (st.onGround && st.speed < 3) {
      const left = new THREE.Vector3(-1, 0, 0).applyQuaternion(st.quat).setY(0).normalize();
      s.setVehicle(null, st.pos.clone().addScaledVector(left, this.def.wingspanM * 0.3 + 1.5).setY(0), attitude(st.quat).heading);
    } else {
      // Jump clear of the airframe, keeping some of its speed.
      const out = st.pos.clone().add(new THREE.Vector3(0, -2.5, 0));
      s.setVehicle(null, out, attitude(st.quat).heading);
      s.launch(this.velocity.clone().multiplyScalar(0.6));
    }
    return s;
  }

  // ── Simulation ──────────────────────────────────────────────────────────

  update(dt: number, intent: PlaneIntent) {
    const st = this.state;
    if (this.alive) this.model.setControls(intent.pitch, intent.roll, intent.yaw, st.flaps);
    if (!this.alive) {
      // Wreck: falls until it hits the ground, then burns.
      if (!st.onGround) {
        this.velocity.y += BALANCE.physics.gravity * dt;
        st.pos.addScaledVector(this.velocity, dt);
        st.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), dt * 1.5));
        if (st.pos.y <= 0.8) {
          st.pos.y = 0.8;
          st.onGround = true;
          this.effects.explosion(st.pos.clone(), 8);
        }
      }
      this.wreckLeft -= dt;
      this.burnTimer -= dt;
      if (this.wreckLeft > 0 && this.burnTimer <= 0) {
        this.burnTimer = 0.15;
        this.effects.burn(st.pos.clone());
      }
      this.syncModel(dt);
      return;
    }

    // Controls (none if lost or nobody at the stick).
    const piloted = !!this.occupant || this.aiPilot;
    // Lost: drifts nose-down; with the pilot dead he slumps on the stick and it spirals in.
    const slumped = this.health.pilot <= 0;
    const c: FlightControls = this.lost || !piloted ? { pitch: this.lost ? (slumped ? -0.55 : -0.2) : 0, roll: slumped ? 0.35 : 0, yaw: 0, throttle: 0 } : intent;
    if (piloted && !this.lost) {
      if (intent.toggleGear && !st.onGround && this.health.gear > 0) st.gearDown = !st.gearDown;
      if (intent.toggleFlaps) st.flaps = !st.flaps;
    }
    const prev = st.pos.clone();
    const ev = stepFlight(st, c, this.params, this.mods, dt, 0);
    this.velocity.copy(st.pos).sub(prev).divideScalar(Math.max(1e-4, dt));

    // Flying into buildings / berms.
    const move = st.pos.clone().sub(prev);
    const len = move.length();
    if (!st.onGround && len > 0.01) {
      const hit = this.world.raycast(prev, move.clone().divideScalar(len), len + 1, GROUPS.cameraQuery);
      // The ground itself is handled by the flight model's touchdown check.
      if (hit && hit.point.y > 0.3) {
        st.pos.copy(hit.point);
        this.destroy(this.lastAttacker, this.rammed ? "rammed" : "crashed");
        return;
      }
    }
    if (!st.onGround && len > 0.01) this.ramParachutes(prev);
    if (ev.touchdown) this.touchdown(ev.touchdown.kind);
    if (!this.alive) return;
    if (ev.liftoff) this.onEvent?.(this, "Airborne — G: gear up");

    if (piloted && !this.lost) this.updateWeapons(dt, intent);
    if (this.turrets.length) this.updateTurrets(dt);
    this.updateFire(dt);
    this.smokeDeadEngines(dt);
    if (this.occupant) this.occupant.carryTo(st.pos, attitude(st.quat).heading);
    this.syncModel(dt);
  }

  /** Dead or damaged engines trail smoke from their nacelles. */
  private smokeDeadEngines(dt: number) {
    if (this.engines.length < 2) return;
    this.engineSmoke -= dt;
    if (this.engineSmoke > 0) return;
    this.engineSmoke = 0.12;
    const p = new THREE.Vector3();
    this.engines.forEach((e, i) => {
      if (e >= BALANCE.air.engineLeakBelow) return;
      this.model.enginePos(i, p);
      this.effects.exhaust(this.model.root.localToWorld(p), e <= 0 ? 2.2 : 1.2);
    });
  }

  /**
   * Flying through someone hanging under a parachute kills them; the canopy collapses and falls
   * (and the soldier with it). Checked along the path flown this tick.
   */
  private ramParachutes(prev: THREE.Vector3) {
    const reach = this.def.wingspanM * 0.5 + 1.5;
    const seg = this.state.pos.clone().sub(prev);
    const len2 = Math.max(1e-6, seg.lengthSq());
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      const s = d as Damageable & { chute?: string };
      if (s.chute !== "open" || !d.isAlive() || d === this.occupant) continue;
      // Closest point on this tick's path to the soldier, and to the canopy above him.
      d.centre(c);
      for (const up of [0, 4.5]) {
        const p = c.clone().setY(c.y + up);
        const t = Math.max(0, Math.min(1, p.clone().sub(prev).dot(seg) / len2));
        if (prev.clone().addScaledVector(seg, t).distanceTo(p) < reach) {
          d.applyHit("torso", 1e6, this.id);
          this.onEvent?.(this, "Flew through a parachute");
          break;
        }
      }
    }
  }

  private touchdown(kind: TouchdownKind) {
    const A = BALANCE.air;
    if (kind === "crash" || this.lost) {
      this.destroy(this.lastAttacker, this.rammed ? "rammed" : "crashed");
      return;
    }
    if (kind === "hard") {
      this.health.gear = Math.max(0, this.health.gear - A.hardLandingDamage);
      this.onEvent?.(this, "Hard landing — gear damaged");
    } else if (kind === "belly") {
      this.health.gear = 0;
      for (const c of ["engine", "wingL", "wingR"] as PlaneComponent[]) this.health[c] = Math.max(1, this.health[c] - A.bellyLandingDamage);
      this.state.engineOn = this.health.engine > 0;
      this.onEvent?.(this, "Belly landing — airframe damaged");
    } else this.onEvent?.(this, "Landed");
    this.mods = this.computeMods();
  }

  private updateFire(dt: number) {
    if (!this.onFire) return;
    const A = BALANCE.air;
    this.fireLeft -= dt;
    if (this.engines.length > 1) this.damageEngine(0, A.fireEngineDps * dt);
    else this.health.engine = Math.max(0, this.health.engine - A.fireEngineDps * dt);
    if (this.health.engine <= 0) this.state.engineOn = false;
    this.burnTimer -= dt;
    if (this.burnTimer <= 0) {
      this.burnTimer = 0.1;
      this.effects.burn(this.model.root.localToWorld(new THREE.Vector3(0, 0, -this.def.lengthM * 0.3)));
    }
    if (this.fireLeft <= 0) {
      // A fire that burns this long reaches the fuel.
      this.destroy(this.lastAttacker, "burned");
      return;
    }
    this.mods = this.computeMods();
  }

  private updateWeapons(dt: number, intent: PlaneIntent) {
    const A = BALANCE.air;
    const st = this.state;
    const fwd = forwardOf(st.quat);
    const gunsWorking = this.health.guns > 0;
    const convergence = st.pos.clone().addScaledVector(fwd, A.gunConvergenceM);
    this.guns.forEach((g, gi) => {
      g.cooldown = Math.max(0, g.cooldown - dt);
      // Half the guns are out once the gun bay is wrecked.
      if (!intent.fireGuns || g.ammo <= 0 || (!gunsWorking && gi % 2 === 1)) return;
      const interval = 60 / g.group.gun.rpm;
      while (g.cooldown <= 0 && g.ammo > 0) {
        g.cooldown += interval;
        g.ammo = Math.max(0, g.ammo - 1);
        const side = (g.next++ % 2 === 0 ? 1 : -1) * (g.group.gun.caliberMm >= 20 ? 0.18 : 0.28) * this.def.wingspanM;
        const origin = this.model.root.localToWorld(new THREE.Vector3(side, -0.3, -this.def.lengthM * 0.15));
        const toConv = convergence.clone().sub(origin).normalize();
        const d = randomInCone(toConv, A.gunSpreadDeg);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        this.combat.fire(this, g.weapon, origin.clone().addScaledVector(dir, 2), dir, origin.clone().addScaledVector(dir, 1.5));
      }
    });

    this.rocketCooldown = Math.max(0, this.rocketCooldown - dt);
    if (intent.fireRockets && this.rockets.length > 0 && this.rocketCooldown <= 0) {
      const r = this.rockets.pop()!;
      this.rocketCooldown = 0.18;
      const side = this.rockets.length % 2 === 0 ? 1 : -1;
      const origin = this.model.root.localToWorld(new THREE.Vector3(side * this.def.wingspanM * 0.25, -0.7, -this.def.lengthM * 0.3));
      const d = randomInCone(fwd, 0.4);
      this.combat.fireRocket(this, { ...r, speed: r.speed + st.speed, heat: false }, origin, new THREE.Vector3(d.x, d.y, d.z).normalize());
      this.updatePayloadWeight();
      this.syncPayloadModel();
    }
    if (intent.dropMarker && this.markers > 0 && !st.onGround) {
      this.markers--;
      const origin = this.model.root.localToWorld(new THREE.Vector3(0, -1.6, 0));
      this.combat.dropMarker(this, origin, this.velocity, BALANCE.planeItems.smokeMarkerSec);
    }
    // A bomb bay drops a stick while the release is held, the doors swinging open first.
    const bay = this.def.bombBay;
    this.bombCooldown = Math.max(0, this.bombCooldown - dt);
    if (bay && intent.dropBomb && this.bombs.length > 0 && !st.onGround) this.bayOpen = BALANCE.bomber.bayDoorHoldSec;
    else this.bayOpen = Math.max(0, this.bayOpen - dt);
    this.model.setBayOpen(this.bayOpen > 0);
    const bayReady = !bay || this.model.bayDoors() > 0.9;
    if (intent.dropBomb && this.bombs.length > 0 && !st.onGround && this.bombCooldown <= 0 && bayReady) {
      if (bay) this.bombCooldown = BALANCE.bomber.stickIntervalSec;
      const kg = this.bombs.shift()!;
      const origin = bay
        ? this.model.root.localToWorld(this.model.bayPoint(this.bombs.length))
        : this.model.root.localToWorld(new THREE.Vector3(0, -1.6, -this.def.lengthM * 0.1));
      this.combat.dropBomb(this, bombStats(kg), origin, this.velocity);
      this.updatePayloadWeight();
      this.syncPayloadModel();
      this.mods = this.computeMods();
    }
  }

  /**
   * The gunners: each picks the nearest enemy aircraft inside its arc, swings onto it and fires
   * in bursts. They fight whoever is flying (or nobody).
   */
  private updateTurrets(dt: number) {
    const G = BALANCE.bomber;
    const inv = this.state.quat.clone().invert();
    const mount = new THREE.Vector3();
    const c = new THREE.Vector3();
    const local = new THREE.Vector3();
    for (const t of this.turrets) {
      this.model.turretMount(t.def.id, mount);
      const origin = this.model.root.localToWorld(mount.clone());
      // The bombardier on the sight leaves the chin guns unmanned.
      if (this.manned?.id === "sight" && t.def.id === "chin") continue;
      if (this.manned?.id === t.def.id) {
        this.mannedTurret(t, dt, origin, inv);
        continue;
      }
      t.rescanIn -= dt;
      if (t.rescanIn <= 0 || (t.target && !t.target.isAlive())) {
        t.rescanIn = G.gunnerRescanSec;
        t.target = null;
        let best: number = G.gunnerRangeM;
        for (const d of this.world.allDamageables()) {
          if (!d.isAircraft || d.team === this.team || !d.isAlive()) continue;
          const p = d as Plane;
          if (p.state?.onGround) continue;
          d.centre(c);
          const dist = c.distanceTo(origin);
          if (dist >= best) continue;
          local.copy(c).sub(origin).applyQuaternion(inv).normalize();
          if (!inArc(t.def, Math.atan2(local.x, -local.z), Math.asin(local.y))) continue;
          best = dist;
          t.target = d;
        }
      }
      // Swing towards the lead point (or back to the stowed middle of the arc).
      let wantYaw = ((t.def.yaw[0] + t.def.yaw[1]) / 2) * DEG;
      let wantPitch = ((t.def.pitch[0] + t.def.pitch[1]) / 2) * DEG;
      let dist = Infinity;
      if (t.target) {
        t.target.centre(c);
        dist = c.distanceTo(origin);
        // Rounds are hitscan, so they aim straight at it (no lead).
        local.copy(c).sub(origin).applyQuaternion(inv).normalize();
        const y = Math.atan2(local.x, -local.z);
        const p = Math.asin(Math.max(-1, Math.min(1, local.y)));
        if (inArc(t.def, y, p)) {
          wantYaw = y;
          wantPitch = p;
        } else t.target = null;
      }
      const step = G.turretSlewDeg * DEG * dt;
      const dy = wrap(wantYaw - t.yaw);
      t.yaw = wrap(t.yaw + Math.max(-step, Math.min(step, dy)));
      t.pitch += Math.max(-step, Math.min(step, wantPitch - t.pitch));
      this.model.setTurret(t.def.id, t.yaw, t.pitch);

      t.cooldown = Math.max(-0.05, t.cooldown - dt);
      t.burst -= dt;
      if (t.burst < -G.burstPauseSec) t.burst = G.burstSec * (0.6 + Math.random() * 0.8);
      const onTarget = t.target && Math.abs(wrap(wantYaw - t.yaw)) < G.fireErrorDeg * DEG && Math.abs(wantPitch - t.pitch) < G.fireErrorDeg * DEG;
      if (!onTarget || dist > G.gunnerRangeM || t.burst <= 0 || t.ammo <= 0) continue;
      const interval = 60 / t.def.gun.rpm;
      while (t.cooldown <= 0 && t.ammo > 0) {
        t.cooldown += interval;
        t.ammo--;
        const aim = new THREE.Vector3(Math.sin(t.yaw) * Math.cos(t.pitch), Math.sin(t.pitch), -Math.cos(t.yaw) * Math.cos(t.pitch)).applyQuaternion(this.state.quat);
        const d = randomInCone(aim, G.gunnerSpreadDeg);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        const muzzle = origin.clone().addScaledVector(dir, 1.4);
        this.combat.fire(this, t.weapon, muzzle.clone().addScaledVector(dir, 0.5), dir, muzzle);
      }
    }
  }

  /** The player's turret: swing after his aim (held inside the arc), fire while he holds it. */
  private mannedTurret(t: TurretState, dt: number, origin: THREE.Vector3, inv: THREE.Quaternion) {
    const G = BALANCE.bomber;
    const m = this.manned!;
    const local = m.dir.clone().applyQuaternion(inv).normalize();
    let wantYaw = Math.atan2(local.x, -local.z);
    const wantPitch = THREE.MathUtils.clamp(Math.asin(Math.max(-1, Math.min(1, local.y))), t.def.pitch[0] * DEG, t.def.pitch[1] * DEG);
    if (!inArc(t.def, wantYaw, wantPitch)) {
      // Past the stops: hold at the nearer one.
      const [a, b] = t.def.yaw.map((v) => v * DEG);
      wantYaw = Math.abs(wrap(wantYaw - a)) < Math.abs(wrap(wantYaw - b)) ? a : b;
    }
    const step = G.mannedSlewDeg * DEG * dt;
    t.yaw = wrap(t.yaw + Math.max(-step, Math.min(step, wrap(wantYaw - t.yaw))));
    t.pitch += Math.max(-step, Math.min(step, wantPitch - t.pitch));
    this.model.setTurret(t.def.id, t.yaw, t.pitch);
    t.cooldown = Math.max(-0.05, t.cooldown - dt);
    if (!m.fire || t.ammo <= 0) return;
    const interval = 60 / t.def.gun.rpm;
    while (t.cooldown <= 0 && t.ammo > 0) {
      t.cooldown += interval;
      t.ammo--;
      const d = randomInCone(this.turretDir(t, new THREE.Vector3()), G.mannedSpreadDeg);
      const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
      const muzzle = origin.clone().addScaledVector(dir, 1.6);
      this.combat.fire(this, t.weapon, muzzle.clone().addScaledVector(dir, 0.5), dir, muzzle);
    }
  }

  /** Where a bomb let go now would land (flat ground, no drag): the bombsight's aiming point. */
  predictImpact(out: THREE.Vector3): THREE.Vector3 {
    const g = -BALANCE.physics.gravity;
    const v = this.velocity;
    const h = Math.max(0, this.state.pos.y);
    const t = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * g * h))) / g;
    return out.set(this.state.pos.x + v.x * t, 0, this.state.pos.z + v.z * t);
  }

  /** Where a turret's guns point now (world). */
  turretDir(t: TurretState, out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(t.yaw) * Math.cos(t.pitch), Math.sin(t.pitch), -Math.cos(t.yaw) * Math.cos(t.pitch)).applyQuaternion(this.state.quat);
  }

  destroy(attackerId: number, cause: string) {
    if (!this.alive) return;
    this.alive = false;
    this.onFire = false;
    this.wreckLeft = 20;
    this.effects.explosion(this.state.pos.clone(), 9);
    this.model.setDestroyed(true, this.nation.vehicleColor);
    const s = this.occupant;
    if (s) {
      this.occupant = null;
      s.setVehicle(null, this.state.pos.clone().setY(Math.max(0, this.state.pos.y - 2)), attitude(this.state.quat).heading);
      // A glider that piles in low and slow can be survived (wood and canvas, no fuel to burn).
      const survivable = this.def.role === "glider" && cause === "crashed" && this.state.pos.y < 6;
      if (survivable) s.applyExplosion(BALANCE.glider.crashDamage[0] + Math.random() * (BALANCE.glider.crashDamage[1] - BALANCE.glider.crashDamage[0]));
      else s.applyHit("head", 1e6);
    }
    this.onDestroyed?.(this, attackerId, cause);
  }

  /** Repair, refuel and rearm on the airstrip pad (README §5.3). */
  service() {
    this.health = this.fullHealth();
    this.onFire = false;
    this.lost = false;
    this.rammed = false;
    this.state.fuel = this.params.fuelSec;
    this.state.engineOn = true;
    this.state.gearDown = true;
    this.rearm();
    this.engines.fill(1);
    for (let i = 0; i < this.engines.length; i++) this.model.setEngineOut(i, false);
    this.syncPayloadModel();
    this.mods = this.computeMods();
  }

  /** Remove from the world for good (refit swaps the airframe). */
  dispose() {
    for (let i = 0; i < this.body.numColliders(); i++) this.world.unregisterHitbox(this.body.collider(i));
    this.world.physics.removeRigidBody(this.body);
    this.world.removeDamageable(this);
    this.world.scene.remove(this.model.root);
  }

  /** Back to the spawn as new (respawn / redeploy). */
  reset(pos: THREE.Vector3Like, yaw: number, airborne = false) {
    if (this.occupant) this.dismount();
    this.manned = null;
    this.alive = true;
    this.lost = false;
    this.rammed = false;
    this.onFire = false;
    this.state = createFlightState(pos, yaw, this.params, airborne, airborne ? this.params.topSpeed * 0.7 : 0);
    if (airborne) this.state.pos.y = pos.y;
    this.health = this.fullHealth();
    this.rearm();
    this.engines.fill(1);
    for (let i = 0; i < this.engines.length; i++) this.model.setEngineOut(i, false);
    this.syncPayloadModel();
    this.model.setDestroyed(false, this.nation.vehicleColor);
    this.mods = this.computeMods();
    this.syncModel(0);
  }

  isStalling(): boolean {
    return !this.state.onGround && this.state.speed < stallSpeedOf(this.state, this.params, this.mods);
  }

  private syncModel(dt: number) {
    const st = this.state;
    this.model.root.position.copy(st.pos);
    this.model.root.quaternion.copy(st.quat);
    this.model.update(dt, st.throttle, st.engineOn && this.alive, st.gearDown && this.health.gear > 0, this.health.wingL > 0, this.health.wingR > 0);
    // Perf: only this object and its parents, not the whole model (crew, guns, details): the
    // renderer updates the rest once per frame; in-tick readers (getWorldPosition, localToWorld
    // on the root) only need this.
    this.model.root.updateWorldMatrix(true, false);
    this.body.setNextKinematicTranslation(st.pos);
    this.body.setNextKinematicRotation(st.quat);
  }

  hud(): PlaneHudState {
    const st = this.state;
    return {
      name: this.def.name,
      speedKmh: st.speed * 3.6,
      altitudeM: Math.max(0, st.pos.y - this.params.gearHeight),
      climbMps: this.velocity.y,
      throttle: st.throttle,
      fuel: this.params.fuelSec > 0 ? st.fuel / this.params.fuelSec : 0,
      gearDown: st.gearDown,
      flaps: st.flaps,
      onGround: st.onGround,
      stall: this.isStalling(),
      engineOn: st.engineOn,
      onFire: this.onFire,
      lost: this.lost,
      guns: [
        ...this.guns.map((g) => ({ name: `${g.group.count}× ${g.group.gun.name}`, ammo: g.ammo })),
        ...this.turrets.map((t) => ({ name: `${t.def.name} · ${t.def.crew}`, ammo: t.ammo })),
      ],
      rockets: this.rockets.length,
      bombs: [...this.bombs],
      markers: this.markers,
      gunsight: this.spec.gunsight,
      components: (Object.keys(this.health) as PlaneComponent[]).map((id) => ({
        id,
        name: PLANE_COMPONENT_NAMES[id],
        health: this.health[id] / (id === "pilot" ? BALANCE.air.pilotHealth : BALANCE.air.componentHealth),
      })),
      pilotHealth: this.health.pilot / BALANCE.air.pilotHealth,
    };
  }
}
