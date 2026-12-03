import * as THREE from "three";
import type { NationDef } from "../data/nations";
import type { TankDef, TankDims } from "../data/tanks";
import type { ModuleVisual } from "../data/tankModules";

/** Canvas-drawn nation marking (military markings only, README §7). */
function markingTexture(nation: NationDef): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 64, 64);
  const star = (fill: string, r: number) => {
    g.fillStyle = fill;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.4;
      g.lineTo(32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  };
  const roundel = (outer: string, mid: string, inner: string) => {
    for (const [r, col] of [
      [28, outer],
      [19, mid],
      [10, inner],
    ] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(32, 32, r, 0, Math.PI * 2);
      g.fill();
    }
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
      star("#c62828", 28);
      break;
    case "white_star":
      star("#f2f2f2", 28);
      break;
    case "roundel":
      roundel("#1f3f8f", "#fff", "#c62828");
      break;
    case "tricolour_roundel":
      roundel("#c62828", "#fff", "#1f3f8f");
      break;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Primitive tank model: hull, tracks, road wheels, turret (yaw), gun (pitch), hatch and an
 * exposed commander figure. Proportions come from `tankDims`.
 */
export class TankModel {
  readonly root = new THREE.Group();
  readonly turret = new THREE.Group();
  readonly gun = new THREE.Group();
  readonly muzzle = new THREE.Object3D();
  /** Where the commander's head is when turned out (camera pivot / hitboxes). */
  readonly cupola = new THREE.Object3D();
  private hatch: THREE.Mesh;
  private commander: THREE.Group;
  private bodyMats: THREE.MeshStandardMaterial[] = [];
  private trackOffset = 0;
  private trackTex: THREE.CanvasTexture;
  readonly hullY: number;
  readonly turretY: number;

  constructor(
    readonly def: TankDef,
    readonly dims: TankDims,
    nation: NationDef,
    visuals: readonly ModuleVisual[] = [],
    gunLengthMult = 1,
  ) {
    const [hw, hh, hl] = dims.hull;
    const [tw, th, tl] = dims.turret;
    const clearance = 0.42 * (hh / 1.25);
    this.hullY = clearance + hh / 2;
    this.turretY = clearance + hh + th / 2;

    const paint = new THREE.MeshStandardMaterial({ color: nation.vehicleColor, roughness: 0.85, metalness: 0.1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2a26, roughness: 0.9 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3a36, roughness: 0.5, metalness: 0.6 });
    this.bodyMats.push(paint);

    // Track texture (scrolls when moving).
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#26251f";
    g.fillRect(0, 0, 16, 64);
    g.fillStyle = "#3b3a33";
    for (let y = 0; y < 64; y += 8) g.fillRect(0, y, 16, 4);
    this.trackTex = new THREE.CanvasTexture(c);
    this.trackTex.wrapS = this.trackTex.wrapT = THREE.RepeatWrapping;
    this.trackTex.repeat.set(1, hl / 0.6);
    const trackMat = new THREE.MeshStandardMaterial({ map: this.trackTex, roughness: 1 });

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Hull: main box plus a sloped glacis wedge at the front.
    add(this.root, new THREE.BoxGeometry(hw - dims.trackWidth * 2, hh, hl), paint, 0, this.hullY, 0);
    const upper = add(this.root, new THREE.BoxGeometry(hw, hh * 0.45, hl * 0.92), paint, 0, this.hullY + hh * 0.28, hl * 0.02);
    upper.castShadow = true;
    const glacis = add(this.root, new THREE.BoxGeometry(hw - dims.trackWidth * 2, hh * 0.7, 0.3), paint, 0, this.hullY + hh * 0.05, -hl / 2 - 0.05);
    glacis.rotation.x = -0.9;

    // Tracks and road wheels.
    const trackH = clearance + hh * 0.55;
    for (const side of [-1, 1]) {
      const x = side * (hw / 2 - dims.trackWidth / 2);
      add(this.root, new THREE.BoxGeometry(dims.trackWidth, trackH, hl * 1.02), trackMat, x, trackH / 2, 0);
      const wheels = Math.max(4, Math.round(hl / 1.1));
      for (let i = 0; i < wheels; i++) {
        const z = -hl / 2 + 0.5 + (i * (hl - 1)) / (wheels - 1);
        const w = add(this.root, new THREE.CylinderGeometry(0.32, 0.32, 0.12, 12), dark, x + side * (dims.trackWidth / 2 + 0.04), 0.4, z);
        w.rotation.z = Math.PI / 2;
      }
    }

    // Turret (or casemate superstructure).
    this.turret.position.set(0, this.turretY, dims.turretZ);
    this.root.add(this.turret);
    add(this.turret, new THREE.BoxGeometry(tw, th, tl), paint, 0, 0, 0);
    const mantlet = add(this.turret, new THREE.BoxGeometry(tw * 0.45, th * 0.7, 0.3), metal, 0, -th * 0.05, -tl / 2 - 0.12);
    mantlet.castShadow = true;

    // Markings on both turret sides.
    const markMat = new THREE.MeshBasicMaterial({ map: markingTexture(nation), transparent: true, depthWrite: false });
    for (const side of [-1, 1]) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(th * 0.8, th * 0.8), markMat);
      plane.position.set(side * (tw / 2 + 0.01), 0, 0.1);
      plane.rotation.y = side * (Math.PI / 2);
      this.turret.add(plane);
    }

    // Gun: pivots at the mantlet.
    this.gun.position.set(0, -th * 0.05, -tl / 2 - 0.2);
    this.turret.add(this.gun);
    const r = 0.05 + def.mainGun.caliberMm / 1400;
    const gunLength = dims.gunLength * gunLengthMult;
    const barrel = add(this.gun, new THREE.CylinderGeometry(r, r * 1.15, gunLength, 10), metal, 0, 0, -gunLength / 2);
    barrel.rotation.x = Math.PI / 2;
    if (gunLengthMult > 1) add(this.gun, new THREE.CylinderGeometry(r * 1.6, r * 1.6, 0.35, 10), metal, 0, 0, -gunLength + 0.15).rotation.x = Math.PI / 2;
    this.muzzle.position.set(0, 0, -gunLength - 0.1);
    this.gun.add(this.muzzle);

    // Hatch + commander figure.
    const hatchBase = new THREE.Group();
    hatchBase.position.set(tw * 0.15, th / 2, tl * 0.15);
    this.turret.add(hatchBase);
    this.hatch = add(hatchBase, new THREE.CylinderGeometry(0.33, 0.33, 0.06, 12), paint, 0, 0.03, 0);
    this.hatch.geometry.translate(0, 0, 0.33);
    this.hatch.position.z = -0.33;
    this.commander = new THREE.Group();
    const uniform = new THREE.MeshStandardMaterial({ color: nation.uniformColor, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd2a27c, roughness: 0.8 });
    const gear = new THREE.MeshStandardMaterial({ color: nation.gearColor });
    add(this.commander, new THREE.BoxGeometry(0.42, 0.5, 0.28), uniform, 0, 0.25, 0);
    add(this.commander, new THREE.SphereGeometry(0.13, 10, 8), skin, 0, 0.62, 0);
    add(this.commander, new THREE.SphereGeometry(0.155, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), gear, 0, 0.65, 0);
    hatchBase.add(this.commander);
    this.cupola.position.set(0, 0.62, 0);
    this.commander.add(this.cupola);

    this.addModules(visuals, add, { paint, dark, metal }, hatchBase);
  }

  /** Placeholder shapes for installed Garage modules (README §4.2). */
  private addModules(
    visuals: readonly ModuleVisual[],
    add: (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => THREE.Mesh,
    mats: { paint: THREE.Material; dark: THREE.Material; metal: THREE.Material },
    hatchBase: THREE.Object3D,
  ) {
    const [hw, hh, hl] = this.dims.hull;
    const [tw, th, tl] = this.dims.turret;
    const tracks = this.dims.trackWidth;
    const sand = new THREE.MeshStandardMaterial({ color: 0x9c8a62, roughness: 1 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8d8b84, roughness: 1 });
    const olive = new THREE.MeshStandardMaterial({ color: 0x4a4f36, roughness: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0xa8372a, roughness: 0.7 });
    const frontZ = -hl / 2;
    const deckY = this.hullY + hh / 2;
    for (const v of new Set(visuals)) {
      switch (v) {
        case "trackLinks":
          for (let i = 0; i < 4; i++) add(this.root, new THREE.BoxGeometry(hw * 0.6, 0.1, 0.22), mats.dark, 0, this.hullY + hh * 0.05 + i * 0.12 - 0.2, frontZ - 0.25 + i * 0.07).rotation.x = -0.9;
          add(this.turret, new THREE.BoxGeometry(tw * 0.7, 0.1, 0.24), mats.dark, 0, th * 0.25, -tl / 2 - 0.04);
          break;
        case "sandbags":
          for (let i = 0; i < 5; i++) add(this.root, new THREE.BoxGeometry(0.5, 0.25, 0.35), sand, -hw * 0.3 + i * hw * 0.15, this.hullY + hh * 0.2, frontZ + 0.2);
          for (const side of [-1, 1]) add(this.root, new THREE.BoxGeometry(0.35, 0.3, hl * 0.6), sand, side * (hw / 2 - 0.1), deckY + 0.1, 0);
          break;
        case "spacedPlates":
          for (const side of [-1, 1]) add(this.turret, new THREE.BoxGeometry(0.05, th * 0.85, tl * 0.85), mats.paint, side * (tw / 2 + 0.14), 0, 0.05);
          break;
        case "skirts":
          for (const side of [-1, 1]) add(this.root, new THREE.BoxGeometry(0.04, hh * 0.55, hl * 0.85), mats.paint, side * (hw / 2 + 0.12), this.hullY + hh * 0.05, 0);
          break;
        case "concrete":
          add(this.root, new THREE.BoxGeometry(hw - tracks * 2, hh * 0.8, 0.3), concrete, 0, this.hullY + hh * 0.05, frontZ - 0.32).rotation.x = -0.9;
          break;
        case "pintle": {
          const mg = new THREE.Group();
          mg.position.set(0.32, 0.35, 0);
          add(mg, new THREE.CylinderGeometry(0.025, 0.025, 0.4, 6), mats.metal, 0, -0.15, 0);
          add(mg, new THREE.BoxGeometry(0.08, 0.1, 0.5), mats.metal, 0, 0.05, -0.1);
          add(mg, new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6), mats.metal, 0, 0.06, -0.5).rotation.x = Math.PI / 2;
          hatchBase.add(mg);
          break;
        }
        case "coaxUpgrade":
          add(this.turret, new THREE.BoxGeometry(0.2, 0.18, 0.3), olive, tw * 0.25, -th * 0.15, -tl / 2 + 0.05);
          break;
        case "hullMg":
          add(this.root, new THREE.SphereGeometry(0.14, 8, 6), mats.metal, hw * 0.22, this.hullY + hh * 0.3, frontZ - 0.05);
          add(this.root, new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), mats.metal, hw * 0.22, this.hullY + hh * 0.3, frontZ - 0.3).rotation.x = Math.PI / 2;
          break;
        case "rocketRails":
          for (const side of [-1, 1])
            for (let i = 0; i < 2; i++) add(this.turret, new THREE.CylinderGeometry(0.07, 0.07, 1.4, 8), olive, side * (tw / 2 + 0.25), -th * 0.1 + i * 0.18, -0.2).rotation.x = Math.PI / 2;
          break;
        case "calliope": {
          const rack = new THREE.Group();
          rack.position.set(0, th / 2 + 0.55, -0.1);
          for (let x = 0; x < 6; x++)
            for (let y = 0; y < 3; y++) add(rack, new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), olive, -0.6 + x * 0.24, y * 0.15, 0).rotation.x = Math.PI / 2;
          this.turret.add(rack);
          break;
        }
        case "schreckMount":
          for (const side of [-1, 1]) add(this.turret, new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8), olive, side * (tw / 2 + 0.2), th * 0.1, -0.1).rotation.x = Math.PI / 2;
          break;
        case "smoke":
          for (const side of [-1, 1])
            for (let i = 0; i < 3; i++) add(this.turret, new THREE.CylinderGeometry(0.05, 0.05, 0.22, 6), mats.metal, side * (tw / 2 - 0.05), th * 0.1 + i * 0.1, -tl / 2 + 0.2).rotation.x = -0.6;
          break;
        case "optics":
          add(this.turret, new THREE.BoxGeometry(0.18, 0.18, 0.22), mats.metal, -tw * 0.25, th / 2 + 0.09, -tl * 0.25);
          break;
        case "radio":
          add(this.turret, new THREE.CylinderGeometry(0.012, 0.012, 2.4, 4), mats.dark, -tw * 0.4, th / 2 + 1.2, tl * 0.4);
          break;
        case "extinguisher":
          add(this.root, new THREE.CylinderGeometry(0.09, 0.09, 0.5, 8), red, -hw * 0.3, deckY + 0.1, hl * 0.42).rotation.z = Math.PI / 2;
          break;
        case "spareParts":
          add(this.root, new THREE.BoxGeometry(0.6, 0.3, 0.4), olive, hw * 0.25, deckY + 0.15, hl * 0.38);
          break;
        case "longBarrel":
        case "shortBarrel":
        case "ammoRacks":
          break;
      }
    }
  }

  /** turretYaw/gunPitch in radians, relative to the hull; hatch 0 = closed, 1 = open. */
  pose(turretYaw: number, gunPitch: number, hatch: number, occupied: boolean) {
    this.turret.rotation.y = turretYaw;
    this.gun.rotation.x = gunPitch;
    this.hatch.rotation.x = hatch * 1.9;
    this.commander.visible = occupied && hatch > 0.05;
    // Commander rises out of the hatch as it opens; the cupola point stays meaningful when closed.
    this.commander.position.y = -0.75 + hatch * 0.75;
  }

  scrollTracks(distance: number) {
    this.trackOffset += distance / 0.6;
    this.trackTex.offset.y = this.trackOffset;
  }

  setDestroyed(destroyed: boolean, nationColor: number) {
    for (const m of this.bodyMats) m.color.set(destroyed ? 0x1e1c1a : nationColor);
  }
}
