import * as THREE from "three";
import type { World } from "../core/World";
import { seaDistance, type SeaData } from "../maps/water";

/** Jetty deck height above the water (above the infantry "in the water" line), reached by a ramp from the beach. */
export const JETTY_DECK_Y = 0.7;
const RAMP_M = 6;
export const JETTY_LENGTH_M = 70;
const JETTY_HALF_W = 2.2;

const seaUniforms = { uTime: { value: 0 } };

/**
 * The sea: an opaque surface just above the ground plane (so anything below the waterline —
 * a hull's lower half, a submerged submarine — is hidden by it), with moving wave light in the
 * shader and white foam along the beach; a sand beach; a wooden jetty at each side's dock.
 */
export function buildSea(world: World, sea: SeaData, mapSize: number) {
  const scene = world.scene;
  const half = mapSize / 2;
  const zs: number[] = [];
  for (let z = -half - 2000; z <= half + 2000; z += 40) zs.push(z);
  const coastX = (z: number) => seaDistance(sea, 0, z);

  // Surface: strips from the beach out past the horizon; vertex colour carries the foam.
  const across = [0, 6, 18, 45, 120, 300, 700, 1600, 4000];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const deep = new THREE.Color(0x1d3b4a);
  const shelf = new THREE.Color(0x2f5d66);
  const foam = new THREE.Color(0xd8e4e2);
  const c = new THREE.Color();
  zs.forEach((z, i) => {
    const cx = coastX(z);
    for (const d of across) {
      pos.push(cx - d, 0.06, z);
      if (d === 0) c.copy(foam);
      else if (d <= 6) c.copy(foam).lerp(shelf, 0.6);
      else c.copy(shelf).lerp(deep, Math.min(1, d / 400));
      col.push(c.r, c.g, c.b);
    }
    if (i === 0) return;
    const n = across.length;
    for (let k = 0; k + 1 < n; k++) {
      const a = (i - 1) * n + k;
      const b = i * n + k;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = seaUniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSeaPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvSeaPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSeaPos;\nuniform float uTime;")
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          vec2 p = vSeaPos.xz;
          float t = uTime;
          vec3 wn = normalize(vec3(
            sin(p.x * 0.07 + t * 1.1) * 0.10 + sin((p.x + p.y) * 0.23 - t * 1.7) * 0.05 + sin(p.y * 0.61 + t * 2.3) * 0.025,
            1.0,
            cos(p.y * 0.085 + t * 0.9) * 0.10 + sin((p.y - p.x) * 0.19 + t * 1.3) * 0.05 + cos(p.x * 0.53 - t * 2.1) * 0.025));
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }`,
      );
  };
  const surface = new THREE.Mesh(geo, mat);
  surface.name = "sea";
  surface.receiveShadow = true;
  scene.add(surface);

  // Beach: a sand strip inland of the waterline.
  const bp: number[] = [];
  const bi: number[] = [];
  // Only along the ground (past its edge it would hang over nothing).
  zs.filter((z) => Math.abs(z) <= half).forEach((z, i) => {
    const cx = coastX(z);
    bp.push(cx - 2, 0.035, z, cx + 70, 0.035, z);
    if (i === 0) return;
    const a = (i - 1) * 2;
    const b = i * 2;
    bi.push(a, b, a + 1, a + 1, b, b + 1);
  });
  const bgeo = new THREE.BufferGeometry();
  bgeo.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
  bgeo.setIndex(bi);
  bgeo.computeVertexNormals();
  const sand = new THREE.Mesh(bgeo, new THREE.MeshStandardMaterial({ color: 0xc9b98f, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
  sand.receiveShadow = true;
  scene.add(sand);

  // Jetties: a plank deck on posts running out to sea from each dock.
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5638, roughness: 0.95 });
  const post = new THREE.CylinderGeometry(0.18, 0.18, 1, 6);
  for (const d of sea.docks ?? []) {
    const g = new THREE.Group();
    g.position.set(d.x, 0, d.z);
    g.rotation.y = d.yaw;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(JETTY_HALF_W * 2, 0.25, JETTY_LENGTH_M), wood);
    deck.position.set(0, JETTY_DECK_Y - 0.125, -JETTY_LENGTH_M / 2);
    deck.castShadow = deck.receiveShadow = true;
    g.add(deck);
    for (let z = 4; z < JETTY_LENGTH_M; z += 8)
      for (const x of [-JETTY_HALF_W + 0.2, JETTY_HALF_W - 0.2]) {
        const p = new THREE.Mesh(post, wood);
        p.scale.y = 2.4;
        p.position.set(x, JETTY_DECK_Y - 0.8, -z);
        g.add(p);
      }
    // Ramp up from the sand.
    const slope = Math.atan2(JETTY_DECK_Y, RAMP_M);
    const rampLen = Math.hypot(JETTY_DECK_Y, RAMP_M);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(JETTY_HALF_W * 2, 0.2, rampLen), wood);
    ramp.position.set(0, JETTY_DECK_Y / 2 - 0.1, RAMP_M / 2);
    ramp.rotation.x = -slope;
    ramp.castShadow = ramp.receiveShadow = true;
    g.add(ramp);
    scene.add(g);
    {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-slope, d.yaw, 0, "YXZ"));
      const centre = new THREE.Vector3(0, JETTY_DECK_Y / 2 - 0.1, RAMP_M / 2).applyAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw).add(new THREE.Vector3(d.x, 0, d.z));
      world.addStaticCuboid(centre, { x: JETTY_HALF_W, y: 0.1, z: rampLen / 2 }, q);
    }
    // Walkable deck (the world-space centre of the box).
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
    const centre = new THREE.Vector3(0, JETTY_DECK_Y - 0.125, -JETTY_LENGTH_M / 2).applyQuaternion(q).add(new THREE.Vector3(d.x, 0, d.z));
    world.addStaticCuboid(centre, { x: JETTY_HALF_W, y: 0.125, z: JETTY_LENGTH_M / 2 }, q);
  }
}

/** Waves move with the battle clock. */
export function updateSea(time: number) {
  seaUniforms.uTime.value = time;
}

/** World point at the seaward end of a dock's jetty, where boats tie up (and the side they lie on). */
export function berth(d: { x: number; z: number; yaw: number }, slot: number): { pos: THREE.Vector3; yaw: number } {
  const fwd = new THREE.Vector3(-Math.sin(d.yaw), 0, -Math.cos(d.yaw));
  const right = new THREE.Vector3(Math.cos(d.yaw), 0, -Math.sin(d.yaw));
  // Alternate sides of the jetty, working out from the shore end.
  const side = slot % 2 === 0 ? 1 : -1;
  const along = 22 + Math.floor(slot / 2) * 20;
  return { pos: new THREE.Vector3(d.x, 0, d.z).addScaledVector(fwd, along).addScaledVector(right, side * 9), yaw: d.yaw };
}
