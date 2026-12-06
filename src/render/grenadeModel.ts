import * as THREE from "three";
import type { GrenadeDef, GrenadeShape } from "../data/grenades";

/**
 * Small low-poly grenade models (thrown grenades in flight and lying on the ground). One shared
 * geometry per shape; materials are shared per colour.
 */
const geos = new Map<GrenadeShape, THREE.BufferGeometry>();
const mats = new Map<number, THREE.MeshStandardMaterial>();

function shapeGeometry(shape: GrenadeShape): THREE.BufferGeometry {
  const cached = geos.get(shape);
  if (cached) return cached;
  const parts: THREE.BufferGeometry[] = [];
  const push = (g: THREE.BufferGeometry) => parts.push(g.index ? g.toNonIndexed() : g);
  switch (shape) {
    case "stick": {
      // Wooden handle with the can on top.
      push(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 8).translate(0, -0.06, 0));
      push(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10).translate(0, 0.17, 0).scale(2, 1, 2));
      break;
    }
    case "atStick": {
      // Shaped-charge head on a handle with a cloth tail.
      push(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 8).translate(0, -0.1, 0));
      push(new THREE.CylinderGeometry(0.06, 0.05, 0.13, 10).translate(0, 0.08, 0));
      push(new THREE.ConeGeometry(0.06, 0.05, 10).rotateX(Math.PI).translate(0, 0.17, 0));
      break;
    }
    case "egg": {
      push(new THREE.SphereGeometry(0.04, 10, 8).scale(1, 1.3, 1));
      push(new THREE.BoxGeometry(0.014, 0.09, 0.02).translate(0.042, 0.01, 0));
      push(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 6).translate(0, 0.055, 0));
      break;
    }
    case "pineapple": {
      // Segmented body (rings) with the fuse and spoon on top.
      push(new THREE.SphereGeometry(0.04, 10, 8).scale(1, 1.3, 1));
      for (const y of [-0.025, 0, 0.025]) push(new THREE.TorusGeometry(0.041, 0.006, 4, 12).rotateX(Math.PI / 2).translate(0, y, 0));
      push(new THREE.CylinderGeometry(0.012, 0.015, 0.03, 6).translate(0, 0.062, 0));
      push(new THREE.BoxGeometry(0.012, 0.08, 0.018).translate(0.036, 0.03, 0));
      break;
    }
    case "can": {
      push(new THREE.CylinderGeometry(0.032, 0.032, 0.13, 10));
      push(new THREE.CylinderGeometry(0.012, 0.012, 0.025, 6).translate(0, 0.075, 0));
      break;
    }
    case "atBag": {
      // Gammon bomb: a cloth bag of explosive with the fuse cap.
      push(new THREE.SphereGeometry(0.065, 8, 6).scale(1, 0.85, 1));
      push(new THREE.CylinderGeometry(0.02, 0.024, 0.04, 8).translate(0, 0.065, 0));
      break;
    }
  }
  // Merge by concatenating positions/normals (no extra dependency).
  let count = 0;
  for (const p of parts) count += p.getAttribute("position").count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.getAttribute("position").array as Float32Array, o * 3);
    nor.set(p.getAttribute("normal").array as Float32Array, o * 3);
    o += p.getAttribute("position").count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  // Thrown grenades are seen from a little way off: scaled up a touch so they read.
  g.scale(1.4, 1.4, 1.4);
  geos.set(shape, g);
  return g;
}

export function grenadeMesh(def: GrenadeDef): THREE.Mesh {
  let mat = mats.get(def.color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.7, metalness: 0.2 });
    mats.set(def.color, mat);
  }
  const m = new THREE.Mesh(shapeGeometry(def.shape), mat);
  m.castShadow = true;
  m.userData.sharedGeo = true;
  return m;
}
