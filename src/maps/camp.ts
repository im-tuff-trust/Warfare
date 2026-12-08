import * as THREE from "three";
import type { World } from "../core/World";
import type { CoverPoint } from "./loader";

export interface CampData {
  /** 0 = the player's side, 1 = the enemy. */
  team: 0 | 1;
  x: number;
  z: number;
  /** Facing toward the front (0 = -Z). */
  yaw: number;
  label: string;
  /** Way out of the camp toward the front (x, z), e.g. through a gap in a hedgerow. */
  route?: [number, number][];
}

/** Points in a camp where soldiers and vehicles come back (README §10: respawn at your base). */
export function campSpawnPoint(camp: CampData, i: number, kind: "infantry" | "vehicle"): THREE.Vector3 {
  const fwd = new THREE.Vector2(-Math.sin(camp.yaw), -Math.cos(camp.yaw));
  const right = new THREE.Vector2(-fwd.y, fwd.x);
  // Infantry come out of the camp street between the tents; vehicles from the park behind them.
  // Vehicles: two columns up the camp street from the park.
  const across = kind === "infantry" ? ((i % 4) - 1.5) * 2.2 : ((i % 2) - 0.5) * 8;
  const ahead = kind === "infantry" ? -2 - Math.floor(i / 4) * 2.5 : -45 + (Math.floor(i / 2) % 2) * 14;
  return new THREE.Vector3(camp.x + right.x * across + fwd.x * ahead, 0, camp.z + right.y * across + fwd.y * ahead);
}

/** Road out of the camp through the gap in the sandbags (vehicles follow it before heading off). */
export function campExitRoute(camp: CampData, from: THREE.Vector3Like): THREE.Vector3[] {
  const fwd = new THREE.Vector2(-Math.sin(camp.yaw), -Math.cos(camp.yaw));
  const right = new THREE.Vector2(-fwd.y, fwd.x);
  // Keep to your side of the street so a column doesn't jam at one point.
  const lane = Math.sign(right.x * (from.x - camp.x) + right.y * (from.z - camp.z)) * 3;
  return [-4, 20].map((ahead) => new THREE.Vector3(camp.x + fwd.x * ahead + right.x * lane, 0, camp.z + fwd.y * ahead + right.y * lane));
}

function tentGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(0.12, h);
  shape.lineTo(-0.12, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  g.translate(0, -h / 2, -d / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * A field camp: ridge tents, a sandbag horseshoe facing the front, a vehicle park, fuel drums,
 * ammo crates and a radio mast. Everything solid is collidable and the sandbags count as cover.
 */
export function buildCamp(world: World, camp: CampData, label: (text: string) => THREE.Sprite): CoverPoint[] {
  const cover: CoverPoint[] = [];
  const canvas = new THREE.MeshStandardMaterial({ color: camp.team === 0 ? 0x6b6a4c : 0x5f6350, roughness: 1, side: THREE.DoubleSide });
  const sand = new THREE.MeshStandardMaterial({ color: 0x8f8463, roughness: 1 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.95 });
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x4a4f36, roughness: 0.6, metalness: 0.3 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3a36, roughness: 0.5, metalness: 0.5 });
  const fwd = new THREE.Vector2(-Math.sin(camp.yaw), -Math.cos(camp.yaw));
  const right = new THREE.Vector2(-fwd.y, fwd.x);
  /** Camp-local (across, forward) → world. */
  const at = (across: number, ahead: number) => ({ x: camp.x + right.x * across + fwd.x * ahead, z: camp.z + right.y * across + fwd.y * ahead });

  const solid = (across: number, ahead: number, size: [number, number, number], mat: THREE.Material, rot = 0, isCover = false) => {
    const p = at(across, ahead);
    const mesh = world.addStaticBox({ x: p.x, y: size[1] / 2, z: p.z }, { x: size[0], y: size[1], z: size[2] }, mat, { rotY: camp.yaw + rot });
    if (isCover) cover.push({ position: new THREE.Vector3(p.x, 0, p.z), halfX: size[0] / 2, halfZ: size[2] / 2, height: size[1] });
    return mesh;
  };

  // Two rows of ridge tents either side of the camp street.
  for (const side of [-1, 1])
    for (let row = 0; row < 3; row++) {
      const tent = solid(side * 11, -6 - row * 8, [4.2, 2.4, 5.5], canvas);
      tent.geometry.dispose();
      tent.geometry = tentGeometry(4.4, 2.5, 5.6);
    }
  // Command tent, bigger, at the end of the left row (the street stays clear for vehicles).
  const hq = solid(-12, -31, [7, 3.2, 6], canvas);
  hq.geometry.dispose();
  hq.geometry = tentGeometry(7.2, 3.3, 6.2);

  // Sandbag horseshoe in front of the camp, with a gap for the road.
  for (let k = -4; k <= 4; k++) if (Math.abs(k) > 2) solid(k * 3, 9, [2.8, 1.0, 0.8], sand, 0, true);
  for (const side of [-1, 1]) for (let k = 0; k < 2; k++) solid(side * 14, 6 - k * 3.2, [0.8, 1.0, 2.8], sand, 0, true);

  // Ammo crates and fuel drums.
  for (let k = 0; k < 5; k++) solid(-16 - (k % 2) * 1.3, -10 - Math.floor(k / 2) * 1.3, [1.1, 0.6 + (k % 3) * 0.3, 0.8], wood, 0.1 * k, true);
  const drum = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12);
  for (let k = 0; k < 6; k++) {
    const p = at(16 + (k % 3) * 0.65, -12 - Math.floor(k / 3) * 0.65);
    const m = new THREE.Mesh(drum, drumMat);
    m.position.set(p.x, 0.45, p.z);
    m.castShadow = m.receiveShadow = true;
    world.scene.add(m);
  }
  // Radio mast by the command tent.
  const mp = at(-17, -26);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 9, 6), metal);
  mast.position.set(mp.x, 4.5, mp.z);
  mast.castShadow = true;
  world.scene.add(mast);
  const sign = label(camp.label);
  const sp = at(0, 10.5);
  sign.position.set(sp.x, 2.2, sp.z);
  world.scene.add(sign);
  // Vehicle park: tyre-rutted ground behind the tents.
  const park = new THREE.Mesh(new THREE.PlaneGeometry(40, 18), new THREE.MeshStandardMaterial({ color: 0x5a5440, roughness: 1 }));
  park.rotation.x = -Math.PI / 2;
  park.rotation.z = camp.yaw;
  const pp = at(0, -42);
  park.position.set(pp.x, 0.02, pp.z);
  park.receiveShadow = true;
  world.scene.add(park);
  return cover;
}

/** Where a side's general sits, and the posts of the guard around the tent. */
export interface HeadquartersLayout {
  tent: THREE.Vector3;
  /** Where the general stands: behind the map table (not inside it). */
  generalPost: THREE.Vector3;
  /** MG nests flanking the front of the tent (sandbagged). */
  mgNests: THREE.Vector3[];
  /** Riflemen posts around it. */
  guardPosts: THREE.Vector3[];
  cover: CoverPoint[];
  /** Staff officers stand round the map table; the radioman sits at his set. */
  staffPosts: THREE.Vector3[];
  radioPost: THREE.Vector3;
  /** Where the runner waits between messages. */
  runnerPost: THREE.Vector3;
  /** The middle of the map table (the general points at it). */
  table: THREE.Vector3;
}

let mapTexture: THREE.Texture | null = null;
/** A hand-drawn situation map: fields, a river, roads, a grid and unit marks in red and blue. */
function situationMap(): THREE.Texture {
  if (mapTexture) return mapTexture;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  if (!g) return (mapTexture = new THREE.Texture());
  g.fillStyle = "#ddd3b0";
  g.fillRect(0, 0, 256, 128);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = rnd() > 0.5 ? "rgba(120,140,80,0.35)" : "rgba(160,150,90,0.3)";
    g.fillRect(rnd() * 256, rnd() * 128, 10 + rnd() * 30, 8 + rnd() * 20);
  }
  g.strokeStyle = "#4a78a8";
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, 40);
  g.bezierCurveTo(70, 70, 150, 10, 256, 60);
  g.stroke();
  g.strokeStyle = "#7a5a3a";
  g.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(rnd() * 256, 0);
    g.lineTo(rnd() * 256, 128);
    g.stroke();
  }
  g.strokeStyle = "rgba(40,40,40,0.35)";
  g.lineWidth = 0.5;
  for (let x = 0; x <= 256; x += 32) g.strokeRect(x, 0, 0.5, 128);
  for (let y = 0; y <= 128; y += 32) g.strokeRect(0, y, 256, 0.5);
  // Our arrows (blue) and their positions (red).
  g.lineWidth = 3;
  for (const [col, n] of [["#2c4f9c", 3], ["#b0302a", 4]] as const) {
    g.strokeStyle = col;
    g.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const x = col === "#2c4f9c" ? 20 + rnd() * 90 : 140 + rnd() * 100;
      const y = 15 + rnd() * 100;
      if (col === "#2c4f9c") {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 30, y - 8);
        g.stroke();
        g.beginPath();
        g.moveTo(x + 36, y - 10);
        g.lineTo(x + 26, y - 14);
        g.lineTo(x + 28, y - 2);
        g.fill();
      } else g.strokeRect(x, y, 12, 8);
    }
  }
  mapTexture = new THREE.CanvasTexture(c);
  mapTexture.colorSpace = THREE.SRGBColorSpace;
  return mapTexture;
}

/**
 * The general's headquarters (README §10): an open-sided command tent with a map table beside
 * the camp, two sandbagged MG nests in front of it and posts for a rifle guard.
 */
export function buildHeadquarters(world: World, camp: CampData, label: (text: string) => THREE.Sprite, pennant = camp.team === 0 ? "#4a6a9a" : "#9a4a3a"): HeadquartersLayout {
  const cover: CoverPoint[] = [];
  const canvas = new THREE.MeshStandardMaterial({ color: camp.team === 0 ? 0x6f6d50 : 0x5c614c, roughness: 1, side: THREE.DoubleSide });
  const sand = new THREE.MeshStandardMaterial({ color: 0x8f8463, roughness: 1 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.95 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xd8cfae, roughness: 1 });
  const fwd = new THREE.Vector2(-Math.sin(camp.yaw), -Math.cos(camp.yaw));
  const right = new THREE.Vector2(-fwd.y, fwd.x);
  const ox = -40;
  const oz = -26;
  const at = (across: number, ahead: number) => new THREE.Vector3(camp.x + right.x * (ox + across) + fwd.x * (oz + ahead), 0, camp.z + right.y * (ox + across) + fwd.y * (oz + ahead));
  const solid = (across: number, ahead: number, size: [number, number, number], mat: THREE.Material, isCover = false, y = size[1] / 2) => {
    const p = at(across, ahead);
    world.addStaticBox({ x: p.x, y, z: p.z }, { x: size[0], y: size[1], z: size[2] }, mat, { rotY: camp.yaw });
    if (isCover) cover.push({ position: p.clone(), halfX: size[0] / 2, halfZ: size[2] / 2, height: size[1] });
  };
  // Canopy on six poles (open sides so the general can be seen, and shot).
  const tent = at(0, 0);
  const roof = new THREE.Mesh(tentGeometry(8, 1.6, 7), canvas);
  roof.position.set(tent.x, 2.3, tent.z);
  roof.rotation.y = camp.yaw;
  roof.castShadow = roof.receiveShadow = true;
  world.scene.add(roof);
  for (const a of [-3.8, 0, 3.8]) for (const b of [-3.3, 3.3]) solid(a, b, [0.12, 2.4, 0.12], wood);
  // Map table and chairs.
  solid(0, -0.6, [2.4, 0.08, 1.3], wood, false, 0.85);
  solid(0, -0.6, [2.2, 0.02, 1.1], paper, false, 0.9);
  for (const a of [-0.9, 0.9]) solid(a, -0.6, [0.1, 0.8, 0.1], wood, false, 0.4);
  // The situation map pinned to it.
  const table = at(0, -0.6).setY(0.92);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.05), new THREE.MeshStandardMaterial({ map: situationMap(), roughness: 1 }));
  sheet.rotation.order = "YXZ";
  sheet.rotation.y = camp.yaw;
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.copy(table).setY(0.915);
  sheet.receiveShadow = true;
  world.scene.add(sheet);
  // Field radio on a crate in the corner, with its whip antenna up.
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a4f3c, roughness: 0.7, metalness: 0.3 });
  solid(3.1, -2.4, [0.9, 0.7, 0.6], wood, false, 0.35);
  solid(3.1, -2.4, [0.6, 0.45, 0.35], steel, false, 0.92);
  const ant = at(3.35, -2.45);
  const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 5.5, 5), steel);
  whip.position.set(ant.x, 1.15 + 2.75, ant.z);
  world.scene.add(whip);
  // A unit pennant on a pole (plain colours: no national or party emblems, README §7).
  // DESIGN-NOTE: a plain HQ pennant in the side's colour rather than a national flag.
  const pole = at(-4.6, 3.6);
  world.addStaticCylinder({ x: pole.x, y: 3, z: pole.z }, 3, 0.06);
  const poleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 6, 6), wood);
  poleMesh.position.set(pole.x, 3, pole.z);
  world.scene.add(poleMesh);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9, 8, 1), new THREE.MeshStandardMaterial({ color: new THREE.Color(pennant), roughness: 0.9, side: THREE.DoubleSide }));
  flag.geometry.translate(0.8, 0, 0);
  flag.position.set(pole.x, 5.4, pole.z);
  flag.rotation.y = camp.yaw + 0.6;
  flag.castShadow = true;
  flag.name = "hq-pennant";
  world.scene.add(flag);
  // Sandbag MG nests (horseshoes) at the front corners, and a low wall behind.
  const mgNests: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    const c = [s * 7, 6] as const;
    solid(c[0], c[1] + 1.3, [2.6, 0.9, 0.8], sand, true);
    solid(c[0] - 1.3, c[1] + 0.3, [0.8, 0.9, 2], sand, true);
    solid(c[0] + 1.3, c[1] + 0.3, [0.8, 0.9, 2], sand, true);
    mgNests.push(at(c[0], c[1]));
  }
  for (let k = -2; k <= 2; k++) solid(k * 2.9, -6.5, [2.7, 1.0, 0.8], sand, true);
  const guardPosts = [at(-5, 2.5), at(5, 2.5), at(-6, -4.5), at(6, -4.5)];
  const sign = label(`${camp.team === 0 ? "Friendly" : "Enemy"} HQ`);
  sign.position.set(tent.x, 4.2, tent.z);
  world.scene.add(sign);
  return {
    tent,
    generalPost: at(0, -2.3),
    mgNests,
    guardPosts,
    cover,
    staffPosts: [at(-1.8, -0.9), at(1.8, -0.4)],
    radioPost: at(3.1, -1.6),
    runnerPost: at(-2.5, 2),
    table,
  };
}
