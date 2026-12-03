import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { NationDef } from "../data/nations";
import type { DummySpawn } from "../maps/loader";
import { SoldierModel } from "../render/models";
import { newEntityId, type Damageable, type World } from "../core/World";
import { applyInfantryHit, applyRawDamage, createHealth, speedMultiplierFromWounds, tickHealthEffects, type HitZone, type InfantryHealth } from "./damage";
import { Hitboxes } from "./hitboxes";

/** Passive enemy target for Milestone 2: stands or strafes, falls when killed, respawns. */
export class TargetDummy implements Damageable {
  readonly id = newEntityId();
  readonly team = 1;
  readonly label = "Target";
  private health: InfantryHealth;
  private model: SoldierModel;
  private hitboxes: Hitboxes;
  private pos: THREE.Vector3;
  private origin: THREE.Vector3;
  private phase = Math.random() * Math.PI * 2;
  private respawnIn = 0;
  private flash = 0;

  constructor(
    world: World,
    nation: NationDef,
    private spawn: DummySpawn,
  ) {
    this.health = createHealth(BALANCE.dummies.health);
    this.origin = new THREE.Vector3(...spawn.pos);
    this.pos = this.origin.clone();
    this.model = new SoldierModel(nation);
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
    return out.copy(this.pos).add(new THREE.Vector3(0, 0.9, 0));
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

  private revive() {
    this.health = createHealth(BALANCE.dummies.health);
    this.pos.copy(this.origin);
    this.hitboxes.setEnabled(true);
    this.model.setDead(false);
  }

  update(dt: number) {
    if (!this.health.alive) {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) this.revive();
      return;
    }
    tickHealthEffects(this.health, dt);
    if (this.spawn.moving) {
      const speed = BALANCE.dummies.strafeSpeed * speedMultiplierFromWounds(this.health);
      this.phase += (dt * speed) / Math.max(1, this.spawn.moving.range);
      const off = Math.sin(this.phase) * this.spawn.moving.range;
      if (this.spawn.moving.axis === "x") this.pos.x = this.origin.x + off;
      else this.pos.z = this.origin.z + off;
    }
    this.hitboxes.follow(this.pos, this.spawn.yaw);
    this.model.root.position.copy(this.pos);
    this.flash = Math.max(0, this.flash - dt);
    this.model.root.scale.setScalar(this.flash > 0 ? 1.04 : 1);
  }
}
