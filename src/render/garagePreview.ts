import * as THREE from "three";
import { NATIONS } from "../data/nations";
import { tankDims, type TankDef } from "../data/tanks";
import type { PlaneDef } from "../data/planes";
import type { PlaneLoadoutSpec } from "../systems/planeLoadout";
import type { TankLoadoutSpec } from "../systems/tankLoadout";
import { PlaneModel } from "./planeModel";
import type { PlaneCustom } from "../data/planePaint";
import { ATLAS_COLS, ATLAS_ROWS, TankModel } from "./tankModel";
import type { PaintStroke, PaintTool, TankPaint } from "../data/paint";

export interface PaintBrushState {
  tool: PaintTool;
  color: number;
  size: number;
}

/**
 * Garage / Hangar 3D preview (README §4.2, §5.2): the selected tank or plane with its installed
 * modules or hardpoint items, slowly turning.
 * Loaded on demand so the menu stays light.
 */
export class GaragePreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  private model: { root: THREE.Object3D } | null = null;
  private pivot = new THREE.Group();
  private raf = 0;
  private last = performance.now();
  /** User drag rotation (radians); the turntable keeps turning slowly on top. */
  private spin = -0.6;
  private dragging = false;
  private dragX = 0;
  private dragY = 0;
  /** Orbit: elevation angle and distance multiplier (wheel zoom). */
  private elev = 0.34;
  private zoom = 1;
  private size = 6;
  private tank: TankModel | null = null;
  /** Paint shop: the tool in hand, and the stroke being laid. */
  private brush: PaintBrushState | null = null;
  private stroke: PaintStroke | null = null;
  private strokes: PaintStroke[] = [];
  private lastPx = { x: 0, y: 0 };
  private ray = new THREE.Raycaster();
  private particles: THREE.Points;
  private pVel: THREE.Vector3[] = [];
  private pLife: number[] = [];
  private pNext = 0;
  onStrokes: ((s: PaintStroke[]) => void) | null = null;
  onBarrel: ((color: number) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.scene.add(new THREE.HemisphereLight(0xdfe6ee, 0x4a4632, 1.6));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    sun.position.set(6, 10, 4);
    this.scene.add(sun);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ color: 0x3b3a2c, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground, this.pivot);
    // Spray mist / brush flecks.
    const N = 300;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.particles = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.04, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }));
    this.particles.frustumCulled = false;
    for (let i = 0; i < N; i++) {
      this.pVel.push(new THREE.Vector3());
      this.pLife.push(0);
      geo.getAttribute("position").setXYZ(i, 0, -999, 0);
    }
    this.scene.add(this.particles);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointermove", this.onMove);
    this.loop();
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = Math.max(0.35, Math.min(1.6, this.zoom * Math.exp(e.deltaY * 0.001)));
  };

  private onDown = (e: PointerEvent) => {
    if (this.brush && e.button === 0) {
      this.canvas.setPointerCapture(e.pointerId);
      this.paintAt(e, true);
      return;
    }
    this.dragging = true;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
  };
  private onUp = () => {
    this.dragging = false;
    if (this.stroke) this.endStroke();
    if (this.strokes.length) {
      this.onStrokes?.(this.strokes);
      this.strokes = [];
    }
  };
  private onMove = (e: PointerEvent) => {
    if (this.stroke || (this.brush && e.buttons === 1 && e.target === this.canvas)) {
      if (this.stroke) this.paintAt(e, false);
      return;
    }
    if (!this.dragging) return;
    this.spin += (e.clientX - this.dragX) * 0.01;
    this.elev = Math.max(0.05, Math.min(1.3, this.elev + (e.clientY - this.dragY) * 0.006));
    this.dragX = e.clientX;
    this.dragY = e.clientY;
  };

  /** Pick the tool up (or put it down with null): LMB paints, RMB drags the view. */
  setBrush(b: PaintBrushState | null) {
    this.brush = b;
    this.canvas.style.cursor = b ? "crosshair" : "grab";
  }

  private endStroke() {
    if (this.stroke) this.strokes.push(this.stroke);
    this.stroke = null;
  }

  private paintAt(e: PointerEvent, first: boolean) {
    const t = this.tank;
    const b = this.brush;
    if (!t || !b) return;
    if (!first && Math.hypot(e.clientX - this.lastPx.x, e.clientY - this.lastPx.y) < (b.tool === "spray" ? 6 : 2.5)) return;
    this.lastPx = { x: e.clientX, y: e.clientY };
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const targets: THREE.Object3D[] = [...t.paintables];
    if (t.barrelMesh) targets.push(t.barrelMesh);
    const hit = this.ray.intersectObjects(targets, false)[0];
    if (!hit) {
      this.endStroke();
      return;
    }
    this.burst(hit.point, hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0), b);
    if (hit.object === t.barrelMesh) {
      // The barrel is one colour: painting it recolours the lot.
      this.endStroke();
      if (first) {
        t.setBarrelColor(b.color);
        this.onBarrel?.(b.color);
      }
      return;
    }
    if (!hit.uv) return;
    const u = Math.min(0.9999, Math.max(0, hit.uv.x));
    const v = Math.min(0.9999, Math.max(0, hit.uv.y));
    const cell = Math.floor(u * ATLAS_COLS) + Math.floor((1 - v) * ATLAS_ROWS) * ATLAS_COLS;
    const pt = [Math.round(u * 1e4) / 1e4, Math.round(v * 1e4) / 1e4];
    if (this.stroke && (this.stroke.cell !== cell || this.stroke.pts.length >= 800)) this.endStroke();
    if (!this.stroke) {
      this.stroke = { tool: b.tool, color: b.color, size: b.size, cell, pts: pt };
      t.paintStroke(this.stroke, 0);
    } else {
      this.stroke.pts.push(...pt);
      t.paintStroke(this.stroke, this.stroke.pts.length / 2 - 1);
    }
  }

  /** A puff of mist (spray) or a few flecks (brush) at the paint point. */
  private burst(at: THREE.Vector3, normal: THREE.Vector3, b: PaintBrushState) {
    const pos = this.particles.geometry.getAttribute("position");
    const col = this.particles.geometry.getAttribute("color");
    const c = new THREE.Color(b.color);
    const n = b.tool === "spray" ? 14 : 3;
    for (let k = 0; k < n; k++) {
      const i = this.pNext;
      this.pNext = (this.pNext + 1) % this.pLife.length;
      const spread = b.tool === "spray" ? b.size : b.size * 0.5;
      pos.setXYZ(i, at.x + (Math.random() - 0.5) * spread, at.y + (Math.random() - 0.5) * spread, at.z + (Math.random() - 0.5) * spread);
      col.setXYZ(i, c.r, c.g, c.b);
      this.pVel[i].copy(normal).multiplyScalar(0.3 + Math.random() * 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, Math.random() * 0.3, (Math.random() - 0.5) * 0.6));
      this.pLife[i] = 0.4 + Math.random() * 0.5;
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  /** Repaint from a saved paint job (undo, strip, respray). */
  repaint(p: TankPaint) {
    this.tank?.repaint(p);
  }

  /** Show a tank. A paint job (even an empty one) gives it its own canvas, which can be painted. */
  show(base: TankDef, spec: TankLoadoutSpec, paint: TankPaint | null = null) {
    if (this.model) this.pivot.remove(this.model.root);
    const dims = tankDims(base);
    const model = new TankModel(spec.def, dims, NATIONS[base.nation], spec.visuals, spec.gunLengthMult, paint ?? { strokes: [] });
    model.pose(-0.35, 0.05, 1, false);
    this.model = model;
    this.tank = model;
    this.pivot.add(model.root);
    // Frame the tank: distance from its length.
    this.size = Math.max(dims.hull[2] + dims.gunLength * 0.6, 5);
  }

  showPlane(base: PlaneDef, spec: PlaneLoadoutSpec, paint: PlaneCustom | null = null) {
    if (this.model) this.pivot.remove(this.model.root);
    const model = new PlaneModel(spec.def, NATIONS[base.nation], spec.visuals, paint);
    const bombs: number[] = [];
    let rockets = 0;
    for (const it of spec.payload) {
      if (it.kind === "bomb") for (let i = 0; i < it.count; i++) bombs.push(it.kg);
      else rockets += it.count;
    }
    model.setPayload(bombs.sort((a, b) => b - a), rockets);
    model.update(0, 0, false, true, true, true);
    model.root.position.y = 1.9;
    this.model = model;
    this.tank = null;
    this.pivot.add(model.root);
    this.size = Math.max(base.wingspanM, base.lengthM) * 0.85;
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.dragging && !this.brush) this.spin += dt * 0.25;
    this.pivot.rotation.y = this.spin;
    const d = this.size * 1.35 * this.zoom;
    this.camera.position.set(0, 1.1 + Math.sin(this.elev) * d, Math.cos(this.elev) * d);
    this.camera.lookAt(0, 1.1, 0);
    // Paint particles drift and fade.
    const pos = this.particles.geometry.getAttribute("position");
    let live = false;
    for (let i = 0; i < this.pLife.length; i++) {
      if (this.pLife[i] <= 0) continue;
      live = true;
      this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) pos.setXYZ(i, 0, -999, 0);
      else pos.setXYZ(i, pos.getX(i) + this.pVel[i].x * dt, pos.getY(i) + (this.pVel[i].y - 0.4) * dt, pos.getZ(i) + this.pVel[i].z * dt);
    }
    if (live) pos.needsUpdate = true;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.floor(h * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointermove", this.onMove);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.renderer.dispose();
  }
}
