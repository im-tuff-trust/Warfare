import * as THREE from "three";
import { NATIONS } from "../data/nations";
import { tankDims, type TankDef } from "../data/tanks";
import type { TankLoadoutSpec } from "../systems/tankLoadout";
import { TankModel } from "./tankModel";

/**
 * Garage 3D preview (README §4.2): the selected tank with its installed modules, slowly turning.
 * Loaded on demand so the menu stays light.
 */
export class GaragePreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  private model: TankModel | null = null;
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
    const ground = new THREE.Mesh(new THREE.CircleGeometry(7, 48), new THREE.MeshStandardMaterial({ color: 0x3b3a2c, roughness: 1 }));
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
    this.model = new TankModel(spec.def, dims, NATIONS[base.nation], spec.visuals, spec.gunLengthMult);
    this.model.pose(-0.35, 0.05, 1, false);
    this.pivot.add(this.model.root);
    // Frame the tank: distance from its length.
    const size = Math.max(dims.hull[2] + dims.gunLength * 0.6, 5);
    this.camera.position.set(0, size * 0.55, size * 1.55);
    this.camera.lookAt(0, 1.1, 0);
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
