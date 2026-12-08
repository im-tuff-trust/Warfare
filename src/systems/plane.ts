import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { NATIONS, type NationDef } from "../data/nations";
import { bombStats, payloadWeightKg, type GunGroup, type PlaneDef, type RocketDef } from "../data/planes";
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
  private lastAttacker = -1;
  /** Brought down by a collision (the crash is reported as a ramming). */
  private rammed = false;
  private burnTimer = 0;
  private wreckLeft = 0;
  private mods: FlightMods;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    readonly baseDef: PlaneDef,
    readonly team: number,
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
    this.guns = this.def.guns.map((group) => ({
      group,
      weapon: {
        id: `air_${group.gun.name}`,
        nation: this.def.nation,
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
      },
      ammo: group.ammo,
      cooldown: 0,
      next: 0,
    }));
    this.rockets = [];
    this.bombs = [];
    this.markers = this.spec.smokeMarkers;
    for (const it of this.spec.payload) {
      if (it.kind === "rocket") for (let i = 0; i < it.count; i++) this.rockets.push(it.rocket);
      else for (let i = 0; i < it.count; i++) this.bombs.push(it.kg);
    }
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
    this.damage(component as PlaneComponent, damage, attackerId, penetrationMm);
    // Rounds into the nose or the fuselage tank can carry on into the cockpit.
    if ((component === "engine" || component === "fuel") && Math.random() < BALANCE.air.pilotPassChance) this.damage("pilot", damage * 0.7, attackerId, penetrationMm * 0.6);
    // Stray rounds through the airframe hit the gear and guns now and then.
    if (Math.random() < 0.08) this.damage("gear", damage * 0.5, attackerId, penetrationMm);
    if (Math.random() < 0.06 && (component === "wingL" || component === "wingR")) this.damage("guns", damage * 0.5, attackerId, penetrationMm);
    return !this.alive;
  }

  private damage(c: PlaneComponent, dmg: number, attackerId: number, penetrationMm: number) {
    const A = BALANCE.air;
    if (!(c in this.health)) return;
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
    return {
      enginePower: engine <= 0 ? 0 : engine < A.engineLeakBelow ? 0.55 + 0.45 * engine : 1,
      liftMult: 0.55 + 0.45 * Math.min(wl, wr),
      pitchMult: 0.35 + 0.65 * h("tail"),
      yawMult: 0.35 + 0.65 * h("tail"),
      rollMult: 1,
      // The weaker wing drops.
      rollBias: this.lost ? (wl < wr ? -0.9 : 0.9) : (wr - wl) * 0.35,
      dragAdd: this.payloadWeight * A.payloadDragPerKg + (2 - wl - wr) * 0.25,
      weightAdd: this.payloadWeight / this.def.massKg,
      fuelLeak: h("fuel") < 0.7 ? A.fuelLeakPerSec * (1 - h("fuel")) : 0,
      gearWorks: h("gear") > 0,
    };
  }

  // ── Crew ──────────────────────────────────────────────────────────────

  canEnter(s: Soldier): boolean {
    return this.alive && !this.occupant && s.team === this.team && this.state.onGround && this.state.speed < 1 && s.position.distanceTo(this.state.pos) < this.def.wingspanM * 0.5 + 9;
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
    this.updateFire(dt);
    if (this.occupant) this.occupant.carryTo(st.pos, attitude(st.quat).heading);
    this.syncModel(dt);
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
    this.health.engine = Math.max(0, this.health.engine - A.fireEngineDps * dt);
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
    if (intent.dropBomb && this.bombs.length > 0 && !st.onGround) {
      const kg = this.bombs.shift()!;
      const origin = this.model.root.localToWorld(new THREE.Vector3(0, -1.6, -this.def.lengthM * 0.1));
      this.combat.dropBomb(this, bombStats(kg), origin, this.velocity);
      this.updatePayloadWeight();
      this.syncPayloadModel();
      this.mods = this.computeMods();
    }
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
    this.alive = true;
    this.lost = false;
    this.rammed = false;
    this.onFire = false;
    this.state = createFlightState(pos, yaw, this.params, airborne, airborne ? this.params.topSpeed * 0.7 : 0);
    if (airborne) this.state.pos.y = pos.y;
    this.health = this.fullHealth();
    this.rearm();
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
      guns: this.guns.map((g) => ({ name: `${g.group.count}× ${g.group.gun.name}`, ammo: g.ammo })),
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
