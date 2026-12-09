import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, newEntityId, type Damageable, type World } from "../core/World";
import type { BoatDef } from "../data/boats";
import { NATIONS, type NationDef } from "../data/nations";
import { getWeapon, type WeaponDef } from "../data/weapons";
import { BoatModel } from "../render/boatModel";
import type { Effects } from "../render/effects";
import { randomInCone } from "./ballistics";
import type { Combat } from "./combat";
import type { Soldier } from "./infantry";
import type { Tank } from "./tank";
import { headingDir, hullDistance } from "./naval";
import { createWeaponState, updateWeapon, type WeaponState } from "./weaponState";

/** The helm, guns and weapons of one boat for one tick. */
export interface BoatIntent {
  /** Engine telegraph −1 (full astern) … 1 (full ahead). */
  throttle: number;
  /** Rudder −1 (port) … 1 (starboard). */
  rudder: number;
  /** Submarines: +1 surface / rise, −1 dive, 0 hold depth. */
  dive: number;
  fireGun: boolean;
  /** World direction the gun should point (the captain's look, or the AI's target). */
  gunDir: THREE.Vector3 | null;
  torpedo: boolean;
  depthCharge: boolean;
  /** Depth (m) depth charges are set to burst at. */
  chargeDepth: number;
}

export function emptyBoatIntent(): BoatIntent {
  return { throttle: 0, rudder: 0, dive: 0, fireGun: false, gunDir: null, torpedo: false, depthCharge: false, chargeDepth: 15 };
}

type Component = "hull" | "engine" | "bridge";

/**
 * A boat or submarine on the sea (user request: boats and submarines). Arcade handling: the
 * engine telegraph sets a speed it works up to, the rudder turns it (less at low speed), the
 * hull bobs on the waves and banks into turns. It runs aground where the sea is shallower than
 * its draft (landing craft just beach there). Submarines dive between the surface, periscope
 * depth and deep, where bullets and shells can't reach them; torpedoes run shallow over a deep
 * one, depth charges get it. Hull gone: it sinks; the men aboard end up swimming.
 */
export class Boat implements Damageable {
  readonly id = newEntityId();
  readonly label: string;
  readonly isVehicle = true;
  readonly nation: NationDef;
  readonly model: BoatModel;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  /** m/s along the heading (negative astern). */
  speed = 0;
  throttle = 0;
  /** Keel depth below the surface (m). Surface ships: the draft. */
  keel: number;
  /** Sinking: seconds since the hull gave out. */
  sinkT = -1;
  alive = true;
  beached = false;
  health: Record<Component, number>;
  torpedoes: number;
  depthCharges: number;
  /** Captain (player or AI soldier at the helm) and the men carried. */
  captain: Soldier | null = null;
  readonly passengers: Soldier[] = [];
  /** A tank carried in a landing craft's well (beach assault): put ashore when she beaches. */
  cargo: Tank | null = null;
  /** Landing craft ramp, 0 closed … 1 down. */
  ramp = 0;
  rampOpen = false;
  lastAttacker = -1;
  private gun: { def: BoatDef["gun"]; cooldown: number; mag: number; reload: number; yaw: number; pitch: number } | null;
  private mgs: WeaponState[] = [];
  private torpCooldown = 0;
  private chargeCooldown = 0;
  private wakeT = 0;
  private smokeT = Math.random() * 0.5;
  private pitch = 0;
  private roll = 0;
  private body: RAPIER.RigidBody;
  private hitboxes: RAPIER.Collider[] = [];
  onEvent?: (b: Boat, text: string) => void;
  onDestroyed?: (b: Boat, attackerId: number) => void;
  /** Weapons that leave the boat (the navy runs them). */
  onTorpedo?: (b: Boat, from: THREE.Vector3, yaw: number) => void;
  onDepthCharge?: (b: Boat, at: THREE.Vector3, burstDepth: number) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    readonly def: BoatDef,
    readonly team: number,
    at: THREE.Vector3Like,
    yaw: number,
  ) {
    this.nation = NATIONS[def.nation];
    this.label = def.name;
    this.pos.set(at.x, 0, at.z);
    this.yaw = yaw;
    this.keel = def.draftM;
    this.health = this.fullHealth();
    this.torpedoes = def.torpedoes;
    this.depthCharges = def.depthCharges;
    this.gun = def.gun ? { def: def.gun, cooldown: 0, mag: def.gun.magazine, reload: 0, yaw: 0, pitch: 0 } : null;
    const lmg: WeaponDef = getWeapon(this.nation.weapons.lmg);
    for (let k = 0; k < def.mgs; k++) this.mgs.push(createWeaponState({ ...lmg, id: `${lmg.id}_boat_${k}`, name: `${lmg.name} (deck)`, magazine: 250, reserveMags: 20, reloadSec: 5 }));
    this.model = new BoatModel(def, this.nation);
    world.scene.add(this.model.root);
    // Hitboxes: the hull (above the water it is what gets hit), the bridge / tower, the engine aft.
    this.body = world.physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, 0, at.z));
    const L = def.lengthM;
    const B = def.beamM;
    const box = (c: Component, hx: number, hy: number, hz: number, x: number, y: number, z: number) => {
      const col = world.physics.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setSensor(true).setCollisionGroups(GROUPS.hitbox), this.body);
      world.registerHitbox(col, { owner: this, component: c });
      this.hitboxes.push(col);
    };
    const F = def.freeboardM;
    const D = def.draftM;
    box("hull", B / 2, (F + D) / 2, L * 0.36, 0, (F - D) / 2, -L * 0.1);
    box("engine", B / 2, (F + D) / 2, L * 0.14, 0, (F - D) / 2, L * 0.36);
    if (def.kind === "submarine") box("bridge", 1.2, 1.9, Math.max(3, L * 0.055), 0, F + 1.7, -L * 0.04);
    else if (def.kind === "destroyer") box("bridge", B * 0.25, 2.5, L * 0.04, 0, F + 2.5, -L * 0.2);
    else box("bridge", B * 0.3, 1.2, L * 0.1, 0, F + 1.0, -L * 0.08);
    world.addDamageable(this);
    this.sync(0);
  }

  private fullHealth(): Record<Component, number> {
    return { hull: this.def.health, engine: this.def.health * 0.35, bridge: this.def.health * 0.3 };
  }

  get isSub() {
    return this.def.kind === "submarine";
  }
  /** Below periscope depth: out of sight and out of reach of guns. */
  get deep(): boolean {
    return this.isSub && this.keel > BALANCE.naval.periscopeDepthM + 1.5;
  }
  /** At periscope depth or deeper (the hull is under). */
  get submerged(): boolean {
    return this.isSub && this.keel > this.def.draftM + 2;
  }
  /** Height of the waterline offset: 0 on the surface, negative when dived. */
  private get sinkY(): number {
    return -(this.keel - this.def.draftM);
  }

  isAlive() {
    return this.alive;
  }
  centre(out: THREE.Vector3) {
    return out.set(this.pos.x, this.sinkY + (this.def.freeboardM - this.def.draftM) / 2, this.pos.z);
  }
  /** Splash damage measured to the nearest part of the hull, depth included. */
  blastDistance(at: THREE.Vector3): number {
    const flat = hullDistance(this.pos, this.yaw, this.def.lengthM, this.def.beamM, at);
    const top = this.sinkY + this.def.freeboardM;
    const bottom = this.sinkY - this.def.draftM;
    const dy = at.y > top ? at.y - top : at.y < bottom ? bottom - at.y : 0;
    return Math.hypot(flat, dy);
  }
  aimPoint(out: THREE.Vector3) {
    return out.set(this.pos.x, this.sinkY + this.def.freeboardM * 0.6, this.pos.z);
  }
  forward(out: THREE.Vector3) {
    const f = headingDir(this.yaw);
    return out.set(f.x, 0, f.z);
  }
  /** Velocity over the water (m/s). */
  velocity(out: THREE.Vector3) {
    return this.forward(out).multiplyScalar(this.speed);
  }

  // ── Crew ──────────────────────────────────────────────────────────────

  aboard(): Soldier[] {
    return [...(this.captain ? [this.captain] : []), ...this.passengers];
  }
  board(s: Soldier, asCaptain: boolean) {
    if (asCaptain) this.captain = s;
    else this.passengers.push(s);
    s.setVehicle(this);
  }
  unboard(s: Soldier) {
    if (this.captain === s) this.captain = null;
    const i = this.passengers.indexOf(s);
    if (i >= 0) this.passengers.splice(i, 1);
  }
  /** Room for more troops (none in a craft carrying a tank). */
  get room(): number {
    if (this.cargo) return 0;
    return Math.max(0, (this.def.kind === "landing" ? this.def.passengers : 6) - this.passengers.length);
  }

  // ── Damage ────────────────────────────────────────────────────────────

  applyHit(_zone: unknown, damage: number, attackerId: number) {
    this.damage("hull", damage * 0.25, attackerId);
    return null;
  }
  applyComponentHit(component: string, damage: number, attackerId: number, penetrationMm: number): boolean {
    // Rifle-calibre rounds barely scratch a hull; cannon shells (with penetration) do real damage.
    const mult = penetrationMm > 0 ? 1 : 0.3;
    this.damage(component as Component, damage * mult, attackerId);
    if (component === "bridge" && this.captain?.isAlive() && Math.random() < 0.25) this.captain.applyHit("torso", damage * 0.6);
    return !this.alive;
  }
  applyExplosion(damage: number, attackerId: number) {
    this.damage("hull", damage, attackerId);
    if (Math.random() < 0.4) this.damage("engine", damage * 0.5, attackerId);
    return !this.alive;
  }

  /** Seconds a fire aboard still burns (incendiary rounds). */
  fireLeft = 0;
  private fireBy = -1;
  private firePuff = 0;

  /** Incendiary rounds: a hit may set the boat alight (submerged boats can't burn). */
  incendiaryHit(attackerId: number) {
    if (!this.alive || this.submerged || this.fireLeft > 0 || Math.random() >= BALANCE.incendiary.boatFireChance) return;
    this.fireLeft = BALANCE.incendiary.boatBurnSec;
    this.fireBy = attackerId;
    this.onEvent?.(this, `${this.def.name}: FIRE aboard`);
  }

  /** A fire aboard eats at the hull until it burns out (diving puts it out). */
  private tickFire(dt: number) {
    if (this.fireLeft <= 0) return;
    if (this.submerged) {
      this.fireLeft = 0;
      return;
    }
    this.fireLeft -= dt;
    this.damage("hull", BALANCE.incendiary.boatBurnHullPerSec * this.def.health * dt, this.fireBy);
    this.firePuff -= dt;
    if (this.firePuff <= 0) {
      this.firePuff = 0.35;
      this.effects.flames(this.centre(new THREE.Vector3()).add(new THREE.Vector3(0, 0.8, 0)), Math.min(2, 0.8 + this.def.lengthM / 40));
    }
  }

  private damage(c: Component, dmg: number, attackerId: number) {
    if (!this.alive || dmg <= 0) return;
    this.lastAttacker = attackerId;
    if (c === "bridge") {
      // Bridge hits also hole the hull, less.
      this.health.bridge = Math.max(0, this.health.bridge - dmg);
      this.health.hull = Math.max(0, this.health.hull - dmg * 0.4);
    } else this.health[c] = Math.max(0, this.health[c] - dmg);
    if (c === "engine" && this.health.engine <= 0) this.onEvent?.(this, `${this.def.name}: engine knocked out`);
    if (this.health.hull <= 0) this.sink();
  }

  private sink() {
    if (!this.alive) return;
    this.alive = false;
    this.sinkT = 0;
    this.speed *= 0.3;
    this.effects.explosion(this.centre(new THREE.Vector3()).setY(0.5), Math.min(10, 3 + this.def.lengthM / 10));
    this.effects.splash(this.pos, Math.min(6, 2 + this.def.lengthM / 20));
    this.model.setDestroyed(true);
    // A tank in the well goes down with her.
    const tank = this.cargo;
    this.cargo = null;
    tank?.sinkWith(this.lastAttacker);
    // Everyone aboard ends up in the water (from a deep submarine, nobody gets out).
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.aboard().forEach((s, i) => {
      this.unboard(s);
      if (this.deep) {
        s.setVehicle(null, this.pos.clone().setY(0.2), this.yaw);
        s.applyExplosion(1e6);
        return;
      }
      s.setVehicle(null, this.pos.clone().addScaledVector(right, (i % 2 ? 1 : -1) * (this.def.beamM / 2 + 1.5 + i * 0.6)).setY(0.2), this.yaw);
    });
    this.onDestroyed?.(this, this.lastAttacker);
  }

  // ── Tick ──────────────────────────────────────────────────────────────

  update(dt: number, i: BoatIntent) {
    const N = BALANCE.naval;
    const t = this.world.time;
    if (!this.alive) {
      // Going down: settles, lists, then slips under.
      this.sinkT += dt;
      this.speed *= 1 - dt * 0.5;
      this.pos.addScaledVector(this.forward(new THREE.Vector3()), this.speed * dt);
      this.sync(dt);
      return;
    }
    this.tickFire(dt);
    // Helm.
    const engineOk = this.health.engine > 0;
    this.throttle = THREE.MathUtils.clamp(i.throttle, -1, 1);
    // User requests: boats go faster than the real thing (BALANCE.naval.speedMult, by kind).
    const speedMult = N.speedMult[this.def.kind];
    const top = ((this.submerged ? (this.def.submergedKmh ?? this.def.maxSpeedKmh) : this.def.maxSpeedKmh) / 3.6) * speedMult * (engineOk ? 1 : 0);
    const want = this.throttle >= 0 ? this.throttle * top : this.throttle * top * N.reverseShare;
    const acc = N.accelShare * ((this.def.maxSpeedKmh * speedMult) / 3.6) * dt;
    this.speed += THREE.MathUtils.clamp(want - this.speed, -acc * 1.5, acc);
    const max = (this.def.maxSpeedKmh * speedMult) / 3.6;
    const turnShare = Math.max(N.minTurnShare, Math.min(1, Math.abs(this.speed) / (max * 0.6)));
    this.yaw += -i.rudder * this.def.turnRate * turnShare * Math.sign(this.speed || 1) * dt;

    // Diving.
    if (this.isSub) {
      const floor = this.world.waterDepth(this.pos.x, this.pos.z) - 2;
      const deepest = Math.min(this.def.maxDepthM ?? 40, Math.max(this.def.draftM, floor));
      this.keel = THREE.MathUtils.clamp(this.keel - i.dive * N.diveRateMs * dt, this.def.draftM, deepest);
    }

    // Move; shallow water ahead stops it (running aground hurts — except a landing craft beaching).
    const f = this.forward(new THREE.Vector3());
    const next = this.pos.clone().addScaledVector(f, this.speed * dt);
    const bow = next.clone().addScaledVector(f, (Math.sign(this.speed || 1) * this.def.lengthM) / 2);
    const depthAtBow = this.world.waterDepth(bow.x, bow.z);
    const need = this.keel + 0.1;
    this.beached = false;
    if (depthAtBow < need && Math.abs(this.speed) > 0.05) {
      if (this.def.kind === "landing") this.beached = true;
      else if (Math.abs(this.speed) > 3) {
        this.damage("hull", (Math.abs(this.speed) - 3) * 30, -1);
        this.onEvent?.(this, `${this.def.name} ran aground!`);
      }
      this.speed = 0;
    } else {
      const half = 2950;
      next.x = THREE.MathUtils.clamp(next.x, -half, half);
      next.z = THREE.MathUtils.clamp(next.z, -half, half);
      this.pos.copy(next);
    }
    if (this.beached || (this.def.kind === "landing" && depthAtBow < N.beachDepthM && Math.abs(this.speed) < 0.5)) this.beached = true;

    // Ramp: opens on request only when beached or at the jetty.
    this.ramp = THREE.MathUtils.clamp(this.ramp + (this.rampOpen ? dt : -dt) * 0.8, 0, 1);

    // Waves and attitude: small boats bob more; fast boats lift their bow; turns heel them over.
    const size = Math.min(1, 20 / this.def.lengthM);
    const surf = this.submerged ? 0.2 : 1;
    const fast = Math.max(0, this.speed) / max;
    this.pitch += ((this.def.kind === "patrol" ? -0.07 * fast : -0.015 * fast) + Math.sin(t * 1.1 + this.id) * N.rollRad * 0.5 * size * surf - this.pitch) * Math.min(1, dt * 3);
    this.roll += (i.rudder * fast * 0.12 * (this.isSub ? 0.3 : 1) + Math.sin(t * 0.8 + this.id * 1.7) * N.rollRad * size * surf - this.roll) * Math.min(1, dt * 2);
    this.pos.y = Math.sin(t * 1.3 + this.id) * N.bobM * size * surf;

    // Wake.
    this.wakeT -= dt;
    if (this.wakeT <= 0 && Math.abs(this.speed) > 2 && !this.deep) {
      this.wakeT = 0.12;
      const stern = this.pos.clone().addScaledVector(f, -this.def.lengthM / 2);
      this.effects.wake(stern, Math.min(3, 1 + this.def.beamM / 4));
    }

    // Funnel smoke under way (destroyers), thicker when she's pushed hard.
    if (this.model.funnelTops.length && this.alive && !this.submerged) {
      this.smokeT -= dt * (0.4 + fast * 1.6);
      if (this.smokeT <= 0) {
        this.smokeT = 0.5;
        for (const top of this.model.funnelTops) this.effects.exhaust(this.model.body.localToWorld(top.clone()), 0.8 + fast * 0.6);
      }
    }

    this.weapons(dt, i);
    this.sync(dt);
    for (const s of this.aboard()) s.carryTo(new THREE.Vector3(this.pos.x, Math.max(0.3, this.sinkY + this.def.freeboardM), this.pos.z), this.yaw);
    this.cargo?.ride(this.deckPoint(new THREE.Vector3()), this.yaw);
  }

  /** Where a tank in the well sits: on the bottom boards, a little aft of amidships. */
  deckPoint(out: THREE.Vector3): THREE.Vector3 {
    const f = this.forward(new THREE.Vector3());
    return out.set(this.pos.x, this.sinkY + 0.25, this.pos.z).addScaledVector(f, -this.def.lengthM * 0.08);
  }

  private weapons(dt: number, i: BoatIntent) {
    const N = BALANCE.naval;
    this.torpCooldown -= dt;
    this.chargeCooldown -= dt;
    const surfaced = !this.submerged;
    // The captain's gun (autocannon / deck gun) turns toward where it's told to look.
    const g = this.gun;
    if (g && g.def) {
      if (i.gunDir) {
        const local = i.gunDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.yaw);
        g.yaw = Math.atan2(-local.x, -local.z);
        g.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(local.y, -1, 1)), -0.17, 1.2);
      }
      this.model.aimGun(g.yaw, g.pitch);
      g.cooldown -= dt;
      if (g.reload > 0) {
        g.reload -= dt;
        if (g.reload <= 0) g.mag = g.def.magazine;
      }
      if (i.fireGun && surfaced && g.cooldown <= 0 && g.mag > 0 && g.reload <= 0) {
        g.cooldown = 60 / g.def.rpm;
        g.mag--;
        if (g.mag === 0) g.reload = g.def.reloadSec;
        let muzzle: THREE.Vector3;
        if (this.model.turrets.length) {
          // A destroyer's turrets fire in turn, each that bears on the target.
          const n = this.model.turrets.length + 1;
          let k = this.nextTurret;
          for (let tries = 0; tries < n && !this.model.bears(k, g.yaw); tries++) k = (k + 1) % n;
          this.nextTurret = (k + 1) % n;
          muzzle = this.model.muzzle(k, new THREE.Vector3());
        } else {
          muzzle = this.model.gunPos.clone();
          muzzle.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(new THREE.Vector3(this.pos.x, this.pos.y, this.pos.z));
        }
        const dirL = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(g.pitch, g.yaw + this.yaw, 0, "YXZ"));
        const d = randomInCone(dirL, g.def.caliberMm < 30 ? 0.5 : this.def.kind === "destroyer" ? N.destroyerSpreadDeg : 0.25);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        this.combat.fireShell(
          this,
          { kind: "HE", penetrationMm: g.def.penetrationMm, muzzleVelocity: g.def.muzzleVelocity, damage: g.def.damage, splashRadiusM: g.def.splashRadiusM },
          g.def.name,
          muzzle.addScaledVector(dir, 0.5),
          dir,
          g.def.caliberMm,
        );
      }
    }
    // Torpedoes: out of the bow along the heading (submarines from periscope depth or shallower).
    if (i.torpedo && this.torpedoes > 0 && this.torpCooldown <= 0 && !this.deep) {
      this.torpedoes--;
      this.torpCooldown = N.torpedoReloadSec;
      const from = this.pos.clone().addScaledVector(this.forward(new THREE.Vector3()), this.def.lengthM / 2 + 2);
      this.onTorpedo?.(this, from, this.yaw);
      this.onEvent?.(this, `Torpedo away! (${this.torpedoes} left)`);
    }
    // Depth charges: rolled off the stern.
    if (i.depthCharge && this.depthCharges > 0 && this.chargeCooldown <= 0) {
      this.depthCharges--;
      this.chargeCooldown = N.depthChargeIntervalSec;
      const at = this.pos.clone().addScaledVector(this.forward(new THREE.Vector3()), -this.def.lengthM / 2 - 1);
      this.onDepthCharge?.(this, at, i.chargeDepth);
    }
  }

  /** Deck machine guns: AI gunners shoot at what they're given (anything, aircraft included). */
  fireMgs(dt: number, target: THREE.Vector3 | null) {
    if (!this.alive || this.submerged) return;
    this.mgs.forEach((w, k) => {
      const n = updateWeapon(w, dt, !!target);
      if (!target) return;
      const side = k % 2 === 0 ? 1 : -1;
      const o = new THREE.Vector3(side * this.def.beamM * 0.3, this.def.freeboardM + 1.2, this.def.lengthM * (k < 2 ? -0.18 : 0.1)).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(this.pos);
      for (let s = 0; s < n; s++) {
        const d = randomInCone(target.clone().sub(o).normalize(), 1.4);
        const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
        this.combat.fire(this, w.def, o.clone().addScaledVector(dir, 0.6), dir, o.clone().addScaledVector(dir, 0.7));
      }
    });
  }

  /** Destroyers: which turret fires next. */
  private nextTurret = 0;

  private sync(dt: number) {
    const r = this.model.root;
    let y = this.pos.y + this.sinkY;
    let roll = this.roll;
    let pitch = this.pitch;
    if (!this.alive) {
      // Sinking: lists and goes down by the stern.
      const k = Math.min(1, this.sinkT / BALANCE.naval.sinkSec);
      y -= k * k * (this.def.freeboardM + this.def.draftM + 6);
      roll += k * 0.5;
      pitch -= k * 0.12;
    }
    r.position.set(this.pos.x, y, this.pos.z);
    r.rotation.set(0, this.yaw, 0);
    this.model.body.rotation.set(pitch, 0, roll, "YXZ");
    this.model.setRamp(this.ramp);
    this.model.setPeriscope(this.isSub && this.submerged && !this.deep);
    this.model.setCrewVisible(this.alive && !this.submerged);
    if (this.def.kind === "landing") this.model.setTroops(this.alive ? this.passengers.length : 0);
    // Perf: only this object and its parents, not the whole model (crew, guns, details): the
    // renderer updates the rest once per frame; in-tick readers (getWorldPosition, localToWorld
    // on the root) only need this.
    this.model.body.updateWorldMatrix(true, false);
    const top = (this.def.maxSpeedKmh * BALANCE.naval.speedMult[this.def.kind]) / 3.6;
    this.model.animate(dt, this.speed / Math.max(0.1, top), !this.submerged, this.alive);
    this.body.setNextKinematicTranslation({ x: this.pos.x, y, z: this.pos.z });
    this.body.setNextKinematicRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, this.yaw, roll, "YXZ")));
  }

  /** Gone under: the navy can remove it. */
  get sunk(): boolean {
    return !this.alive && this.sinkT > BALANCE.naval.sinkSec;
  }

  hud(seat: "captain" | "passenger") {
    const g = this.gun;
    return {
      name: this.def.name,
      kind: this.def.kind,
      seat,
      speedKts: Math.round(Math.abs(this.speed) * 1.944),
      astern: this.speed < -0.1,
      throttle: Math.round(this.throttle * 100),
      hull: this.health.hull / this.def.health,
      engine: this.health.engine / (this.def.health * 0.35),
      depthM: this.isSub ? Math.round(this.keel) : null,
      depthState: !this.isSub ? null : this.deep ? "DEEP" : this.submerged ? "PERISCOPE DEPTH" : "SURFACED",
      gun: g?.def ? `${g.def.name} ${g.reload > 0 ? "reloading" : `${g.mag}/${g.def.magazine}`}` : null,
      torpedoes: this.def.torpedoes ? this.torpedoes : null,
      depthCharges: this.def.depthCharges ? this.depthCharges : null,
      troops: this.passengers.length,
      beached: this.beached,
      ramp: this.ramp > 0.5,
    };
  }

  dispose() {
    this.world.removeDamageable(this);
    for (const c of this.hitboxes) this.world.unregisterHitbox(c);
    this.world.physics.removeRigidBody(this.body);
    this.model.dispose();
  }
}
