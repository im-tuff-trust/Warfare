import * as THREE from "three";
import { BALANCE } from "../config/balance";

/** Something carrying glass (scope or binoculars) that can flash in the sun. */
export interface GlintSource {
  /** Where the objective lens is and which way it points, or null when no glass is up. */
  glass(pos: THREE.Vector3, dir: THREE.Vector3): "scope" | "binos" | "carried" | null;
}

function flareTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,250,1)");
  grad.addColorStop(0.12, "rgba(255,250,225,0.9)");
  grad.addColorStop(0.35, "rgba(255,235,180,0.25)");
  grad.addColorStop(1, "rgba(255,230,160,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // Four-point star rays.
  g.globalCompositeOperation = "lighter";
  for (const [w, h] of [[128, 3], [3, 128]]) {
    const r = g.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
    r.addColorStop(0, "rgba(255,245,210,0)");
    r.addColorStop(0.5, "rgba(255,250,235,0.9)");
    r.addColorStop(1, "rgba(255,245,210,0)");
    g.fillStyle = r;
    g.fillRect(64 - w / 2, 64 - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Scope glint (README §0 sniper play): a sun flash from glass pointed at the camera. It is the
 * classic tell that gives a sniper away, so it shows from far beyond where you could see the man.
 */
export class Glints {
  private pool: THREE.Sprite[] = [];
  private mat: THREE.SpriteMaterial;
  private sun = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private toCam = new THREE.Vector3();
  private t = 0;

  constructor(private scene: THREE.Scene) {
    this.mat = new THREE.SpriteMaterial({ map: flareTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, sizeAttenuation: false, fog: false });
    const sunLight = scene.getObjectByName("sun");
    this.sun.copy(sunLight ? sunLight.position : new THREE.Vector3(-0.3, 0.7, -0.6)).normalize();
  }

  update(dt: number, camera: THREE.Camera, sources: Iterable<GlintSource>, skip: unknown) {
    const G = BALANCE.sniper;
    this.t += dt;
    let n = 0;
    const cone = Math.cos((G.glintConeDeg * Math.PI) / 180);
    for (const s of sources) {
      if (s === skip) continue;
      const kind = s.glass(this.pos, this.dir);
      if (!kind) continue;
      this.toCam.copy(camera.position).sub(this.pos);
      const dist = this.toCam.length();
      if (dist < 8 || dist > G.glintMaxM) continue;
      this.toCam.divideScalar(dist);
      const a = this.dir.dot(this.toCam);
      if (a < cone) continue;
      // Brightest dead-on and with the sun behind the viewer, lighting the lens.
      const align = (a - cone) / (1 - cone);
      const sunLit = 0.55 + 0.45 * Math.max(0, this.sun.dot(this.toCam));
      const power = kind === "scope" ? 1 : kind === "binos" ? 0.75 : 0.35;
      const k = align * align * sunLit * power;
      if (k < 0.03) continue;
      const sp = this.pool[n] ?? this.make();
      n++;
      sp.visible = true;
      // Slightly toward the camera so the shooter's own head and bush leaves don't hide it.
      sp.position.copy(this.pos).addScaledVector(this.toCam, 0.6);
      const flicker = 0.75 + 0.25 * Math.sin(this.t * 23 + dist);
      sp.scale.setScalar(G.glintSize * (0.4 + k) * flicker);
      sp.material.opacity = Math.min(1, 0.45 + k * 1.5);
    }
    for (let i = n; i < this.pool.length; i++) this.pool[i].visible = false;
  }

  private make(): THREE.Sprite {
    const sp = new THREE.Sprite(this.mat.clone());
    sp.renderOrder = 10;
    sp.frustumCulled = false;
    this.scene.add(sp);
    this.pool.push(sp);
    return sp;
  }

  dispose() {
    for (const s of this.pool) {
      this.scene.remove(s);
      s.material.dispose();
    }
    this.pool = [];
  }
}
