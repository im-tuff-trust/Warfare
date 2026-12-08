import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { NATIONS, type NationId } from "../data/nations";
import { planesOf, type PlaneDef } from "../data/planes";
import type { World } from "../core/World";
import { bakedFigure, bakedFigureMaterial } from "./models";
import { PlaneModel } from "./planeModel";

/**
 * Airfield dressing (user request: "a lot of aircraft at the hangar and make it actually look like
 * an airfield"): a parallel taxiway with link roads, a flight line of hardstands in earth
 * revetments with the side's fighters and attack planes parked on them, big hardstands for the
 * bombers and transports across the runway, arched hangars with aircraft inside, a control tower,
 * fuel bowsers, bomb trolleys, drum stacks, sandbagged flak pits, tents and ground crew.
 *
 * Everything is static: each parked aircraft is a real plane model baked into one mesh per
 * material, and the rest of the dressing is merged by material, so a whole airfield costs a few
 * hundred triangles' worth of draw calls rather than thousands of meshes.
 */
export interface RunwayInfo {
  x: number;
  z: number;
  length: number;
  width: number;
  yaw: number;
}

/** Merged-by-material static geometry. */
class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }
  build(parent: THREE.Object3D, shadows = true) {
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      for (const g of list) g.dispose();
    }
    this.parts.clear();
  }
}

/** A parked aircraft: the full model, gear down and props still, baked by material (cached per type). */
const parkedCache = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>();
function parkedParts(def: PlaneDef): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const hit = parkedCache.get(def.id);
  if (hit) return hit;
  const model = new PlaneModel(def, NATIONS[def.nation]);
  model.setPayload([], 0);
  model.update(0, 0, false, true, true, true);
  model.root.updateMatrixWorld(true);
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  model.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return;
    let vis = true;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) vis = false;
    if (!vis) return;
    const mat = mesh.material as THREE.Material;
    // Spinning-prop discs are see-through blurs: nothing to show on a parked plane.
    if (mat.transparent && (mat as THREE.MeshBasicMaterial).opacity !== undefined && (mat as THREE.MeshBasicMaterial).opacity < 0.05) return;
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    // Same attributes everywhere so they merge: position, normal, uv (zeros where there was none).
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 2), 2));
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    g = g.index ? g.toNonIndexed() : g;
    let list = groups.get(mat);
    if (!list) groups.set(mat, (list = []));
    list.push(g);
  });
  const out = [...groups].map(([mat, list]) => ({ geo: mergeGeometries(list)!, mat }));
  for (const o of out) o.geo.computeBoundingSphere();
  parkedCache.set(def.id, out);
  return out;
}

function parkPlane(parent: THREE.Object3D, def: PlaneDef, pos: THREE.Vector3, yaw: number) {
  const g = new THREE.Group();
  g.position.set(pos.x, BALANCE.air.gearHeightM, pos.z);
  g.rotation.y = yaw;
  for (const p of parkedParts(def)) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  g.updateMatrixWorld(true);
  for (const m of g.children) m.matrixAutoUpdate = false;
  g.matrixAutoUpdate = false;
  parent.add(g);
}

const mats = {
  earth: new THREE.MeshStandardMaterial({ color: 0x6b5a3e, roughness: 1 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0x7c7a72, roughness: 0.95 }),
  taxi: new THREE.MeshStandardMaterial({ color: 0x595850, roughness: 1 }),
  hangar: new THREE.MeshStandardMaterial({ color: 0x6f7064, roughness: 0.75, metalness: 0.2, side: THREE.DoubleSide }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1d1d1a, roughness: 0.9 }),
  olive: new THREE.MeshStandardMaterial({ color: 0x4d5233, roughness: 0.8 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x4a4c4e, roughness: 0.5, metalness: 0.5 }),
  sandbag: new THREE.MeshStandardMaterial({ color: 0x9a8a62, roughness: 1 }),
  canvas: new THREE.MeshStandardMaterial({ color: 0x6f6b4a, roughness: 1, side: THREE.DoubleSide }),
  glass: new THREE.MeshStandardMaterial({ color: 0x2a3a44, roughness: 0.15, metalness: 0.5 }),
  white: new THREE.MeshStandardMaterial({ color: 0xd8d4c4, roughness: 0.9 }),
  rust: new THREE.MeshStandardMaterial({ color: 0x5c3d26, roughness: 0.9 }),
  bomb: new THREE.MeshStandardMaterial({ color: 0x3b4030, roughness: 0.6, metalness: 0.3 }),
};

/** Dress one airfield for `nation`. `pad` is the service pad beside the runway end (or null). */
export function dressAirfield(world: World, r: RunwayInfo, pad: { x: number; z: number; radius: number } | null, nation: NationId, seed = 1) {
  const root = new THREE.Group();
  root.name = "airfield";
  world.scene.add(root);
  const batch = new Batch();
  const U = new THREE.Vector3(Math.cos(r.yaw), 0, -Math.sin(r.yaw));
  const V = new THREE.Vector3(Math.sin(r.yaw), 0, Math.cos(r.yaw));
  /** World point at (u across, v along) the runway. */
  const at = (u: number, v: number, y = 0) => new THREE.Vector3(r.x, y, r.z).addScaledVector(U, u).addScaledVector(V, v);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const place = (geo: THREE.BufferGeometry, mat: THREE.Material, p: THREE.Vector3, yaw = 0) => {
    batch.add(geo, mat, m4.compose(p, q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r.yaw + yaw), one));
  };
  /** A solid box: drawn in the batch and solid to walk into. */
  const solid = (p: THREE.Vector3, size: THREE.Vector3Like, mat: THREE.Material, yaw = 0) => {
    place(new THREE.BoxGeometry(size.x, size.y, size.z), mat, p, yaw);
    world.addStaticCuboid(p, { x: size.x / 2, y: size.y / 2, z: size.z / 2 }, new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r.yaw + yaw));
  };
  const flat = (u: number, v: number, w: number, l: number, mat: THREE.Material, y = 0.035) => place(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), mat, at(u, v, y));
  let rnd = seed * 9301 + 49297;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);

  const L = r.length;
  const W = r.width;
  const taxiU = W / 2 + 46;
  const lineU = taxiU + 36;
  const bigU = -(W / 2 + 62);

  // ---- Taxiways: one parallel to the runway, links at both ends and in the middle ------------
  flat(taxiU, 0, 16, L, mats.taxi);
  for (const v of [-L / 2 + 10, 0, L / 2 - 10]) flat((W / 2 + taxiU) / 2, v, taxiU - W / 2, 14, mats.taxi, 0.033);
  flat(bigU / 2 - W / 4, -L / 4, -bigU - W / 2, 14, mats.taxi, 0.033);
  flat(bigU / 2 - W / 4, L / 4, -bigU - W / 2, 14, mats.taxi, 0.033);
  // Runway threshold bars and edge markings.
  for (const end of [-1, 1])
    for (let i = -3; i <= 3; i++) flat(i * (W / 8), end * (L / 2 - 8), W / 14, 22, mats.white, 0.06);

  // ---- The side's aircraft ------------------------------------------------------------------
  const roster = planesOf(nation).filter((d) => d.role !== "glider");
  const small = roster.filter((d) => d.role === "fighter" || d.role === "rammer" || (d.role === "attacker" && !d.twinEngine));
  const large = roster.filter((d) => d.role === "bomber" || d.role === "transport" || d.twinEngine);
  const crewSpots: { p: THREE.Vector3; yaw: number }[] = [];

  // Flight line: hardstands in earth revetments, fighters nose-out towards the taxiway.
  const stands = Math.min(BALANCE.airfield.flightLine, Math.floor((L - 80) / 46));
  for (let i = 0; i < stands; i++) {
    const v = -L / 2 + 60 + i * 46;
    flat(lineU, v, 26, 26, mats.concrete, 0.04);
    // U-shaped earth berm, open to the taxiway.
    solid(at(lineU + 15, v, 1.2), { x: 3, y: 2.4, z: 30 }, mats.earth);
    for (const s of [-1, 1]) solid(at(lineU + 3, v + s * 15, 1.1), { x: 24, y: 2.2, z: 3 }, mats.earth);
    const def = small[i % small.length];
    if (def && rand() < 0.9) parkPlane(root, def, at(lineU + 1, v), r.yaw + Math.PI / 2);
    if (i % 2 === 0) crewSpots.push({ p: at(lineU - 9, v + 5), yaw: Math.PI / 2 });
    // Fuel bowser or a bomb trolley beside some of them.
    if (i % 3 === 0) bowser(place, at(lineU - 19, v + 9), 0);
    else if (i % 3 === 1) trolley(place, at(lineU - 6, v - 9));
  }

  // Bombers and transports: big hardstands across the runway, nose to the runway.
  const bigCount = Math.min(BALANCE.airfield.heavies, Math.floor(L / 140));
  for (let i = 0; i < bigCount; i++) {
    const v = -L / 2 + 110 + i * ((L - 220) / Math.max(1, bigCount - 1));
    flat(bigU - 18, v, 52, 50, mats.concrete, 0.04);
    const def = large.find((d) => d.role === "bomber") && i % 3 !== 2 ? large.find((d) => d.role === "bomber")! : large[i % Math.max(1, large.length)];
    if (def) parkPlane(root, def, at(bigU - 18, v), r.yaw - Math.PI / 2);
    crewSpots.push({ p: at(bigU - 2, v + 14), yaw: -Math.PI / 2 });
    trolley(place, at(bigU - 4, v - 18));
  }

  // ---- Hangars (arched), each with an aircraft inside ----------------------------------------
  const hangarAt = pad ? [new THREE.Vector3(pad.x - 75, 0, pad.z + 10), new THREE.Vector3(pad.x + 75, 0, pad.z + 10)] : [at(lineU + 70, -L / 4), at(lineU + 70, L / 4)];
  hangarAt.forEach((h, k) => {
    const facing = pad ? (h.x < pad.x ? 1 : -1) : -1; // doors towards the pad / the flight line
    const len = 34;
    const rad = 14;
    const yaw = facing > 0 ? -Math.PI / 2 : Math.PI / 2;
    // Half-cylinder arch: axis along local Z, doors (open end) at local -Z, turned to face out.
    const shell = new THREE.CylinderGeometry(rad, rad, len, 24, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
    const hq = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    batch.add(shell, mats.hangar, m4.compose(h, hq, one));
    // Back wall and a concrete floor.
    batch.add(new THREE.CircleGeometry(rad, 24, 0, Math.PI).translate(0, 0, len / 2), mats.hangar, m4.compose(h, hq, one));
    batch.add(new THREE.PlaneGeometry(rad * 2, len).rotateX(-Math.PI / 2).translate(0, 0.045, 0), mats.concrete, m4.compose(h, hq, one));
    // Side walls and the back as colliders (the curved roof stays out of reach).
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    for (const s of [-1, 1]) world.addStaticCuboid(h.clone().addScaledVector(side, s * (rad - 0.5)).setY(4), { x: 0.5, y: 4, z: len / 2 }, hq);
    world.addStaticCuboid(h.clone().addScaledVector(fwd, -len / 2).setY(6), { x: rad, y: 6, z: 0.4 }, hq);
    const inside = small[(k + 2) % Math.max(1, small.length)] ?? roster[0];
    if (inside) parkPlane(root, inside, h.clone().addScaledVector(fwd, -2), yaw);
    crewSpots.push({ p: h.clone().addScaledVector(fwd, len / 2 + 3).addScaledVector(side, 6), yaw: yaw + Math.PI });
  });

  // ---- Control tower, flak, tents, drums -----------------------------------------------------
  const tower = pad ? new THREE.Vector3(pad.x - 60, 0, pad.z - 70) : at(bigU - 60, L / 2 - 60);
  solid(tower.clone().setY(3.2), { x: 12, y: 6.4, z: 9 }, mats.white);
  solid(tower.clone().setY(7.6), { x: 7, y: 2.4, z: 6 }, mats.white);
  place(new THREE.BoxGeometry(7.1, 1.3, 6.1), mats.glass, tower.clone().setY(7.9));
  place(new THREE.BoxGeometry(12.4, 0.15, 9.4), mats.steel, tower.clone().setY(6.45));
  place(new THREE.BoxGeometry(12.4, 1, 0.08), mats.steel, tower.clone().add(new THREE.Vector3(0, 6.9, 4.7)));
  place(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), mats.steel, tower.clone().setY(10.8));
  // Flak pits: a ring of sandbags round a twin gun.
  for (const [u, v] of [[lineU + 60, -L / 2 + 40], [bigU - 70, L / 2 - 120], [lineU + 60, L / 2 - 40]] as const) {
    const c = at(u, v);
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      place(new THREE.BoxGeometry(1.6, 0.5, 0.7), mats.sandbag, c.clone().add(new THREE.Vector3(Math.cos(ang) * 3.4, 0.3, Math.sin(ang) * 3.4)), -ang);
      place(new THREE.BoxGeometry(1.6, 0.5, 0.7), mats.sandbag, c.clone().add(new THREE.Vector3(Math.cos(ang + 0.26) * 3.4, 0.8, Math.sin(ang + 0.26) * 3.4)), -ang - 0.26);
    }
    world.addStaticCylinder(c.clone().setY(0.6), 0.6, 3.8);
    place(new THREE.CylinderGeometry(0.5, 0.7, 1.2, 10), mats.olive, c.clone().setY(0.6));
    for (const s of [-0.22, 0.22]) place(new THREE.CylinderGeometry(0.07, 0.07, 3, 6).rotateX(Math.PI / 2 - 0.7), mats.steel, c.clone().add(new THREE.Vector3(s, 1.9, -1)));
  }
  // Tents for the ground crews.
  for (let i = 0; i < 4; i++) {
    const p = at(lineU + 52, -60 + i * 14);
    place(new THREE.CylinderGeometry(2.6, 2.6, 7, 3, 1, true).rotateX(Math.PI / 2).rotateZ(Math.PI / 6), mats.canvas, p.clone().setY(1.3));
  }
  // Fuel drum stacks.
  for (let i = 0; i < 6; i++) {
    const p = at(lineU + 40 + (i % 2) * 3, 40 + Math.floor(i / 2) * 5);
    for (let k = 0; k < 6; k++) place(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10), i % 3 ? mats.rust : mats.olive, p.clone().add(new THREE.Vector3((k % 3) * 0.65, 0.45, Math.floor(k / 3) * 0.65)));
  }

  // ---- Ground crew: a few figures about the aircraft (one merged mesh) ------------------------
  const nat = NATIONS[nation];
  const crew: THREE.BufferGeometry[] = [];
  crewSpots.slice(0, BALANCE.airfield.groundCrew).forEach((s, i) => {
    for (let k = 0; k < 2; k++) {
      const g = bakedFigure(nat, k === 0 ? "troop" : "airman", seed + i * 2 + k).clone();
      g.applyMatrix4(m4.compose(s.p.clone().addScaledVector(U, k * 1.4).addScaledVector(V, k * 0.8), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r.yaw + s.yaw + (k ? 2.6 : 0.3)), one));
      crew.push(g);
    }
  });
  if (crew.length) {
    const cm = new THREE.Mesh(mergeGeometries(crew)!, bakedFigureMaterial());
    cm.castShadow = true;
    cm.matrixAutoUpdate = false;
    root.add(cm);
  }

  batch.build(root);
  root.updateMatrixWorld(true);
  return root;
}

type Place = (geo: THREE.BufferGeometry, mat: THREE.Material, p: THREE.Vector3, yaw?: number) => void;

/** A fuel bowser: cab, chassis, tank, wheels. */
function bowser(place: Place, p: THREE.Vector3, yaw: number) {
  const o = (x: number, y: number, z: number) => p.clone().add(new THREE.Vector3(x, y, z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw));
  place(new THREE.BoxGeometry(2.3, 0.4, 7), mats.dark, o(0, 0.85, 0), yaw);
  place(new THREE.BoxGeometry(2.3, 1.7, 1.9), mats.olive, o(0, 1.9, -2.6), yaw);
  place(new THREE.BoxGeometry(2.0, 0.7, 0.05), mats.glass, o(0, 2.2, -3.56), yaw);
  place(new THREE.CylinderGeometry(1.05, 1.05, 4.4, 14).rotateX(Math.PI / 2), mats.olive, o(0, 2.1, 1.0), yaw);
  for (const z of [-2.6, 0.4, 2.4]) for (const x of [-1.1, 1.1]) place(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 12).rotateZ(Math.PI / 2), mats.dark, o(x, 0.5, z), yaw);
}

/** A bomb trolley with three bombs on it. */
function trolley(place: Place, p: THREE.Vector3) {
  place(new THREE.BoxGeometry(1.4, 0.15, 3.2), mats.steel, p.clone().setY(0.55));
  for (const x of [-0.6, 0.6]) for (const z of [-1.3, 1.3]) place(new THREE.CylinderGeometry(0.22, 0.22, 0.15, 8).rotateZ(Math.PI / 2), mats.dark, p.clone().add(new THREE.Vector3(x, 0.22, z)));
  for (const x of [-0.4, 0, 0.4]) place(new THREE.CapsuleGeometry(0.17, 1.4, 3, 8).rotateX(Math.PI / 2), mats.bomb, p.clone().add(new THREE.Vector3(x, 0.82 + (x === 0 ? 0.26 : 0), 0)));
}
