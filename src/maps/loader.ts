import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GROUPS, type World } from "../core/World";
import { BALANCE } from "../config/balance";
import type { Stance } from "../core/store";
import type { RoleId } from "../data/roles";
import type { NationId } from "../data/nations";
import type { AirbaseData, AirstripData, TargetOrbit } from "../core/AirController";
import { buildCamp, type CampData } from "./camp";
import type { ObjectiveDef } from "../systems/objectives";
import { mapUrl, type MapId } from "../data/maps";
import { TownBuilder, type TownData } from "./town";
import { WaterMap, type CrossingData, type RiverData, type SeaData } from "./water";
import { buildSea } from "../render/sea";
import { climateOf, type Climate, type ClimateId } from "../data/climates";
import { metricBoxUvs, surfaceFor, surfaceMaterial } from "../render/surfaces";
import { buildMountain, terrainHeight, type MountainData, type SniperNest } from "./mountain";

export interface MapObject {
  type: "box";
  /** [x, bottomY, z] */
  pos: [number, number, number];
  size: [number, number, number];
  color: string;
  rotY?: number;
  /** Marks this object as cover for AI (used from M3). */
  cover?: boolean;
  label?: string;
  /** If set, the box's top sits at this height (e.g. door lintels). */
  atTop?: number;
}

export interface DummySpawn {
  pos: [number, number, number];
  yaw: number;
  stance?: Stance;
  moving?: { axis: "x" | "z"; range: number };
  /** If set, this dummy shoots back with its nation's weapon from this slot. */
  hostile?: "semiRifle" | "smg" | "lmg";
}

export interface MapData {
  id: string;
  name: string;
  size: number;
  groundColor: string;
  /** Colours of foliage, hills, sky haze and light (default temperate). */
  climate?: ClimateId;
  spawn: { pos: [number, number, number]; yaw: number };
  objects: MapObject[];
  dummies: DummySpawn[];
  vehicles?: VehicleSpawn[];
  airstrip?: AirstripData;
  /** Both sides' airbases: AI planes take off from them; their supply dumps can be destroyed. */
  airbases?: AirbaseData[];
  targetPlanes?: TargetOrbit[];
  /** Patrol orbits for friendly AI planes (default: over the near side of the enemy orbits). */
  friendlyPlanes?: TargetOrbit[];
  /** Trees (paratroopers landing in a canopy get hurt — README §6.1). */
  /** k: 0 = broadleaf (round crown), 1 = conifer. */
  trees?: { x: number; z: number; r: number; h: number; k?: number }[];
  /** Bushes: [x, z, radius]. Walk-through; lying in one hides you better. */
  bushes?: [number, number, number][];
  rivers?: RiverData[];
  crossings?: CrossingData[];
  water?: { x: number; z: number; r: number }[];
  /** Sea along one edge (boats and submarines), with each side's dock. */
  sea?: SeaData;
  /** Enemy objectives: no player drop zone inside these. */
  noDrop?: { x: number; z: number; r: number; label: string }[];
  /** AI paratrooper flights: where they come from and where they jump. */
  enemyDrops?: { from: [number, number]; dz: [number, number] }[];
  /** Each side's field camp: where its dead come back. */
  camps?: CampData[];
  /** Capture points (README §2). */
  objectives?: ObjectiveDef[];
  /** Dirt roads (visual only): centre-line points (x, z) and width. */
  roads?: { width: number; points: [number, number][] }[];
  /** Where paratroopers go if the chosen drop zone is refused on this map. */
  defaultDropZone?: [number, number];
  /** A town of enterable buildings (README §8). */
  town?: TownData;
  /** AI infantry squads: each starts at its side's camp and holds this post. */
  npcs?: { team: 0 | 1; x: number; z: number; yaw: number; count: number; role?: RoleId; side?: "attack" | "defend" }[];
  /**
   * Beach assault (Normandy): one side holds the coast, the other comes ashore in landing
   * craft. With it, `npcs` carry a side, which decides their team (see AssaultData).
   */
  assault?: AssaultData;
  /** Hills and mountains (trimesh terrain on the flat ground). */
  mountains?: MountainData[];
  /** Sniper team firing positions to choose from. */
  sniperNests?: SniperNest[];
}

export interface AssaultData {
  /** The nation that defends when it's in the battle; otherwise the enemy (team 1) defends. */
  defender: NationId;
  /** Landing craft run in from `start` to `beach` (x, z). */
  lanes: { start: [number, number]; beach: [number, number] }[];
  /** Where the attackers head once ashore (they keep to their posts after that). */
  exits: [number, number][];
  /** Where a defending player's squad starts. */
  defendSpawn: { pos: [number, number, number]; yaw: number };
}

export interface VehicleSpawn {
  /** 0 = player's side, 1 = enemy. */
  team: 0 | 1;
  /** Index into that nation's tank roster (wraps). Team 0 uses the player's chosen tank. */
  index?: number;
  pos: [number, number, number];
  yaw: number;
  /** Team 0 only: an AI-crewed friendly tank rather than the player's. */
  ai?: boolean;
  /** The side's self-propelled anti-aircraft gun rather than a tank from the roster. */
  aa?: boolean;
  /** The side's machine-gun tankette. */
  tankette?: boolean;
  /** AI crews drive here from `pos` (x, z) and face `postYaw`. */
  post?: [number, number];
  postYaw?: number;
}

export interface CoverPoint {
  position: THREE.Vector3;
  /** Half size of the cover object in XZ. */
  halfX: number;
  halfZ: number;
  height: number;
}

export async function fetchMap(id: string): Promise<MapData> {
  const res = await fetch(mapUrl(id as MapId));
  if (!res.ok) throw new Error(`Failed to load map ${id}: ${res.status}`);
  return (await res.json()) as MapData;
}

/** Seeded random so the ground looks the same every load. */
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Grass texture (one tile = 8 m): base colour with soft clumps of lighter and darker grass,
 * blades, a few dry and earthy specks. Tiles seamlessly (everything drawn wraps around the edges).
 */
function groundTexture(color: string): THREE.Texture {
  const N = 512;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  const base = new THREE.Color(color);
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, N, N);
  const rand = rng(1944);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const tint = (dh: number, ds: number, dl: number, a: number) => {
    const col = new THREE.Color().setHSL(hsl.h + dh, Math.max(0, hsl.s + ds), Math.max(0, hsl.l + dl));
    return `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${a})`;
  };
  /** Draw at (x, y) and at its wrapped copies so the tile is seamless. */
  const wrap = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) if (x + ox > -r && x + ox < N + r && y + oy > -r && y + oy < N + r) draw(x + ox, y + oy);
  };
  // Soft clumps.
  for (let i = 0; i < 260; i++) {
    const x = rand() * N;
    const y = rand() * N;
    const r = 10 + rand() * 38;
    const light = rand() < 0.5;
    const col = light ? tint(0.015 * rand(), 0.05, 0.05, 0.22) : tint(-0.01 * rand(), 0.02, -0.06, 0.25);
    wrap(x, y, r, (px, py) => {
      const grd = g.createRadialGradient(px, py, 0, px, py, r);
      grd.addColorStop(0, col);
      grd.addColorStop(1, col.replace(/[\d.]+\)$/, "0)"));
      g.fillStyle = grd;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  // Blades: short strokes, mostly upright-ish in texture space (it lies flat, so any direction).
  g.lineCap = "round";
  for (let i = 0; i < 9000; i++) {
    const x = rand() * N;
    const y = rand() * N;
    const a = rand() * Math.PI * 2;
    const len = 2 + rand() * 5;
    const k = rand();
    g.strokeStyle = k < 0.5 ? tint(0.02, 0.06, 0.04 + rand() * 0.04, 0.35) : k < 0.92 ? tint(-0.01, 0.03, -0.025 - rand() * 0.03, 0.3) : tint(-0.06, -0.08, 0.07, 0.35);
    g.lineWidth = 0.8 + rand() * 0.8;
    wrap(x, y, 8, (px, py) => {
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      g.stroke();
    });
  }
  // Bare earth and pebbles.
  for (let i = 0; i < 500; i++) {
    const x = rand() * N;
    const y = rand() * N;
    const r = 0.6 + rand() * 1.6;
    g.fillStyle = rand() < 0.6 ? "rgba(92,76,52,0.55)" : "rgba(150,142,120,0.45)";
    wrap(x, y, r, (px, py) => {
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      g.fill();
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Breaks up texture tiling over the open ground: world-space value noise at two scales (~180 m
 * meadows and ~35 m patches) tints the grass lighter, darker, drier or lusher.
 */
function addGroundVariation(mat: THREE.MeshStandardMaterial, cl: Climate) {
  const v3 = (c: number[]) => `vec3(${c.map((x) => x.toFixed(3)).join(", ")})`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGroundXZ;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vGroundXZ;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  float big = gNoise(vGroundXZ / 180.0);
  float mid = gNoise(vGroundXZ / 35.0 + 17.0);
  float fine = gNoise(vGroundXZ / 7.0 - 5.0);
  float v = big * 0.6 + mid * 0.3 + fine * 0.1;
  vec3 dry = ${v3(cl.dry)};
  vec3 lush = ${v3(cl.lush)};
  diffuseColor.rgb *= mix(lush, dry, smoothstep(0.25, 0.8, v)) * (0.92 + 0.16 * mid);
}`,
      );
  };
  mat.customProgramCacheKey = () => `ground-variation-${cl.lush.join()}-${cl.dry.join()}`;
}

/** Small deterministic random for building the foliage shapes. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Light and shade baked into foliage vertex colours: dark underneath and deep in the crown,
 * bright on the sunlit top (the instance colour then tints it per tree).
 */
function shadeFoliage(g: THREE.BufferGeometry, height: number, centre: THREE.Vector3) {
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const up = THREE.MathUtils.clamp(v.y / height, 0, 1);
    const out = THREE.MathUtils.clamp(Math.hypot(v.x - centre.x, v.z - centre.z) / 0.9, 0, 1);
    const k = 0.55 + up * 0.45 + out * 0.12;
    col[i * 3] = k * (0.95 + up * 0.1);
    col[i * 3 + 1] = k;
    col[i * 3 + 2] = k * (0.9 - up * 0.1);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

/**
 * A broadleaf crown (or a bush): `lumps` overlapping, slightly irregular clumps around a core,
 * fitting a unit sphere-ish volume from y = 0 to 1.
 */
function foliageGeometry(lumps: number, seed: number): THREE.BufferGeometry {
  const rand = seeded(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k <= lumps; k++) {
    const core = k === 0;
    const r = core ? 0.62 : 0.38 + rand() * 0.14;
    const a = (k / lumps) * Math.PI * 2 + rand() * 0.6;
    const out = core ? 0 : 0.42 + rand() * 0.1;
    const g = new THREE.IcosahedronGeometry(r, 1);
    // Roughen each clump so the facets don't read as a cut gem.
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      // A function of position only: faces sharing a corner move it alike (no cracks).
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const s = 1 + Math.sin(x * 13.1 + seed + k) * Math.cos(z * 11.7 + k) * 0.1 + Math.sin(y * 9.3 + k * 2.1) * 0.05;
      p.setXYZ(i, x * s, y * s * 0.9, z * s);
    }
    g.translate(Math.cos(a) * out, core ? 0.55 : 0.38 + rand() * 0.38, Math.sin(a) * out);
    g.deleteAttribute("uv");
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  merged.computeVertexNormals();
  shadeFoliage(merged, 1.05, new THREE.Vector3(0, 0.5, 0));
  return merged;
}

/** A conifer: three stacked tiers, each flaring at its base, from y = 0 to 1. */
function coniferGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    [1.0, 0.5, 0.0],
    [0.78, 0.42, 0.3],
    [0.52, 0.4, 0.6],
  ];
  tiers.forEach(([r, h, y], i) => {
    const g = new THREE.ConeGeometry(r, h, 9, 1).translate(0, y + h / 2, 0);
    g.rotateY(i * 0.35);
    g.deleteAttribute("uv");
    parts.push(g);
  });
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  shadeFoliage(merged, 1.0, new THREE.Vector3(0, 0.5, 0));
  return merged;
}

export function labelSprite(text: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 48;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(20,20,20,0.7)";
  g.fillRect(0, 0, 128, 48);
  g.fillStyle = "#f0e6c8";
  g.font = "bold 28px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 64, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set(2, 0.75, 1);
  return s;
}

/**
 * Builds the environment (sky, lights, ground, static objects) into the world.
 * Returns cover points for AI.
 */
/** Where the sun stands (elevation 40°, from the south-south-west). */
const SUN_DIR = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(200));

function makeSky(cl: Climate = climateOf(undefined)): Sky {
  const sky = new Sky();
  sky.name = "sky";
  sky.scale.setScalar(9000);
  const u = sky.material.uniforms;
  u["turbidity"].value = cl.turbidity;
  u["rayleigh"].value = cl.rayleigh;
  u["mieCoefficient"].value = 0.005;
  u["mieDirectionalG"].value = 0.8;
  u["sunPosition"].value.copy(SUN_DIR);
  return sky;
}

/**
 * The sky baked into a prefiltered environment map: image-based lighting and reflections for
 * every PBR material (metal hulls and armour pick up the sky; shadowed sides aren't flat).
 */
export function skyEnvironment(renderer: THREE.WebGLRenderer, climate?: string): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky(climateOf(climate)));
  // A dark lower half: the ground, so nothing is lit from below by the sky.
  const ground = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a3a26, side: THREE.BackSide }));
  envScene.add(ground);
  const rt = pmrem.fromScene(envScene, 0.02, 0.1, 10000);
  pmrem.dispose();
  ground.geometry.dispose();
  return rt.texture;
}

export function buildMap(world: World, map: MapData, quality: "low" | "medium" | "high"): CoverPoint[] {
  const scene = world.scene;

  // Sky
  const cl = climateOf(map.climate);
  const sky = makeSky(cl);
  const sun = SUN_DIR.clone();
  scene.add(sky);
  // DESIGN-NOTE: fog pushed out for aircraft (M7); the ground war still fades past ~1 km.
  // Its colour is the sky's haze at the horizon, so distant ground melts into the sky.
  scene.fog = new THREE.Fog(quality === "low" ? cl.fogLow : cl.fog, 450, 3200);

  // Lights: cool sky fill from above, warm bounce from the grass, warm sun. On medium/high the
  // sky's environment map (see skyEnvironment) lights everything too, so the fill is lower.
  scene.add(new THREE.HemisphereLight(cl.hemiSky, cl.hemiGround, quality === "low" ? 1.8 : BALANCE.render.skyFill));
  const dir = new THREE.DirectionalLight(cl.sun, cl.sunIntensity);
  dir.position.copy(sun).multiplyScalar(150);
  dir.castShadow = quality !== "low";
  const shadowSize = quality === "high" ? 4096 : 2048;
  dir.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = dir.shadow.camera;
  sc.left = sc.bottom = -120;
  sc.right = sc.top = 120;
  sc.near = 1;
  sc.far = 400;
  dir.shadow.bias = -0.0005;
  dir.shadow.normalBias = 0.03;
  // Soft-edged shadows (PCF radius).
  dir.shadow.radius = quality === "high" ? 2.5 : 1.5;
  // The direction the shadows fall, matching the sun in the sky (Game keeps the frustum on the player).
  dir.userData.toSun = sun.clone().normalize();
  scene.add(dir);
  scene.add(dir.target);
  // Expose for following the player so shadows stay crisp near them.
  dir.name = "sun";

  // Ground
  const tex = groundTexture(map.groundColor);
  tex.repeat.set(map.size / 8, map.size / 8);
  const groundMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
  addGroundVariation(groundMat, cl);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(map.size, map.size), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // The ground is an infinite plane (half-space). A single map-sized cuboid made every character
  // controller move ~20× slower (its contact queries scale badly with a 7 km box).
  const gBody = world.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.physics.createCollider(new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })).setCollisionGroups(GROUPS.world), gBody);

  // Mountains, and the height query everything that needs ground height uses.
  const mountains = map.mountains ?? [];
  for (const m of mountains) buildMountain(world, m, quality, cl);
  world.terrainHeight = (x, z) => terrainHeight(mountains, x, z);

  // Trees: a trunk you collide with and a crown you don't. Instanced per 500 m tile so tiles
  // out of view are culled (there are thousands of trees and bushes).
  const trees = map.trees ?? [];
  const TILE = 500;
  // Medium/high draw only cheap stand-ins at a distance (see foliage below), in bigger tiles.
  const FAR_TILE = quality === "low" ? TILE : 1000;
  const tiles = <T,>(items: readonly T[], at: (t: T) => [number, number], size = FAR_TILE) => {
    const out = new Map<string, T[]>();
    for (const it of items) {
      const [x, z] = at(it);
      const k = `${Math.floor(x / size)},${Math.floor(z / size)}`;
      (out.get(k) ?? out.set(k, []).get(k)!).push(it);
    }
    return [...out.values()];
  };
  const instanced = <T,>(geo: THREE.BufferGeometry, mat: THREE.Material, items: readonly T[], set: (m: THREE.Matrix4, c: THREE.Color, t: T) => void, shadow: boolean) => {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    items.forEach((t, i) => {
      c.set(0xffffff);
      set(m, c, t);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    // Never moves: skip its matrix work every frame (thousands of these).
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene.add(mesh);
    return mesh;
  };
  // Foliage LOD (perf): within foliageNearM of the camera crowns use the full clumped geometry;
  // beyond, a low-poly crown with the same baked shading and no shadow (bushes vanish past
  // bushFarM). The vertex shader collapses each instance in the layer it doesn't belong to, so
  // nothing is drawn twice; a tile's detailed layer is skipped entirely once it is out of range.
  const R = BALANCE.render;
  const NEAR_TILE = 125;
  const near: { mesh: THREE.InstancedMesh; x: number; z: number; r: number }[] = [];
  const lodUniforms = { uLodCam: { value: new THREE.Vector3(0, 0, 1e9) }, uLodR: { value: R.foliageNearM } };
  const lodMaterial = (base: THREE.MeshStandardMaterial, far: boolean, farCut = 1e9) => {
    const m = base.clone();
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, lodUniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uLodCam;\nuniform float uLodR;").replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  float lodD = distance((modelMatrix * instanceMatrix[3]).xz, uLodCam.xz);
  if (${far ? `lodD <= uLodR || lodD > ${farCut.toFixed(1)}` : "lodD > uLodR"}) transformed = vec3(0.0);
}
#endif`,
      );
    };
    m.customProgramCacheKey = () => `foliage-lod-${far ? "far" : "near"}-${farCut}`;
    return m;
  };
  const foliage = <T,>(richGeo: THREE.BufferGeometry, lowGeo: THREE.BufferGeometry, mats: [THREE.Material, THREE.Material], items: readonly T[], set: (m: THREE.Matrix4, c: THREE.Color, t: T) => void, shadow: boolean) => {
    // The detailed layer in small tiles, so little beyond the switch-over is sent at all.
    const m4 = new THREE.Matrix4();
    const sub = new Map<number, T[]>();
    for (const it of items) {
      set(m4.identity(), new THREE.Color(), it);
      const k = Math.floor(m4.elements[12] / NEAR_TILE) * 4096 + Math.floor(m4.elements[14] / NEAR_TILE);
      (sub.get(k) ?? sub.set(k, []).get(k)!).push(it);
    }
    for (const part of sub.values()) {
      const mesh = instanced(richGeo, mats[0], part, set, shadow);
      const s = mesh.boundingSphere!;
      near.push({ mesh, x: s.center.x, z: s.center.z, r: s.radius });
    }
    instanced(lowGeo, mats[1], items, set, false);
  };
  const UPY = new THREE.Vector3(0, 1, 0);
  const qa = new THREE.Quaternion();
  const rich = quality !== "low";
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 1, rich ? 7 : 5).translate(0, 0.5, 0);
  // Medium/high: clumped crowns with light and shade baked in (see foliageGeometry).
  const coniferGeo = rich ? coniferGeometry() : new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
  const broadGeo = rich ? foliageGeometry(4, 31) : new THREE.IcosahedronGeometry(1, 0).scale(1, 0.85, 1).translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, vertexColors: rich });
  const shadows = quality !== "low";
  // Low-poly stand-ins for the far layer (shaded like the full ones).
  const lowConifer = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
  const lowBroad = new THREE.IcosahedronGeometry(1, 0).scale(1, 0.6, 1).translate(0, 0.6, 0);
  shadeFoliage(lowConifer, 1.0, new THREE.Vector3(0, 0.5, 0));
  shadeFoliage(lowBroad, 1.05, new THREE.Vector3(0, 0.5, 0));
  const crownMats: [THREE.Material, THREE.Material] = [lodMaterial(crownMat, false), lodMaterial(crownMat, true)];
  /** Medium/high: near and far layers; low: one cheap layer as before. */
  const crowns = <T,>(geo: THREE.BufferGeometry, low: THREE.BufferGeometry, items: readonly T[], set: (m: THREE.Matrix4, c: THREE.Color, t: T) => void) => {
    if (rich) foliage(geo, low, crownMats, items, set, shadows);
    else instanced(geo, crownMat, items, set, shadows);
  };
  const lowTrunk = new THREE.CylinderGeometry(0.22, 0.35, 1, 4, 1, true).translate(0, 0.5, 0);
  const trunkMats: [THREE.Material, THREE.Material] = [lodMaterial(trunkMat, false), lodMaterial(trunkMat, true, R.trunkFarM)];
  type Tree = (typeof trees)[number];
  const setTrunk = (m: THREE.Matrix4, _c: THREE.Color, t: Tree) => m.compose(new THREE.Vector3(t.x, 0, t.z), qa.identity(), new THREE.Vector3(1, t.h * (t.k === 1 ? 0.45 : 0.55), 1));
  for (const tile of tiles(trees, (t) => [t.x, t.z])) {
    if (rich) foliage(trunkGeo, lowTrunk, trunkMats, tile, setTrunk, false);
    else instanced(trunkGeo, trunkMat, tile, setTrunk, false);
    const con = tile.filter((t) => t.k === 1);
    const brd = tile.filter((t) => t.k !== 1);
    if (con.length)
      crowns(coniferGeo, lowConifer, con, (m, c, t) => {
        m.compose(new THREE.Vector3(t.x, t.h * 0.3, t.z), qa.identity(), new THREE.Vector3(t.r, t.h * 0.75, t.r));
        c.setHSL(cl.conifer[0] + ((t.x * 7 + t.z) & 7) / 300, cl.conifer[1], cl.conifer[2] + ((t.x + t.z * 3) & 7) / 250);
      });
    if (brd.length)
      crowns(broadGeo, lowBroad, brd, (m, c, t) => {
        const r = t.r * 1.1;
        m.compose(new THREE.Vector3(t.x, t.h * 0.45, t.z), qa.setFromAxisAngle(UPY, t.x), new THREE.Vector3(r, t.h * 0.55, r));
        c.setHSL(cl.broad[0] + ((t.x * 3 + t.z) & 7) / 200, cl.broad[1], cl.broad[2] + ((t.x * 5 + t.z) & 7) / 160);
      });
  }
  for (const t of trees) {
    world.addStaticCylinder({ x: t.x, y: t.h * 0.25, z: t.z }, t.h * 0.25, 0.35);
  }

  // Bushes: no collider, but they hide you (World.inBush).
  const bushes = map.bushes ?? [];
  if (bushes.length) {
    const geo = rich ? foliageGeometry(3, 7).scale(1, 0.8, 1).translate(0, -0.05, 0) : new THREE.IcosahedronGeometry(1, 0).scale(1, 0.7, 1).translate(0, 0.4, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, vertexColors: rich });
    const lowBush = new THREE.IcosahedronGeometry(1, 0).scale(1, 0.75, 1).translate(0, 0.3, 0);
    shadeFoliage(lowBush, 1.0, new THREE.Vector3(0, 0.4, 0));
    const bushMats: [THREE.Material, THREE.Material] = [lodMaterial(mat, false), lodMaterial(mat, true, R.bushFarM)];
    const setBush = (m: THREE.Matrix4, c: THREE.Color, [x, z, r]: [number, number, number]) => {
      m.compose(new THREE.Vector3(x, 0, z), qa.setFromAxisAngle(UPY, x * 0.37 + z), new THREE.Vector3(r, r * (0.8 + (Math.abs(x + z) % 5) / 10), r * 0.9));
      c.setHSL(cl.bush[0] + (Math.abs(x * 3 + z) % 11) / 220, cl.bush[1], cl.bush[2] + (Math.abs(x + z * 7) % 9) / 120);
    };
    for (const tile of tiles(bushes, (b) => [b[0], b[1]]))
      if (rich) foliage(geo, lowBush, bushMats, tile, setBush, quality === "high");
      else instanced(geo, mat, tile, setBush, false);
    // Grid of bushes for the hide check.
    // Numeric cell keys: this is asked for every candidate target an AI soldier weighs up.
    const grid = new Map<number, [number, number, number][]>();
    const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
    for (const b of bushes) {
      const k = key(Math.floor(b[0] / 10), Math.floor(b[1] / 10));
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(b);
    }
    world.inBush = (x, z) => {
      const cx = Math.floor(x / 10);
      const cz = Math.floor(z / 10);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const cell = grid.get(key(cx + i, cz + j));
          if (cell) for (const [bx, bz, r] of cell) if ((x - bx) ** 2 + (z - bz) ** 2 < r * r) return true;
        }
      return false;
    };
  }

  // Foliage LOD: each render, move the switch-over point to the camera and skip detailed tiles
  // that are wholly out of range.
  if (near.length) {
    const prev = scene.onBeforeRender;
    const cam = new THREE.Vector3();
    scene.onBeforeRender = (...args) => {
      prev.apply(scene, args);
      const camera = args[2];
      camera.getWorldPosition(cam);
      lodUniforms.uLodCam.value.copy(cam);
      const reach = lodUniforms.uLodR.value;
      for (const t of near) t.mesh.visible = Math.hypot(t.x - cam.x, t.z - cam.z) - t.r < reach;
    };
  }

  // Roads: packed-earth ribbons with a grassy crown down the middle, flush with the ground.
  if (map.roads?.length) {
    const dirt = new THREE.MeshStandardMaterial({ color: 0x7a6a4c, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
    const crown = new THREE.MeshStandardMaterial({ color: 0x5f6a3c, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const road of map.roads) {
      for (const [mat, half, y] of [
        [dirt, road.width / 2, 0.03],
        [crown, road.width * 0.08, 0.035],
      ] as const) {
        const pos: number[] = [];
        const idx: number[] = [];
        const pts = road.points;
        pts.forEach(([x, z], i) => {
          const [px, pz] = pts[Math.max(0, i - 1)];
          const [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
          const l = Math.hypot(nx - px, nz - pz) || 1;
          const ox = (-(nz - pz) / l) * half;
          const oz = ((nx - px) / l) * half;
          pos.push(x + ox, y, z + oz, x - ox, y, z - oz);
          if (i > 0) idx.push((i - 1) * 2, i * 2, (i - 1) * 2 + 1, (i - 1) * 2 + 1, i * 2, i * 2 + 1);
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        const mesh = new THREE.Mesh(g, mat);
        mesh.material.side = THREE.DoubleSide;
        mesh.receiveShadow = true;
        scene.add(mesh);
      }
    }
  }

  // Rivers: water ribbon over muddy banks; bridges get a plank deck.
  const waterMap = new WaterMap(map.rivers ?? [], map.water ?? [], map.crossings ?? [], map.sea ?? null);
  world.waterDepth = (x, z) => waterMap.depth(x, z);
  if (map.sea) buildSea(world, map.sea, map.size);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x3b5a60, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -2 });
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x5a4c34, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const { river, pts } of waterMap.samples) {
    for (const [mat, half, y] of [
      [bankMat, river.width / 2 + 3, 0.02],
      [waterMat, river.width / 2, 0.06],
    ] as const) {
      const pos: number[] = [];
      const idx: number[] = [];
      pts.forEach((p, i) => {
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pts.length - 1, i + 1)];
        const dx = next.x - prev.x;
        const dz = next.y - prev.y;
        const l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l;
        const nz = dx / l;
        pos.push(p.x + nx * half, y, p.y + nz * half, p.x - nx * half, y, p.y - nz * half);
        if (i > 0) idx.push((i - 1) * 2, i * 2, (i - 1) * 2 + 1, (i - 1) * 2 + 1, i * 2, i * 2 + 1);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, mat);
      mesh.material.side = THREE.DoubleSide;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
  const plank = new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.95 });
  for (const c of map.crossings ?? []) {
    if (c.kind !== "bridge") continue;
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    g.rotation.y = c.yaw ?? 0;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(c.r * 1.3, 0.12, c.r * 3.4), plank);
    deck.position.y = 0.08;
    deck.receiveShadow = true;
    g.add(deck);
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.9, c.r * 3.4), plank);
      rail.position.set(sx * c.r * 0.65, 0.5, 0);
      rail.castShadow = true;
      g.add(rail);
    }
    scene.add(g);
  }

  for (const w of map.water ?? []) {
    const pond = new THREE.Mesh(
      new THREE.CircleGeometry(w.r, 40),
      new THREE.MeshStandardMaterial({ color: 0x3d5a66, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.9 }),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(w.x, 0.04, w.z);
    scene.add(pond);
  }
  world.hazards = {
    trees: trees.map((t) => ({ x: t.x, z: t.z, r: t.r, h: t.h })),
    water: (map.water ?? []).map((w) => ({ ...w })),
    waterDepth: (x: number, z: number) => waterMap.depth(x, z),
  };

  // Objects
  const materials = new Map<string, THREE.Material>();
  const cover: CoverPoint[] = [];
  for (const o of map.objects) {
    const [w, h, d] = o.size;
    // Medium/high: a surface for what the box is (hedge, sandbags, stone…); low: flat colour.
    const kind = rich ? surfaceFor(o.color, o.size) : null;
    let mat = kind ? surfaceMaterial(o.color, kind) : materials.get(o.color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.95 });
      materials.set(o.color, mat);
    }
    const bottom = o.atTop !== undefined ? o.atTop - h : o.pos[1];
    const centre = { x: o.pos[0], y: bottom + h / 2, z: o.pos[2] };
    const mesh = world.addStaticBox(centre, { x: w, y: h, z: d }, mat, { rotY: o.rotY });
    // Texture in metres, offset per box so neighbours don't repeat in step.
    if (kind) metricBoxUvs(mesh.geometry, w, h, d, kind, (Math.abs(centre.x * 0.37 + centre.z * 0.71) % 1));
    if (o.label) {
      const s = labelSprite(o.label);
      s.position.set(centre.x, bottom + h + 0.6, centre.z);
      scene.add(s);
    }
    if (o.cover) {
      cover.push({ position: new THREE.Vector3(centre.x, bottom, centre.z), halfX: w / 2, halfZ: d / 2, height: h });
    }
  }
  for (const c of map.camps ?? []) cover.push(...buildCamp(world, c, labelSprite));
  if (map.town) {
    const town = new TownBuilder(map.town).build();
    town.addTo(world);
    world.houses = town.destructible;
    cover.push(...town.cover);
    if (map.town.name) {
      const s = labelSprite(map.town.name);
      s.position.set(map.town.x, 14, map.town.z + (map.town.halfLength ?? 115) + 4);
      scene.add(s);
    }
  }
  // The caller adds the headquarters, then calls world.finishStatics() (README §12.5).
  return cover;
}
