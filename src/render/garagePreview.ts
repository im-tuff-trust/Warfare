import * as THREE from "three";
import { NATIONS } from "../data/nations";
import { tankDims, type TankDef } from "../data/tanks";
import type { PlaneDef } from "../data/planes";
import type { PlaneLoadoutSpec } from "../systems/planeLoadout";
import type { TankLoadoutSpec } from "../systems/tankLoadout";
import { PlaneModel } from "./planeModel";
import { TankModel } from "./tankModel";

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
    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointermove", this.onMove);
    this.loop();
  }

  private onDown = (e: PointerEvent) => {
    this.dragging = true;
    this.dragX = e.clientX;
  };
  private onUp = () => {
    this.dragging = false;
  };
  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.spin += (e.clientX - this.dragX) * 0.01;
    this.dragX = e.clientX;
  };

  show(base: TankDef, spec: TankLoadoutSpec) {
    if (this.model) this.pivot.remove(this.model.root);
    const dims = tankDims(base);
    const model = new TankModel(spec.def, dims, NATIONS[base.nation], spec.visuals, spec.gunLengthMult);
    model.pose(-0.35, 0.05, 1, false);
    this.model = model;
    this.pivot.add(model.root);
    // Frame the tank: distance from its length.
    const size = Math.max(dims.hull[2] + dims.gunLength * 0.6, 5);
    this.camera.position.set(0, size * 0.55, size * 1.55);
    this.camera.lookAt(0, 1.1, 0);
  }

  showPlane(base: PlaneDef, spec: PlaneLoadoutSpec) {
    if (this.model) this.pivot.remove(this.model.root);
    const model = new PlaneModel(spec.def, NATIONS[base.nation], spec.visuals);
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
    this.pivot.add(model.root);
    const size = Math.max(base.wingspanM, base.lengthM);
    this.camera.position.set(0, size * 0.5, size * 1.25);
    this.camera.lookAt(0, 1.2, 0);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.dragging) this.spin += dt * 0.25;
    this.pivot.rotation.y = this.spin;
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
    this.renderer.dispose();
  }
}
