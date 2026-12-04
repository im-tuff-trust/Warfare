import * as THREE from "three";
import type { NationDef } from "../data/nations";
import type { PlaneDef } from "../data/planes";
import type { PlaneLoadoutSpec } from "../systems/planeLoadout";

/** Canvas roundel / cross / star for wings and fuselage (military markings only, README §7). */
function markTexture(nation: NationDef): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const disc = (r: number, col: string) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(32, 32, r, 0, Math.PI * 2);
    g.fill();
  };
  const star = (col: string) => {
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 28 : 11;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.fill();
  };
  switch (nation.marking) {
    case "balkenkreuz":
      g.fillStyle = "#fff";
      g.fillRect(22, 6, 20, 52);
      g.fillRect(6, 22, 52, 20);
      g.fillStyle = "#111";
      g.fillRect(26, 6, 12, 52);
      g.fillRect(6, 26, 52, 12);
      break;
    case "red_star":
      star("#c62828");
      break;
    case "white_star":
      disc(30, "#1f3f8f");
      star("#f2f2f2");
      break;
    case "roundel":
      disc(30, "#1f3f8f");
      disc(20, "#fff");
      disc(10, "#c62828");
      break;
    case "tricolour_roundel":
      disc(30, "#c62828");
      disc(20, "#fff");
      disc(10, "#1f3f8f");
      break;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Placeholder aircraft: fuselage, wings, tailplane, fin, canopy, propeller(s), landing gear and
 * visible payload. Nose points along -Z.
 */
export class PlaneModel {
  readonly root = new THREE.Group();
  private props: THREE.Object3D[] = [];
  private gear = new THREE.Group();
  private payload = new THREE.Group();
  private paint: THREE.MeshStandardMaterial;
  readonly wingL = new THREE.Group();
  readonly wingR = new THREE.Group();

  constructor(
    readonly def: PlaneDef,
    nation: NationDef,
    visuals: PlaneLoadoutSpec["visuals"] = { pods: [], dropTank: false },
  ) {
    const L = def.lengthM;
    const S = def.wingspanM;
    const fw = 0.55 + def.massKg / 12000;
    this.paint = new THREE.MeshStandardMaterial({ color: nation.vehicleColor, roughness: 0.7, metalness: 0.15 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x222220, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.6 });
    const mark = new THREE.MeshBasicMaterial({ map: markTexture(nation), transparent: true, depthWrite: false });
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    // Fuselage: tapered toward the tail.
    const fus = new THREE.CylinderGeometry(fw * 0.35, fw * 0.6, L, 10).rotateX(Math.PI / 2);
    add(this.root, fus, this.paint, 0, 0, 0);
    add(this.root, new THREE.SphereGeometry(fw * 0.6, 10, 8), this.paint, 0, 0, -L / 2).scale.set(1, 1, 0.8);
    // Canopy.
    add(this.root, new THREE.SphereGeometry(fw * 0.45, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, fw * 0.45, -L * 0.05).scale.set(0.9, 0.9, 2.2);
    // Wings (separate groups so a torn-off wing can disappear).
    const wingZ = -L * 0.12;
    const chord = L * 0.2;
    for (const [side, group] of [[-1, this.wingL], [1, this.wingR]] as const) {
      // Gliders are high-winged (over the cabin).
      group.position.set(0, def.role === "glider" ? fw * 0.55 : -fw * 0.3, wingZ);
      this.root.add(group);
      add(group, new THREE.BoxGeometry(S / 2, 0.14, chord), this.paint, (side * S) / 4, 0, 0);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(chord * 0.7, chord * 0.7), mark);
      m.rotation.x = -Math.PI / 2;
      m.position.set((side * S) / 2.8, 0.08, 0);
      group.add(m);
      if (def.twinEngine) {
        add(group, new THREE.CylinderGeometry(fw * 0.35, fw * 0.3, L * 0.45, 8).rotateX(Math.PI / 2), this.paint, side * S * 0.18, 0, -L * 0.05);
        const prop = this.makeProp(dark, fw * 1.6);
        prop.position.set(side * S * 0.18, 0, -L * 0.28);
        group.add(prop);
        this.props.push(prop);
      }
    }
    // Tail.
    add(this.root, new THREE.BoxGeometry(S * 0.34, 0.1, chord * 0.6), this.paint, 0, 0.1, L / 2 - chord * 0.3);
    add(this.root, new THREE.BoxGeometry(0.1, fw * 1.6, chord * 0.7), this.paint, 0, fw * 0.8, L / 2 - chord * 0.35);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(fw * 0.9, fw * 0.9), mark);
      m.rotation.y = (side * Math.PI) / 2;
      m.position.set(side * (fw * 0.5), 0, L * 0.2);
      this.root.add(m);
    }
    if (!def.twinEngine && def.role !== "glider") {
      const prop = this.makeProp(dark, fw * 2.4);
      prop.position.set(0, 0, -L / 2 - fw * 0.5);
      this.root.add(prop);
      this.props.push(prop);
    }
    // Landing gear.
    for (const side of [-1, 1]) {
      add(this.gear, new THREE.CylinderGeometry(0.06, 0.06, 1.3), dark, side * S * 0.12, -fw * 0.3 - 0.65, wingZ - chord * 0.2);
      add(this.gear, new THREE.CylinderGeometry(0.33, 0.33, 0.2, 12).rotateZ(Math.PI / 2), dark, side * S * 0.12, -fw * 0.3 - 1.3, wingZ - chord * 0.2);
    }
    add(this.gear, new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10).rotateZ(Math.PI / 2), dark, 0, -fw * 0.2 - 0.25, L / 2 - 0.4);
    this.root.add(this.gear);
    this.root.add(this.payload);

    // Fixed Hangar items: gun pods / cannon gondolas under the wings, a drop tank on the belly.
    visuals.pods.forEach((kind, i) => {
      const r = kind === "hmg" ? 0.12 : kind === "cannon" ? 0.16 : 0.22;
      const len = kind === "at" ? L * 0.42 : L * 0.28;
      for (const side of [-1, 1]) {
        const x = side * S * (0.2 + i * 0.07);
        add(this.root, new THREE.CylinderGeometry(r, r * 1.2, len, 8).rotateX(Math.PI / 2), dark, x, -fw * 0.3 - 0.3, wingZ - len * 0.2);
        add(this.root, new THREE.CylinderGeometry(r * 0.35, r * 0.35, len * 0.5, 6).rotateX(Math.PI / 2), dark, x, -fw * 0.3 - 0.3, wingZ - len * 0.7);
      }
    });
    if (visuals.dropTank) {
      add(this.root, new THREE.CapsuleGeometry(0.32, L * 0.22, 4, 10).rotateX(Math.PI / 2), this.paint, 0, -fw * 0.6 - 0.35, -L * 0.02);
    }
  }

  private makeProp(mat: THREE.Material, d: number): THREE.Object3D {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, d / 2, 0.04), mat);
      b.position.y = d / 4;
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / 3;
      arm.add(b);
      g.add(arm);
    }
    return g;
  }

  /** Bombs under the fuselage/wings and rocket rails, for what is still loaded. */
  setPayload(bombs: number[], rockets: number) {
    this.payload.clear();
    const mat = new THREE.MeshStandardMaterial({ color: 0x3d4030, roughness: 0.8 });
    const S = this.def.wingspanM;
    bombs.forEach((kg, i) => {
      const r = 0.12 + Math.cbrt(kg) * 0.035;
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, r * 3.2, 4, 8).rotateX(Math.PI / 2), mat);
      const side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1) * (0.12 + Math.floor((i + 1) / 2) * 0.07) * S;
      m.position.set(side, -0.9 - r, -this.def.lengthM * 0.1);
      this.payload.add(m);
    });
    for (let i = 0; i < rockets; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6).rotateX(Math.PI / 2), mat);
      m.position.set(side * (0.22 + Math.floor(i / 2) * 0.06) * S, -0.6, -this.def.lengthM * 0.14);
      this.payload.add(m);
    }
  }

  update(dt: number, throttle: number, engineOn: boolean, gearDown: boolean, wingL: boolean, wingR: boolean) {
    for (const p of this.props) p.rotation.z += dt * (engineOn ? 8 + throttle * 50 : 0.5);
    this.gear.visible = gearDown;
    this.wingL.visible = wingL;
    this.wingR.visible = wingR;
  }

  setDestroyed(on: boolean, color: number) {
    this.paint.color.set(on ? 0x1d1b18 : color);
  }
}
