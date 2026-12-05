import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";
import type { HitResult, HitZone } from "./damage";
import type { Effects } from "../render/effects";

let nextId = 900000;

/**
 * An airbase supply dump (README §5): stacked fuel drums, bomb and ammunition crates under a
 * camouflage net. Bomb, rocket or strafe it; when all of a side's dumps are gone its air force
 * can no longer put replacement planes up (the player's own plane is not affected).
 */
export class SupplyDump implements Damageable {
  readonly id = nextId++;
  readonly label: string;
  readonly isVehicle = true;
  readonly root = new THREE.Group();
  health: number;
  private burnLeft = 0;
  private puff = 0;
  private mats: THREE.MeshStandardMaterial[] = [];
  private body: RAPIER.RigidBody;
  onDestroyed?: (d: SupplyDump, attackerId: number) => void;

  constructor(
    world: World,
    private effects: Effects,
    readonly team: number,
    readonly pos: THREE.Vector3,
    readonly kind: "fuel" | "ammo",
  ) {
    const B = BALANCE.airbase;
    this.health = B.dumpHealth;
    this.label = kind === "fuel" ? "Aviation fuel dump" : "Bomb & ammunition dump";
    const drum = new THREE.MeshStandardMaterial({ color: kind === "fuel" ? 0x4a5a36 : 0x5b5a46, roughness: 0.6, metalness: 0.3 });
    const crate = new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.95 });
    const net = new THREE.MeshStandardMaterial({ color: 0x4f5a34, roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    const sand = new THREE.MeshStandardMaterial({ color: 0x8f8463, roughness: 1 });
    this.mats.push(drum, crate, net);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    // Drums (fuel) or crates (ammo) in a block.
    const drumGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10);
    const crateGeo = new THREE.BoxGeometry(1.1, 0.6, 0.7);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        for (let k = 0; k < (kind === "fuel" ? 2 : 3); k++) {
          if (kind === "fuel") add(drumGeo, drum, -1.1 + i * 0.7, 0.45 + k * 0.9, -0.7 + j * 0.7);
          else add(crateGeo, (i + j + k) % 3 === 0 ? drum : crate, -1.8 + i * 1.2, 0.3 + k * 0.6, -0.8 + j * 0.8);
        }
    // Camouflage net on poles, and a low sandbag wall around it.
    add(new THREE.ConeGeometry(4.2, 1.6, 4, 1, true).rotateY(Math.PI / 4), net, 0, 2.6, 0);
    for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) add(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 5), crate, x, 1.1, z);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(7, 0.8, 0.7), sand, 0, 0.4, s * 3.6);
      add(new THREE.BoxGeometry(0.7, 0.8, 5), sand, s * 3.6, 0.4, s * 1.2);
    }
    this.root.position.copy(pos);
    world.scene.add(this.root);

    this.body = world.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y, pos.z));
    world.physics.createCollider(RAPIER.ColliderDesc.cuboid(2.3, 1.0, 1.6).setTranslation(0, 1.0, 0).setCollisionGroups(GROUPS.world), this.body);
    const hit = world.physics.createCollider(RAPIER.ColliderDesc.cuboid(2.6, 1.6, 2.0).setTranslation(0, 1.4, 0).setSensor(true).setCollisionGroups(GROUPS.hitbox), this.body);
    world.registerHitbox(hit, { owner: this, zone: "torso" });
    world.addDamageable(this);
  }

  isAlive() {
    return this.health > 0;
  }

  centre(out: THREE.Vector3) {
    return out.copy(this.pos).setY(this.pos.y + 1.2);
  }

  applyHit(_zone: HitZone, damage: number, attackerId: number): HitResult | null {
    if (!this.isAlive()) return null;
    // Rifle-calibre rounds do little; heavy MG and cannon fire (and incendiaries) add up.
    this.damage(damage * BALANCE.airbase.bulletMult, attackerId);
    return { zone: "torso", damage, killed: !this.isAlive(), headshot: false };
  }

  applyExplosion(damage: number, attackerId: number): boolean {
    if (!this.isAlive()) return false;
    this.damage(damage * BALANCE.airbase.blastMult, attackerId);
    return !this.isAlive();
  }

  private damage(d: number, attackerId: number) {
    this.health = Math.max(0, this.health - d);
    if (this.health > 0) return;
    // Up it goes: a fireball, then it burns for a while.
    const c = this.centre(new THREE.Vector3());
    this.effects.explosion(c, this.kind === "fuel" ? 14 : 10);
    this.effects.explosion(c.clone().add(new THREE.Vector3(1.5, 2, -1)), 8);
    this.burnLeft = BALANCE.airbase.burnSec;
    for (const m of this.mats) m.color.multiplyScalar(0.18);
    this.onDestroyed?.(this, attackerId);
  }

  update(dt: number) {
    if (this.burnLeft <= 0) return;
    this.burnLeft -= dt;
    this.puff -= dt;
    if (this.puff <= 0) {
      this.puff = 0.25;
      this.effects.burn(this.centre(new THREE.Vector3()));
    }
  }
}
