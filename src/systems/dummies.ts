import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { NationDef } from "../data/nations";
import type { DummySpawn } from "../maps/loader";
import { SoldierModel } from "../render/models";
import { GROUPS, newEntityId, type Damageable, type World } from "../core/World";
import { getWeapon, type WeaponDef } from "../data/weapons";
import { randomInCone } from "./ballistics";
import type { Combat } from "./combat";
import { isMounted } from "../ai/squadAI";
import { createWeaponState, updateWeapon, type WeaponState } from "./weaponState";
import { applyInfantryHit, applyRawDamage, createHealth, speedMultiplierFromWounds, tickHealthEffects, type HitZone, type InfantryHealth } from "./damage";
import { Hitboxes } from "./hitboxes";

const CENTRE_HEIGHT = { stand: 0.95, crouch: 0.7, prone: 0.2 } as const;
const EYE_HEIGHT = { stand: 1.65, crouch: 1.1, prone: 0.3 } as const;
const rand = ([a, b]: readonly number[]) => a + Math.random() * (b - a);

/**
 * Enemy target. Passive dummies stand or strafe; hostile ones (`spawn.hostile`) also shoot at the
 * nearest visible enemy with poor accuracy, so squad cover and suppression can be tested (M3).
 * They fall when killed and respawn.
 */
export class TargetDummy implements Damageable {
  readonly id = newEntityId();
  readonly team = 1;
  readonly label: string;
  private weapon: WeaponState | null = null;
  private target: Damageable | null = null;
  private thinkTimer = Math.random() * 0.3;
  private burstLeft = 0;
  private pauseLeft = rand(BALANCE.dummies.hostileBurstPauseSec);
  private yaw: number;
  private health: InfantryHealth;
  private model: SoldierModel;
  private hitboxes: Hitboxes;
  private pos: THREE.Vector3;
  private origin: THREE.Vector3;
  private phase = Math.random() * Math.PI * 2;
  private respawnIn = 0;
  private flash = 0;
  /** Walking back from the camp after a respawn: waypoints left (last = the post). */
  private route: THREE.Vector3[] = [];
  /** Hostile dummies come back here (their side's camp) and walk up to their post. */
  campRoute: THREE.Vector3[] | null = null;

  constructor(
    private world: World,
    nation: NationDef,
    private spawn: DummySpawn,
    private combat?: Combat,
  ) {
    this.yaw = spawn.yaw;
    if (spawn.hostile) {
      const def: WeaponDef = getWeapon(nation.weapons[spawn.hostile] ?? nation.weapons.semiRifle);
      this.weapon = createWeaponState(def);
      this.label = `Enemy ${def.name}`;
    } else {
      this.label = "Target";
    }
    this.health = createHealth(BALANCE.dummies.health);
    this.origin = new THREE.Vector3(...spawn.pos);
    this.pos = this.origin.clone();
    this.model = new SoldierModel(nation, spawn.hostile ? { highlight: 0xff2000 } : {});
    if (this.weapon) this.model.setWeaponClass(this.weapon.def.class);
    this.model.setStance(spawn.stance ?? "stand");
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = spawn.yaw;
    world.scene.add(this.model.root);
    this.hitboxes = new Hitboxes(world, this, this.pos);
    this.hitboxes.setStance(spawn.stance ?? "stand");
    this.hitboxes.follow(this.pos, spawn.yaw);
    world.addDamageable(this);
  }

  isAlive() {
    return this.health.alive;
  }

  centre(out: THREE.Vector3) {
    return out.copy(this.pos).add(new THREE.Vector3(0, CENTRE_HEIGHT[this.spawn.stance ?? "stand"], 0));
  }

  private eye(out: THREE.Vector3) {
    return out.copy(this.pos).add(new THREE.Vector3(0, EYE_HEIGHT[this.spawn.stance ?? "stand"], 0));
  }

  applyHit(zone: HitZone, damage: number) {
    const r = applyInfantryHit(this.health, zone, damage);
    this.flash = 0.12;
    if (r.killed) this.die();
    return r;
  }

  applyExplosion(damage: number) {
    const killed = applyRawDamage(this.health, damage);
    if (killed) this.die();
    return killed;
  }

  private die() {
    this.respawnIn = BALANCE.dummies.respawnSec;
    this.hitboxes.setEnabled(false);
    this.model.setDead(true);
    this.model.root.position.copy(this.pos);
  }

  private updateHostile(dt: number) {
    const w = this.weapon!;
    // Infinite ammo for range targets.
    if (w.reserve < w.def.magazine) w.reserve += w.def.magazine * 4;

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 0.3;
      this.target = this.findTarget();
    }
    let trigger = false;
    const eye = this.eye(new THREE.Vector3());
    if (this.target) {
      const c = this.target.centre(new THREE.Vector3());
      this.yaw = Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
      if (this.burstLeft > 0) {
        this.burstLeft -= dt;
        trigger = w.def.fireMode === "auto" || Math.random() < dt * 3;
      } else {
        this.pauseLeft -= dt;
        if (this.pauseLeft <= 0) {
          this.burstLeft = w.def.fireMode === "auto" ? rand([0.3, 0.7]) : rand([0.4, 1.2]);
          this.pauseLeft = rand(BALANCE.dummies.hostileBurstPauseSec);
        }
      }
    }
    const shots = updateWeapon(w, dt, trigger);
    for (let i = 0; i < shots && this.target; i++) {
      const c = this.target.aimPoint ? this.target.aimPoint(new THREE.Vector3()) : this.target.centre(new THREE.Vector3());
      const dir = c.sub(eye).normalize();
      const d = randomInCone(dir, w.def.spreadAimDeg + BALANCE.dummies.hostileExtraSpreadDeg);
      const shot = new THREE.Vector3(d.x, d.y, d.z).normalize();
      const muzzle = eye.clone().addScaledVector(shot, 0.7).add(new THREE.Vector3(0, -0.1, 0));
      this.combat?.fire(this, w.def, eye, shot, muzzle, BALANCE.dummies.hostileDamageMult);
    }
  }

  private findTarget(): Damageable | null {
    const eye = this.eye(new THREE.Vector3());
    let best: Damageable | null = null;
    let bestD: number = BALANCE.dummies.hostileRangeM;
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (d.team === this.team || !d.isAlive() || isMounted(d)) continue;
      const dist = (d.aimPoint ? d.aimPoint(c) : d.centre(c)).distanceTo(eye);
      if (dist >= bestD) continue;
      const dir = c.clone().sub(eye).divideScalar(dist);
      if (this.world.raycast(eye, dir, dist - 0.3, GROUPS.cameraQuery)) continue;
      if (this.world.smokeBlocks(eye, c)) continue;
      best = d;
      bestD = dist;
    }
    return best;
  }

  private revive() {
    this.health = createHealth(BALANCE.dummies.health);
    this.pos.copy(this.origin);
    if (this.weapon && this.campRoute?.length) {
      // README §10: back at the camp, then up to the post along the camp's route.
      this.pos.copy(this.campRoute[0]);
      this.route = [...this.campRoute.slice(1).map((p) => p.clone()), this.origin.clone()];
      this.model.setStance("stand");
      this.hitboxes.setStance("stand");
    }
    this.hitboxes.setEnabled(true);
    this.model.setDead(false);
  }

  /** Jog back to the post; take up the post's stance on arrival. */
  private walkBack(dt: number) {
    const next = this.route[0];
    const dx = next.x - this.pos.x;
    const dz = next.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const step = BALANCE.dummies.returnSpeed * speedMultiplierFromWounds(this.health) * dt;
    if (d <= step) {
      this.pos.x = next.x;
      this.pos.z = next.z;
      this.route.shift();
      if (!this.route.length) {
        this.yaw = this.spawn.yaw;
        this.model.setStance(this.spawn.stance ?? "stand");
        this.hitboxes.setStance(this.spawn.stance ?? "stand");
      }
      return;
    }
    this.pos.x += (dx / d) * step;
    this.pos.z += (dz / d) * step;
    this.yaw = Math.atan2(-dx, -dz);
  }

  update(dt: number) {
    if (!this.health.alive) {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) this.revive();
      return;
    }
    tickHealthEffects(this.health, dt);
    if (this.route.length) {
      this.walkBack(dt);
    } else if (this.spawn.moving) {
      const speed = BALANCE.dummies.strafeSpeed * speedMultiplierFromWounds(this.health);
      this.phase += (dt * speed) / Math.max(1, this.spawn.moving.range);
      const off = Math.sin(this.phase) * this.spawn.moving.range;
      if (this.spawn.moving.axis === "x") this.pos.x = this.origin.x + off;
      else this.pos.z = this.origin.z + off;
    }
    if (this.weapon && !this.route.length) this.updateHostile(dt);
    this.hitboxes.follow(this.pos, this.yaw);
    const an = this.model.anim;
    an.velX = dt > 0 ? (this.pos.x - this.model.root.position.x) / dt : 0;
    an.velZ = dt > 0 ? (this.pos.z - this.model.root.position.z) / dt : 0;
    an.aiming = !!this.weapon && !this.route.length;
    an.sprinting = this.route.length > 0;
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = this.yaw;
    this.flash = Math.max(0, this.flash - dt);
    this.model.root.scale.setScalar(this.flash > 0 ? 1.04 : 1);
    this.model.setAimPitch(0);
  }
}
