import * as THREE from "three";
import type { BoatDef } from "../data/boats";
import type { NationDef } from "../data/nations";
import { bakedFigure, bakedFigureMaterial } from "./models";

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
  /** Funnel tops in body space (destroyers: where the smoke comes out). */
  readonly funnelTops: THREE.Vector3[] = [];
  /** Animated parts (user request: boat animations): the flag, the radar, the screws, the wake. */
  private flag!: THREE.Mesh;
  private flagBase!: Float32Array;
  private radar: THREE.Object3D | null = null;
  private screws: THREE.Object3D[] = [];
  private wake = new THREE.Group();
  private wakeMat: THREE.MeshBasicMaterial;
  private wakeTex: THREE.Texture;
  private animT = Math.random() * 10;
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
      // Air-search radar on the mast, turning.
      const radar = new THREE.Group();
      radar.position.set(0, F + 10.2, bz + L * 0.055);
      add(new THREE.BoxGeometry(2.2, 0.5, 0.08), dark, 0, 0.35, 0, radar);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 6), dark, 0, 0.05, 0, radar);
      this.body.add(radar);
      this.radar = radar;
      // Deckhouse and funnels amidships.
      add(new THREE.BoxGeometry(B * 0.42, 2, L * 0.26), this.paint, 0, F + 1, -L * 0.02);
      const nf = def.funnels ?? 2;
      for (let k = 0; k < nf; k++) {
        const z = -L * 0.09 + (k * L * 0.13) / Math.max(1, nf - 1);
        add(new THREE.CylinderGeometry(1.2, 1.35, 5, 12).scale(1, 1, 1.5), this.paint, 0, F + 4.4, z);
        add(new THREE.CylinderGeometry(1.22, 1.22, 0.6, 12).scale(1, 1, 1.5), dark, 0, F + 7.1, z);
        this.funnelTops.push(new THREE.Vector3(0, F + 7.5, z));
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
    // Real soldier models baked into one mesh each (models.ts bakedFigure): sailors in navy blue
    // and steel helmets, troops in full kit with rifles.
    let nMen = 0;
    const man = (x: number, y: number, z: number, opts: { yaw?: number; parent?: THREE.Object3D; soldier?: boolean; lean?: number } = {}) => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(bakedFigure(nation, opts.soldier ? "troop" : "sailor", nMen++), bakedFigureMaterial());
      m.userData.sharedGeo = true;
      m.castShadow = true;
      g.add(m);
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

    // Ensign in the nation's colour, streaming from the mast (it waves: see animate()).
    const flagGeo = new THREE.PlaneGeometry(1.4, 0.7, 12, 3).translate(0.7, 0, 0);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.copy(mastTop);
    flag.rotation.y = -Math.PI / 2;
    this.body.add(flag);
    this.flag = flag;
    this.flagBase = (flagGeo.getAttribute("position").array as Float32Array).slice();

    // Screws under the stern (they turn with the engines; seen from a submarine under water).
    const screwGeo = screwGeometry();
    const bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a35, roughness: 0.4, metalness: 0.7 });
    const nScrews = def.kind === "patrol" ? 3 : def.kind === "landing" ? 1 : 2;
    const sy = def.kind === "submarine" ? F - B / 2 - 0.4 : -D * 0.7;
    const sz = L / 2 - (def.kind === "submarine" ? 0.6 : L * 0.07);
    const r = def.kind === "destroyer" ? 1.5 : def.kind === "submarine" ? 0.9 : 0.45;
    for (let k = 0; k < nScrews; k++) {
      const x = nScrews === 1 ? 0 : nScrews === 2 ? (k === 0 ? -1 : 1) * B * 0.22 : (k - 1) * B * 0.3;
      const sc = new THREE.Mesh(screwGeo, bronze);
      sc.userData.sharedGeo = true;
      sc.scale.setScalar(r);
      sc.position.set(x, sy, sz);
      this.body.add(sc);
      this.screws.push(sc);
    }

    // Wake: a bow wave curling away either side and a churned foam trail astern, at the water
    // line (the group is kept level and at sea level), brighter and longer with speed.
    this.wakeTex = foamTexture().clone();
    this.wakeTex.needsUpdate = true;
    this.wakeMat = new THREE.MeshBasicMaterial({ map: this.wakeTex, transparent: true, opacity: 0, depthWrite: false, color: 0xf2f6f6, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    /** Fade out toward the far end (vertex alpha over local z from 0 to len). */
    const fade = (g: THREE.BufferGeometry, len: number, power: number) => {
      const p = g.getAttribute("position");
      const col = new Float32Array(p.count * 4);
      for (let i = 0; i < p.count; i++) {
        col.set([1, 1, 1, Math.pow(Math.max(0, 1 - p.getZ(i) / len), power)], i * 4);
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 4));
      return g;
    };
    const bowLen = Math.max(4, L * 0.45);
    for (const sx of [-1, 1]) {
      const g = fade(new THREE.PlaneGeometry(Math.max(1.2, B * 0.5), bowLen, 1, 4).rotateX(-Math.PI / 2).translate(sx * Math.max(0.6, B * 0.25), 0, bowLen / 2), bowLen, 1.5);
      const m = new THREE.Mesh(g, this.wakeMat);
      m.position.set(sx * B * 0.35, 0, -L / 2);
      m.rotation.y = sx * -0.42;
      m.renderOrder = 2;
      this.wake.add(m);
    }
    const trailLen = L * 1.8;
    const tg = new THREE.PlaneGeometry(1, trailLen, 1, 8).rotateX(-Math.PI / 2).translate(0, 0, trailLen / 2);
    // Widen toward the far end (the trail spreads).
    const tp = tg.getAttribute("position");
    for (let i = 0; i < tp.count; i++) tp.setX(i, tp.getX(i) * (B * 0.9 + (tp.getZ(i) / trailLen) * B * 2.2));
    fade(tg, trailLen, 1.2);
    const trail = new THREE.Mesh(tg, this.wakeMat);
    trail.position.set(0, 0, L / 2 - 0.5);
    trail.renderOrder = 2;
    this.wake.add(trail);
    this.root.add(this.wake);
  }

  /**
   * Per-frame animation: the ensign waves (faster with speed and wind), the radar turns, the
   * screws spin with the engines, the wake shows with speed. `speedFrac` is -1…1 of top speed.
   */
  animate(dt: number, speedFrac: number, surfaced: boolean, alive: boolean) {
    this.animT += dt;
    const t = this.animT;
    // Flag: a travelling wave, growing toward the fly end.
    const pos = this.flag.geometry.getAttribute("position") as THREE.BufferAttribute;
    const base = this.flagBase;
    const freq = 5 + Math.abs(speedFrac) * 6;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const y = base[i * 3 + 1];
      const w = x / 1.4;
      pos.setZ(i, Math.sin(x * 4.2 - t * freq + y * 1.5) * 0.12 * w + Math.sin(x * 9 - t * freq * 1.7) * 0.03 * w);
      pos.setY(i, y - w * w * 0.08);
    }
    pos.needsUpdate = true;
    this.flag.visible = surfaced;
    if (this.radar && alive) this.radar.rotation.y += dt * 1.6;
    if (alive) for (const sc of this.screws) sc.rotation.z += dt * speedFrac * 22;
    // Wake: level, at sea level, scrolling aft.
    // Just above the sea (which sits at 0.06 and is pulled forward by a polygon offset).
    this.wake.position.y = -this.root.position.y + 0.2;
    this.wake.visible = surfaced && alive;
    const sp = Math.abs(speedFrac);
    this.wakeMat.opacity += (Math.min(0.7, sp * 1.1) - this.wakeMat.opacity) * Math.min(1, dt * 2);
    this.wakeTex.offset.y -= dt * (0.15 + speedFrac * 1.2);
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

let screwGeo: THREE.BufferGeometry | null = null;
/** A three-bladed screw (unit radius) facing along Z: the hub and twisted blades. */
function screwGeometry(): THREE.BufferGeometry {
  if (screwGeo) return screwGeo;
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.16, 0.2, 0.35, 10).rotateX(Math.PI / 2).toNonIndexed()];
  for (let k = 0; k < 3; k++) {
    const blade = new THREE.SphereGeometry(0.5, 8, 6).scale(0.42, 1, 0.1).translate(0, 0.55, 0).rotateY(0.5).rotateZ((k * Math.PI * 2) / 3);
    parts.push(blade.toNonIndexed());
  }
  for (const p of parts) p.deleteAttribute("uv");
  let n = 0;
  for (const p of parts) n += p.getAttribute("position").count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.getAttribute("position").array as Float32Array, o * 3);
    nor.set(p.getAttribute("normal").array as Float32Array, o * 3);
    o += p.getAttribute("position").count;
  }
  screwGeo = new THREE.BufferGeometry();
  screwGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  screwGeo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return screwGeo;
}

let foamTex: THREE.Texture | null = null;
/** Churned white water: streaks along the wake, broken up, fading to nothing at the far end and the edges. */
function foamTexture(): THREE.Texture {
  if (foamTex) return foamTex;
  const W = 64, H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const img = g.createImageData(W, H);
  let seed = 99;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Value noise on two scales: blotches of foam with dark water between, streaked along the wake.
  const grid = (n: number) => Array.from({ length: n * n }, () => r());
  const g1 = grid(16), g2 = grid(32);
  const noise = (gr: number[], n: number, x: number, y: number) => {
    const fx = (x / W) * n, fy = (y / H) * n * 2;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const at = (a: number, b: number) => gr[(((b % n) + n) % n) * n + (((a % n) + n) % n)];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const edge = Math.pow(Math.sin((x / (W - 1)) * Math.PI), 0.7);
      const n = noise(g1, 4, x, y) * 0.6 + noise(g2, 12, x, y) * 0.4;
      const a = Math.max(0, Math.min(1, (n - 0.42) * 2.6)) * edge * (0.75 + 0.25 * r());
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  g.putImageData(img, 0, 0);
  foamTex = new THREE.CanvasTexture(c);
  foamTex.wrapT = THREE.RepeatWrapping;
  return foamTex;
}
