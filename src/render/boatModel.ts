import * as THREE from "three";
import type { BoatDef } from "../data/boats";
import type { NationDef } from "../data/nations";

/**
 * Procedural boats and submarines. -Z is forward; y = 0 is the waterline (the sea surface hides
 * everything below it). `body` pitches and rolls with the waves; the gun mount turns on its own.
 *  - torpedo boat: a planing hull with a pointed bow, a bridge, torpedo tubes, an autocannon aft;
 *  - landing craft: a box hull with an open well and a bow ramp that drops;
 *  - submarine: a cigar hull with a flat casing deck, a conning tower, periscopes, a deck gun;
 *  - destroyer: a long fine hull, bridge and mast, funnels, turrets fore and aft (the first is
 *    `gunMount`, the rest in `turrets`), a torpedo launcher, AA guns, depth-charge racks.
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
  /** The sailors on deck (hidden when the boat is under or sunk). */
  private crew = new THREE.Group();
  /** Landing craft: the troops standing in the well, shown as many as are aboard. */
  private troops: THREE.Object3D[] = [];
  /** Destroyers: the other main-gun turrets; `aft` ones stow pointing astern. Muzzle tips for firing. */
  readonly turrets: { mount: THREE.Group; barrel: THREE.Group; tip: THREE.Object3D; aft: boolean }[] = [];
  readonly gunTip = new THREE.Object3D();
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
    this.deckMat = new THREE.MeshStandardMaterial({ color: def.kind === "submarine" ? 0x2f3236 : def.kind === "destroyer" ? 0x55595c : 0x8a7a5c, roughness: 0.9 });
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
    } else if (def.kind === "destroyer") {
      // Long, fine hull: sharp bow, square transom.
      const half = B / 2;
      const shape = new THREE.Shape();
      shape.moveTo(-half * 0.8, -L / 2);
      shape.lineTo(half * 0.8, -L / 2);
      shape.quadraticCurveTo(half, -L * 0.3, half, -L * 0.05);
      shape.quadraticCurveTo(half * 0.92, L * 0.32, 0, L / 2);
      shape.quadraticCurveTo(-half * 0.92, L * 0.32, -half, -L * 0.05);
      shape.quadraticCurveTo(-half, -L * 0.3, -half * 0.8, -L / 2);
      add(new THREE.ExtrudeGeometry(shape, { depth: D + F, bevelEnabled: false }).rotateX(-Math.PI / 2), this.paint, 0, -D, 0);
      add(new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.97, 1, 0.985), this.deckMat, 0, F, 0);
      // Bridge: block, upper bridge with windows, fire-control director on top; mast behind.
      const bz = -L * 0.2;
      add(new THREE.BoxGeometry(B * 0.5, 3, L * 0.08), this.paint, 0, F + 1.5, bz);
      add(new THREE.BoxGeometry(B * 0.62, 0.2, L * 0.05), this.paint, 0, F + 3.05, bz - L * 0.01);
      add(new THREE.BoxGeometry(B * 0.42, 1.7, L * 0.05), this.paint, 0, F + 3.95, bz);
      add(new THREE.BoxGeometry(B * 0.4, 0.5, 0.1), glass, 0, F + 4.3, bz - L * 0.025 - 0.02);
      add(new THREE.BoxGeometry(1.8, 1.1, 2.2), dark, 0, F + 5.35, bz + 0.5);
      add(new THREE.CylinderGeometry(0.18, 0.28, 11, 6), dark, 0, F + 5.5, bz + L * 0.055);
      add(new THREE.BoxGeometry(5, 0.12, 0.12), dark, 0, F + 9, bz + L * 0.055);
      mastTop = new THREE.Vector3(0, F + 11, bz + L * 0.055);
      // Deckhouse and funnels amidships.
      add(new THREE.BoxGeometry(B * 0.42, 2, L * 0.26), this.paint, 0, F + 1, -L * 0.02);
      const nf = def.funnels ?? 2;
      for (let k = 0; k < nf; k++) {
        const z = -L * 0.09 + (k * L * 0.13) / Math.max(1, nf - 1);
        add(new THREE.CylinderGeometry(1.2, 1.35, 5, 12).scale(1, 1, 1.5), this.paint, 0, F + 4.4, z);
        add(new THREE.CylinderGeometry(1.22, 1.22, 0.6, 12).scale(1, 1, 1.5), dark, 0, F + 7.1, z);
      }
      // Torpedo launcher (a bundle of tubes on a turntable) between the funnels and the aft guns.
      add(new THREE.CylinderGeometry(1.3, 1.3, 0.4, 12), dark, 0, F + 0.2, L * 0.15);
      for (let k = -2; k <= 2; k++) add(new THREE.CylinderGeometry(0.27, 0.27, 7, 8).rotateZ(Math.PI / 2), dark, 0, F + 0.75, L * 0.15 + k * 0.6);
      // Aft deckhouse.
      add(new THREE.BoxGeometry(B * 0.4, 2.2, L * 0.09), this.paint, 0, F + 1.1, L * 0.27);
      // AA guns at the deck MG stations (see Boat.fireMgs).
      for (let k = 0; k < Math.min(4, def.mgs); k++) {
        const sx = k % 2 === 0 ? 1 : -1;
        const z = L * (k < 2 ? -0.18 : 0.1);
        add(new THREE.CylinderGeometry(0.35, 0.45, 0.9, 8), dark, sx * B * 0.3, F + 0.45, z);
        add(new THREE.CylinderGeometry(0.05, 0.05, 2, 6).rotateX(Math.PI / 2 - 0.6), dark, sx * B * 0.3, F + 1.3, z - 0.5);
      }
      // Depth-charge racks and throwers aft.
      for (const sx of [-1, 1]) {
        add(new THREE.BoxGeometry(0.9, 0.9, 4), dark, sx * B * 0.25, F + 0.45, L / 2 - 3);
        add(new THREE.CylinderGeometry(0.3, 0.3, 0.8, 8), dark, sx * B * 0.38, F + 0.4, L * 0.4);
      }
      // Main-gun turrets: two forward (the second superfiring), the rest aft.
      const turret = (mount: THREE.Group, barrel: THREE.Group, tip: THREE.Object3D, z: number, raise: number) => {
        mount.position.set(0, F + 0.05 + raise, z);
        add(new THREE.CylinderGeometry(1.4, 1.5, 0.5, 14), dark, 0, 0.25, 0, mount);
        add(new THREE.BoxGeometry(2.8, 1.9, 4.2), this.paint, 0, 1.3, 0.2, mount);
        add(new THREE.BoxGeometry(2.4, 0.5, 1.2), this.paint, 0, 2.4, 1.3, mount);
        barrel.position.set(0, 1.3, -1.8);
        add(new THREE.CylinderGeometry(0.1, 0.14, 6, 8).rotateX(Math.PI / 2), dark, 0, 0, -3, barrel);
        tip.position.set(0, 0, -6);
        barrel.add(tip);
        mount.add(barrel);
        this.body.add(mount);
      };
      const n = def.turrets ?? 4;
      const aftN = n - 2;
      turret(this.gunMount, this.gunBarrel, this.gunTip, -L * 0.36, 0);
      this.gunPos.set(0, F + 1.4, -L * 0.36 - 7.8);
      const extra: [number, number, boolean][] = [[-L * 0.29, 1.6, false]];
      const aftZ = aftN >= 3 ? [L * 0.22, L * 0.31, L * 0.39] : aftN === 2 ? [L * 0.32, L * 0.4] : aftN === 1 ? [L * 0.37] : [];
      aftZ.forEach((z, k) => extra.push([z, k === aftN - 2 ? 2.2 : 0, true]));
      for (const [z, raise, aft] of extra) {
        const t = { mount: new THREE.Group(), barrel: new THREE.Group(), tip: new THREE.Object3D(), aft };
        turret(t.mount, t.barrel, t.tip, z, raise);
        if (aft) t.mount.rotation.y = Math.PI;
        this.turrets.push(t);
      }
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
    // Crew: low-poly sailors at their stations, troops in a landing craft's well.
    this.body.add(this.crew);
    const sailor = sailorParts(nation);
    const man = (x: number, y: number, z: number, opts: { yaw?: number; parent?: THREE.Object3D; soldier?: boolean; lean?: number } = {}) => {
      const g = new THREE.Group();
      const parts = opts.soldier ? sailor.troop : sailor.sailor;
      for (const [geo, mat, py] of parts) {
        const m = new THREE.Mesh(geo, mat);
        m.userData.sharedGeo = true;
        m.position.y = py;
        m.castShadow = true;
        g.add(m);
      }
      g.position.set(x, y, z);
      g.rotation.set(opts.lean ?? 0, opts.yaw ?? 0, 0, "YXZ");
      (opts.parent ?? this.crew).add(g);
      return g;
    };
    if (def.kind === "patrol") {
      const d = F + 0.08; // deck top
      man(0, d, L * 0.01 + 0.45); // helmsman at the wheel behind the bridge
      man(B * 0.3, d, L * 0.08, { yaw: -0.5 }); // MG gunners either side
      man(-B * 0.3, d, L * 0.08, { yaw: 0.5 });
      man(0, d, -L * 0.4, { lean: 0.1 }); // lookout in the bow
      man(0.2, 0.05, 0.75, { parent: this.gunMount, lean: 0.25 }); // on the cannon
      man(B * 0.25, d, L * 0.44, { yaw: Math.PI }); // depth charges aft
    } else if (def.kind === "landing") {
      man(B * 0.22, F + 0.3, L / 2 - 1.3, { yaw: 0 }); // coxswain in the stern
      man(-B * 0.25, F + 0.3, L / 2 - 1.4, { yaw: 0.3 }); // gunner
      // Troops in the well, rows of three facing the ramp.
      const rows = Math.ceil(def.passengers / 3);
      for (let k = 0; k < def.passengers; k++) {
        const row = Math.floor(k / 3);
        const col = (k % 3) - 1;
        const t = man(col * (B * 0.27), 0.37, -L / 2 + 2.4 + (row * (L - 5.5)) / Math.max(1, rows - 1), { soldier: true, yaw: (Math.random() - 0.5) * 0.3 });
        t.visible = false;
        this.troops.push(t);
      }
    } else if (def.kind === "destroyer") {
      const d = F + 0.1;
      const bz = -L * 0.2;
      man(B * 0.27, F + 3.15, bz - 1, { yaw: -0.4 }); // officers on the bridge wings
      man(-B * 0.27, F + 3.15, bz - 0.6, { yaw: 0.5 });
      man(0, d, -L * 0.44, { lean: 0.1 }); // lookout in the bow
      for (let k = 0; k < Math.min(4, def.mgs); k++) {
        const sx = k % 2 === 0 ? 1 : -1;
        man(sx * B * 0.3, d, L * (k < 2 ? -0.18 : 0.1) + 1, { yaw: sx * 0.3 }); // AA gunners
      }
      man(1.6, d, L * 0.15 + 2.5, { yaw: Math.PI }); // torpedo crew
      man(B * 0.25, d, L / 2 - 6, { yaw: Math.PI }); // depth charges aft
      man(-B * 0.25, d, L / 2 - 6.5, { yaw: Math.PI - 0.3 });
      man(-B * 0.32, d, -L * 0.05, { yaw: Math.PI / 2 }); // deck hands
      man(B * 0.32, d, L * 0.05, { yaw: -Math.PI / 2 });
    } else if (def.kind === "submarine") {
      // Lookouts up on the conning tower, the deck gun's crew.
      const towerZ = -L * 0.04;
      const towerTop = F + 3.6;
      man(0.5, towerTop - 0.2, towerZ - 1.2, { yaw: 0.6 });
      man(-0.5, towerTop - 0.2, towerZ - 1.0, { yaw: -0.7 });
      man(0, towerTop - 0.2, towerZ + 0.6, { yaw: Math.PI });
      man(0.8, 0.05, 0.6, { parent: this.gunMount, lean: 0.2 });
      man(-0.8, 0.05, 0.7, { parent: this.gunMount });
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
    for (let k = 0; k < this.turrets.length; k++) {
      const t = this.turrets[k];
      if (this.bears(k + 1, yaw)) {
        t.mount.rotation.y = yaw;
        t.barrel.rotation.x = pitch;
      } else {
        t.mount.rotation.y = t.aft ? Math.PI : 0;
        t.barrel.rotation.x = 0;
      }
    }
  }

  /**
   * Can main-gun turret k (0 = gunMount, 1+ = turrets) fire on a bearing `yaw` (relative to the
   * bow)? Forward turrets can't shoot through the bridge astern, aft ones not forward.
   */
  bears(k: number, yaw: number): boolean {
    const a = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)));
    if (k === 0 || !this.turrets[k - 1]?.aft) return a < 2.6;
    return a > 0.55;
  }

  /** World position of turret k's muzzle (matrices from the last sync). */
  muzzle(k: number, out: THREE.Vector3): THREE.Vector3 {
    const tip = k === 0 ? this.gunTip : this.turrets[k - 1].tip;
    this.root.updateMatrixWorld(true);
    return tip.getWorldPosition(out);
  }

  setRamp(open: number) {
    this.ramp.rotation.x = -open * 1.35;
  }

  setPeriscope(up: boolean) {
    this.periscope.visible = up;
  }

  /** Landing craft: show this many troops standing in the well. */
  setTroops(n: number) {
    this.troops.forEach((t, i) => (t.visible = i < n));
  }

  /** Sailors on deck: hidden when the boat is under water or going down. */
  setCrewVisible(v: boolean) {
    this.crew.visible = v;
    this.gunMount.children.forEach((c) => {
      if (c instanceof THREE.Group && c !== this.gunBarrel) c.visible = v;
    });
  }

  setDestroyed(d: boolean) {
    this.paint.color.set(d ? 0x2a2622 : this.def.color);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && !o.userData.sharedGeo) o.geometry.dispose();
    });
  }
}

type Part = [THREE.BufferGeometry, THREE.Material, number];
const partCache = new Map<string, { sailor: Part[]; troop: Part[] }>();

/** Shared meshes for the deck figures (one set per nation): ~1.75 m tall, feet at y = 0. */
function sailorParts(nation: NationDef): { sailor: Part[]; troop: Part[] } {
  const hit = partCache.get(nation.id);
  if (hit) return hit;
  const skin = new THREE.MeshStandardMaterial({ color: 0xc89a78, roughness: 0.8 });
  const navy = new THREE.MeshStandardMaterial({ color: 0x263046, roughness: 0.85 });
  const cap = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.6, metalness: 0.2 });
  const army = new THREE.MeshStandardMaterial({ color: nation.uniformColor, roughness: 0.9 });
  const helmet = new THREE.MeshStandardMaterial({ color: new THREE.Color(nation.uniformColor).multiplyScalar(0.7), roughness: 0.6 });
  const legs = new THREE.CylinderGeometry(0.15, 0.13, 0.85, 6);
  const torso = new THREE.CylinderGeometry(0.2, 0.17, 0.62, 7);
  const head = new THREE.SphereGeometry(0.12, 8, 6);
  const brim = new THREE.CylinderGeometry(0.16, 0.16, 0.06, 8);
  const dome = new THREE.SphereGeometry(0.15, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  const out = {
    sailor: [
      [legs, navy, 0.42],
      [torso, navy, 1.15],
      [head, skin, 1.58],
      [brim, cap, 1.69],
    ] as Part[],
    troop: [
      [legs, army, 0.42],
      [torso, army, 1.15],
      [head, skin, 1.58],
      [dome, helmet, 1.62],
    ] as Part[],
  };
  partCache.set(nation.id, out);
  return out;
}
