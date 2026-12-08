import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { NationDef } from "../data/nations";
import { bakedFigure, bakedFigureMaterial } from "./models";

/**
 * Bomber crews bailing out (user request): when a multi-crew aircraft goes down its crewmen jump
 * one after another, fall a moment, then hang under white canopies drifting down with the wind.
 * Purely visual: they land, gather up the silk and are gone.
 */
interface Chute {
  g: THREE.Group;
  canopy: THREE.Object3D;
  vel: THREE.Vector3;
  t: number;
  openAt: number;
  landed: number;
  /** Their side; friendly aircrew wait on the ground to be picked up by helicopter. */
  team: number;
}

let canopyGeo: THREE.BufferGeometry | null = null;
const silk = new THREE.MeshStandardMaterial({ color: 0xeeeadd, roughness: 0.9, side: THREE.DoubleSide });
const lines = new THREE.LineBasicMaterial({ color: 0x8a8678 });

export class Bailouts {
  private chutes: Chute[] = [];
  private pending: { at: number; pos: THREE.Vector3; vel: THREE.Vector3; nation: NationDef; seed: number; team: number }[] = [];
  /** A friendly airman has landed (the feed tells the helicopter pilot where). */
  onLanded?: (pos: THREE.Vector3, team: number) => void;
  private time = 0;

  constructor(private scene: THREE.Scene) {}

  /** `crew` men jump from around `pos`, a second or so apart, carrying some of `vel`. */
  bail(nation: NationDef, crew: number, pos: THREE.Vector3, vel: THREE.Vector3, team = 1) {
    for (let i = 0; i < crew; i++) {
      this.pending.push({ at: this.time + 0.4 + i * BALANCE.bailout.gapSec, pos: pos.clone(), vel: vel.clone().multiplyScalar(0.5), nation, seed: i + Math.floor(Math.random() * 50), team });
    }
  }

  private spawn(p: (typeof this.pending)[number]) {
    const g = new THREE.Group();
    const fig = new THREE.Mesh(bakedFigure(p.nation, "airman", p.seed), bakedFigureMaterial());
    fig.castShadow = true;
    g.add(fig);
    canopyGeo ??= new THREE.SphereGeometry(3.2, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.4).scale(1, 0.6, 1);
    const canopy = new THREE.Group();
    const dome = new THREE.Mesh(canopyGeo, silk);
    dome.position.y = 4.2;
    dome.castShadow = true;
    canopy.add(dome);
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      pts.push(new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(Math.cos(a) * 2.5, 4.4, Math.sin(a) * 2.5));
    }
    canopy.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lines));
    canopy.scale.setScalar(0.05);
    canopy.visible = false;
    g.add(canopy);
    g.position.copy(p.pos).add(new THREE.Vector3((Math.random() - 0.5) * 6, -2, (Math.random() - 0.5) * 6));
    this.scene.add(g);
    this.chutes.push({ g, canopy, vel: p.vel, t: 0, openAt: BALANCE.bailout.freefallSec * (0.7 + Math.random() * 0.6), landed: 0, team: p.team });
  }

  /** Friendly airmen down on the ground, waiting (for the minimap and the rescue). */
  waiting(team: number): THREE.Vector3[] {
    return this.chutes.filter((c) => c.landed > 0 && c.team === team).map((c) => c.g.position);
  }

  /** Take aboard every airman of `team` on the ground within `r` of `at`; returns how many. */
  pickUp(at: THREE.Vector3, r: number, team: number): number {
    let n = 0;
    for (let i = this.chutes.length - 1; i >= 0; i--) {
      const c = this.chutes[i];
      if (c.team !== team || c.landed <= 0 || Math.hypot(c.g.position.x - at.x, c.g.position.z - at.z) > r) continue;
      c.g.removeFromParent();
      this.chutes.splice(i, 1);
      n++;
    }
    return n;
  }

  update(dt: number) {
    const B = BALANCE.bailout;
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].at <= this.time) {
        this.spawn(this.pending[i]);
        this.pending.splice(i, 1);
      }
    }
    for (let i = this.chutes.length - 1; i >= 0; i--) {
      const c = this.chutes[i];
      c.t += dt;
      if (c.landed > 0) {
        c.landed += dt;
        c.canopy.scale.y = Math.max(0.05, 1 - c.landed / 2);
        // Our own crews wait to be picked up; the enemy's slip away.
        if (c.landed > (c.team === 0 ? B.rescueWaitSec : B.lingerSec)) {
          c.g.removeFromParent();
          this.chutes.splice(i, 1);
        }
        continue;
      }
      const open = c.t > c.openAt;
      if (open) {
        c.canopy.visible = true;
        c.canopy.scale.setScalar(Math.min(1, c.canopy.scale.x + dt * 1.6));
        // Under the canopy: slow, steady descent drifting with the wind, swaying.
        c.vel.y += (-B.sinkMps - c.vel.y) * Math.min(1, dt * 2);
        c.vel.x += (B.windX - c.vel.x) * Math.min(1, dt * 0.5);
        c.vel.z += (B.windZ - c.vel.z) * Math.min(1, dt * 0.5);
        c.g.rotation.z = Math.sin(c.t * 1.3) * 0.12;
      } else {
        c.vel.y += BALANCE.physics.gravity * dt;
        c.vel.multiplyScalar(1 - dt * 0.3);
        c.g.rotation.x += dt * 2;
      }
      if (open) c.g.rotation.x *= 1 - Math.min(1, dt * 3);
      c.g.position.addScaledVector(c.vel, dt);
      if (c.g.position.y <= 0) {
        c.g.position.y = 0;
        c.landed = 0.001;
        c.g.rotation.set(0, c.g.rotation.y, 0);
        this.onLanded?.(c.g.position, c.team);
      }
    }
  }
}
