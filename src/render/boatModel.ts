import * as THREE from "three";
import type { BoatDef } from "../data/boats";
import type { NationDef } from "../data/nations";

/**
 * Procedural boats and submarines. -Z is forward; y = 0 is the waterline (the sea surface hides
 * everything below it). `body` pitches and rolls with the waves; the gun mount turns on its own.
 *  - torpedo boat: a planing hull with a pointed bow, a bridge, torpedo tubes, an autocannon aft;
 *  - landing craft: a box hull with an open well and a bow ramp that drops;
 *  - submarine: a cigar hull with a flat casing deck, a conning tower, periscopes, a deck gun.
 */
export class BoatModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  /** Turns (yaw) and elevates (gunBarrel x rotation) toward the target. */
  readonly gunMount = new THREE.Group();
  readonly gunBarrel = new THREE.Group();
  /** Landing craft bow ramp (hinged at its foot). */
  readonly ramp = new THREE.Group();
  /** Submarine periscope (raised at periscope depth). */
  readonly periscope = new THREE.Group();
  private paint: THREE.MeshStandardMaterial;
  private deckMat: THREE.MeshStandardMaterial;
  /** Where the gun's muzzle is, in body space. */
  readonly gunPos = new THREE.Vector3();

  constructor(
    readonly def: BoatDef,
    nation: NationDef,
  ) {
    const L = def.lengthM;
    const B = def.beamM;
    const D = def.draftM;
    const F = def.freeboardM;
    this.paint = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.65, metalness: 0.2 });
    this.deckMat = new THREE.MeshStandardMaterial({ color: def.kind === "submarine" ? 0x2f3236 : 0x8a7a5c, roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.6, metalness: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x8fa6b0, roughness: 0.1, metalness: 0.3 });
    const flagMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(nation.themeColor), roughness: 0.8, side: THREE.DoubleSide });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.body);

    let mastTop: THREE.Vector3;
    if (def.kind === "submarine") {
      // Pressure hull: a lathed cigar, the casing deck on top.
      const R = B / 2;
      const prof: THREE.Vector2[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        // Blunt bow (t=1), long taper to the stern (t=0).
        const r = t > 0.85 ? R * Math.sqrt(Math.max(0, 1 - ((t - 0.85) / 0.15) ** 2)) : t < 0.35 ? R * (0.15 + 0.85 * Math.sin((t / 0.35) * (Math.PI / 2))) : R;
        prof.push(new THREE.Vector2(Math.max(0.02, r), (t - 0.5) * L));
      }
      const hull = new THREE.LatheGeometry(prof, 18).rotateX(-Math.PI / 2);
      // Hull centre sits a little below the deck line.
      const hullY = F - R - 0.4;
      add(hull, this.paint, 0, hullY, 0);
      add(new THREE.BoxGeometry(B * 0.42, 0.35, L * 0.78), this.deckMat, 0, F - 0.15, -L * 0.03);
      // Conning tower.
      const towerL = Math.max(6, L * 0.11);
      const towerH = 3.6;
      add(new THREE.CapsuleGeometry(1.1, towerL - 2.2, 4, 10).rotateX(Math.PI / 2).scale(1, towerH / 2.2, 1), this.paint, 0, F + towerH / 2 - 0.2, -L * 0.04);
      add(new THREE.BoxGeometry(2.0, 0.5, towerL * 0.55), dark, 0, F + towerH - 0.1, -L * 0.04 - towerL * 0.1);
      this.periscope.position.set(0, F + towerH, -L * 0.04 + towerL * 0.15);
      add(new THREE.CylinderGeometry(0.09, 0.11, 4.5, 6), dark, 0, 2.25, 0, this.periscope);
      add(new THREE.BoxGeometry(0.22, 0.3, 0.35), dark, 0, 4.5, -0.08, this.periscope);
      this.body.add(this.periscope);
      add(new THREE.CylinderGeometry(0.06, 0.06, 3, 5), dark, 0, F + towerH + 1.5, -L * 0.04 - towerL * 0.25);
      mastTop = new THREE.Vector3(0, F + towerH + 3, -L * 0.04 - towerL * 0.25);
      // Deck gun forward of the tower.
      this.gunMount.position.set(0, F + 0.05, -L * 0.04 - towerL / 2 - 4);
      add(new THREE.CylinderGeometry(0.55, 0.7, 1.1, 10), dark, 0, 0.55, 0, this.gunMount);
      add(new THREE.BoxGeometry(1.2, 1.0, 1.4), this.paint, 0, 1.3, 0.2, this.gunMount);
      this.gunBarrel.position.set(0, 1.4, -0.3);
      add(new THREE.CylinderGeometry(0.08, 0.12, 3.6, 8).rotateX(Math.PI / 2), dark, 0, 0, -1.8, this.gunBarrel);
      this.gunMount.add(this.gunBarrel);
      this.body.add(this.gunMount);
      this.gunPos.set(0, F + 1.45, this.gunMount.position.z - 3.7);
      // Bow planes and rudder.
      add(new THREE.BoxGeometry(B * 1.5, 0.12, 1.4), this.paint, 0, hullY, -L * 0.42);
      add(new THREE.BoxGeometry(0.2, 2.6, 2.4), this.paint, 0, hullY, L * 0.49);
    } else if (def.kind === "landing") {
      // Box hull, open well, bow ramp.
      const wall = 0.25;
      add(new THREE.BoxGeometry(B, D + 0.3, L), this.paint, 0, -D / 2 + 0.15, 0);
      add(new THREE.BoxGeometry(B - wall * 2, 0.1, L - 3.6), this.deckMat, 0, 0.32, 0.6);
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(wall, F, L - 1), this.paint, sx * (B / 2 - wall / 2), F / 2 + 0.2, 0.2);
      // Stern cockpit and engine house.
      add(new THREE.BoxGeometry(B, F + 0.4, 2.6), this.paint, 0, F / 2 + 0.3, L / 2 - 1.3);
      add(new THREE.BoxGeometry(1.0, 0.8, 0.9), dark, B * 0.22, F + 0.9, L / 2 - 1.9);
      // Ramp hinged at the bow floor.
      this.ramp.position.set(0, 0.25, -L / 2 + 0.6);
      add(new THREE.BoxGeometry(B - 0.3, F + 0.3, 0.22), this.paint, 0, (F + 0.3) / 2, 0, this.ramp);
      this.body.add(this.ramp);
      mastTop = new THREE.Vector3(B * 0.3, F + 2.8, L / 2 - 1.2);
      this.gunPos.set(0, F + 1, L / 2 - 1.9);
    } else {
      // Planing hull: plan-view outline (pointed bow) extruded from the keel to the deck.
      const shape = new THREE.Shape();
      const half = B / 2;
      shape.moveTo(-half, -L / 2);
      shape.lineTo(half, -L / 2);
      shape.lineTo(half, L * 0.12);
      shape.quadraticCurveTo(half * 0.95, L * 0.38, 0, L / 2);
      shape.quadraticCurveTo(-half * 0.95, L * 0.38, -half, L * 0.12);
      shape.lineTo(-half, -L / 2);
      const hull = new THREE.ExtrudeGeometry(shape, { depth: D + F, bevelEnabled: false }).rotateX(-Math.PI / 2);
      add(hull, this.paint, 0, -D, 0);
      add(new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.96, 1, 0.98), this.deckMat, 0, F, 0);
      // Bridge and cabin.
      add(new THREE.BoxGeometry(B * 0.55, 1.6, L * 0.18), this.paint, 0, F + 0.8, -L * 0.08);
      add(new THREE.BoxGeometry(B * 0.5, 0.45, 0.1), glass, 0, F + 1.35, -L * 0.17 - 0.02);
      add(new THREE.BoxGeometry(B * 0.42, 0.9, L * 0.12), this.paint, 0, F + 2.0, -L * 0.04);
      // Torpedo tubes along the sides, pointing forward.
      const tubes = Math.min(4, Math.max(2, def.torpedoes));
      for (let k = 0; k < tubes; k++) {
        const sx = k % 2 === 0 ? 1 : -1;
        const row = Math.floor(k / 2);
        add(new THREE.CylinderGeometry(0.3, 0.3, L * 0.26, 10).rotateX(Math.PI / 2), dark, sx * (half - 0.45 - row * 0.65), F + 0.35, -L * 0.2);
      }
      // Autocannon aft.
      this.gunMount.position.set(0, F + 0.05, L * 0.32);
      add(new THREE.CylinderGeometry(0.5, 0.6, 0.6, 10), dark, 0, 0.3, 0, this.gunMount);
      add(new THREE.BoxGeometry(0.9, 0.9, 0.12), this.paint, 0, 0.9, -0.45, this.gunMount);
      this.gunBarrel.position.set(0, 0.95, 0);
      add(new THREE.CylinderGeometry(0.05, 0.07, 2.1, 8).rotateX(Math.PI / 2), dark, 0, 0, -1.05, this.gunBarrel);
      this.gunMount.add(this.gunBarrel);
      this.body.add(this.gunMount);
      this.gunPos.set(0, F + 1.0, L * 0.32 - 2.1);
      mastTop = new THREE.Vector3(0, F + 4.4, -L * 0.02);
      add(new THREE.CylinderGeometry(0.06, 0.08, 2.0, 5), dark, 0, F + 3.4, -L * 0.02);
      // Depth-charge racks on the stern.
      for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) add(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 8), dark, sx * (half - 0.6), F + 0.3, L / 2 - 1 - k * 0.8);
    }
    // Pennant in the nation's colour.
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), flagMat);
    flag.position.copy(mastTop).add(new THREE.Vector3(0, 0, 0.75));
    flag.rotation.y = Math.PI / 2;
    this.body.add(flag);
  }

  /** Point the gun: yaw relative to the hull, pitch up positive. */
  aimGun(yaw: number, pitch: number) {
    this.gunMount.rotation.y = yaw;
    this.gunBarrel.rotation.x = pitch;
  }

  setRamp(open: number) {
    this.ramp.rotation.x = -open * 1.35;
  }

  setPeriscope(up: boolean) {
    this.periscope.visible = up;
  }

  setDestroyed(d: boolean) {
    this.paint.color.set(d ? 0x2a2622 : this.def.color);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }
}
