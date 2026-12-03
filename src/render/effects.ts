import * as THREE from "three";
import { BALANCE } from "../config/balance";

interface Timed {
  obj: THREE.Object3D;
  life: number;
  maxLife: number;
  kind: "tracer" | "impact" | "explosion" | "flash";
  vel?: THREE.Vector3;
}

/**
 * Lightweight pooled visual effects. Placeholder look until the M12 polish pass.
 */
export class Effects {
  private active: Timed[] = [];
  private pools: Record<Timed["kind"], THREE.Object3D[]> = { tracer: [], impact: [], explosion: [], flash: [] };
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

  explosion(at: THREE.Vector3, radius: number) {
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

  muzzleFlash(at: THREE.Vector3) {
    const m = this.take("flash") as THREE.Mesh;
    m.position.copy(at);
    m.scale.setScalar(1 + Math.random());
    this.active.push({ obj: m, life: 0.04, maxLife: 0.04, kind: "flash" });
  }

  update(dt: number) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      e.life -= dt;
      const t = 1 - e.life / e.maxLife;
      if (e.vel) {
        e.vel.y -= 9.81 * dt;
        e.obj.position.addScaledVector(e.vel, dt);
      }
      if (e.kind === "explosion") {
        const r = (e.obj.userData.radius as number) ?? 3;
        e.obj.scale.setScalar(0.2 + t * r);
        const mat = (e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = 1 - t;
        mat.color.setHSL(0.08 - t * 0.08, 1, 0.55 - t * 0.4);
      } else if (e.kind === "impact") {
        ((e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - t;
      }
      if (e.life <= 0) {
        e.obj.visible = false;
        this.pools[e.kind].push(e.obj);
        this.active.splice(i, 1);
      }
    }
  }
}
