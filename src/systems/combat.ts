import * as THREE from "three";
import type { ShellTrail } from "../render/shellTrail";
import { BALANCE } from "../config/balance";
import type { ShellStats } from "../data/tanks";
import type { WeaponDef } from "../data/weapons";
import type { Effects } from "../render/effects";
import { damageAtDistance, splashDamage } from "./ballistics";
import { audio, shotSound } from "../audio/audio";
import type { HitResult } from "./damage";
import { GROUPS, type ArmorHit, type ArmorResult, type Damageable, type RayHit, type World } from "../core/World";
import { GRENADES, type GrenadeDef, type GrenadeKind } from "../data/grenades";
import type { NationId } from "../data/nations";
import { grenadeMesh } from "../render/grenadeModel";

export interface HitEvent {
  attackerId: number;
  target: Damageable;
  result: HitResult;
  distance: number;
  /** Weapon name for the kill feed. */
  weaponName: string;
}

export interface ArmorEvent {
  attackerId: number;
  target: Damageable;
  result: ArmorResult;
  distance: number;
  weaponName: string;
}

export type HitListener = (e: HitEvent) => void;
export type ArmorListener = (e: ArmorEvent) => void;

/** Something in flight: an infantry rocket or a tank shell. */
interface Projectile {
  /** Fired from an infantry anti-tank weapon (punches through armour). */
  antiTank?: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  start: THREE.Vector3;
  life: number;
  gravityMult: number;
  shooter: Damageable;
  mesh: THREE.Mesh;
  name: string;
  /** Damage on a direct infantry hit / inside a penetrated vehicle. */
  damage: number;
  penetrationMm: number;
  heat: boolean;
  extraLossPer100m: number;
  /** Explodes on impact with this radius (0 = kinetic only). */
  splashRadiusM: number;
  splashDamage: number;
  suppression: number;
  /** Smoke marker canister: no damage, coloured smoke where it lands (seconds). */
  markerSec?: number;
  /** Flak: bursts when it passes this close to an enemy aircraft (and when its time fuze runs out). */
  proximityM?: number;
  /** Shells: the visible trail, the muzzle velocity and time flown (to replay the path on clients). */
  trail?: ShellTrail;
  vel0?: THREE.Vector3;
  flown?: number;
}

/**
 * Bullets (hitscan), rockets and tank shells (simulated projectiles with gravity), splash damage,
 * suppression and armour resolution.
 */
export class Combat {
  private projectiles: Projectile[] = [];
  private rocketGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.5, 8).rotateX(Math.PI / 2);
  private rocketMat = new THREE.MeshStandardMaterial({ color: 0x3f4a2a });
  private bombGeo = new THREE.CapsuleGeometry(0.16, 0.7, 4, 8).rotateX(Math.PI / 2);
  private shellGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateX(Math.PI / 2);
  private shellMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });
  private flakMat = new THREE.MeshBasicMaterial({ color: 0xff9a40 });
  private listeners: HitListener[] = [];
  private armorListeners: ArmorListener[] = [];
  private tmp = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();

  constructor(
    private world: World,
    readonly effects: Effects,
  ) {}

  /** Someone alight: burn damage, the kill credited to whoever set them on fire. */
  burnDamage(target: Damageable & { applyExplosion(damage: number): boolean }, attackerId: number, damage: number) {
    if (!target.isAlive()) return;
    const killed = target.applyExplosion(damage);
    if (killed) this.emit({ attackerId, target, result: { zone: "torso", damage, killed, headshot: false }, distance: 0, weaponName: "Fire" });
  }

  /** A rifle-calibre round chipped an armoured target (what it hurt, for the shooter's feedback). */
  onSmallArmsChip?: (attackerId: number, target: Damageable, what: string, sniper: boolean) => void;

  onHit(l: HitListener) {
    this.listeners.push(l);
  }

  onArmorHit(l: ArmorListener) {
    this.armorListeners.push(l);
  }

  private emit(e: HitEvent) {
    for (const l of this.listeners) l(e);
  }

  private emitArmor(e: ArmorEvent) {
    for (const l of this.armorListeners) l(e);
  }

  private canDamage(shooter: Damageable, target: Damageable): boolean {
    if (shooter === target) return false;
    return BALANCE.battle.friendlyFire || shooter.team !== target.team;
  }

  /** Fire one infantry round (bullet or rocket) from `origin` along unit `dir`. */
  fire(shooter: Damageable, weapon: WeaponDef, origin: THREE.Vector3, dir: THREE.Vector3, muzzle: THREE.Vector3, damageMult = 1) {
    this.effects.muzzleFlash(muzzle);
    audio.play(shotSound(weapon), muzzle);
    if (weapon.projectile === "rocket") {
      this.launch({
        antiTank: weapon.class === "anti_tank",
        pos: muzzle.clone(),
        start: muzzle.clone(),
        vel: dir.clone().multiplyScalar(weapon.muzzleVelocity),
        life: BALANCE.weapons.rocketMaxLifeSec,
        gravityMult: BALANCE.weapons.rocketGravityMult,
        shooter,
        mesh: new THREE.Mesh(this.rocketGeo, this.rocketMat),
        name: weapon.name,
        damage: weapon.damage,
        penetrationMm: weapon.penetrationMm ?? 0,
        heat: true,
        extraLossPer100m: 0,
        splashRadiusM: weapon.splashRadiusM ?? 3,
        splashDamage: weapon.damage * 0.6,
        suppression: weapon.suppression,
      });
      return;
    }

    const max = BALANCE.weapons.bulletMaxRangeM;
    const hit = this.world.raycast(origin, dir, max, undefined, { owner: shooter });
    const end = hit ? hit.point : this.tmp.copy(origin).addScaledVector(dir, max).clone();
    if (weapon.tracer === "fire") this.effects.fireTracer(muzzle, end, !!hit);
    else this.effects.tracer(muzzle, end);
    this.suppressAlong(shooter, weapon, origin, end, hit?.hitbox?.owner);
    if (!hit) return;
    const ref = hit.hitbox;
    if (ref?.component && ref.owner.applyComponentHit) {
      const target = ref.owner;
      this.effects.spark(hit.point, hit.normal);
      if (!this.canDamage(shooter, target)) return;
      const dmg = damageAtDistance(weapon.damage, hit.distance, weapon.effectiveRangeM) * damageMult;
      const killed = target.applyComponentHit!(ref.component, dmg, shooter.id, weapon.penetrationMm ?? 0);
      this.emit({ attackerId: shooter.id, target, result: { zone: "torso", damage: dmg, killed, headshot: false }, distance: hit.distance, weaponName: weapon.name });
    } else if (ref?.zone) {
      const target = ref.owner;
      this.effects.impact(hit.point, hit.normal, true);
      if (!this.canDamage(shooter, target)) return;
      target.noteThreat?.(origin, this.world.time);
      const dmg = damageAtDistance(weapon.damage, hit.distance, weapon.effectiveRangeM) * damageMult;
      const result = target.applyHit(ref.zone, dmg, shooter.id);
      if (result) this.emit({ attackerId: shooter.id, target, result, distance: hit.distance, weaponName: weapon.name });
    } else if (ref?.part) {
      // Small arms on armour: sparks. Anti-tank rifles (with penetration) get a real armour check.
      this.effects.spark(hit.point, hit.normal);
      if (weapon.penetrationMm && this.canDamage(shooter, ref.owner)) {
        this.armorImpact(hit, dir, shooter, weapon.name, weapon.penetrationMm, false, 0, weapon.damage * 0.4, undefined, 0, weapon.class === "anti_tank");
      } else if (ref.owner.applySmallArmsHit && this.canDamage(shooter, ref.owner)) {
        // Rifle-calibre rounds chip the outside: any gun can shoot a track off; snipers do more.
        const sniper = (shooter as { role?: { id?: string } }).role?.id === "sniper";
        const what = ref.owner.applySmallArmsHit(hit.point, shooter.id, sniper);
        if (what) this.onSmallArmsChip?.(shooter.id, ref.owner, what, sniper);
      }
    } else {
      this.effects.impact(hit.point, hit.normal, false);
    }
    if (weapon.incendiary) this.incendiaryRound(shooter, hit);
  }

  // ── Grenades (user request) ─────────────────────────────────────────

  /** Frag and smoke grenades in flight or rolling: they bounce, then go off when the fuse runs out. */
  private grenades: { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; fuse: number; kind: "frag" | "smoke"; def: GrenadeDef; shooter: Damageable; spin: THREE.Vector3 }[] = [];

  /**
   * Throw a grenade from `origin` with velocity `vel`. Frag and smoke grenades bounce and go off
   * on a fuse; an anti-tank grenade flies on an impact fuse and punches armour on a direct hit.
   */
  throwGrenade(shooter: Damageable, nation: NationId, kind: GrenadeKind, origin: THREE.Vector3, vel: THREE.Vector3) {
    const G = BALANCE.grenades;
    const set = GRENADES[nation];
    if (kind === "at") {
      this.launch({
        antiTank: true,
        pos: origin.clone(),
        start: origin.clone(),
        vel: vel.clone(),
        life: 6,
        gravityMult: 1,
        shooter,
        mesh: grenadeMesh(set.at),
        name: set.at.name,
        damage: G.atDamage,
        penetrationMm: set.at.penetrationMm,
        heat: true,
        extraLossPer100m: 0,
        splashRadiusM: G.atSplashRadiusM,
        splashDamage: G.atSplashDamage,
        suppression: 1,
      });
      return;
    }
    const def = kind === "frag" ? set.frag : set.smoke;
    const mesh = grenadeMesh(def);
    mesh.position.copy(origin);
    this.world.scene.add(mesh);
    this.grenades.push({
      mesh,
      pos: origin.clone(),
      vel: vel.clone(),
      fuse: kind === "frag" ? G.fragFuseSec : G.smokeFuseSec,
      kind,
      def,
      shooter,
      spin: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 6 - 3, Math.random() * 12 - 6),
    });
  }

  /** Grenades live in the world (AI soldiers look for them to get away). */
  liveGrenades(): readonly { pos: THREE.Vector3; kind: "frag" | "smoke"; fuse: number }[] {
    return this.grenades;
  }

  private tickGrenades(dt: number) {
    const G = BALANCE.grenades;
    const dir = new THREE.Vector3();
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      if (g.fuse <= 0) {
        this.world.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
        if (g.kind === "frag") this.grenadeBlast(g.shooter, g.pos, g.def.name);
        else {
          const at = g.pos.clone().setY(Math.max(g.pos.y, 0));
          this.world.addSmoke(at.clone().add(new THREE.Vector3(0, G.smokeRadiusM * 0.5, 0)), G.smokeRadiusM, G.smokeDurationSec);
          this.effects.smokeCloud(at, G.smokeRadiusM, G.smokeDurationSec);
        }
        continue;
      }
      const wet = this.world.waterDepth(g.pos.x, g.pos.z) > 0.3 && g.pos.y < 0.05;
      if (wet) {
        // In the water: sinks slowly and stops.
        g.vel.multiplyScalar(Math.max(0, 1 - dt * 4));
        g.vel.y = -0.6;
      } else g.vel.y += BALANCE.physics.gravity * dt;
      const speed = g.vel.length();
      if (speed > 1e-3) {
        dir.copy(g.vel).divideScalar(speed);
        const step = speed * dt;
        const hit = wet ? null : this.world.raycast(g.pos, dir, step + 0.04, GROUPS.cameraQuery);
        if (hit) {
          // Bounce: lose most of the speed into the surface, some along it.
          const n = hit.normal;
          const vn = g.vel.dot(n);
          if (vn < 0) g.vel.addScaledVector(n, -(1 + G.bounce) * vn);
          g.vel.multiplyScalar(G.bounceKeep);
          g.pos.copy(hit.point).addScaledVector(n, 0.04);
          if (n.y > 0.6 && g.vel.length() < 0.8) g.vel.set(0, 0, 0);
          g.spin.multiplyScalar(0.6);
        } else g.pos.addScaledVector(g.vel, dt);
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.spin.x * dt;
      g.mesh.rotation.y += g.spin.y * dt;
      g.mesh.rotation.z += g.spin.z * dt;
    }
  }

  /** Every explosion (shells, bombs, grenades, artillery): for knocking houses down. */
  onExplosion?: (shooter: Damageable, at: THREE.Vector3, radiusM: number, damage: number) => void;

  /** A frag grenade goes off: fragments in a few metres, and solid cover between you and it saves you. */
  private grenadeBlast(shooter: Damageable, at: THREE.Vector3, name: string) {
    const G = BALANCE.grenades;
    const wet = this.world.waterDepth(at.x, at.z) > 0.3 && at.y < 0.1;
    if (wet) {
      this.effects.splash(at.clone().setY(0), 1.5);
      audio.play("explosion", at, 0.5);
    } else this.effects.explosion(at.clone().setY(at.y + 0.2), G.fragFlashM);
    if (!wet) this.onExplosion?.(shooter, at, G.fragRadiusM, G.fragDamage * BALANCE.buildings.grenadeMult);
    const c = new THREE.Vector3();
    const from = at.clone().setY(at.y + 0.25);
    const dir = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (!d.isAlive()) continue;
      const dist = d.blastDistance ? d.blastDistance(at) : d.centre(c).distanceTo(at);
      if (dist > G.fragRadiusM * 2) continue;
      if (d.team !== shooter.team) d.addSuppression?.(2.5, at, this.world.time);
      if (!this.canDamage(shooter, d)) continue;
      let dmg = splashDamage(G.fragDamage, dist, G.fragRadiusM) * (wet ? 0.3 : 1);
      if (dmg <= 0) continue;
      // Behind a wall, a bank or a hull: the fragments mostly miss you.
      d.centre(c);
      const len = c.distanceTo(from);
      if (len > 0.5) {
        dir.copy(c).sub(from).divideScalar(len);
        const block = this.world.raycast(from, dir, len - 0.4, GROUPS.cameraQuery);
        if (block) dmg *= G.coverMult;
      }
      if (d.isVehicle) dmg *= G.vehicleMult;
      const killed = d.applyExplosion(dmg, shooter.id);
      this.emit({ attackerId: shooter.id, target: d, result: { zone: "torso", damage: dmg, killed, headshot: false }, distance: at.distanceTo(from), weaponName: name });
    }
  }

  /** Small fires started by incendiary rounds in the ground (they burn whoever stands in them). */
  private groundFires: { at: THREE.Vector3; left: number; by: number; puff: number }[] = [];

  /** An incendiary round struck something: it may catch fire (README: Spitfire de Wilde rounds). */
  private incendiaryRound(shooter: Damageable, hit: RayHit) {
    const owner = hit.hitbox?.owner;
    if (owner) {
      if (this.canDamage(shooter, owner)) owner.incendiaryHit?.(shooter.id, hit.hitbox?.component);
      return;
    }
    const I = BALANCE.incendiary;
    if (Math.random() >= I.groundFireChance || this.world.waterDepth(hit.point.x, hit.point.z) > 0.05) return;
    if (this.groundFires.length >= I.maxGroundFires) this.groundFires.shift();
    this.groundFires.push({ at: hit.point.clone(), left: I.groundFireSec, by: shooter.id, puff: 0 });
  }

  /** Ground fires: flames and smoke, and anyone standing in one catches alight. */
  private tickGroundFires(dt: number) {
    const I = BALANCE.incendiary;
    for (let i = this.groundFires.length - 1; i >= 0; i--) {
      const f = this.groundFires[i];
      f.left -= dt;
      if (f.left <= 0) {
        this.groundFires.splice(i, 1);
        continue;
      }
      f.puff -= dt;
      if (f.puff > 0) continue;
      f.puff = 0.3;
      this.effects.flames(f.at, Math.min(1, f.left / 3) * 1.2);
      for (const d of this.world.allDamageables()) {
        if (d.isVehicle || d.isAircraft || !d.isAlive() || !d.incendiaryHit) continue;
        const c = d.centre(this.tmpC);
        if (Math.abs(c.x - f.at.x) < I.groundFireRadiusM && Math.abs(c.z - f.at.z) < I.groundFireRadiusM && Math.abs(c.y - f.at.y) < 2) d.incendiaryHit(f.by, "flames");
      }
    }
  }

  /**
   * A blast that isn't a projectile: torpedoes, depth charges. Under water it throws up a column
   * of spray instead of a fireball.
   */
  blast(shooter: Damageable, at: THREE.Vector3, radiusM: number, damage: number, name: string) {
    const wet = this.world.waterDepth(at.x, at.z) > 1 && at.y < 1;
    if (wet) {
      this.effects.splash(at.clone().setY(0), radiusM / 2);
      audio.play("explosion", at, radiusM / 6);
      if (at.y > -2) this.effects.explosion(at.clone().setY(0.5), radiusM * 0.4);
    } else this.effects.explosion(at, radiusM);
    if (!wet) this.onExplosion?.(shooter, at, radiusM, damage);
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (!d.isAlive()) continue;
      const dist = d.blastDistance ? d.blastDistance(at) : d.centre(c).distanceTo(at);
      if (dist < radiusM * 2 && d.team !== shooter.team) d.addSuppression?.(2, at, this.world.time);
      if (!this.canDamage(shooter, d)) continue;
      const dmg = splashDamage(damage, dist, radiusM);
      if (dmg <= 0) continue;
      const killed = d.applyExplosion(dmg, shooter.id);
      this.emit({ attackerId: shooter.id, target: d, result: { zone: "torso", damage: dmg, killed, headshot: false }, distance: 0, weaponName: name });
    }
  }

  /** Fire a vehicle-mounted rocket (tank rocket rails, Calliope…). */
  fireRocket(
    shooter: Damageable,
    r: { name: string; penetrationMm: number; damage: number; speed: number; splashRadiusM: number; heat: boolean },
    muzzle: THREE.Vector3,
    dir: THREE.Vector3,
  ) {
    this.effects.muzzleBlast(muzzle, dir, 60);
    audio.play("rocket", muzzle);
    this.launch({
      pos: muzzle.clone(),
      start: muzzle.clone(),
      vel: dir.clone().multiplyScalar(r.speed),
      life: BALANCE.modules.rocketMaxLifeSec,
      gravityMult: BALANCE.weapons.rocketGravityMult,
      shooter,
      mesh: new THREE.Mesh(this.rocketGeo, this.rocketMat),
      name: r.name,
      damage: r.damage,
      penetrationMm: r.penetrationMm,
      heat: r.heat,
      extraLossPer100m: 0,
      splashRadiusM: r.splashRadiusM,
      splashDamage: r.damage * 0.7,
      suppression: 1.5,
    });
  }

  /** Release a bomb with the aircraft's velocity. */
  dropBomb(shooter: Damageable, b: { name: string; splashRadiusM: number; damage: number; penetrationMm: number }, pos: THREE.Vector3, vel: THREE.Vector3) {
    this.launch({
      pos: pos.clone(),
      start: pos.clone(),
      vel: vel.clone(),
      life: 60,
      gravityMult: 1,
      shooter,
      mesh: new THREE.Mesh(this.bombGeo, this.rocketMat),
      name: b.name,
      damage: b.damage,
      penetrationMm: b.penetrationMm,
      heat: true,
      extraLossPer100m: 0,
      splashRadiusM: b.splashRadiusM,
      splashDamage: b.damage,
      suppression: 3,
    });
  }

  /** Drop a smoke-marker canister (aircraft utility item). */
  dropMarker(shooter: Damageable, pos: THREE.Vector3, vel: THREE.Vector3, durationSec: number) {
    this.launch({
      pos: pos.clone(),
      start: pos.clone(),
      vel: vel.clone(),
      life: 60,
      gravityMult: 1,
      shooter,
      mesh: new THREE.Mesh(this.rocketGeo, this.rocketMat),
      name: "Smoke marker",
      damage: 0,
      penetrationMm: 0,
      heat: false,
      extraLossPer100m: 0,
      splashRadiusM: 0,
      splashDamage: 0,
      suppression: 0,
      markerSec: durationSec,
    });
  }

  /** Fire a tank main-gun shell. */
  fireShell(shooter: Damageable, shell: ShellStats, gunName: string, muzzle: THREE.Vector3, dir: THREE.Vector3, caliberMm: number) {
    this.effects.muzzleBlast(muzzle, dir, caliberMm);
    audio.play(caliberMm < 45 ? "airCannon" : "cannon", muzzle, caliberMm / 75);
    this.launch({
      pos: muzzle.clone(),
      start: muzzle.clone(),
      vel: dir.clone().multiplyScalar(shell.muzzleVelocity),
      life: BALANCE.tank.shellMaxLifeSec,
      gravityMult: BALANCE.tank.shellGravityMult,
      shooter,
      mesh: new THREE.Mesh(this.shellGeo, this.shellMat),
      trail: this.effects.shellTrail(muzzle, Math.max(0.5, caliberMm / 75)),
      vel0: dir.clone().multiplyScalar(shell.muzzleVelocity),
      flown: 0,
      name: `${gunName} ${shell.kind}`,
      damage: shell.damage,
      penetrationMm: shell.penetrationMm,
      heat: false,
      extraLossPer100m: shell.kind === "APCR" ? BALANCE.tank.apcrExtraLossPer100m : 0,
      splashRadiusM: shell.splashRadiusM,
      splashDamage: shell.damage,
      suppression: 1,
    });
  }

  /** A flak round from a SPAAG: proximity- and time-fuzed, bursts in a puff of black smoke. */
  fireFlak(
    shooter: Damageable,
    m: { flakDamage: number; burstRadiusM: number; proximityM: number; fuseSec: number },
    gunName: string,
    muzzle: THREE.Vector3,
    dir: THREE.Vector3,
    muzzleVelocity: number,
    caliberMm: number,
  ) {
    this.effects.muzzleBlast(muzzle, dir, caliberMm * 0.6);
    audio.play("flakGun", muzzle, caliberMm / 30);
    this.launch({
      pos: muzzle.clone(),
      start: muzzle.clone(),
      vel: dir.clone().multiplyScalar(muzzleVelocity),
      // A little scatter in the fuze setting.
      life: m.fuseSec * (0.92 + Math.random() * 0.16),
      gravityMult: BALANCE.tank.shellGravityMult,
      shooter,
      mesh: new THREE.Mesh(this.shellGeo, this.flakMat),
      name: `${gunName} flak`,
      damage: m.flakDamage,
      penetrationMm: 5,
      heat: false,
      extraLossPer100m: 0,
      splashRadiusM: m.burstRadiusM,
      splashDamage: m.flakDamage,
      suppression: 0.5,
      proximityM: m.proximityM,
    });
  }

  /** The nearest point on this tick's flight where an enemy aircraft is within fuze reach, if any. */
  private proximityBurst(p: Projectile, step: THREE.Vector3): THREE.Vector3 | null {
    const reach = p.proximityM!;
    const len2 = Math.max(1e-6, step.lengthSq());
    const c = this.tmpC;
    for (const d of this.world.allDamageables()) {
      if (!d.isAircraft || !d.isAlive() || d.team === p.shooter.team) continue;
      d.centre(c);
      const t = Math.max(0, Math.min(1, c.clone().sub(p.pos).dot(step) / len2));
      const at = p.pos.clone().addScaledVector(step, t);
      if (at.distanceTo(c) < reach) return at;
    }
    return null;
  }

  private launch(p: Projectile) {
    p.mesh.position.copy(p.pos);
    this.world.scene.add(p.mesh);
    this.projectiles.push(p);
  }

  /** Resolve a projectile against an armour part and report it. */
  private armorImpact(
    hit: RayHit,
    dir: THREE.Vector3,
    shooter: Damageable,
    name: string,
    penetrationMm: number,
    heat: boolean,
    extraLossPer100m: number,
    damage: number,
    distanceFrom?: THREE.Vector3,
    splashRadiusM = 0,
    antiTank = false,
  ): ArmorResult | null {
    const target = hit.hitbox!.owner;
    if (!target.applyArmorHit || !hit.hitbox!.part) return null;
    const distance = distanceFrom ? distanceFrom.distanceTo(hit.point) : hit.distance;
    const ah: ArmorHit = {
      part: hit.hitbox!.part,
      point: hit.point,
      normal: hit.normal,
      dir,
      distance,
      penetrationMm,
      heat,
      extraLossPer100m,
      damage,
      attackerId: shooter.id,
      splashRadiusM,
      antiTank,
    };
    const result = target.applyArmorHit(ah);
    if (result.outcome === "ricochet") this.effects.spark(hit.point, hit.normal, 3);
    else if (result.outcome === "penetrated") this.effects.penetration(hit.point);
    else this.effects.spark(hit.point, hit.normal, 2);
    audio.play(result.outcome === "penetrated" ? "penetration" : "ricochet", hit.point, result.outcome === "penetrated" ? 1 : 1.5);
    this.emitArmor({ attackerId: shooter.id, target, result, distance, weaponName: name });
    return result;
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
    if (this.groundFires.length) this.tickGroundFires(dt);
    if (this.grenades.length) this.tickGrenades(dt);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.y += BALANCE.physics.gravity * p.gravityMult * dt;
      const step = p.vel.length() * dt;
      const dir = this.tmp.copy(p.vel).normalize().clone();
      const hit = this.world.raycast(p.pos, dir, step, undefined, { owner: p.shooter });
      const burst = p.proximityM && !hit ? this.proximityBurst(p, this.tmpB.copy(p.vel).multiplyScalar(dt)) : null;
      if (burst) {
        p.pos.copy(burst);
        this.impact(p, null, dir);
        this.endTrail(p, p.pos);
        this.world.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }
      if (hit || p.life <= 0) {
        this.impact(p, hit, dir);
        this.endTrail(p, hit ? hit.point : p.pos);
        this.world.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      if (p.trail) {
        p.trail.moveTo(p.pos);
        p.flown! += dt;
      }
      p.mesh.position.copy(p.pos);
      p.mesh.lookAt(this.tmpB.copy(p.pos).add(p.vel));
    }
  }

  /** The shell's flight is over: its trail fades, and multiplayer clients get the path. */
  private endTrail(p: Projectile, at: THREE.Vector3) {
    if (!p.trail) return;
    p.trail.end(at);
    this.effects.shellPath(p.start, p.vel0!, p.gravityMult, p.flown! + 1 / 60);
  }

  private impact(p: Projectile, hit: RayHit | null, dir: THREE.Vector3) {
    const at = hit ? hit.point : p.pos;
    if (p.markerSec) {
      this.effects.smokeCloud(at.clone().setY(Math.max(0, at.y)), 4, p.markerSec, 0xd9762b);
      return;
    }
    const ref = hit?.hitbox;
    let directTarget: Damageable | undefined;
    if (hit && ref?.component && ref.owner.applyComponentHit) {
      directTarget = ref.owner;
      if (this.canDamage(p.shooter, ref.owner)) {
        const killed = ref.owner.applyComponentHit(ref.component, p.damage * 2, p.shooter.id, p.penetrationMm);
        this.emit({ attackerId: p.shooter.id, target: ref.owner, result: { zone: "torso", damage: p.damage, killed, headshot: false }, distance: at.distanceTo(p.start), weaponName: p.name });
      }
    } else if (hit && ref?.part) {
      directTarget = ref.owner;
      if (this.canDamage(p.shooter, ref.owner)) {
        this.armorImpact(hit, dir, p.shooter, p.name, p.penetrationMm, p.heat, p.extraLossPer100m, p.damage, p.start, p.splashRadiusM, !!p.antiTank);
      }
    } else if (hit && ref?.zone) {
      directTarget = ref.owner;
      if (this.canDamage(p.shooter, ref.owner)) {
        const result = ref.owner.applyHit(ref.zone, p.damage, p.shooter.id);
        if (result) this.emit({ attackerId: p.shooter.id, target: ref.owner, result, distance: at.distanceTo(p.start), weaponName: p.name });
      }
      this.effects.impact(at, hit.normal, true);
    } else if (hit && p.splashRadiusM <= 0) {
      // Solid shot into the ground or a wall (or the sea).
      if (this.world.waterDepth(at.x, at.z) > 1 && at.y < 0.5) this.effects.splash(at, 0.6);
      else this.effects.dust(at, 1.2);
    }
    if (p.splashRadiusM > 0 && this.world.waterDepth(at.x, at.z) > 1 && at.y < 0.5) this.effects.splash(at, Math.min(4, 0.4 + p.splashRadiusM / 3));
    if (p.splashRadiusM > 0) this.explode(at, p, directTarget);
  }

  private explode(at: THREE.Vector3, p: Projectile, alreadyHit?: Damageable) {
    const radius = p.splashRadiusM;
    // Flak bursting in the air: a black puff rather than a ground explosion.
    if (p.proximityM && at.y > 4) {
      this.effects.flakBurst(at, radius);
      audio.play("flak", at, radius / 5);
    } else {
      this.effects.explosion(at, radius);
      this.onExplosion?.(p.shooter, at, radius, p.splashDamage);
    }
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (d === alreadyHit || !d.isAlive()) continue;
      const dist = d.blastDistance ? d.blastDistance(at) : d.centre(c).distanceTo(at);
      if (dist < radius * 2 && d.team !== p.shooter.team) d.addSuppression?.(p.suppression, at, this.world.time);
      if (!this.canDamage(p.shooter, d)) continue;
      const dmg = splashDamage(p.splashDamage, dist, radius);
      if (dmg <= 0) continue;
      const killed = d.applyExplosion(dmg, p.shooter.id);
      this.emit({
        attackerId: p.shooter.id,
        target: d,
        result: { zone: "torso", damage: dmg, killed, headshot: false },
        distance: at.distanceTo(p.start),
        weaponName: p.name,
      });
    }
  }
}
