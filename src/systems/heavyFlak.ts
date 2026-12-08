import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { Damageable, World } from "../core/World";
import type { Effects } from "../render/effects";
import { audio } from "../audio/audio";
import type { Plane } from "./plane";

/**
 * Heavy flak (user request: flak bursts at altitude): batteries of big anti-aircraft guns in
 * sandbagged pits around each side's airbase and supply dumps. Every few seconds a gun fires a
 * time-fused shell at an enemy aircraft flying high overhead, aimed where it will be when the
 * shell gets there (with some scatter); the shell bursts in a black puff and shrapnel hurts
 * anything inside the burst radius. Low fliers are left to the light guns.
 */
interface Shell {
  at: THREE.Vector3;
  fuse: number;
  team: number;
  shooterId: number;
}

export class HeavyFlak {
  private guns: { pos: THREE.Vector3; team: number; next: number; barrel: THREE.Object3D }[] = [];
  private shells: Shell[] = [];
  private readonly id = -9000 - Math.floor(Math.random() * 1000);

  constructor(
    private world: World,
    private effects: Effects,
  ) {}

  /** A battery of guns around a point (a base or a dump field). */
  addBattery(team: number, centre: THREE.Vector3, count: number = BALANCE.flak.gunsPerBattery) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      const pos = centre.clone().add(new THREE.Vector3(Math.cos(a) * BALANCE.flak.batterySpreadM, 0, Math.sin(a) * BALANCE.flak.batterySpreadM));
      this.guns.push({ pos, team, next: Math.random() * BALANCE.flak.reloadSec, barrel: this.buildGun(pos) });
    }
  }

  private static mats: { steel: THREE.Material; olive: THREE.Material; sand: THREE.Material } | null = null;

  /** A heavy AA gun on its cruciform mount, in a ring of sandbags. */
  private buildGun(pos: THREE.Vector3): THREE.Object3D {
    const M = (HeavyFlak.mats ??= {
      steel: new THREE.MeshStandardMaterial({ color: 0x3d4038, roughness: 0.5, metalness: 0.4 }),
      olive: new THREE.MeshStandardMaterial({ color: 0x55593a, roughness: 0.8 }),
      sand: new THREE.MeshStandardMaterial({ color: 0x9a8a62, roughness: 1 }),
    });
    const g = new THREE.Group();
    g.position.copy(pos);
    for (const r of [0, Math.PI / 2]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(6, 0.3, 0.4), M.olive);
      leg.rotation.y = r;
      leg.position.y = 0.3;
      g.add(leg);
    }
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.4, 10), M.olive);
    ped.position.y = 1;
    g.add(ped);
    const barrel = new THREE.Group();
    barrel.position.y = 1.8;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.5, 10).rotateX(Math.PI / 2).translate(0, 0, -2), M.steel);
    const breech = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 1.6), M.olive);
    barrel.add(tube, breech);
    g.add(barrel);
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const bag = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 0.8), M.sand);
      bag.position.set(Math.cos(ang) * 4.6, 0.45, Math.sin(ang) * 4.6);
      bag.rotation.y = -ang;
      g.add(bag);
    }
    g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    this.world.scene.add(g);
    this.world.addStaticCylinder({ x: pos.x, y: 0.45, z: pos.z }, 0.45, 5);
    return barrel;
  }

  update(dt: number) {
    const F = BALANCE.flak;
    const c = new THREE.Vector3();
    for (const g of this.guns) {
      g.next -= dt;
      if (g.next > 0) continue;
      g.next = F.reloadSec * (0.7 + Math.random() * 0.6);
      // The highest-flying enemy aircraft in range (low ones are for the light guns).
      let best: Plane | null = null;
      let bestD: number = F.rangeM;
      for (const d of this.world.allDamageables()) {
        if (!d.isAircraft || d.team === g.team || !d.isAlive()) continue;
        const p = d as Plane;
        if (!p.state || p.state.onGround || p.state.pos.y < F.minAltM) continue;
        const dist = d.centre(c).distanceTo(g.pos);
        if (dist < bestD) {
          bestD = dist;
          best = p;
        }
      }
      if (!best) continue;
      const tof = bestD / F.shellSpeed;
      const aim = best.state.pos.clone().addScaledVector(best.velocity, tof);
      const err = F.scatterM * (0.4 + bestD / F.rangeM);
      aim.add(new THREE.Vector3((Math.random() - 0.5) * 2 * err, (Math.random() - 0.5) * 2 * err, (Math.random() - 0.5) * 2 * err));
      // Lay the gun.
      const dir = aim.clone().sub(g.pos);
      g.barrel.rotation.order = "YXZ";
      g.barrel.rotation.y = Math.atan2(-dir.x, -dir.z);
      g.barrel.rotation.x = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
      const muzzle = g.pos.clone().setY(2.4).addScaledVector(dir.normalize(), 4.5);
      this.effects.muzzleFlash(muzzle);
      this.effects.dust(g.pos.clone().setY(0.2), 2);
      audio.play("flakGun", muzzle, 1.4);
      this.shells.push({ at: aim, fuse: tof, team: g.team, shooterId: this.id });
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.fuse -= dt;
      if (s.fuse > 0) continue;
      this.shells.splice(i, 1);
      this.burst(s);
    }
  }

  private burst(s: Shell) {
    const F = BALANCE.flak;
    this.effects.flakBurst(s.at, F.puffRadiusM);
    audio.play("flak", s.at, 1.5);
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (!d.isAircraft || d.team === s.team || !d.isAlive()) continue;
      const dist = d.centre(c).distanceTo(s.at);
      if (dist > F.lethalM) continue;
      const mass = (d as Plane).def?.massKg ?? 3000;
      const k = (1 - dist / F.lethalM) * Math.min(1, F.toughKg / mass);
      const parts = ["engine", "wingL", "wingR", "tail", "fuel"];
      // A few splinters each burst: the closer, the more.
      const hits = 1 + Math.round(k * 3);
      for (let h = 0; h < hits; h++) (d as Damageable).applyComponentHit?.(parts[Math.floor(Math.random() * parts.length)], F.damage * k, s.shooterId, 6);
    }
  }
}
