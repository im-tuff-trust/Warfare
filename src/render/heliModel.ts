import * as THREE from "three";
import type { HeliDef } from "../data/helicopters";
import type { NationDef } from "../data/nations";

/**
 * Procedural helicopter: rounded fuselage with a glazed nose, tail boom, rotor(s) that spin,
 * skids, a nose gun and a door gun on a swivel in the open side door. -Z is forward.
 */
export class HeliModel {
  readonly root = new THREE.Group();
  /** Tilts with the flight (pitch/roll); everything visual hangs off this. */
  readonly body = new THREE.Group();
  readonly doorGun = new THREE.Group();
  private rotors: THREE.Object3D[] = [];
  private tailRotor: THREE.Object3D | null = null;
  private blur: THREE.Mesh[] = [];
  private paint: THREE.MeshStandardMaterial;

  constructor(
    readonly def: HeliDef,
    nation: NationDef,
  ) {
    const L = def.lengthM;
    const paint = (this.paint = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.7, metalness: 0.15 }));
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a26, roughness: 0.8 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x45453f, roughness: 0.4, metalness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fb8c4, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.body);
    const cabW = 1.9;
    const cabH = 2.0;
    const cabL = L * 0.36;
    // Cabin: a stretched capsule.
    add(new THREE.CapsuleGeometry(cabW / 2, cabL, 6, 14).rotateX(Math.PI / 2).scale(1, cabH / cabW, 1), paint, 0, 1.7, -L * 0.05);
    // Glazed nose.
    add(new THREE.SphereGeometry(cabW * 0.52, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6).rotateX(-Math.PI / 2).scale(1, 0.95, 1.15), glass, 0, 1.85, -L * 0.05 - cabL / 2 - 0.2);
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.04, 1.2, 0.04).rotateX(0.5), dark, i * 0.35, 1.95, -L * 0.05 - cabL / 2 - 0.4);
    // Tail boom and fin.
    const boomL = L * 0.5;
    add(new THREE.CylinderGeometry(0.22, 0.55, boomL, 10).rotateX(Math.PI / 2), paint, 0, 2.05, L * 0.05 + cabL / 2 + boomL / 2 - 0.4);
    const tailZ = L * 0.05 + cabL / 2 + boomL - 0.5;
    add(new THREE.BoxGeometry(0.1, 1.5, 0.9).rotateX(-0.25), paint, 0, 2.7, tailZ);
    add(new THREE.BoxGeometry(1.8, 0.08, 0.5), paint, 0, 2.1, tailZ - 0.3);
    // Engine fairing and mast.
    add(new THREE.BoxGeometry(1.2, 0.6, 2.2), paint, 0, 2.95, 0);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.9, 0.04, 0.08), dark, 0, 3.0 + i * 0.1, 0.9);
    // Skids.
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.06, 0.06, L * 0.42, 6).rotateX(Math.PI / 2), metal, sx * 1.15, 0.08, -L * 0.04);
      for (const z of [-L * 0.14, L * 0.07]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 6).rotateZ(sx * 0.35), metal, sx * 0.98, 0.45, z);
    }
    // Open side door (right) and the door gun on its swivel.
    add(new THREE.BoxGeometry(0.05, 1.15, 1.3), dark, cabW / 2 + 0.01, 1.6, -0.2);
    this.doorGun.position.set(cabW / 2 + 0.25, 1.85, -0.2);
    this.body.add(this.doorGun);
    add(new THREE.BoxGeometry(0.1, 0.12, 0.5), metal, 0, 0, 0, this.doorGun);
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6).rotateX(Math.PI / 2), metal, 0, 0.01, -0.55, this.doorGun);
    add(new THREE.BoxGeometry(0.12, 0.14, 0.16), dark, 0.1, -0.06, 0, this.doorGun);
    // Nose gun under the glazing.
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6).rotateX(Math.PI / 2), metal, 0.3, 1.05, -L * 0.05 - cabL / 2 - 0.6);

    // Rotors: blades (visible when slow) plus a faint disc (blur) when fast.
    const rotor = (x: number, y: number, z: number, r: number, blades: number, tilt = 0) => {
      const hub = new THREE.Group();
      hub.position.set(x, y, z);
      hub.rotation.z = tilt;
      this.body.add(hub);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 6), metal, x, y - 0.35, z);
      for (let i = 0; i < blades; i++) {
        const b = add(new THREE.BoxGeometry(r * 2 * 0.98, 0.05, 0.32), dark, 0, 0, 0, hub);
        b.rotation.y = (i * Math.PI) / blades;
      }
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
      disc.position.set(x, y, z);
      this.body.add(disc);
      this.blur.push(disc);
      this.rotors.push(hub);
    };
    if (def.layout === "twin") {
      // Fa 223 / Omega: two rotors on outriggers.
      for (const sx of [-1, 1]) {
        add(new THREE.BoxGeometry(def.rotorR * 1.05, 0.12, 0.3), metal, sx * def.rotorR * 0.6, 2.9, 0);
        rotor(sx * def.rotorR * 1.1, 3.4, 0, def.rotorR, 3, -sx * 0.05);
      }
    } else {
      rotor(0, 3.55, 0, def.rotorR, 3);
      const tr = new THREE.Group();
      tr.position.set(0.25, 2.7, tailZ + 0.1);
      this.body.add(tr);
      for (let i = 0; i < 2; i++) {
        const b = add(new THREE.BoxGeometry(0.04, 1.4, 0.16), dark, 0, 0, 0, tr);
        b.rotation.x = (i * Math.PI) / 2;
      }
      this.tailRotor = tr;
    }

    // Markings on the boom sides.
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const roundel = (cols: string[]) =>
      cols.forEach((col, i) => {
        g.fillStyle = col;
        g.beginPath();
        g.arc(32, 32, 28 - i * 9, 0, Math.PI * 2);
        g.fill();
      });
    if (nation.marking === "balkenkreuz") {
      g.fillStyle = "#fff";
      g.fillRect(22, 6, 20, 52);
      g.fillRect(6, 22, 52, 20);
      g.fillStyle = "#111";
      g.fillRect(26, 6, 12, 52);
      g.fillRect(6, 26, 52, 12);
    } else if (nation.marking === "roundel") roundel(["#1f3f8f", "#fff", "#c62828"]);
    else if (nation.marking === "tricolour_roundel") roundel(["#c62828", "#fff", "#1f3f8f"]);
    else {
      g.fillStyle = nation.marking === "red_star" ? "#c62828" : "#f2f2f2";
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 28 : 11;
        g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
      }
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mark = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), mark);
      p.position.set(sx * (cabW / 2 + 0.02), 1.7, 0.9);
      p.rotation.y = sx * (Math.PI / 2);
      this.body.add(p);
    }
  }

  /** Rotor speed 0..1 (spins the blades; blurs them into a disc when fast). */
  update(dt: number, rotorSpeed: number, doorYaw: number, doorPitch: number) {
    for (const r of this.rotors) r.rotation.y += dt * rotorSpeed * 40;
    if (this.tailRotor) this.tailRotor.rotation.x += dt * rotorSpeed * 90;
    for (const b of this.blur) (b.material as THREE.MeshBasicMaterial).opacity = rotorSpeed * 0.14;
    this.doorGun.rotation.set(doorPitch, doorYaw, 0, "YXZ");
  }

  setDestroyed(d: boolean) {
    this.paint.color.set(d ? 0x2a2622 : this.def.color);
  }
}
