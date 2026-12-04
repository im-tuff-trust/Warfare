import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { GROUPS, type World } from "../core/World";
import type { Stance } from "../core/store";
import type { RoleId } from "../data/roles";
import type { AirstripData, TargetOrbit } from "../core/AirController";
import { buildCamp, type CampData } from "./camp";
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
  spawn: { pos: [number, number, number]; yaw: number };
  objects: MapObject[];
  dummies: DummySpawn[];
  vehicles?: VehicleSpawn[];
  airstrip?: AirstripData;
  targetPlanes?: TargetOrbit[];
  /** Trees (paratroopers landing in a canopy get hurt — README §6.1). */
  trees?: { x: number; z: number; r: number; h: number }[];
  water?: { x: number; z: number; r: number }[];
  /** Enemy objectives: no player drop zone inside these. */
  noDrop?: { x: number; z: number; r: number; label: string }[];
  /** AI paratrooper flights: where they come from and where they jump. */
  enemyDrops?: { from: [number, number]; dz: [number, number] }[];
  /** Each side's field camp: where its dead come back. */
  camps?: CampData[];
  /** AI infantry squads: each starts at its side's camp and holds this post. */
  npcs?: { team: 0 | 1; x: number; z: number; yaw: number; count: number; role?: RoleId }[];
  /** Hills and mountains (trimesh terrain on the flat ground). */
  mountains?: MountainData[];
  /** Sniper team firing positions to choose from. */
  sniperNests?: SniperNest[];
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
  const res = await fetch(`${import.meta.env.BASE_URL}maps/${id}/map.json`);
  if (!res.ok) throw new Error(`Failed to load map ${id}: ${res.status}`);
  return (await res.json()) as MapData;
}

function groundTexture(color: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  // Noise speckle for grass.
  for (let i = 0; i < 3000; i++) {
    const v = Math.random() * 40 - 20;
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 200 : 0},${Math.abs(v) / 400})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  // Faint 10 m grid lines to help judge distance on the test map.
  g.strokeStyle = "rgba(0,0,0,0.12)";
  g.lineWidth = 2;
  g.strokeRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function labelSprite(text: string): THREE.Sprite {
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
export function buildMap(world: World, map: MapData, quality: "low" | "medium" | "high"): CoverPoint[] {
  const scene = world.scene;

  // Sky
  const sky = new Sky();
  sky.scale.setScalar(9000);
  const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(200));
  const u = sky.material.uniforms;
  u["turbidity"].value = 8;
  u["rayleigh"].value = 2.0;
  u["mieCoefficient"].value = 0.005;
  u["mieDirectionalG"].value = 0.8;
  u["sunPosition"].value.copy(sun);
  scene.add(sky);
  // DESIGN-NOTE: fog pushed out for aircraft (M7); the ground war still fades past ~1 km.
  scene.fog = new THREE.Fog(0x9fb0bd, 400, 3200);

  // Lights
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x4a4630, 2.0));
  const dir = new THREE.DirectionalLight(0xfff1d6, 4.0);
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
  scene.add(dir);
  scene.add(dir.target);
  // Expose for following the player so shadows stay crisp near them.
  dir.name = "sun";

  // Ground
  const tex = groundTexture(map.groundColor);
  tex.repeat.set(map.size / 10, map.size / 10);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(map.size, map.size),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const gBody = world.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.physics.createCollider(
    RAPIER.ColliderDesc.cuboid(map.size / 2, 0.5, map.size / 2).setCollisionGroups(GROUPS.world),
    gBody,
  );

  // Mountains, and the height query everything that needs ground height uses.
  const mountains = map.mountains ?? [];
  for (const m of mountains) buildMountain(world, m, quality);
  world.terrainHeight = (x, z) => terrainHeight(mountains, x, z);

  // Trees: a trunk you collide with and a canopy you don't (instanced for the wood).
  const trees = map.trees ?? [];
  if (trees.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 1, 6).translate(0, 0.5, 0);
    const crownGeo = new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 }), trees.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0x2f4a24, roughness: 1 }), trees.length);
    const m = new THREE.Matrix4();
    trees.forEach((t, i) => {
      trunks.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, 0, t.z), new THREE.Quaternion(), new THREE.Vector3(1, t.h * 0.45, 1)));
      crowns.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.h * 0.3, t.z), new THREE.Quaternion(), new THREE.Vector3(t.r, t.h * 0.75, t.r)));
      const body = world.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, t.h * 0.25, t.z));
      world.physics.createCollider(RAPIER.ColliderDesc.cylinder(t.h * 0.25, 0.35).setCollisionGroups(GROUPS.world), body);
    });
    trunks.castShadow = crowns.castShadow = true;
    crowns.receiveShadow = true;
    scene.add(trunks, crowns);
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
  };

  // Objects
  const materials = new Map<string, THREE.Material>();
  const cover: CoverPoint[] = [];
  for (const o of map.objects) {
    let mat = materials.get(o.color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.95 });
      materials.set(o.color, mat);
    }
    const [w, h, d] = o.size;
    const bottom = o.atTop !== undefined ? o.atTop - h : o.pos[1];
    const centre = { x: o.pos[0], y: bottom + h / 2, z: o.pos[2] };
    world.addStaticBox(centre, { x: w, y: h, z: d }, mat, { rotY: o.rotY });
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
  return cover;
}
