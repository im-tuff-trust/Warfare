import * as THREE from "three";
import { LAYOUT, SHAPES, halfFor } from "../systems/hitboxes";
import type { Stance } from "../core/store";
import type { NationDef } from "../data/nations";
import type { WeaponClass } from "../data/weapons";

/**
 * Placeholder soldier model built from primitives (README §0.4). Body parts mirror the hitbox
 * layout exactly so what you see is what you can hit.
 */
export class SoldierModel {
  readonly root = new THREE.Group();
  private parts: THREE.Mesh[] = [];
  private helmet: THREE.Mesh;
  private weapon: THREE.Mesh;
  private stance: Stance | null = null;

  constructor(nation: NationDef, opts: { highlight?: number } = {}) {
    const uniform = new THREE.MeshStandardMaterial({ color: nation.uniformColor, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd2a27c, roughness: 0.8 });
    const gear = new THREE.MeshStandardMaterial({ color: nation.gearColor, roughness: 0.7 });
    if (opts.highlight !== undefined) uniform.emissive = new THREE.Color(opts.highlight).multiplyScalar(0.15);

    for (const s of SHAPES) {
      const geo = s.ball
        ? new THREE.SphereGeometry(s.half[0], 12, 10)
        : new THREE.BoxGeometry(s.half[0] * 2, s.half[1] * 2, s.half[2] * 2);
      const mesh = new THREE.Mesh(geo, s.zone === "head" ? skin : uniform);
      mesh.castShadow = true;
      this.root.add(mesh);
      this.parts.push(mesh);
    }
    this.helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), gear);
    this.helmet.castShadow = true;
    this.root.add(this.helmet);

    this.weapon = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.08, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.6 }),
    );
    this.weapon.castShadow = true;
    this.root.add(this.weapon);
    this.setStance("stand");
  }

  setStance(stance: Stance) {
    if (stance === this.stance) return;
    this.stance = stance;
    SHAPES.forEach((s, i) => {
      const mesh = this.parts[i];
      const [x, y, z] = LAYOUT[stance][i];
      mesh.position.set(x, y, z);
      if (!s.ball) {
        const [hx, hy, hz] = halfFor(s, stance);
        mesh.scale.set(hx / s.half[0], hy / s.half[1], hz / s.half[2]);
      }
    });
    const head = this.parts[0].position;
    this.helmet.position.set(head.x, head.y + 0.03, head.z);
    const arm = this.parts[3].position;
    this.weapon.position.set(arm.x - 0.12, arm.y + (stance === "prone" ? 0.05 : 0.1), arm.z - 0.4);
  }

  setWeaponClass(cls: WeaponClass) {
    const len = cls === "pistol" ? 0.25 : cls === "smg" ? 0.65 : cls === "anti_tank" ? 1.4 : cls === "lmg" ? 1.15 : 0.95;
    const thick = cls === "anti_tank" ? 2.2 : 1;
    this.weapon.scale.set(thick, thick, len / 0.9);
  }

  /** Pitch the arms/weapon slightly toward the aim direction. */
  setAimPitch(pitch: number) {
    this.weapon.rotation.x = pitch * 0.8;
  }

  setVisible(v: boolean) {
    this.root.visible = v;
  }

  private canopy: THREE.Group | null = null;

  /** Parachute canopy and lines above the soldier (bail-out, paratroopers). */
  setParachute(open: boolean) {
    if (open && !this.canopy) {
      const g = new THREE.Group();
      const silk = new THREE.MeshStandardMaterial({ color: 0xd9d3bd, roughness: 0.9, side: THREE.DoubleSide });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), silk);
      dome.position.y = 5.2;
      dome.scale.y = 0.55;
      g.add(dome);
      const line = new THREE.LineBasicMaterial({ color: 0x3a3630 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(Math.cos(a) * 2.6, 5.4, Math.sin(a) * 2.6)]);
        g.add(new THREE.Line(geo, line));
      }
      this.canopy = g;
      this.root.add(g);
    }
    if (this.canopy) this.canopy.visible = open;
  }

  /** Fallen pose for dead soldiers. */
  setDead(dead: boolean) {
    this.root.rotation.x = dead ? -Math.PI / 2 : 0;
    this.root.position.y = 0;
  }
}

/** Simple first-person view model: a weapon block anchored to the camera. */
export class ViewModel {
  readonly root = new THREE.Group();
  private gun: THREE.Mesh;
  private kick = 0;

  constructor() {
    this.gun = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.07, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.6 }),
    );
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.35, 8),
      new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.7, roughness: 0.4 }),
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.015, -0.42);
    this.gun.add(barrel);
    this.root.add(this.gun);
  }

  setWeaponClass(cls: WeaponClass) {
    const len = cls === "pistol" ? 0.3 : cls === "smg" ? 0.75 : cls === "anti_tank" ? 1.6 : 1;
    const thick = cls === "anti_tank" ? 2 : 1;
    this.gun.scale.set(thick, thick, len);
  }

  fired(amount: number) {
    this.kick = Math.min(1, this.kick + amount);
  }

  update(dt: number, aiming: boolean, moving: number, time: number, reloading: number) {
    this.kick = Math.max(0, this.kick - dt * 8);
    const bobX = Math.sin(time * 9) * 0.012 * moving;
    const bobY = Math.abs(Math.cos(time * 9)) * 0.012 * moving;
    const hip = new THREE.Vector3(0.2, -0.19, -0.62);
    const ads = new THREE.Vector3(0, -0.095, -0.55);
    const target = aiming ? ads : hip;
    this.gun.position.lerp(
      new THREE.Vector3(target.x + bobX, target.y + bobY - reloading * 0.25, target.z + this.kick * 0.06),
      Math.min(1, dt * 16),
    );
    this.gun.rotation.x = this.kick * 0.12 - reloading * 0.6;
  }
}
