import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE } from "../config/balance";
import type { Damageable, World } from "../core/World";
import type { TownHouse } from "../maps/town";
import type { Effects } from "../render/effects";
import { audio } from "../audio/audio";

/**
 * Destructible buildings (user request). Every house in the town has a store of structural
 * strength, worn down by explosions (shells, bombs, artillery, grenades) that go off in or next
 * to it. When it gives out, the house comes down: dust boils up, anyone inside is hurt, and what
 * stands afterwards is a shell of broken wall stumps round a heap of rubble you can climb over
 * and take cover behind.
 * DESIGN-NOTE: only blast damage counts (rifle and armour-piercing rounds don't bring a house
 * down), and the church and its tower stand.
 */
interface House {
  h: TownHouse;
  health: number;
  max: number;
  down: boolean;
}

export class Buildings {
  private houses: House[];
  /** Fired when a house comes down (for the feed). */
  onCollapse?: (h: TownHouse, by: Damageable | null) => void;

  constructor(
    private world: World,
    private effects: Effects,
  ) {
    const B = BALANCE.buildings;
    this.houses = world.houses.map((h) => {
      const max = B.healthPerM3 * h.hx * 2 * h.hz * 2 * Math.max(3, h.height);
      return { h, health: max, max, down: false };
    });
  }

  /** How many houses there are / are still standing (tests, HUD). */
  count(): { total: number; standing: number } {
    return { total: this.houses.length, standing: this.houses.filter((x) => !x.down).length };
  }

  /** Structural strength left, 0..1 (tests). */
  healthOf(i: number): number {
    const h = this.houses[i];
    return h ? Math.max(0, h.health / h.max) : 0;
  }

  /** The house's centre (tests). */
  centreOf(i: number): THREE.Vector3 | null {
    const h = this.houses[i];
    return h ? new THREE.Vector3(h.h.spec.x, 0, h.h.spec.z) : null;
  }

  /** An explosion went off: houses within reach take blast damage. */
  explosion(at: THREE.Vector3, radiusM: number, damage: number, by: Damageable | null) {
    const B = BALANCE.buildings;
    const reach = radiusM * B.reachMult;
    for (const x of this.houses) {
      if (x.down) continue;
      const s = x.h.spec;
      // Distance from the blast to the house's footprint (0 inside it).
      const c = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      const dx = at.x - s.x;
      const dz = at.z - s.z;
      const lx = dx * c - dz * sn;
      const lz = dx * sn + dz * c;
      const hx = s.w / 2;
      const hz = s.d / 2;
      const ox = Math.max(0, Math.abs(lx) - hx);
      const oz = Math.max(0, Math.abs(lz) - hz);
      const oy = Math.max(0, at.y - x.h.height);
      const d = Math.hypot(ox, oz, oy);
      if (d > reach) continue;
      const k = 1 - d / reach;
      x.health -= damage * (radiusM / 4) * k * B.blastMult;
      if (x.health <= 0) this.collapse(x, by);
    }
  }

  /**
   * Knock a house down now (tests, and multiplayer clients told by the host). `quiet`: the house
   * and its ruin only — no dust, noise or crush damage (a client gets those from the host).
   */
  collapseAt(i: number, quiet = false) {
    const h = this.houses[i];
    if (!h || h.down) return;
    if (!quiet) return this.collapse(h, null);
    h.down = true;
    this.takeDown(h.h);
    this.buildRuin(h.h);
  }

  private takeDown(h: TownHouse) {
    h.mesh.removeFromParent();
    h.mesh.geometry.dispose();
    this.world.removeSolid(h.body as RAPIER.RigidBody | null);
  }

  private collapse(x: House, by: Damageable | null) {
    const B = BALANCE.buildings;
    x.down = true;
    const s = x.h.spec;
    this.takeDown(x.h);
    const centre = new THREE.Vector3(s.x, 0, s.z);
    // Dust and the crash.
    const size = Math.max(s.w, s.d);
    this.effects.explosion(centre.clone().setY(2), size * 0.35);
    this.effects.smokeCloud(centre.clone().setY(size * 0.3), size * 0.8, B.dustSec, 0xb8ab94);
    for (let i = 0; i < 6; i++) this.effects.dust(centre.clone().add(new THREE.Vector3((Math.random() - 0.5) * s.w, 0.5, (Math.random() - 0.5) * s.d)), 3);
    audio.play("explosion", centre, 2.5);
    // Everyone inside is caught in it.
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (!d.isAlive() || d.isAircraft) continue;
      d.centre(c);
      const dx = c.x - s.x;
      const dz = c.z - s.z;
      const lx = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw);
      const lz = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
      if (Math.abs(lx) < s.w / 2 + 1 && Math.abs(lz) < s.d / 2 + 1) d.applyExplosion(d.isVehicle ? B.crushDamage * 0.2 : B.crushDamage, by?.id ?? -1);
    }
    this.buildRuin(x.h);
    this.onCollapse?.(x.h, by);
  }

  private static mats: { rubble: THREE.Material; wall: Map<number, THREE.Material> } | null = null;

  /** Broken wall stumps round the edge and a rubble heap inside, all solid. */
  private buildRuin(h: TownHouse) {
    const s = h.spec;
    const M = (Buildings.mats ??= { rubble: new THREE.MeshStandardMaterial({ color: 0x8d857a, roughness: 1 }), wall: new Map() });
    let wallMat = M.wall.get(s.wall);
    if (!wallMat) M.wall.set(s.wall, (wallMat = new THREE.MeshStandardMaterial({ color: s.wall, roughness: 0.95 })));
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.yaw;
    const boxes: { c: THREE.Vector3; h: THREE.Vector3; q: THREE.Quaternion }[] = [];
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
    const add = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, mat: THREE.Material, rot = 0, solid = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(lx, ly, lz);
      m.rotation.set(rot * 0.4, rot, rot * 0.3);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      if (solid) {
        const w = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(g.position);
        boxes.push({ c: w, h: new THREE.Vector3(sx / 2, sy / 2, sz / 2), q: q.clone().multiply(new THREE.Quaternion().setFromEuler(m.rotation)) });
      }
    };
    // Wall stumps, broken off at different heights, with gaps.
    const T = 0.3;
    const seg = 2.4;
    const edges: [number, number, number, number, "x" | "z"][] = [
      [-s.w / 2, s.w / 2, s.d / 2, 0, "x"],
      [-s.w / 2, s.w / 2, -s.d / 2, 0, "x"],
      [-s.d / 2, s.d / 2, -s.w / 2, 0, "z"],
      [-s.d / 2, s.d / 2, s.w / 2, 0, "z"],
    ];
    for (const [u0, u1, v, , axis] of edges) {
      for (let u = u0; u < u1 - 0.3; u += seg) {
        if (Math.random() < 0.3) continue;
        const len = Math.min(seg, u1 - u);
        const hgt = 0.6 + Math.random() * (BALANCE.buildings.stumpMaxM - 0.6);
        const mid = u + len / 2;
        if (axis === "x") add(mid, hgt / 2, v, len, hgt, T, wallMat);
        else add(v, hgt / 2, mid, T, hgt, len, wallMat);
      }
    }
    // The heap: slabs and blocks tumbled together, highest in the middle.
    const n = Math.round((s.w * s.d) / 6);
    for (let i = 0; i < n; i++) {
      const lx = (Math.random() - 0.5) * s.w * 0.85;
      const lz = (Math.random() - 0.5) * s.d * 0.85;
      const centreness = 1 - Math.max(Math.abs(lx) / (s.w / 2), Math.abs(lz) / (s.d / 2));
      const sy = 0.4 + centreness * 1.2 * Math.random() + 0.3;
      add(lx, sy / 2, lz, 1 + Math.random() * 1.8, sy, 1 + Math.random() * 1.8, Math.random() < 0.4 ? wallMat : M.rubble, (Math.random() - 0.5) * 0.5, sy > 0.7);
    }
    this.world.scene.add(g);
    this.world.addRemovableSolid(boxes);
  }
}
