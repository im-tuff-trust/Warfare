import * as THREE from "three";
import { BALANCE } from "../config/balance";

/**
 * Small-feature culling for the models in the scene (soldiers, tanks, planes, helicopters).
 *
 * A tank is 50–80 draw calls and a soldier about 25, and most of those calls are wheels,
 * fingers, rivets, pouches and the like that cover less than a pixel past a few dozen metres.
 * Each frame every part is checked against its projected size from the camera. A part that would
 * cover less than `detailHidePx` moves to a layer the camera does not render (the shadow pass
 * skips it too). A part smaller than `detailShadowPx` keeps rendering but stops casting a shadow.
 *
 * Layers are used rather than `visible` so nothing else that shows or hides parts is affected.
 */

/** Layer for culled parts. Cameras render layer 0 only. */
export const DETAIL_HIDDEN_LAYER = 7;

interface Part {
  mesh: THREE.Mesh;
  /** World-space bounding radius. */
  r: number;
  /** Whether the model wanted this part to cast a shadow. */
  cast: boolean;
}

interface Entry {
  parts: Part[];
  builtAt: number;
}

const entries = new WeakMap<THREE.Object3D, Entry>();
const tmp = new THREE.Vector3();
const REBUILD_SEC = 4;

function build(root: THREE.Object3D, now: number): Entry {
  const parts: Part[] = [];
  const prev = entries.get(root);
  const wasCast = new Map(prev?.parts.map((p) => [p.mesh, p.cast]));
  root.updateMatrixWorld();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const mat = mesh.material as THREE.Material;
    // Unlit materials are flashes, tracers and labels: they should read at any range.
    if (Array.isArray(mat) || (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial || mat.transparent) return;
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const r = g.boundingSphere!.radius * mesh.matrixWorld.getMaxScaleOnAxis();
    parts.push({ mesh, r, cast: wasCast.get(mesh) ?? mesh.castShadow });
  });
  const e = { parts, builtAt: now };
  entries.set(root, e);
  return e;
}

/**
 * Cull the small parts of every model group in the scene for this camera.
 * `viewportPx` is the drawing-buffer height in pixels.
 */
export function cullDetail(scene: THREE.Scene, camera: THREE.PerspectiveCamera, viewportPx: number, now: number) {
  const R = BALANCE.render;
  // Pixels per metre at 1 m from the camera.
  const focal = viewportPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  const cam = camera.position;
  let stagger = 0;
  for (const root of scene.children) {
    if (!(root as THREE.Group).isGroup || !root.visible) continue;
    let e = entries.get(root);
    // Rebuild now and then (parts get added and removed); a few roots a frame.
    if (!e || (now - e.builtAt > REBUILD_SEC && stagger++ < 3)) e = build(root, now);
    const dist = Math.max(1, root.getWorldPosition(tmp).distanceTo(cam));
    const k = focal / dist;
    for (const p of e.parts) {
      const px = p.r * k;
      const hide = px < R.detailHidePx;
      if (hide) p.mesh.layers.set(DETAIL_HIDDEN_LAYER);
      else p.mesh.layers.set(0);
      p.mesh.castShadow = p.cast && !hide && px >= R.detailShadowPx && p.r >= R.minShadowRadiusM;
    }
  }
}
