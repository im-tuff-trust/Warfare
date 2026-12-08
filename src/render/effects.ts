import * as THREE from "three";
import { audio } from "../audio/audio";
import { BALANCE } from "../config/balance";
import { ShellTrail, ballisticPath } from "./shellTrail";

interface Timed {
  obj: THREE.Object3D;
  life: number;
  maxLife: number;
  kind: "tracer" | "impact" | "explosion" | "flash" | "smoke" | "fire";
  vel?: THREE.Vector3;
  /** Smoke and flame drift upward instead of falling. */
  rise?: boolean;
}

/**
 * Lightweight pooled visual effects. Placeholder look until the M12 polish pass.
 */
export class Effects {
  private active: Timed[] = [];
  private trails: ShellTrail[] = [];
  /** Multiplayer clients: shells flown on the host, replayed along their path. */
  private replays: { trail: ShellTrail; path: THREE.Vector3[]; t: number }[] = [];
  /** Set on multiplayer clients: they don't fly shells themselves, so they replay the host's. */
  replayShellPaths = false;
  private camPos = new THREE.Vector3();
  private pools: Record<Timed["kind"], THREE.Object3D[]> = { tracer: [], impact: [], explosion: [], flash: [], smoke: [], fire: [] };
  /** Unit streak along +Y (base at 0) for burning incendiary tracers. */
  private fireGeo = (() => {
    // Hot head at the far end (y = 0), dimmer and thinner back along the trail (additive).
    const g = new THREE.CylinderGeometry(0.7, 1, 1, 6, 6, true).translate(0, 0.5, 0);
    const pos = g.getAttribute("position");
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const k = 0.3 + 0.7 * (1 - pos.getY(i)) ** 2;
      col.set([k, k * 0.75, k * 0.45], i * 3);
    }
    return g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  })();
  private smokeGeo = new THREE.SphereGeometry(1, 12, 8);
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffdd88, transparent: true, opacity: 0.9 });
  private impactGeo = new THREE.SphereGeometry(0.08, 6, 4);
  private explosionGeo = new THREE.SphereGeometry(1, 16, 12);
  private flashGeo = new THREE.SphereGeometry(0.09, 6, 4);

  constructor(private scene: THREE.Scene) {}

  private take(kind: Timed["kind"]): THREE.Object3D {
    const pooled = this.pools[kind].pop();
    if (pooled) {
      pooled.visible = true;
      return pooled;
    }
    let obj: THREE.Object3D;
    switch (kind) {
      case "tracer": {
        const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(6), 3));
        obj = new THREE.Line(geo, this.tracerMat);
        obj.frustumCulled = false;
        break;
      }
      case "impact":
        obj = new THREE.Mesh(this.impactGeo, new THREE.MeshBasicMaterial({ color: 0x9a8a6a, transparent: true }));
        break;
      case "explosion":
        obj = new THREE.Mesh(this.explosionGeo, new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true }));
        break;
      case "flash":
        obj = new THREE.Mesh(this.flashGeo, new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true }));
        break;
      case "fire":
        obj = new THREE.Mesh(this.fireGeo, new THREE.MeshBasicMaterial({ color: 0xffb040, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        obj.frustumCulled = false;
        break;
      case "smoke":
        obj = new THREE.Mesh(this.smokeGeo, new THREE.MeshLambertMaterial({ color: 0xd8d6d0, transparent: true, depthWrite: false }));
        break;
    }
    this.scene.add(obj);
    return obj;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const line = this.take("tracer") as THREE.Line;
    const attr = line.geometry.getAttribute("position") as THREE.BufferAttribute;
    // Draw only the far part of the path so the tracer doesn't block the shooter's view.
    const start = from.clone().lerp(to, Math.min(0.5, 2 / Math.max(1, from.distanceTo(to))));
    attr.setXYZ(0, start.x, start.y, start.z);
    attr.setXYZ(1, to.x, to.y, to.z);
    attr.needsUpdate = true;
    this.active.push({ obj: line, life: BALANCE.weapons.tracerLifeSec, maxLife: BALANCE.weapons.tracerLifeSec, kind: "tracer" });
  }

  /**
   * Burning incendiary round: a thick glowing streak that cools from yellow to red, embers
   * shed along the path and a little burst of flame where it strikes.
   */
  fireTracer(from: THREE.Vector3, to: THREE.Vector3, struck: boolean) {
    const dist = from.distanceTo(to);
    const start = from.clone().lerp(to, Math.min(0.5, 3 / Math.max(1, dist)));
    const len = start.distanceTo(to);
    const streak = this.take("fire") as THREE.Mesh;
    streak.position.copy(to);
    streak.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), start.clone().sub(to).normalize());
    // Bright head at the far end, thinning as it trails back toward the gun.
    streak.scale.set(0.13, Math.min(len, 80), 0.13);
    this.active.push({ obj: streak, life: 0.14, maxLife: 0.14, kind: "fire" });
    if (Math.random() < 0.5) {
      const e = this.take("impact") as THREE.Mesh;
      (e.material as THREE.MeshBasicMaterial).color.setHSL(0.04 + Math.random() * 0.06, 1, 0.55);
      e.position.copy(start).lerp(to, Math.random());
      e.scale.setScalar(0.9 + Math.random() * 0.8);
      this.active.push({ obj: e, life: 0.35, maxLife: 0.35, kind: "impact", vel: new THREE.Vector3((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2), rise: true });
    }
    if (struck) {
      const f = this.take("impact") as THREE.Mesh;
      (f.material as THREE.MeshBasicMaterial).color.setHSL(0.06 + Math.random() * 0.04, 1, 0.55);
      f.position.copy(to);
      f.scale.setScalar(4 + Math.random() * 3);
      this.active.push({ obj: f, life: 0.3, maxLife: 0.3, kind: "impact", vel: new THREE.Vector3(0, 2.5, 0), rise: true });
    }
  }

  impact(at: THREE.Vector3, normal: THREE.Vector3, flesh: boolean) {
    for (let i = 0; i < 3; i++) {
      const m = this.take("impact") as THREE.Mesh;
      (m.material as THREE.MeshBasicMaterial).color.set(flesh ? 0x8a1010 : 0x9a8a6a);
      m.position.copy(at);
      m.scale.setScalar(flesh ? 0.8 : 1);
      const vel = normal
        .clone()
        .multiplyScalar(1.5 + Math.random() * 2)
        .add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(1.5));
      this.active.push({ obj: m, life: 0.4, maxLife: 0.4, kind: "impact", vel });
    }
  }

  /** Every real explosion (shells, bombs, crashes, cook-offs, dumps) goes bang here. */
  explosion(at: THREE.Vector3, radius: number) {
    audio.play("explosion", at, radius / 5);
    const m = this.take("explosion") as THREE.Mesh;
    m.position.copy(at);
    m.scale.setScalar(0.2);
    m.userData.radius = radius;
    this.active.push({ obj: m, life: 0.5, maxLife: 0.5, kind: "explosion" });
    for (let i = 0; i < 8; i++) {
      const d = this.take("impact") as THREE.Mesh;
      (d.material as THREE.MeshBasicMaterial).color.set(0x3a3020);
      d.position.copy(at);
      d.scale.setScalar(2);
      const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() * 1.2, Math.random() - 0.5).multiplyScalar(10);
      this.active.push({ obj: d, life: 0.8, maxLife: 0.8, kind: "impact", vel });
    }
  }

  /** Metal-on-metal sparks (bullets on armour, ricochets). */
  spark(at: THREE.Vector3, normal: THREE.Vector3, size = 1) {
    for (let i = 0; i < 3 + size * 2; i++) {
      const m = this.take("impact") as THREE.Mesh;
      (m.material as THREE.MeshBasicMaterial).color.set(0xffd27a);
      m.position.copy(at);
      m.scale.setScalar(0.5 * size);
      const vel = normal
        .clone()
        .multiplyScalar(3 + Math.random() * 4)
        .add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).multiplyScalar(6));
      this.active.push({ obj: m, life: 0.25, maxLife: 0.25, kind: "impact", vel });
    }
  }

  /** Bright flash for a penetrating hit. */
  penetration(at: THREE.Vector3) {
    const m = this.take("explosion") as THREE.Mesh;
    m.position.copy(at);
    m.userData.radius = 1.2;
    this.active.push({ obj: m, life: 0.25, maxLife: 0.25, kind: "explosion" });
  }

  /** Dirt kicked up by a solid shot. */
  dust(at: THREE.Vector3, size: number) {
    for (let i = 0; i < 6; i++) {
      const d = this.take("impact") as THREE.Mesh;
      (d.material as THREE.MeshBasicMaterial).color.set(0x6a5a40);
      d.position.copy(at);
      d.scale.setScalar(2 * size);
      const vel = new THREE.Vector3(Math.random() - 0.5, 0.6 + Math.random(), Math.random() - 0.5).multiplyScalar(5 * size);
      this.active.push({ obj: d, life: 0.7, maxLife: 0.7, kind: "impact", vel });
    }
  }

  /** Main-gun muzzle blast scaled by calibre. */
  muzzleBlast(at: THREE.Vector3, dir: THREE.Vector3, caliberMm: number) {
    const k = caliberMm / 75;
    const m = this.take("explosion") as THREE.Mesh;
    m.position.copy(at).addScaledVector(dir, 0.6 * k);
    m.userData.radius = 1.4 * k;
    this.active.push({ obj: m, life: 0.12, maxLife: 0.12, kind: "explosion" });
    for (let i = 0; i < 5; i++) {
      const d = this.take("impact") as THREE.Mesh;
      (d.material as THREE.MeshBasicMaterial).color.set(0x9a948a);
      d.position.copy(at);
      d.scale.setScalar(4 * k);
      const vel = dir.clone().multiplyScalar(4 + Math.random() * 4).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(3));
      this.active.push({ obj: d, life: 0.6, maxLife: 0.6, kind: "impact", vel });
    }
  }

  /** One puff of fire + smoke for a burning wreck; call repeatedly. */
  burn(at: THREE.Vector3) {
    const f = this.take("impact") as THREE.Mesh;
    (f.material as THREE.MeshBasicMaterial).color.setHSL(0.05 + Math.random() * 0.05, 1, 0.5);
    f.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0, (Math.random() - 0.5) * 1.2));
    f.scale.setScalar(3 + Math.random() * 3);
    this.active.push({ obj: f, life: 0.5, maxLife: 0.5, kind: "impact", vel: new THREE.Vector3(0, 4, 0), rise: true });
    const s = this.take("impact") as THREE.Mesh;
    (s.material as THREE.MeshBasicMaterial).color.set(0x262422);
    s.position.copy(at).add(new THREE.Vector3(0, 1, 0));
    s.scale.setScalar(6 + Math.random() * 6);
    this.active.push({ obj: s, life: 2.2, maxLife: 2.2, kind: "impact", vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 5, (Math.random() - 0.5) * 1.5), rise: true });
  }

  /** A small fire (a burning soldier, a patch of ground lit by incendiaries): flame and a wisp of smoke. Call repeatedly. */
  flames(at: THREE.Vector3, size = 1) {
    if (size <= 0.05) return;
    const f = this.take("impact") as THREE.Mesh;
    (f.material as THREE.MeshBasicMaterial).color.setHSL(0.06 + Math.random() * 0.05, 1, 0.55);
    f.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.6 * size, 0.2, (Math.random() - 0.5) * 0.6 * size));
    f.scale.setScalar((5 + Math.random() * 4) * size);
    this.active.push({ obj: f, life: 0.45, maxLife: 0.45, kind: "impact", vel: new THREE.Vector3(0, 2.2, 0), rise: true });
    const s = this.take("impact") as THREE.Mesh;
    (s.material as THREE.MeshBasicMaterial).color.set(0x3a3632);
    s.position.copy(at).add(new THREE.Vector3(0, 0.8 * size, 0));
    s.scale.setScalar((8 + Math.random() * 6) * size);
    this.active.push({ obj: s, life: 1.4, maxLife: 1.4, kind: "impact", vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 2.5, (Math.random() - 0.5) * 0.8), rise: true });
  }

  /** A puff of grey funnel smoke (destroyers under way); call repeatedly. */
  exhaust(at: THREE.Vector3, size = 1) {
    const s = this.take("impact") as THREE.Mesh;
    (s.material as THREE.MeshBasicMaterial).color.setHSL(0.08, 0.04, 0.32 + Math.random() * 0.1);
    s.position.copy(at);
    s.scale.setScalar((9 + Math.random() * 5) * size);
    this.active.push({ obj: s, life: 3.2, maxLife: 3.2, kind: "impact", vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 2.2 + Math.random(), (Math.random() - 0.5) * 1.2), rise: true });
  }

  /** Thick smoke screen (tank smoke dischargers): a cluster of slow puffs that fade at the end. */
  smokeCloud(at: THREE.Vector3, radius: number, durationSec: number, color = 0xd8d6d0) {
    for (let i = 0; i < 9; i++) {
      const s = this.take("smoke") as THREE.Mesh;
      (s.material as THREE.MeshLambertMaterial).color.set(color);
      const a = (i / 9) * Math.PI * 2;
      const r = i === 0 ? 0 : radius * (0.35 + Math.random() * 0.4);
      s.position.copy(at).add(new THREE.Vector3(Math.cos(a) * r, radius * (0.3 + Math.random() * 0.35), Math.sin(a) * r));
      s.scale.setScalar(radius * (0.55 + Math.random() * 0.3));
      const life = durationSec * (0.9 + Math.random() * 0.2);
      this.active.push({ obj: s, life, maxLife: life, kind: "smoke", vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.25, (Math.random() - 0.5) * 0.4), rise: true });
    }
  }

  /** A flak burst: a quick orange flash and a black puff that hangs in the sky. */
  flakBurst(at: THREE.Vector3, radius: number) {
    const m = this.take("explosion") as THREE.Mesh;
    m.position.copy(at);
    m.userData.radius = radius * 0.6;
    this.active.push({ obj: m, life: 0.18, maxLife: 0.18, kind: "explosion" });
    for (let i = 0; i < 3; i++) {
      const s = this.take("smoke") as THREE.Mesh;
      (s.material as THREE.MeshLambertMaterial).color.set(i === 0 ? 0x1c1b1a : 0x2e2c2a);
      s.position.copy(at).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(radius * 0.6));
      s.scale.setScalar(radius * (0.45 + Math.random() * 0.25));
      const life = 3 + Math.random() * 2;
      this.active.push({ obj: s, life, maxLife: life, kind: "smoke", vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.3, (Math.random() - 0.5) * 0.8), rise: true });
    }
  }

  /** A column of spray where something big hits or bursts in the water (size ~1 for a shell, 4+ for a torpedo). */
  splash(at: THREE.Vector3, size: number) {
    const n = Math.min(16, 4 + Math.round(size * 3));
    for (let i = 0; i < n; i++) {
      const d = this.take("impact") as THREE.Mesh;
      (d.material as THREE.MeshBasicMaterial).color.set(0xe6eeee);
      d.position.set(at.x + (Math.random() - 0.5) * size, 0.2, at.z + (Math.random() - 0.5) * size);
      d.scale.setScalar(1.2 * size * (0.6 + Math.random() * 0.6));
      const vel = new THREE.Vector3((Math.random() - 0.5) * 3 * size, (6 + Math.random() * 8) * Math.sqrt(size), (Math.random() - 0.5) * 3 * size);
      this.active.push({ obj: d, life: 1.1, maxLife: 1.1, kind: "impact", vel });
    }
  }

  /** Foam behind a moving boat or above a running torpedo. */
  wake(at: THREE.Vector3, size: number) {
    const d = this.take("impact") as THREE.Mesh;
    (d.material as THREE.MeshBasicMaterial).color.set(0xdfe8e8);
    d.position.set(at.x + (Math.random() - 0.5) * size, 0.12, at.z + (Math.random() - 0.5) * size);
    d.scale.set(size * 1.6, 0.25, size * 1.6);
    this.active.push({ obj: d, life: 1.6, maxLife: 1.6, kind: "impact", vel: new THREE.Vector3(0, 0, 0), rise: true });
  }

  muzzleFlash(at: THREE.Vector3) {
    const m = this.take("flash") as THREE.Mesh;
    m.position.copy(at);
    m.scale.setScalar(1 + Math.random());
    this.active.push({ obj: m, life: 0.04, maxLife: 0.04, kind: "flash" });
  }

  /** A shell's visible flight: the caller moves it along and ends it (see ShellTrail). */
  shellTrail(start: THREE.Vector3, size = 1): ShellTrail {
    const t = new ShellTrail(this.scene, start, size);
    this.trails.push(t);
    return t;
  }

  /**
   * A finished shell flight (start, muzzle velocity, gravity, seconds): mirrored to multiplayer
   * clients, which replay it as a trail; the host drew it live already.
   */
  shellPath(start: THREE.Vector3, vel: THREE.Vector3, gravityMult: number, seconds: number, size = 1) {
    if (!this.replayShellPaths) return;
    const path = ballisticPath(start, vel, gravityMult, Math.min(seconds, 6));
    this.replays.push({ trail: this.shellTrail(path[0], size), path, t: 0 });
  }

  update(dt: number, camera?: THREE.Camera) {
    if (camera) camera.getWorldPosition(this.camPos);
    for (let i = this.replays.length - 1; i >= 0; i--) {
      const r = this.replays[i];
      r.t += dt;
      const k = Math.min(r.path.length - 1, Math.floor(r.t * 60));
      r.trail.moveTo(r.path[k]);
      if (k === r.path.length - 1) {
        r.trail.end(r.path[k]);
        this.replays.splice(i, 1);
      }
    }
    for (let i = this.trails.length - 1; i >= 0; i--) {
      if (this.trails[i].update(dt, this.camPos)) continue;
      this.trails[i].dispose();
      this.trails.splice(i, 1);
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      e.life -= dt;
      const t = 1 - e.life / e.maxLife;
      if (e.vel) {
        if (e.rise) e.vel.multiplyScalar(1 - dt * 0.6);
        else e.vel.y -= 9.81 * dt;
        e.obj.position.addScaledVector(e.vel, dt);
      }
      if (e.kind === "explosion") {
        const r = (e.obj.userData.radius as number) ?? 3;
        e.obj.scale.setScalar(0.2 + t * r);
        const mat = (e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = 1 - t;
        mat.color.setHSL(0.08 - t * 0.08, 1, 0.55 - t * 0.4);
      } else if (e.kind === "fire") {
        const mat = (e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.color.setHSL(0.075 - t * 0.06, 1, (0.42 - t * 0.18) * (0.8 + Math.random() * 0.4));
        mat.opacity = 1 - t * t;
        e.obj.scale.x = e.obj.scale.z = 0.13 + t * 0.12;
      } else if (e.kind === "impact") {
        ((e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - t;
      } else if (e.kind === "smoke") {
        // Grows a little, stays thick, then thins out over the last quarter.
        ((e.obj as THREE.Mesh).material as THREE.MeshLambertMaterial).opacity = t < 0.75 ? 0.9 : 0.9 * ((1 - t) / 0.25);
        if (e.vel) e.vel.y = 0.25;
      }
      if (e.life <= 0) {
        e.obj.visible = false;
        this.pools[e.kind].push(e.obj);
        this.active.splice(i, 1);
      }
    }
  }
}
