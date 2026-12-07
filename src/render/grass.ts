import * as THREE from "three";
import { climateOf } from "../data/climates";
import type { World } from "../core/World";
import type { MapData } from "../maps/loader";
import { seaDistance } from "../maps/water";

/**
 * Grass tufts around the camera (user request: better graphics; medium and high quality).
 * One instanced mesh of small six-blade tufts on a grid anchored to the world (so they don't
 * swim as you move), rebuilt whenever the camera has moved a few metres. Blades sway in the wind
 * in the vertex shader and shrink to nothing toward the edge of the patch, so it never pops.
 * Kept off sand, water, roads, the village, the camps and the runways.
 * DESIGN-NOTE: purely visual — no collision, and it hides nobody (bushes do that).
 */
export class Grass {
  private mesh: THREE.InstancedMesh;
  private uniforms = { uTime: { value: 0 }, uCentre: { value: new THREE.Vector2() }, uRadius: { value: 1 } };
  private centre = new THREE.Vector2(1e9, 1e9);
  private readonly spacing: number;
  private readonly radius: number;
  private grassy: (x: number, z: number) => boolean;

  constructor(
    private world: World,
    map: MapData,
    quality: "medium" | "high",
  ) {
    this.radius = quality === "high" ? 55 : 40;
    this.spacing = quality === "high" ? 0.55 : 0.7;
    this.uniforms.uRadius.value = this.radius;
    const n = Math.ceil((Math.PI * this.radius * this.radius) / (this.spacing * this.spacing));
    this.mesh = new THREE.InstancedMesh(tuftGeometry(climateOf(map.climate).grass ?? [0x3d5024, 0x869a48]), this.material(), n);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.name = "grass";
    world.scene.add(this.mesh);
    this.grassy = grassTest(map);
  }

  private material(): THREE.Material {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    const u = this.uniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      // Both sides of a blade lit as the upward normal (no black backsides).
      shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize( vNormal );");
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
uniform float uTime;
uniform vec2 uCentre;
uniform float uRadius;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
{
  vec4 base = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // Shrink toward the edge of the patch (no popping as it's rebuilt).
  float edge = 1.0 - smoothstep(uRadius * 0.6, uRadius, distance(base.xz, uCentre));
  transformed *= edge;
  // Wind: blade tips sway, gusts roll across the field.
  float h = max(0.0, position.y);
  float gust = sin(base.x * 0.05 + uTime * 1.3) * 0.5 + sin(base.z * 0.07 + uTime * 0.9) * 0.5;
  float sway = (sin(uTime * 2.4 + base.x * 0.9 + base.z * 0.7) * 0.25 + gust * 0.45) * h * h * 1.6;
  transformed.x += sway;
  transformed.z += sway * 0.4;
}`,
        );
    };
    mat.customProgramCacheKey = () => "grass-tufts";
    return mat;
  }

  /** The grass test on a 2 m grid, remembered (it walks every road segment). */
  private cells = new Map<number, boolean>();
  private grassyCell(x: number, z: number): boolean {
    const cx = Math.floor(x / 2);
    const cz = Math.floor(z / 2);
    const key = cx * 100003 + cz;
    let v = this.cells.get(key);
    if (v === undefined) {
      if (this.cells.size > 400000) this.cells.clear();
      const px = cx * 2 + 1;
      const pz = cz * 2 + 1;
      v = this.grassy(px, pz) && this.world.waterDepth(px, pz) <= 0.05;
      this.cells.set(key, v);
    }
    return v;
  }

  /** Call each frame with the camera position (and the world clock for the wind). */
  update(cam: THREE.Vector3, time: number) {
    this.uniforms.uTime.value = time;
    const ground = this.world.terrainHeight(cam.x, cam.z);
    // From the air there's nothing to see at this scale.
    this.mesh.visible = cam.y - ground < 90;
    if (!this.mesh.visible) return;
    if (Math.hypot(cam.x - this.centre.x, cam.z - this.centre.y) < 6) return;
    this.centre.set(cam.x, cam.z);
    this.uniforms.uCentre.value.copy(this.centre);
    this.rebuild();
  }

  private rebuild() {
    const S = this.spacing;
    const R = this.radius;
    const cx = this.centre.x;
    const cz = this.centre.y;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    let k = 0;
    const max = this.mesh.instanceMatrix.count;
    for (let gx = Math.floor((cx - R) / S); gx <= Math.ceil((cx + R) / S); gx++) {
      for (let gz = Math.floor((cz - R) / S); gz <= Math.ceil((cz + R) / S); gz++) {
        // Jittered, world-anchored: the same tuft is always at the same spot.
        const h1 = hash(gx, gz);
        const h2 = hash(gz + 913, gx - 271);
        const x = (gx + h1) * S;
        const z = (gz + h2) * S;
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > R * R) continue;
        // Thinner in places: clumps and bare patches.
        const clump = valueNoise(x / 9, z / 9);
        if (h1 * 0.9 > clump + 0.25) continue;
        if (!this.grassyCell(x, z)) continue;
        if (k >= max) break;
        const y = this.world.terrainHeight(x, z);
        q.setFromAxisAngle(up, h2 * Math.PI * 2);
        const s = 0.7 + h1 * 0.7 + clump * 0.4;
        pos.set(x, y, z);
        scl.set(s, s * (0.8 + h2 * 0.5), s);
        m.compose(pos, q, scl);
        this.mesh.setMatrixAt(k, m);
        // Greener in the clumps, straw-tinged in the thin bits.
        col.setRGB(0.85 + h2 * 0.25 - clump * 0.1, 0.95 + h1 * 0.1, 0.8 + clump * 0.15);
        this.mesh.setColorAt(k, col);
        k++;
      }
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Six blades leaning out from a point, dark at the root, light at the tip. */
function tuftGeometry([rootC, tipC]: [number, number]): THREE.BufferGeometry {
  const pos: number[] = [];
  const colors: number[] = [];
  const root = new THREE.Color(rootC);
  const tip = new THREE.Color(tipC);
  const N = 6;
  for (let b = 0; b < N; b++) {
    const a = (b / N) * Math.PI * 2 + (b % 2) * 0.5;
    const lean = 0.08 + (b % 3) * 0.05;
    const w = 0.06;
    const h = 0.2 + ((b * 7) % 5) * 0.035;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    // Side to side across the blade (perpendicular to the lean).
    const px = -dz * w;
    const pz = dx * w;
    pos.push(-px, 0, -pz, px, 0, pz, dx * lean, h, dz * lean);
    colors.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  // Blades are lit as if facing up (no dark backsides).
  const n = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

/** Where grass grows on this map: not on sand, water, roads, the village, camps or runways. */
function grassTest(map: MapData): (x: number, z: number) => boolean {
  const roads = (map.roads ?? []).flatMap((r) => r.points.slice(1).map((p, i) => ({ a: r.points[i], b: p, half: r.width / 2 + 0.6 })));
  const runways = (map.airbases ?? []).map((a) => a.runway);
  const half = map.size / 2;
  return (x, z) => {
    if (Math.abs(x) > half || Math.abs(z) > half) return false;
    if (map.sea && seaDistance(map.sea, x, z) > -75) return false;
    if (map.town && Math.abs(x - map.town.x) < (map.town.halfWidth ?? 115) + 4 && Math.abs(z - map.town.z) < (map.town.halfLength ?? 115) + 4) return false;
    for (const c of map.camps ?? []) if (Math.abs(x - c.x) < 115 && Math.abs(z - c.z) < 95) return false;
    for (const r of runways) if (Math.abs(x - r.x) < r.width / 2 + 6 && Math.abs(z - r.z) < r.length / 2 + 10) return false;
    for (const w of map.water ?? []) if (Math.hypot(x - w.x, z - w.z) < w.r + 1) return false;
    for (const r of roads) {
      const [ax, az] = r.a;
      const [bx, bz] = r.b;
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < r.half) return false;
    }
    return true;
  };
}

function hash(x: number, z: number): number {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function valueNoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
