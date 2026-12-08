import RAPIER from "@dimforge/rapier3d-compat";
import type { TownHouse } from "../maps/town";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BALANCE } from "../config/balance";
import type { HitZone, HitResult } from "../systems/damage";

/**
 * Collision groups. Rapier packs membership (upper 16 bits) and filter (lower 16 bits).
 */
export const Group = {
  WORLD: 0,
  MOVER: 1,
  HITBOX: 2,
  RAY: 3,
} as const;

export function groups(membership: number[], filter: number[]): number {
  let m = 0;
  let f = 0;
  for (const g of membership) m |= 1 << g;
  for (const g of filter) f |= 1 << g;
  return (m << 16) | f;
}

export const GROUPS = {
  world: groups([Group.WORLD], [Group.WORLD, Group.MOVER, Group.HITBOX, Group.RAY]),
  mover: groups([Group.MOVER], [Group.WORLD, Group.MOVER]),
  hitbox: groups([Group.HITBOX], [Group.RAY]),
  bulletQuery: groups([Group.RAY], [Group.WORLD, Group.HITBOX]),
  cameraQuery: groups([Group.RAY], [Group.WORLD]),
  moverQuery: groups([Group.MOVER], [Group.WORLD, Group.MOVER]),
};

export type ArmorPart = "hull" | "turret";
export type ArmorFacing = "front" | "side" | "rear" | "top";
export type ArmorOutcome = "ricochet" | "penetrated" | "blocked";

/** A projectile striking an armoured part. Directions/points are world space. */
export interface ArmorHit {
  part: ArmorPart;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  dir: THREE.Vector3;
  distance: number;
  /** Penetration before distance loss (mm). */
  penetrationMm: number;
  /** HEAT rockets don't lose penetration with range. */
  heat: boolean;
  /** Extra penetration loss per 100 m (APCR). */
  extraLossPer100m?: number;
  damage: number;
  attackerId: number;
  /** HE: bursts inside on penetration, and can wreck tracks even when it does not. */
  splashRadiusM?: number;
  /** Infantry anti-tank weapon (rocket launcher, anti-tank rifle): punches through any armour. */
  antiTank?: boolean;
}

export interface ArmorResult {
  outcome: ArmorOutcome;
  facing: ArmorFacing;
  armorMm: number;
  effectiveArmorMm: number;
  penetrationMm: number;
  angleDeg: number;
  killed: boolean;
  /** Crew and components knocked out by this hit (shot banner). */
  knockedOut?: string[];
}

/** Anything that can be hit by bullets and explosions. */
export interface Damageable {
  readonly id: number;
  readonly team: number;
  readonly label: string;
  isAlive(): boolean;
  applyHit(zone: HitZone, damage: number, attackerId: number): HitResult | null;
  applyExplosion(damage: number, attackerId: number): boolean;
  /** World position of the centre of mass, for splash damage. */
  centre(out: THREE.Vector3): THREE.Vector3;
  /** Long targets (ships): distance from a blast to the nearest point of the hull, used instead of the centre. */
  blastDistance?(at: THREE.Vector3): number;
  /** Multiplier on suppression this entity's shots cause (role-based). */
  readonly suppressionMult?: number;
  /** Optional: receives suppression from near misses. */
  addSuppression?(amount: number, from: THREE.Vector3, time: number): void;
  /** Optional: told where a hit came from. */
  noteThreat?(from: THREE.Vector3, time: number): void;
  /** Vehicles: infantry AI ignores them as small-arms targets. */
  readonly isVehicle?: boolean;
  /** Best point to shoot at (e.g. an exposed tank commander). Defaults to centre(). */
  aimPoint?(out: THREE.Vector3): THREE.Vector3;
  /** Armoured targets: a rifle-calibre round chipping the outside (tracks; more for snipers). Returns what it hurt. */
  applySmallArmsHit?(point: THREE.Vector3, attackerId: number, sniper: boolean): string | null;
  /** Armoured targets: resolve a projectile hitting an armour part. */
  applyArmorHit?(hit: ArmorHit): ArmorResult;
  /** Aircraft: a round hitting a component. Returns true if it destroyed the aircraft. */
  applyComponentHit?(component: string, damage: number, attackerId: number, penetrationMm: number): boolean;
  /** Hit by an incendiary round (and damaged): may catch fire. `component` for aircraft and boats. */
  incendiaryHit?(attackerId: number, component?: string): void;
  /** Aircraft are not ground targets for infantry AI. */
  readonly isAircraft?: boolean;
}

export interface HitboxRef {
  owner: Damageable;
  /** Infantry body zone, or… */
  zone?: HitZone;
  /** …an armour part of a vehicle, or… */
  part?: ArmorPart;
  /** …an aircraft component. */
  component?: string;
}

export interface RayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  hitbox?: HitboxRef;
  collider: RAPIER.Collider;
}

let nextEntityId = 1;
export function newEntityId(): number {
  return nextEntityId++;
}

/**
 * Owns the Three.js scene, the Rapier physics world, and the registry that maps hitbox colliders
 * back to game entities.
 */
export class World {
  readonly scene = new THREE.Scene();
  readonly physics: RAPIER.World;
  private hitboxes = new Map<number, HitboxRef>();
  private damageables = new Set<Damageable>();
  time = 0;
  /** Ground height at (x, z): 0 on the flat, more on hills (set by the map loader). */
  terrainHeight: (x: number, z: number) => number = () => 0;
  /** Houses that can be knocked down (the town's; see systems/buildings.ts). */
  houses: TownHouse[] = [];
  /** How far men can see at a point (weather, night, flares): multiplies spotting range. */
  visibilityAt: (p: THREE.Vector3) => number = () => 1;
  /** A side's morale (1 normal; lower after its general falls). Set by the Game. */
  morale: (team: number) => number = () => 1;
  /** Landing hazards for paratroopers (README §6.1). */
  hazards: {
    trees: { x: number; z: number; r: number; h: number }[];
    water: { x: number; z: number; r: number }[];
    waterDepth?: (x: number, z: number) => number;
  } = { trees: [], water: [] };

  /** Water depth at (x, z) (rivers, ponds; 0 on land, bridges). Set by the map loader. */
  waterDepth: (x: number, z: number) => number = () => 0;
  /** Is (x, z) inside a bush? Set by the map loader. */
  inBush: (x: number, z: number) => boolean = () => false;

  hazardAt(x: number, z: number): "tree" | "water" | null {
    if (this.waterDepth(x, z) > 0.8) return "water";
    for (const w of this.hazards.water) if (Math.hypot(x - w.x, z - w.z) < w.r) return "water";
    for (const t of this.hazards.trees) if (Math.hypot(x - t.x, z - t.z) < t.r * 0.8) return "tree";
    return null;
  }

  constructor() {
    this.physics = new RAPIER.World({ x: 0, y: BALANCE.physics.gravity, z: 0 });
    this.physics.timestep = 1 / BALANCE.physics.fixedStepHz;
  }

  registerHitbox(collider: RAPIER.Collider, ref: HitboxRef) {
    this.hitboxes.set(collider.handle, ref);
  }

  unregisterHitbox(collider: RAPIER.Collider) {
    this.hitboxes.delete(collider.handle);
  }

  /** Smoke screens that block sight (not bullets). */
  private smokes: { pos: THREE.Vector3; radius: number; until: number }[] = [];

  addSmoke(pos: THREE.Vector3, radius: number, durationSec: number) {
    this.smokes.push({ pos: pos.clone(), radius, until: this.time + durationSec });
  }

  /** True if smoke hides `b` from `a`. */
  smokeBlocks(a: THREE.Vector3, b: THREE.Vector3): boolean {
    if (this.smokes.length === 0) return false;
    this.smokes = this.smokes.filter((s) => s.until > this.time);
    const ab = b.clone().sub(a);
    const len2 = ab.lengthSq();
    for (const s of this.smokes) {
      const t = len2 > 0 ? Math.max(0, Math.min(1, s.pos.clone().sub(a).dot(ab) / len2)) : 0;
      const closest = a.clone().addScaledVector(ab, t);
      if (closest.distanceTo(s.pos) < s.radius) return true;
    }
    return false;
  }

  addDamageable(d: Damageable) {
    this.damageables.add(d);
  }

  removeDamageable(d: Damageable) {
    this.damageables.delete(d);
  }

  allDamageables(): Iterable<Damageable> {
    return this.damageables;
  }

  /** Cast a bullet/visibility ray. `excludeBody` skips the shooter's own hitboxes. */
  raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    queryGroups: number = GROUPS.bulletQuery,
    exclude?: { body?: RAPIER.RigidBody; owner?: Damageable; others?: readonly Damageable[] },
  ): RayHit | null {
    const ray = new RAPIER.Ray(origin, dir);
    const skip = exclude?.owner || exclude?.others?.length ? [exclude.owner, ...(exclude.others ?? [])] : null;
    const predicate = skip
      ? (c: RAPIER.Collider) => {
          const o = this.hitboxes.get(c.handle)?.owner;
          return !o || !skip.includes(o);
        }
      : undefined;
    const hit = this.physics.castRayAndGetNormal(
      ray,
      maxDist,
      true,
      undefined,
      queryGroups,
      undefined,
      exclude?.body,
      predicate,
    );
    if (!hit) return null;
    const p = ray.pointAt(hit.timeOfImpact);
    return {
      point: new THREE.Vector3(p.x, p.y, p.z),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      distance: hit.timeOfImpact,
      hitbox: this.hitboxes.get(hit.collider.handle),
      collider: hit.collider,
    };
  }

  step(dt: number) {
    this.time += dt;
    this.physics.step();
  }

  /** Add a static axis-aligned box to physics + scene. */
  addStaticBox(
    pos: THREE.Vector3Like,
    size: THREE.Vector3Like,
    material: THREE.Material,
    opts: { rotY?: number; castShadow?: boolean; receiveShadow?: boolean } = {},
  ): THREE.Mesh {
    const geo = new THREE.BoxGeometry(size.x, size.y, size.z);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.y = opts.rotY ?? 0;
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    this.scene.add(mesh);

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, opts.rotY ?? 0, 0));
    this.addStaticCuboid(pos, { x: size.x / 2, y: size.y / 2, z: size.z / 2 }, q);
    return mesh;
  }

  // ── Static collision batching ─────────────────────────────────────────
  //
  // Rapier's step cost grows with the number of colliders, moving or not: 20,000 static boxes
  // (the town, trees, camps) cost ~7 ms a step, more than the whole frame budget at 60 Hz
  // (README §12.5). So static solids are collected here and baked into a few trimeshes, which
  // step in microseconds and answer the same ray casts and character-controller sweeps.

  private staticChunks = new Map<string, { verts: number[]; idx: number[] }>();
  private staticsBaked = false;
  private static readonly BOX = new THREE.BoxGeometry(2, 2, 2);
  private static readonly CYL = new THREE.CylinderGeometry(1, 1, 2, 8);
  private static readonly CHUNK_M = 600;

  /** A static solid box (half extents, optional rotation): batched until bakeStatics(). */
  addStaticCuboid(center: THREE.Vector3Like, half: THREE.Vector3Like, rotation?: THREE.Quaternion) {
    if (this.staticsBaked) {
      const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z).setRotation(rotation ?? new THREE.Quaternion()));
      this.physics.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setCollisionGroups(GROUPS.world), body);
      return;
    }
    this.addTemplate(World.BOX, center, half, rotation);
  }

  /**
   * Solid boxes that can be taken away later (a house that can be knocked down): one fixed body
   * with a single trimesh collider, which steps as cheaply as the baked statics. Returns the body.
   */
  addRemovableSolid(boxes: { c: THREE.Vector3Like; h: THREE.Vector3Like; q?: THREE.Quaternion }[]): RAPIER.RigidBody | null {
    if (!boxes.length) return null;
    const verts: number[] = [];
    const idx: number[] = [];
    const p = World.BOX.attributes.position;
    const ix = World.BOX.index!;
    const v = new THREE.Vector3();
    for (const b of boxes) {
      const base = verts.length / 3;
      for (let i = 0; i < p.count; i++) {
        v.set(p.getX(i) * b.h.x, p.getY(i) * b.h.y, p.getZ(i) * b.h.z);
        if (b.q) v.applyQuaternion(b.q);
        verts.push(v.x + b.c.x, v.y + b.c.y, v.z + b.c.z);
      }
      for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    }
    const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.physics.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx)).setCollisionGroups(GROUPS.world), body);
    return body;
  }

  /** Take away a removable solid (see addRemovableSolid). */
  removeSolid(body: RAPIER.RigidBody | null) {
    if (body) this.physics.removeRigidBody(body);
  }

  /** A static upright cylinder (tree trunks, posts): batched until bakeStatics(). */
  addStaticCylinder(center: THREE.Vector3Like, halfHeight: number, radius: number) {
    if (this.staticsBaked) {
      const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z));
      this.physics.createCollider(RAPIER.ColliderDesc.cylinder(halfHeight, radius).setCollisionGroups(GROUPS.world), body);
      return;
    }
    this.addTemplate(World.CYL, center, { x: radius, y: halfHeight, z: radius });
  }

  private addTemplate(tpl: THREE.BufferGeometry, c: THREE.Vector3Like, scale: THREE.Vector3Like, rot?: THREE.Quaternion) {
    const key = `${Math.floor(c.x / World.CHUNK_M)},${Math.floor(c.z / World.CHUNK_M)}`;
    let ch = this.staticChunks.get(key);
    if (!ch) this.staticChunks.set(key, (ch = { verts: [], idx: [] }));
    const p = tpl.attributes.position;
    const base = ch.verts.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i) * scale.x, p.getY(i) * scale.y, p.getZ(i) * scale.z);
      if (rot) v.applyQuaternion(rot);
      ch.verts.push(v.x + c.x, v.y + c.y, v.z + c.z);
    }
    const ix = tpl.index!;
    for (let i = 0; i < ix.count; i++) ch.idx.push(base + ix.getX(i));
  }

  /**
   * Done placing the map: bake the colliders, then merge loose static meshes (sandbags, crates,
   * tent poles, map objects) added since `before` was taken that share a material into one mesh per 250 m tile. Each was its own
   * draw call, twice over with shadows. Named meshes and anything with children are left alone.
   */
  finishStatics(before: ReadonlySet<THREE.Object3D>) {
    this.bakeStatics();
    const TILE = 250;
    const groups = new Map<string, THREE.Mesh[]>();
    for (const o of this.scene.children) {
      const m = o as THREE.Mesh;
      // (InstancedMesh reports type "Mesh" too: its instances would be lost.)
      if (before.has(o) || !m.isMesh || m.type !== "Mesh" || (m as THREE.InstancedMesh).isInstancedMesh || m.name || m.children.length || Array.isArray(m.material)) continue;
      const mat = m.material as THREE.Material;
      if (mat.transparent) continue;
      const attrs = Object.keys(m.geometry.attributes).sort().join(",");
      const key = `${mat.uuid}|${m.castShadow}|${m.receiveShadow}|${attrs}|${!!m.geometry.index}|${Math.floor(m.position.x / TILE)},${Math.floor(m.position.z / TILE)}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        m.updateMatrix();
        return m.geometry.clone().applyMatrix4(m.matrix);
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const out = new THREE.Mesh(merged, list[0].material);
      out.castShadow = list[0].castShadow;
      out.receiveShadow = list[0].receiveShadow;
      out.matrixAutoUpdate = false;
      for (const m of list) {
        this.scene.remove(m);
        m.geometry.dispose();
      }
      for (const g of geos) g.dispose();
      this.scene.add(out);
    }
  }

  /** Turn everything batched so far into trimesh colliders. Later statics get their own colliders. */
  bakeStatics() {
    if (this.staticsBaked) return;
    this.staticsBaked = true;
    const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const ch of this.staticChunks.values()) {
      if (!ch.idx.length) continue;
      const desc = RAPIER.ColliderDesc.trimesh(new Float32Array(ch.verts), new Uint32Array(ch.idx), RAPIER.TriMeshFlags.ORIENTED);
      this.physics.createCollider(desc.setCollisionGroups(GROUPS.world), body);
    }
    this.staticChunks.clear();
  }
}
