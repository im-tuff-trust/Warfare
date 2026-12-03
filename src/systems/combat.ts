import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { WeaponDef } from "../data/weapons";
import type { Effects } from "../render/effects";
import { damageAtDistance, splashDamage } from "./ballistics";
import type { HitResult } from "./damage";
import type { Damageable, World } from "../core/World";

export interface HitEvent {
  attackerId: number;
  target: Damageable;
  result: HitResult;
  distance: number;
  weapon: WeaponDef;
}

export type HitListener = (e: HitEvent) => void;

interface Rocket {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  start: THREE.Vector3;
  life: number;
  weapon: WeaponDef;
  shooter: Damageable;
  mesh: THREE.Mesh;
}

/**
 * Bullets (hitscan) and rockets (simulated projectiles with gravity and splash).
 */
export class Combat {
  private rockets: Rocket[] = [];
  private rocketGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.5, 8).rotateX(Math.PI / 2);
  private rocketMat = new THREE.MeshStandardMaterial({ color: 0x3f4a2a });
  private listeners: HitListener[] = [];
  private tmp = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();

  constructor(
    private world: World,
    private effects: Effects,
  ) {}

  onHit(l: HitListener) {
    this.listeners.push(l);
  }

  private emit(e: HitEvent) {
    for (const l of this.listeners) l(e);
  }

  /** Fire one round from `origin` along unit `dir`. */
  fire(
    shooter: Damageable,
    weapon: WeaponDef,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    muzzle: THREE.Vector3,
    damageMult = 1,
  ) {
    this.effects.muzzleFlash(muzzle);
    if (weapon.projectile === "rocket") {
      const mesh = new THREE.Mesh(this.rocketGeo, this.rocketMat);
      mesh.position.copy(muzzle);
      this.world.scene.add(mesh);
      this.rockets.push({
        pos: muzzle.clone(),
        start: muzzle.clone(),
        vel: dir.clone().multiplyScalar(weapon.muzzleVelocity),
        life: BALANCE.weapons.rocketMaxLifeSec,
        weapon,
        shooter,
        mesh,
      });
      return;
    }

    const max = BALANCE.weapons.bulletMaxRangeM;
    const hit = this.world.raycast(origin, dir, max, undefined, { owner: shooter });
    const end = hit ? hit.point : this.tmp.copy(origin).addScaledVector(dir, max).clone();
    this.effects.tracer(muzzle, end);
    this.suppressAlong(shooter, weapon, origin, end, hit?.hitbox?.owner);
    if (!hit) return;
    if (hit.hitbox) {
      const target = hit.hitbox.owner;
      this.effects.impact(hit.point, hit.normal, true);
      if (!this.canDamage(shooter, target)) return;
      target.noteThreat?.(origin, this.world.time);
      const dmg = damageAtDistance(weapon.damage, hit.distance, weapon.effectiveRangeM) * damageMult;
      const result = target.applyHit(hit.hitbox.zone, dmg, shooter.id);
      if (result) this.emit({ attackerId: shooter.id, target, result, distance: hit.distance, weapon });
    } else {
      this.effects.impact(hit.point, hit.normal, false);
    }
  }

  private canDamage(shooter: Damageable, target: Damageable): boolean {
    return BALANCE.battle.friendlyFire || shooter.team !== target.team;
  }

  /** Near misses suppress enemies close to the bullet's path (README §3.6). */
  private suppressAlong(shooter: Damageable, weapon: WeaponDef, a: THREE.Vector3, b: THREE.Vector3, skip?: Damageable) {
    const radius = BALANCE.weapons.suppressionRadiusM;
    const amount = weapon.suppression * (shooter.suppressionMult ?? 1);
    const ab = this.tmpB.copy(b).sub(a);
    const len2 = ab.lengthSq();
    const c = this.tmpC;
    for (const d of this.world.allDamageables()) {
      if (d === skip || d === shooter || !d.addSuppression || d.team === shooter.team || !d.isAlive()) continue;
      d.centre(c);
      const t = len2 > 0 ? Math.max(0, Math.min(1, c.clone().sub(a).dot(ab) / len2)) : 0;
      const dist = c.distanceTo(this.tmp.copy(a).addScaledVector(ab, t));
      if (dist < radius) d.addSuppression(amount * (1 - dist / radius), a, this.world.time);
    }
  }

  update(dt: number) {
    const g = BALANCE.physics.gravity * BALANCE.weapons.rocketGravityMult;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.life -= dt;
      r.vel.y += g * dt;
      const step = r.vel.length() * dt;
      const dir = this.tmp.copy(r.vel).normalize();
      const hit = this.world.raycast(r.pos, dir, step, undefined, { owner: r.shooter });
      if (hit || r.life <= 0) {
        const at = hit ? hit.point : r.pos;
        if (hit?.hitbox && this.canDamage(r.shooter, hit.hitbox.owner)) {
          // Direct hit: full damage to that zone, plus splash to everyone nearby.
          const result = hit.hitbox.owner.applyHit(hit.hitbox.zone, r.weapon.damage, r.shooter.id);
          if (result)
            this.emit({ attackerId: r.shooter.id, target: hit.hitbox.owner, result, distance: at.distanceTo(r.start), weapon: r.weapon });
        }
        this.explode(at, r, hit?.hitbox?.owner);
        this.world.scene.remove(r.mesh);
        this.rockets.splice(i, 1);
        continue;
      }
      r.pos.addScaledVector(r.vel, dt);
      r.mesh.position.copy(r.pos);
      r.mesh.lookAt(this.tmp.copy(r.pos).add(r.vel));
    }
  }

  private explode(at: THREE.Vector3, r: Rocket, alreadyHit?: Damageable) {
    const radius = r.weapon.splashRadiusM ?? 3;
    this.effects.explosion(at, radius);
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (d === alreadyHit || !d.isAlive()) continue;
      const dist = d.centre(c).distanceTo(at);
      if (dist < radius * 2 && d.team !== r.shooter.team) d.addSuppression?.(r.weapon.suppression, at, this.world.time);
      if (!this.canDamage(r.shooter, d)) continue;
      const dmg = splashDamage(r.weapon.damage * 0.6, dist, radius);
      if (dmg <= 0) continue;
      const killed = d.applyExplosion(dmg, r.shooter.id);
      this.emit({
        attackerId: r.shooter.id,
        target: d,
        result: { zone: "torso", damage: dmg, killed, headshot: false },
        distance: at.distanceTo(r.start),
        weapon: r.weapon,
      });
    }
  }
}
