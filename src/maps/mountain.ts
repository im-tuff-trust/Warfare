import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { GROUPS, type World } from "../core/World";
import { climateOf, type Climate } from "../data/climates";

/** A hill or mountain on the flat map: a ridged peak with a trimesh collider (README §8). */
export interface MountainData {
  x: number;
  z: number;
  /** Footprint radius, m. */
  r: number;
  /** Peak height, m. */
  h: number;
  seed: number;
  label?: string;
}

/** A sniper's firing position: a spawn point to choose in the deploy menu. */
export interface SniperNest {
  x: number;
  z: number;
  /** Facing (radians, 0 = -Z). */
  yaw: number;
  label: string;
}

/** Terrain height of one mountain at (x, z); 0 outside its footprint. */
export function mountainHeight(m: MountainData, x: number, z: number): number {
  const dx = x - m.x;
  const dz = z - m.z;
  const d = Math.hypot(dx, dz) / m.r;
  if (d >= 1) return 0;
  const base = Math.pow(Math.cos(d * Math.PI) * 0.5 + 0.5, 1.25);
  const s = m.seed;
  // Ridges and gullies, strongest on the upper slopes; a second, lower summit. Big mountains
  // stretch the ridges with their size (fixed-metre ridges combed them into stripes).
  const k = m.r > 250 ? 220 / m.r : 1;
  const ex = dx * k;
  const ez = dz * k;
  const ridges = 0.14 * Math.sin(ex * 0.035 + s) * Math.cos(ez * 0.031 + s * 2) + 0.07 * Math.sin(ex * 0.083 - ez * 0.061 + s * 3) + 0.035 * Math.sin(ex * 0.19 + ez * 0.17 + s);
  const shoulder = 0.35 * Math.exp(-((dx - m.r * 0.35) ** 2 + (dz + m.r * 0.2) ** 2) / (m.r * m.r * 0.04));
  return m.h * base * (1 + ridges * base) + m.h * shoulder * base;
}

/** Ground height at (x, z) over every mountain on the map. */
export function terrainHeight(ms: readonly MountainData[], x: number, z: number): number {
  let h = 0;
  for (const m of ms) h = Math.max(h, mountainHeight(m, x, z));
  return h;
}

/** Build a mountain mesh (grass to rock by height and slope) and its collider. */
export function buildMountain(world: World, m: MountainData, quality: "low" | "medium" | "high", cl: Climate = climateOf(undefined)) {
  const seg = quality === "low" ? 60 : 96;
  const geo = new THREE.PlaneGeometry(m.r * 2, m.r * 2, seg, seg).rotateX(-Math.PI / 2);
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, mountainHeight(m, m.x + p.getX(i), m.z + p.getZ(i)) - 0.05);
  geo.computeVertexNormals();
  const n = geo.getAttribute("normal");
  const colors = new Float32Array(p.count * 3);
  const [grass, dry, rock, scree] = cl.hill.map((h) => new THREE.Color(h));
  const snow = new THREE.Color(cl.snow);
  const c = new THREE.Color();
  let seed = m.seed * 977 + 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / m.h;
    const steep = 1 - n.getY(i);
    c.copy(grass).lerp(dry, Math.min(1, y * 1.4));
    c.lerp(rock, Math.min(1, Math.max(0, steep * 2.6 - 0.25 + y * 0.4)));
    if (y > 0.85) c.lerp(scree, (y - 0.85) * 4);
    // Snow lies above the snow line, except on the steepest rock faces.
    if (y > cl.snowLine) c.lerp(snow, Math.min(1, (y - cl.snowLine) * 6) * Math.max(0, 1 - steep * 2.2));
    c.multiplyScalar(0.9 + rnd() * 0.2);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  mesh.position.set(m.x, 0, m.z);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  world.scene.add(mesh);

  // Collider from the same surface.
  const verts = new Float32Array(p.array as Float32Array);
  const idx = new Uint32Array(geo.index!.array as ArrayLike<number>);
  const body = world.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(m.x, 0, m.z));
  world.physics.createCollider(RAPIER.ColliderDesc.trimesh(verts, idx).setCollisionGroups(GROUPS.world), body);

  // Pines on the lower slopes, rocks higher up.
  const pines: THREE.Matrix4[] = [];
  const rocks: THREE.Matrix4[] = [];
  const mx = new THREE.Matrix4();
  // More trees and rocks on bigger mountains (by footprint area).
  const nScatter = Math.round(260 * Math.max(1, (m.r / 200) ** 2));
  for (let i = 0; i < nScatter; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * m.r * 0.92;
    const x = m.x + Math.cos(a) * d;
    const z = m.z + Math.sin(a) * d;
    const y = mountainHeight(m, x, z);
    if (y / m.h < 0.55 && rnd() < 0.75) {
      const s = 0.8 + rnd() * 0.7;
      pines.push(mx.clone().compose(new THREE.Vector3(x, y - 0.3, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
    } else if (y / m.h > 0.35) {
      const s = 0.6 + rnd() * 1.8;
      rocks.push(mx.clone().compose(new THREE.Vector3(x, y - s * 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd())), new THREE.Vector3(s * 1.3, s, s)));
    }
  }
  if (pines.length) {
    const trunk = new THREE.CylinderGeometry(0.15, 0.25, 3, 5).translate(0, 1.5, 0);
    const crown = new THREE.ConeGeometry(1.8, 7, 7).translate(0, 5.5, 0);
    const tm = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 }), pines.length);
    const cm = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: cl.pine, roughness: 1 }), pines.length);
    pines.forEach((m4, i) => {
      tm.setMatrixAt(i, m4);
      cm.setMatrixAt(i, m4);
    });
    cm.castShadow = true;
    world.scene.add(tm, cm);
  }
  if (rocks.length) {
    const rm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x7d786e, roughness: 1, flatShading: true }), rocks.length);
    rocks.forEach((m4, i) => rm.setMatrixAt(i, m4));
    rm.castShadow = rm.receiveShadow = true;
    world.scene.add(rm);
  }
}
