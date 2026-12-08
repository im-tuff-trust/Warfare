import * as THREE from "three";
import { BALANCE } from "../config/balance";

/**
 * A tank or naval shell's visible flight (user request: "show the trajectory of the shell"): a
 * glowing base tracer at the head and a ribbon along the path it actually flew, warm and bright
 * just behind the head, then a grey smoke wake that spreads and fades. The ribbon is turned to
 * face the camera each frame so it reads from any angle.
 */
interface Point {
  p: THREE.Vector3;
  /** Seconds since the shell passed here. */
  age: number;
}

const MAX_POINTS = 64;

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,250,225,1)");
  grd.addColorStop(0.18, "rgba(255,200,110,1)");
  grd.addColorStop(0.42, "rgba(255,110,40,0.6)");
  grd.addColorStop(1, "rgba(255,70,20,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

const ribbonMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, toneMapped: false });

export class ShellTrail {
  readonly group = new THREE.Group();
  private points: Point[] = [];
  private head: THREE.Sprite;
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(MAX_POINTS * 2 * 3);
  private col = new Float32Array(MAX_POINTS * 2 * 4);
  private ended = false;
  /** Seconds since the shell stopped (the wake lingers, then the trail is done). */
  private endT = 0;
  private headPos = new THREE.Vector3();

  constructor(scene: THREE.Scene, start: THREE.Vector3, private size = 1) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i + 1 < MAX_POINTS; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    const ribbon = new THREE.Mesh(this.geo, ribbonMat);
    ribbon.frustumCulled = false;
    ribbon.renderOrder = 2;
    this.head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, depthWrite: false, transparent: true, toneMapped: false, fog: false }));
    this.head.renderOrder = 3;
    this.group.add(ribbon, this.head);
    scene.add(this.group);
    this.headPos.copy(start);
    this.points.push({ p: start.clone(), age: 0 });
  }

  /** The shell is now here. */
  moveTo(p: THREE.Vector3) {
    this.headPos.copy(p);
    const last = this.points[this.points.length - 1].p;
    if (last.distanceToSquared(p) > BALANCE.effects.shellTrailStepM ** 2) {
      this.points.push({ p: p.clone(), age: 0 });
      if (this.points.length > MAX_POINTS) this.points.shift();
    }
  }

  /** The shell hit or burst: the head goes out, the wake fades. */
  end(at?: THREE.Vector3) {
    if (at) {
      this.headPos.copy(at);
      // The last stretch, however short, so the trail reaches the impact.
      if (this.points[this.points.length - 1].p.distanceToSquared(at) > 0.01) this.points.push({ p: at.clone(), age: 0 });
    }
    this.ended = true;
    this.head.visible = false;
  }

  /** Returns false once it has faded completely (the caller disposes it). */
  update(dt: number, cam: THREE.Vector3): boolean {
    const E = BALANCE.effects;
    if (this.ended) {
      this.endT += dt;
      if (this.endT > E.shellTrailFadeSec) return false;
    }
    for (const pt of this.points) pt.age += dt;
    // Old wake drops off the tail.
    while (this.points.length > 2 && this.points[0].age > E.shellTrailFadeSec) this.points.shift();
    // Room for the live head point.
    while (this.points.length + (this.ended ? 0 : 1) > MAX_POINTS) this.points.shift();

    // Head: never smaller than a few pixels, so a shot 1 km away is still seen.
    const d = this.headPos.distanceTo(cam);
    this.head.position.copy(this.headPos);
    this.head.scale.setScalar(Math.max(1.1 * this.size, d * 0.013));

    // Ribbon: two vertices per point, spread across the line of sight.
    const pts = this.points;
    const n = pts.length + (this.ended ? 0 : 1);
    const at = (i: number) => (i < pts.length ? pts[i].p : this.headPos);
    const ageOf = (i: number) => (i < pts.length ? pts[i].age : 0);
    const t = new THREE.Vector3();
    const v = new THREE.Vector3();
    const side = new THREE.Vector3();
    const fadeAll = this.ended ? 1 - this.endT / E.shellTrailFadeSec : 1;
    for (let i = 0; i < n; i++) {
      const p = at(i);
      t.copy(at(Math.min(n - 1, i + 1))).sub(at(Math.max(0, i - 1)));
      if (t.lengthSq() < 1e-6) t.set(0, 0, 1);
      v.copy(cam).sub(p);
      const dist = v.length();
      // Seen end-on (from behind the gun) a ribbon is a sliver: fade it there and close to the
      // eye, and the tracer dot carries the shot instead.
      const along = Math.abs(t.clone().normalize().dot(v.clone().divideScalar(Math.max(dist, 1e-3))));
      const view = (1 - along ** 6) * Math.min(1, Math.max(0, (dist - 3) / 12));
      side.crossVectors(t, v).normalize();
      const age = ageOf(i);
      // Wider with age (smoke spreads) and with distance (stays visible far off).
      const w = (0.2 + age * 1.1) * this.size + dist * 0.0018;
      this.pos.set([p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w], i * 6);
      // Hot tracer streak just behind the head, then grey smoke that thins out.
      const hot = Math.max(0, 1 - age / 0.12);
      const a = Math.max(0, 1 - age / E.shellTrailFadeSec) * fadeAll * (0.6 + 0.4 * hot) * view * (i === 0 ? 0 : 1);
      const r = 0.95 + 0.05 * hot;
      const g = 0.94 - 0.1 * hot;
      const b = 0.92 - 0.5 * hot;
      this.col.set([r, g, b, a, r, g, b, a], i * 8);
    }
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    (this.geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    return true;
  }

  dispose() {
    this.group.removeFromParent();
    this.geo.dispose();
    (this.head.material as THREE.SpriteMaterial).dispose();
  }
}

/** Points along a ballistic flight (for replaying a shell's path on a multiplayer client). */
export function ballisticPath(start: THREE.Vector3, vel: THREE.Vector3, gravityMult: number, seconds: number, step = 1 / 60): THREE.Vector3[] {
  const p = start.clone();
  const v = vel.clone();
  const out = [p.clone()];
  for (let t = 0; t < seconds; t += step) {
    v.y += BALANCE.physics.gravity * gravityMult * step;
    p.addScaledVector(v, step);
    out.push(p.clone());
  }
  return out;
}
