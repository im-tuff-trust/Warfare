import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { bodyShape, LEG_TOP, paintedBody, REST, type BodyPalette } from "./sdfBody";
import { BALANCE } from "../config/balance";
import type { Stance } from "../core/store";
import type { NationDef, NationId } from "../data/nations";
import type { WeaponClass } from "../data/weapons";
import {
  HIP_HEIGHT,
  RIG,
  buildWeapon,
  camoTexture,
  headgearGeometry,
  kitGeometry,
  roleOutfit,
  clothTextures,
  mat,
  nationLook,
  skinTone,
  torsoGeometry,
  type Outfit,
  type WeaponMesh,
} from "./soldierParts";

/** What the simulation tells the model each tick; the model animates toward it every frame. */
export interface SoldierAnimInput {
  /** World horizontal velocity (m/s). */
  velX: number;
  velZ: number;
  vy: number;
  grounded: boolean;
  sprinting: boolean;
  aiming: boolean;
  reloading: boolean;
  aimPitch: number;
  chute: "none" | "freefall" | "open";
}

const damp = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * Math.min(1, rate * dt);

let seedCounter = 1;

/**
 * Articulated low-poly soldier (README §3): nation uniform, webbing, helmet and boots, a
 * modelled weapon held with arm IK, and procedural animation — walk / run / sprint cycles,
 * crouch-walk, prone crawl, aiming, reloading, recoil, jump, parachute and a falling death.
 * The hit volumes stay the simple hitbox layout in systems/hitboxes.ts.
 */
/** Hand signals (user request: wave forward, point, salute). */
export type Gesture = "point" | "pointDown" | "wave" | "salute" | "halt";

export class SoldierModel {
  /** Every live model, animated once per rendered frame by `SoldierModel.tickAll`. */
  private static all = new Set<SoldierModel>();

  readonly root = new THREE.Group();
  readonly anim: SoldierAnimInput = { velX: 0, velZ: 0, vy: 0, grounded: true, sprinting: false, aiming: false, reloading: false, aimPitch: 0, chute: "none" };

  private body = new THREE.Group();
  private spine = new THREE.Group();
  private neck = new THREE.Group();
  private head!: THREE.Group;
  /** The one skinned body mesh, its material, and the colours it's painted in. */
  private skinned!: THREE.SkinnedMesh;
  private bodyMat!: THREE.MeshStandardMaterial;
  private palette!: BodyPalette;
  private detail: 0 | 1 = 0;
  private camoGroup: THREE.Group | null = null;
  private thigh: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private knee: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private ankle: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private shoulder: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private elbow: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  private weaponHolder = new THREE.Group();
  private weapon: WeaponMesh | null = null;
  private weaponClass: WeaponClass | null = null;
  private canopy: THREE.Group | null = null;
  private materials: THREE.Material[] = [];
  /** The helmet or cap (knocked off when he's killed), eyelids and the open mouth. */
  private headgear: THREE.Mesh | null = null;
  private lids: THREE.Mesh[] = [];
  private mouth: THREE.Mesh | null = null;
  private blinkIn = 1 + Math.random() * 4;
  private blinkT = 0;
  private shoutT = 0;
  /** A hand signal in progress: what, and how far through (1 → 0). */
  private gestureKind: Gesture | null = null;
  private gestureT = 0;
  private gestureLen = 1;

  private stance: Stance = "stand";
  private crouchT = 0;
  private proneT = 0;
  private phase = 0;
  private speed = 0;
  private moveYaw = 0;
  private airT = 0;
  private aimT = 0;
  private sprintT = 0;
  private reloadT = 0;
  private kick = 0;
  private landKick = 0;
  private dead = false;
  private deadT = 0;
  private deadDir = 1;
  /** 0: topples over (deadDir: back or face down); 2: drops to the knees, then over sideways. */
  private deadStyle = 0;
  /** Grenade throw in progress: 1 at the start, 0 when done. */
  private throwT = 0;
  /** Recoil of the body from a hit, and which way the shoulders twist. */
  private flinch = 0;
  private flinchRoll = 0;
  /** Shooter's stance: how far the torso turns side-on behind a long gun. */
  private blade = 0;
  private breath = Math.random() * 10;
  private wasGrounded = true;
  private farSkip = 0;
  private farDt = 0;
  /** Far LOD: colours of the stand-in, and whether it's showing now. */
  private lodBody = new THREE.Color();
  private lodHead = new THREE.Color();
  private lodOn = false;

  // ── Far LOD (README §12.5): beyond a zoom-scaled distance a soldier is drawn as one instance
  // of a shared capsule + head, laid along his real hips-to-head line (so standing, crouching,
  // prone and dead still read right), instead of ~25 separate meshes.
  private static lodBodies: THREE.InstancedMesh | null = null;
  private static lodHeads: THREE.InstancedMesh | null = null;
  private static readonly LOD_MAX = 400;

  /** Put the far-LOD meshes in this scene (once per game). */
  static attachLod(scene: THREE.Scene) {
    SoldierModel.detachLod();
    const mat = new THREE.MeshLambertMaterial();
    const body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 1, 2, 6).translate(0, 0.5, 0), mat, SoldierModel.LOD_MAX);
    const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 6, 4), mat, SoldierModel.LOD_MAX);
    for (const m of [body, head]) {
      m.count = 0;
      m.castShadow = true;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color());
      scene.add(m);
    }
    SoldierModel.lodBodies = body;
    SoldierModel.lodHeads = head;
  }

  static detachLod() {
    for (const m of [SoldierModel.lodBodies, SoldierModel.lodHeads]) {
      if (!m) continue;
      m.removeFromParent();
      m.geometry.dispose();
    }
    (SoldierModel.lodBodies?.material as THREE.Material | undefined)?.dispose();
    SoldierModel.lodBodies = SoldierModel.lodHeads = null;
  }
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private tmp3 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private readonly nationId: NationId;
  private scoped = false;

  constructor(nation: NationDef, opts: { highlight?: number; seed?: number; role?: string; outfit?: Partial<Outfit> } = {}) {
    this.nationId = nation.id;
    const look = nationLook(nation);
    const seed = opts.seed ?? seedCounter++;
    // Role outfit: crew coveralls, pilot's flying kit, recon smock, MG gunner's belts…
    const fit = { ...roleOutfit(opts.role ?? "regular", nation.id), ...opts.outfit };
    // Cloth: a woven texture and creases (normal map) under the uniform colour; the pilot's
    // leather jacket is smoother.
    const cloth = clothTextures();
    const leather = fit.top === 0x5a3a22;
    const uniform = new THREE.MeshStandardMaterial({ color: fit.top ?? nation.uniformColor, roughness: leather ? 0.6 : 0.95, map: leather ? null : cloth.map, normalMap: cloth.normal, normalScale: new THREE.Vector2(leather ? 0.25 : 0.5, leather ? 0.25 : 0.5) });
    const trousers = new THREE.MeshStandardMaterial({ color: fit.legs ?? nation.uniformColor, roughness: 0.95, map: cloth.map, normalMap: cloth.normal, normalScale: new THREE.Vector2(0.5, 0.5) });
    const smock = fit.camo ? new THREE.MeshStandardMaterial({ map: camoTexture(nation.id), roughness: 0.95, normalMap: cloth.normal, normalScale: new THREE.Vector2(0.5, 0.5) }) : uniform;
    for (const m of [uniform, trousers, smock]) {
      if (opts.highlight !== undefined) m.emissive = new THREE.Color(opts.highlight).multiplyScalar(0.2);
      if (!this.materials.includes(m)) this.materials.push(m);
    }
    const web = mat(look.webColor, 0.8);
    const helmetMat = fit.headColor !== null ? mat(fit.headColor, 0.7) : mat(nation.gearColor, 0.7, 0.15);
    this.lodBody.set(fit.top ?? nation.uniformColor);
    this.lodHead.copy((helmetMat as THREE.MeshStandardMaterial).color);
    const T = torsoGeometry();
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D) => {
      const x = new THREE.Mesh(geo, m);
      x.castShadow = true;
      parent.add(x);
      return x;
    };

    this.root.add(this.body);
    // Hips are the body group's origin; the spine sits just above.
    this.body.add(this.spine);
    this.spine.position.y = 0.04;
    if (fit.web) mesh(T.web, web, this.spine);
    if (fit.pack) mesh(T.pack, web, this.spine);
    for (const k of fit.kit) mesh(kitGeometry(k.piece), mat(k.color, 0.75), this.spine);
    this.spine.add(this.neck);
    this.neck.position.y = RIG.neckY;
    const head = new THREE.Group();
    head.position.y = 0.12;
    this.neck.add(head);
    this.headgear = mesh(headgearGeometry(fit.headgear), fit.headgear === "netted" ? mat(0x4a5233, 0.95) : helmetMat, head);
    this.head = head;

    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      // Legs
      const th = this.thigh[i];
      th.position.set(side * RIG.hipWidth, 0, 0);
      this.body.add(th);
      const kn = this.knee[i];
      kn.position.y = -RIG.thigh;
      th.add(kn);
      const an = this.ankle[i];
      an.position.y = -RIG.shin;
      kn.add(an);
      // Arms
      const sh = this.shoulder[i];
      sh.position.set(side * RIG.shoulderX, RIG.shoulderY, 0);
      this.spine.add(sh);
      const el = this.elbow[i];
      el.position.y = -RIG.upperArm;
      sh.add(el);
    }
    // The body: one continuous skinned surface over the rig (see sdfBody.ts), bound in the rest
    // pose, so every animation bends it at the joints instead of moving separate parts.
    void uniform;
    void trousers;
    void smock;
    this.palette = {
      jacket: fit.top ?? nation.uniformColor,
      trousers: fit.legs ?? nation.uniformColor,
      legWear: look.legColor,
      legTop: LEG_TOP[look.legs],
      boot: look.bootColor,
      skin: skinTone(seed),
      hair: HAIR[Math.abs(seed * 7) % HAIR.length],
      iris: IRIS[Math.abs(seed * 3) % IRIS.length],
      camo: fit.camo ? camoPixels(nation.id) : null,
    };
    this.body.position.y = REST.hipY;
    const joints = [this.body, this.spine, this.neck, head, this.thigh[0], this.knee[0], this.ankle[0], this.thigh[1], this.knee[1], this.ankle[1], this.shoulder[0], this.elbow[0], this.shoulder[1], this.elbow[1]];
    const bones = joints.map((j) => {
      const b = new THREE.Bone();
      j.add(b);
      return b;
    });
    this.bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    if (opts.highlight !== undefined) this.bodyMat.emissive = new THREE.Color(opts.highlight).multiplyScalar(0.2);
    this.materials.push(this.bodyMat);
    const skinned = new THREE.SkinnedMesh(bodyGeometry(this.palette, 0), this.bodyMat);
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    this.root.add(skinned);
    this.root.updateMatrixWorld(true);
    skinned.bind(new THREE.Skeleton(bones));
    // Wide enough for any pose (prone, dead, arms up) around the hips.
    skinned.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 1.9);
    skinned.boundingSphere = skinned.geometry.boundingSphere.clone();
    this.skinned = skinned;
    this.root.add(this.weaponHolder);
    this.buildFace(head);
    SoldierModel.all.add(this);
    this.pose(0);
  }

  private static faceGeo: { lid: THREE.BufferGeometry; mouth: THREE.BufferGeometry; mouthMat: THREE.Material } | null = null;
  /** Eyelids (closed for a blink) and a dark open mouth (shouting), on the head joint. */
  private buildFace(head: THREE.Group) {
    const F = (SoldierModel.faceGeo ??= {
      lid: new THREE.SphereGeometry(0.0132, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2 + 0.3),
      mouth: new THREE.SphereGeometry(0.017, 10, 6),
      mouthMat: new THREE.MeshStandardMaterial({ color: 0x2a1210, roughness: 0.9 }),
    });
    const skin = new THREE.MeshStandardMaterial({ color: this.palette.skin, roughness: 0.8 });
    this.materials.push(skin);
    for (const sx of [-1, 1]) {
      const lid = new THREE.Mesh(F.lid, skin);
      lid.position.set(sx * 0.034, 0.012, -0.0835);
      lid.visible = false;
      head.add(lid);
      this.lids.push(lid);
    }
    const m = new THREE.Mesh(F.mouth, F.mouthMat);
    m.position.set(0, -0.058, -0.096);
    m.visible = false;
    head.add(m);
    this.mouth = m;
  }

  /** Shout (orders, "man down", a charge): the mouth opens for a while. */
  shout(sec = 1.5) {
    this.shoutT = Math.max(this.shoutT, sec);
  }

  /** A hand signal: point ahead, point down at the map, wave the men forward, or salute. */
  gesture(kind: Gesture, sec = 1.8) {
    if (this.dead) return;
    this.gestureKind = kind;
    this.gestureT = 1;
    this.gestureLen = sec;
    if (kind === "wave") this.shout(sec * 0.7);
  }

  /** Is a hand signal under way? */
  gesturing(): boolean {
    return this.gestureT > 0;
  }

  /** Blinks and the mouth, each frame. */
  private animateFace(dt: number) {
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkT = 0.14;
      this.blinkIn = 2 + Math.random() * 5;
    }
    this.blinkT = Math.max(0, this.blinkT - dt);
    const closed = this.dead ? 0.85 : this.blinkT > 0 ? Math.sin((this.blinkT / 0.14) * Math.PI) : 0;
    for (const l of this.lids) {
      l.visible = closed > 0.05;
      l.scale.set(1, Math.max(0.05, closed), 1);
    }
    this.shoutT = Math.max(0, this.shoutT - dt);
    if (this.mouth) {
      // Words: the jaw works open and shut while he shouts; slack when dead.
      const open = this.dead ? 0.25 : this.shoutT > 0 ? 0.45 + 0.4 * Math.abs(Math.sin(this.breath * 11)) : 0;
      this.mouth.visible = open > 0.02;
      this.mouth.scale.set(0.95, Math.max(0.05, open), 0.35);
    }
  }

  /** Animate every soldier for this rendered frame (distant ones less often). */
  /** Canopies torn loose (their soldier was killed under them), drifting down crumpled. */
  private static loose: { g: THREE.Group; vy: number; t: number; spin: number }[] = [];

  /** The open canopy comes away from a dead soldier and falls on its own. */
  dropCanopy() {
    const c = this.canopy;
    if (!c || !c.visible) return;
    const scene = this.root.parent;
    c.visible = false;
    if (!scene) return;
    const g = c.clone(true);
    g.visible = true;
    c.updateMatrixWorld(true);
    c.matrixWorld.decompose(g.position, g.quaternion, g.scale);
    scene.add(g);
    SoldierModel.loose.push({ g, vy: -2, t: 0, spin: (Math.random() - 0.5) * 2 });
  }

  private static tickLoose(dt: number) {
    const L = SoldierModel.loose;
    for (let i = L.length - 1; i >= 0; i--) {
      const c = L[i];
      c.t += dt;
      // Collapsed silk streams down fast, folding and tumbling.
      c.vy = Math.max(-14, c.vy - 9.81 * dt * 0.8);
      c.g.position.y = Math.max(-4.6, c.g.position.y + c.vy * dt);
      const fold = Math.min(1, c.t * 1.5);
      c.g.scale.set(1 - fold * 0.6, 1 - fold * 0.75, 1 - fold * 0.6);
      c.g.rotateX(c.spin * dt);
      c.g.rotateZ(c.spin * 0.6 * dt);
      if (c.g.position.y <= -4.6 || c.t > 25) {
        c.g.removeFromParent();
        L.splice(i, 1);
      }
    }
  }

  static tickAll(dt: number, cam: THREE.PerspectiveCamera) {
    SoldierModel.tickLoose(dt);
    SoldierModel.tickHelmets(dt);
    const camera = cam.position;
    // Zoomed in (scope, binoculars): detail holds out proportionally further.
    const lodM = BALANCE.render.soldierLodM * (BALANCE.camera.fovDeg / Math.max(1, cam.fov));
    const bodies = SoldierModel.lodBodies;
    const heads = SoldierModel.lodHeads;
    let n = 0;
    const top = SoldierModel.tmpB;
    const mtx = SoldierModel.tmpM;
    for (const m of SoldierModel.all) {
      if (!m.root.visible) {
        m.setLod(false);
        continue;
      }
      const d2 = m.root.position.distanceToSquared(camera);
      const detailM = BALANCE.render.soldierDetailM * (lodM / BALANCE.render.soldierLodM);
      m.setDetail(d2 > detailM * detailM ? 1 : 0);
      const far = !!bodies && !!heads && d2 > lodM * lodM && n < SoldierModel.LOD_MAX;
      m.setLod(far);
      if (far) {
        // Feet-to-head from the (still posed) skeleton.
        m.head.getWorldPosition(top);
        const axis = top.clone().sub(m.root.position);
        const len = Math.max(0.3, axis.length());
        axis.divideScalar(len);
        mtx.compose(m.root.position, SoldierModel.tmpQ.setFromUnitVectors(SoldierModel.UP, axis), SoldierModel.tmpS.set(1, (len * 0.9) / 1.4, 1));
        bodies!.setMatrixAt(n, mtx);
        bodies!.setColorAt(n, m.lodBody);
        mtx.makeTranslation(top.x, top.y, top.z);
        heads!.setMatrixAt(n, mtx);
        heads!.setColorAt(n, m.lodHead);
        n++;
      }
      if (d2 > 140 * 140) {
        m.farDt += dt;
        if (++m.farSkip < (d2 > 400 * 400 ? 8 : 3)) continue;
        m.farSkip = 0;
        m.pose(m.farDt);
        m.farDt = 0;
      } else m.pose(dt);
    }
    if (bodies && heads) {
      bodies.count = heads.count = n;
      for (const im of [bodies, heads]) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
  }

  private static tmpB = new THREE.Vector3();
  private static tmpM = new THREE.Matrix4();
  private static tmpQ = new THREE.Quaternion();
  private static tmpS = new THREE.Vector3();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  /** Meshes the far LOD hid (to show again exactly those). */
  private lodHidden: THREE.Object3D[] = [];

  /** Swap between the full model and the far stand-in. */
  private setLod(on: boolean) {
    if (on === this.lodOn) return;
    this.lodOn = on;
    if (on) {
      // Keep the skeleton (and its world matrices) but hide every mesh showing under the root.
      this.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.visible) {
          o.visible = false;
          this.lodHidden.push(o);
        }
      });
    } else {
      for (const o of this.lodHidden) o.visible = true;
      this.lodHidden.length = 0;
    }
  }

  /**
   * The body as it stands now, skinned on the CPU into a plain geometry (coarse level, in the
   * skinned mesh's own space): for figures baked into a single static mesh.
   */
  bakeBody(): THREE.BufferGeometry {
    const sk = this.skinned;
    const was = sk.geometry;
    sk.geometry = bodyGeometry(this.palette, 1);
    const g = sk.geometry.clone();
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    sk.skeleton.update();
    for (let i = 0; i < pos.count; i++) {
      sk.applyBoneTransform(i, v.fromBufferAttribute(pos, i));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    sk.geometry = was;
    g.deleteAttribute("skinIndex");
    g.deleteAttribute("skinWeight");
    g.computeVertexNormals();
    return g;
  }

  /** Close up the fine body (face, fingers), further off the coarse one: same skeleton, same colours. */
  private setDetail(level: 0 | 1) {
    if (level === this.detail) return;
    this.detail = level;
    this.skinned.geometry = bodyGeometry(this.palette, level);
  }

  setStance(stance: Stance) {
    this.stance = stance;
  }

  /**
   * Self-applied camouflage: face paint darkens the skin, foliage sprigs stuck in the helmet and
   * webbing, a scrim net of hessian strips over the shoulders.
   */
  setCamo(c: { face: number; leaves: number; net: number }, nation: string) {
    void nation;
    if (c.face > 0) {
      this.palette = { ...this.palette, facePaint: { color: 0x343a22, amount: Math.round(Math.min(0.8, c.face * 0.8) * 10) / 10 } };
      this.skinned.geometry = bodyGeometry(this.palette, this.detail);
    }
    if (this.camoGroup) {
      this.camoGroup.parent?.remove(this.camoGroup);
      this.camoGroup = null;
    }
    if (c.leaves <= 0 && c.net <= 0) return;
    const g = new THREE.Group();
    this.camoGroup = g;
    const leafGeo = camoLeafGeometry();
    const greens = [0x3f5a26, 0x556b2f, 0x6b7a35, 0x4a4a22];
    let seed = 7;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // Sprigs on the helmet.
    const nHead = Math.round(c.leaves * 10);
    for (let i = 0; i < nHead; i++) {
      const m = new THREE.Mesh(leafGeo, leafMat(greens[i % greens.length]));
      const a = r() * Math.PI * 2;
      m.position.set(Math.cos(a) * 0.12, 0.12 + r() * 0.05, Math.sin(a) * 0.12);
      m.rotation.set(-0.6 + r() * 1.2, a, r() - 0.5);
      m.scale.setScalar(0.8 + r() * 0.6);
      this.head.add(m);
      m.userData.camo = true;
    }
    // Sprigs in the webbing on the back and shoulders.
    const nBody = Math.round(c.leaves * 16);
    for (let i = 0; i < nBody; i++) {
      const m = new THREE.Mesh(leafGeo, leafMat(greens[(i + 1) % greens.length]));
      m.position.set((r() - 0.5) * 0.36, 0.15 + r() * 0.35, 0.1 + r() * 0.06);
      m.rotation.set(r() - 0.5, r() * 6, r() - 0.5);
      m.scale.setScalar(0.9 + r() * 0.7);
      g.add(m);
    }
    // Scrim net: hessian strips hanging over the shoulders.
    const nNet = Math.round(c.net * 18);
    for (let i = 0; i < nNet; i++) {
      const strip = new THREE.Mesh(scrimGeometry(), leafMat(r() < 0.5 ? 0x7a6a45 : 0x5a5236));
      const a = (i / Math.max(1, nNet)) * Math.PI * 2;
      strip.position.set(Math.cos(a) * 0.2, 0.5, Math.sin(a) * 0.13);
      strip.rotation.set(Math.sin(a) * 0.4, a, Math.cos(a) * 0.4);
      g.add(strip);
    }
    this.spine.add(g);
  }

  setWeaponClass(cls: WeaponClass, scoped = false) {
    if (cls === this.weaponClass && scoped === this.scoped) return;
    this.weaponClass = cls;
    this.scoped = scoped;
    if (this.weapon) this.weaponHolder.remove(this.weapon.group);
    this.weapon = buildWeapon(cls, this.nationId, scoped);
    this.weaponHolder.add(this.weapon.group);
  }

  setAimPitch(pitch: number) {
    this.anim.aimPitch = pitch;
  }

  /** A shot: the weapon kicks back into the shoulder. */
  fired() {
    this.kick = Math.min(1, this.kick + 0.6);
  }

  /** Threw a grenade: the throwing arm winds back and over (the rifle stays in the left hand). */
  threw() {
    this.throwT = 1;
  }

  /** Hit but alive: the body jerks back and twists, the head snaps. */
  hit() {
    this.flinch = 1;
    this.flinchRoll = (Math.random() - 0.5) * 0.6;
  }

  setVisible(v: boolean) {
    this.root.visible = v;
  }

  /** Parachute canopy and lines above the soldier (bail-out, paratroopers). */
  setParachute(open: boolean) {
    if (open && !this.canopy) {
      const g = new THREE.Group();
      const silk = new THREE.MeshStandardMaterial({ color: 0xd9d3bd, roughness: 0.9, side: THREE.DoubleSide });
      this.materials.push(silk);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), silk);
      dome.position.y = 5.2;
      dome.scale.y = 0.55;
      g.add(dome);
      const line = new THREE.LineBasicMaterial({ color: 0x3a3630 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(Math.cos(a) * 2.6, 5.4, Math.sin(a) * 2.6)]);
        g.add(new THREE.Line(geo, line));
      }
      this.canopy = g;
      this.root.add(g);
    }
    if (this.canopy) this.canopy.visible = open;
  }

  /** Killed: topple over (animated); false restores the soldier. */
  setDead(dead: boolean) {
    if (dead && !this.dead) {
      this.deadT = 0;
      this.deadDir = Math.random() < 0.6 ? 1 : -1;
      this.deadStyle = Math.random() < 0.35 ? 2 : 0;
      this.gestureT = 0;
      if (Math.random() < BALANCE.soldierLife.helmetOffChance) this.knockHeadgear();
    }
    this.dead = dead;
    if (!dead) {
      this.deadT = 0;
      this.body.rotation.set(0, 0, 0);
      if (this.headgear) this.headgear.visible = true;
    }
  }

  /** The helmet comes off and bounces away along the ground. */
  private knockHeadgear() {
    const h = this.headgear;
    const scene = this.root.parent;
    if (!h || !h.visible || !scene || !this.root.visible) return;
    h.updateMatrixWorld(true);
    const g = new THREE.Group();
    const copy = new THREE.Mesh(h.geometry, h.material);
    copy.castShadow = true;
    g.add(copy);
    h.matrixWorld.decompose(g.position, g.quaternion, g.scale);
    scene.add(g);
    h.visible = false;
    const a = this.root.rotation.y + (Math.random() - 0.5) * 2;
    const sp = 1 + Math.random() * 1.6;
    SoldierModel.helmets.push({ g, v: new THREE.Vector3(-Math.sin(a) * sp, 2 + Math.random() * 1.5, -Math.cos(a) * sp), floor: this.root.position.y + 0.08, t: 0, spin: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 4 - 2, Math.random() * 6 - 3) });
  }

  /** Helmets knocked off: they fly, bounce, roll and lie there for a while. */
  private static helmets: { g: THREE.Group; v: THREE.Vector3; floor: number; t: number; spin: THREE.Vector3 }[] = [];
  private static tickHelmets(dt: number) {
    const H = SoldierModel.helmets;
    for (let i = H.length - 1; i >= 0; i--) {
      const h = H[i];
      h.t += dt;
      if (h.v.lengthSq() > 0.01 || h.g.position.y > h.floor + 0.01) {
        h.v.y -= 9.81 * dt;
        h.g.position.addScaledVector(h.v, dt);
        h.g.rotation.x += h.spin.x * dt;
        h.g.rotation.y += h.spin.y * dt;
        h.g.rotation.z += h.spin.z * dt;
        if (h.g.position.y < h.floor) {
          h.g.position.y = h.floor;
          h.v.y = Math.abs(h.v.y) * 0.3;
          h.v.x *= 0.5;
          h.v.z *= 0.5;
          h.spin.multiplyScalar(0.5);
          if (h.v.y < 0.4) {
            h.v.set(0, 0, 0);
            // Settles on its crown or its rim.
            h.g.rotation.set(Math.random() < 0.5 ? Math.PI : 0.15, h.g.rotation.y, 0);
          }
        }
      }
      if (h.t > BALANCE.soldierLife.helmetLingerSec || H.length > 60) {
        h.g.removeFromParent();
        H.splice(i, 1);
      }
    }
  }

  dispose() {
    SoldierModel.all.delete(this);
    for (const m of this.materials) m.dispose();
  }

  // ── Animation ─────────────────────────────────────────────────────────

  /** Pose for this frame (also used once to bake a static figure). */
  pose(dt: number) {
    const a = this.anim;
    this.crouchT = damp(this.crouchT, this.stance === "crouch" && !this.dead ? 1 : 0, 8, dt);
    this.proneT = damp(this.proneT, this.stance === "prone" && !this.dead ? 1 : 0, 5, dt);

    // Velocity in the soldier's own frame (yaw = root.rotation.y, facing -Z).
    const yaw = this.root.rotation.y;
    const fwd = -a.velX * Math.sin(yaw) - a.velZ * Math.cos(yaw);
    const right = a.velX * Math.cos(yaw) - a.velZ * Math.sin(yaw);
    const spd = Math.hypot(a.velX, a.velZ);
    this.speed = damp(this.speed, a.grounded || a.chute !== "none" ? spd : this.speed, 10, dt);
    const airborne = !a.grounded && a.chute === "none";
    this.airT = damp(this.airT, airborne ? 1 : 0, airborne ? 10 : 14, dt);
    if (a.grounded && !this.wasGrounded) this.landKick = 1;
    this.wasGrounded = a.grounded;
    this.landKick = Math.max(0, this.landKick - dt * 4);
    this.aimT = damp(this.aimT, a.aiming ? 1 : 0, 12, dt);
    this.sprintT = damp(this.sprintT, a.sprinting && a.grounded ? 1 : 0, 8, dt);
    this.reloadT = damp(this.reloadT, a.reloading ? 1 : 0, 8, dt);
    this.kick = Math.max(0, this.kick - dt * 9);
    this.throwT = Math.max(0, this.throwT - dt / 0.8);
    this.flinch = Math.max(0, this.flinch - dt * 3.2);
    this.breath += dt;
    this.gestureT = Math.max(0, this.gestureT - dt / this.gestureLen);
    if (this.gestureT === 0) this.gestureKind = null;
    this.animateFace(dt);

    // Legs turn toward the movement direction (strafing), walking backwards reverses the cycle.
    const moving = spd > 0.3;
    const back = fwd < -0.2;
    let legYaw = 0;
    if (moving) legYaw = Math.atan2(-right, Math.abs(fwd) + 0.001) * (back ? -1 : 1);
    legYaw = Math.max(-1.0, Math.min(1.0, legYaw));
    this.moveYaw = damp(this.moveYaw, moving && this.proneT < 0.5 ? legYaw : 0, 8, dt);

    // Gait: a full cycle per stride; strides lengthen with speed.
    const stride = 0.9 + this.speed * 0.28;
    this.phase += ((this.speed / stride) * Math.PI * 2 * dt) * (back ? -1 : 1);
    const gait = Math.min(1, this.speed / 3.5);
    const amp = (0.38 + 0.32 * this.sprintT) * gait * (1 - 0.45 * this.crouchT);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);

    const crouchThigh = 1.05 * this.crouchT;
    const crouchKnee = 1.95 * this.crouchT;
    const thighs: [number, number] = [crouchThigh + s * amp, crouchThigh - s * amp];
    const knees: [number, number] = [
      crouchKnee + Math.max(0, c) * amp * 1.7 + 0.08 * gait,
      crouchKnee + Math.max(0, -c) * amp * 1.7 + 0.08 * gait,
    ];
    // In the air: knees up; landing: a dip.
    for (const i of [0, 1]) {
      thighs[i] += this.airT * (0.45 + (i === 0 ? 0.25 : -0.05)) + this.landKick * 0.35;
      knees[i] += this.airT * (0.9 + (i === 0 ? 0.3 : 0)) + this.landKick * 0.7;
    }
    if (a.chute !== "none") {
      // Hanging in the harness: legs together, slightly bent.
      thighs[0] = thighs[1] = 0.15 + Math.sin(this.breath * 1.3) * 0.05;
      knees[0] = knees[1] = 0.25;
    }

    // Hip height from the planted (longest) leg so the feet stay on the ground.
    const ext = (t: number, k: number) => RIG.thigh * Math.cos(t) + RIG.shin * Math.cos(t - k);
    const legH = Math.max(ext(thighs[0], knees[0]), ext(thighs[1], knees[1]));
    const bob = moving ? Math.abs(s) * 0.025 * gait : 0;
    let hipY = RIG.ankle + legH + bob;
    if (airborne || a.chute !== "none") hipY = HIP_HEIGHT;

    // Prone: the whole body lies forward from the hips, face down, head up.
    const proneHip = 0.17;
    hipY = hipY * (1 - this.proneT) + proneHip * this.proneT;
    let bodyPitch = -this.proneT * (Math.PI / 2) * 0.96;
    let bodyRoll = 0;
    if (this.proneT > 0.01) {
      // Crawl: legs and body wiggle.
      const crawl = Math.min(1, this.speed / 1.2) * this.proneT;
      thighs[0] = thighs[0] * (1 - this.proneT) + (0.15 + s * 0.35 * crawl) * this.proneT;
      thighs[1] = thighs[1] * (1 - this.proneT) + (0.15 - s * 0.35 * crawl) * this.proneT;
      knees[0] = knees[0] * (1 - this.proneT) + (0.2 + Math.max(0, s) * 0.9 * crawl) * this.proneT;
      knees[1] = knees[1] * (1 - this.proneT) + (0.2 + Math.max(0, -s) * 0.9 * crawl) * this.proneT;
      bodyRoll = s * 0.06 * crawl;
    }

    // Death: topple over, limbs go slack.
    if (this.dead && this.deadStyle === 2) {
      // Crumple: the legs go, he drops onto his knees, then keels over sideways.
      this.deadT = Math.min(1, this.deadT + dt * 1.1);
      const k = Math.min(1, this.deadT / 0.4);
      const kk = k * k;
      const f = Math.max(0, (this.deadT - 0.4) / 0.6);
      const ff = f * f;
      for (const i of [0, 1]) {
        thighs[i] = thighs[i] * (1 - kk) + (0.15 + i * 0.25) * kk;
        knees[i] = knees[i] * (1 - kk) + (1.9 - i * 0.4) * kk;
      }
      hipY = hipY * (1 - kk) + 0.5 * kk;
      hipY = hipY * (1 - ff) + 0.2 * ff;
      bodyPitch = -0.35 * kk * (1 - ff) - 0.2 * ff;
      bodyRoll = this.deadDir * (Math.PI / 2) * 0.92 * ff;
    } else if (this.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 1.6);
      const e = this.deadT * this.deadT;
      bodyPitch = -this.deadDir * (Math.PI / 2) * 0.97 * e;
      hipY = hipY * (1 - e) + 0.16 * e;
      for (const i of [0, 1]) {
        thighs[i] = thighs[i] * (1 - e) + (0.25 + i * 0.3) * e;
        knees[i] = knees[i] * (1 - e) + (0.5 - i * 0.3) * e;
      }
    }

    // Standing about: the weight shifts from foot to foot, one knee easing.
    const idle = this.dead ? 0 : (1 - gait) * (1 - this.aimT) * (1 - this.proneT) * (1 - this.crouchT) * (1 - this.airT);
    const shift = Math.sin(this.breath * 0.45);
    if (idle > 0.01) {
      knees[0] += idle * Math.max(0, shift) * 0.12;
      knees[1] += idle * Math.max(0, -shift) * 0.12;
      thighs[0] += idle * Math.max(0, shift) * 0.05;
      thighs[1] += idle * Math.max(0, -shift) * 0.05;
    }

    this.body.position.y = hipY;
    this.body.position.x = idle * shift * 0.022;
    this.body.rotation.set(bodyPitch, this.dead ? 0 : this.moveYaw * 0.6, bodyRoll);
    for (const i of [0, 1] as const) {
      this.thigh[i].rotation.set(thighs[i], 0, (i === 0 ? -1 : 1) * 0.03);
      this.knee[i].rotation.x = -knees[i];
      // Feet flat on the ground while planted.
      this.ankle[i].rotation.x = -(thighs[i] - knees[i]) * (1 - this.proneT) + this.proneT * 0.9;
    }

    // Upper body: counter the leg yaw so the chest faces the aim; lean into sprints, crouches, aim.
    const aimPitch = this.dead ? 0 : a.aimPitch;
    const lean = 0.06 + 0.32 * this.crouchT + 0.22 * this.sprintT - this.airT * 0.1;
    const breathe = Math.sin(this.breath * 1.7) * 0.012 * (1 - gait);
    // Throw: wind the right shoulder back, then whip it through and lean into it.
    const tp = 1 - this.throwT;
    const throwing = this.throwT > 0 ? 1 : 0;
    const twist = !throwing ? 0 : tp < 0.3 ? -0.55 * (tp / 0.3) : tp < 0.55 ? -0.55 + 1.15 * ((tp - 0.3) / 0.25) : 0.6 * (1 - (tp - 0.55) / 0.45);
    const throwLean = !throwing ? 0 : tp < 0.3 ? 0.12 * (tp / 0.3) : -0.25 * Math.sin(Math.min(1, (tp - 0.3) / 0.7) * Math.PI);
    // A rifleman stands side-on behind his weapon: left shoulder forward, cheek down on the stock.
    const longGun = !!this.weapon && !this.weapon.handgun && a.chute === "none" && !this.dead;
    const bladeTarget = longGun ? (0.3 + 0.22 * this.aimT) * (1 - this.sprintT) * (1 - this.proneT) * (1 - throwing) : 0;
    this.blade = damp(this.blade, bladeTarget, 8, dt);
    const fl = this.flinch * this.flinch;
    this.spine.rotation.set(
      -(lean * (1 - this.proneT)) + aimPitch * 0.35 * (1 - this.proneT) + breathe + throwLean + fl * 0.32,
      -this.moveYaw * 0.6 + c * 0.08 * gait * (1 - this.aimT) - this.blade + twist + fl * this.flinchRoll,
      fl * this.flinchRoll * 0.5,
    );
    this.spine.position.y = 0.04 + breathe * 0.3;
    // Head looks along the aim; prone lifts it to look forward.
    // Idle: he looks about now and then.
    const look = idle * 0.45 * Math.sin(this.breath * 0.21) * Math.sin(this.breath * 0.13 + 1);
    this.neck.rotation.set(
      aimPitch * 0.45 * (1 - this.proneT) + this.proneT * (1.3 + aimPitch * 0.4) + lean * 0.6 * (1 - this.proneT) + fl * 0.35,
      this.blade * 0.9 - twist * 0.6 + look,
      -0.14 * this.aimT * (this.blade / 0.52),
      "YXZ",
    );
    if (this.dead) this.neck.rotation.x = 0.2;

    this.root.updateMatrixWorld(true);
    this.placeWeapon(aimPitch);
  }

  /** Weapon at the shoulder (aiming), low ready, port arms (sprint) or slung (chute / dead). */
  private placeWeapon(aimPitch: number) {
    const w = this.weapon;
    const a = this.anim;
    if (!w) {
      this.solveArms(null);
      return;
    }
    const holder = this.weaponHolder;
    const shoulderR = this.shoulder[1].getWorldPosition(this.tmp);
    this.root.worldToLocal(shoulderR);

    const slung = a.chute !== "none" || this.dead;
    if (slung) {
      if (this.dead) {
        // Dropped beside the body.
        holder.position.set(0.45 * this.deadDir, 0.04, -0.4);
        holder.rotation.set(0, 0.8, Math.PI / 2);
        holder.updateMatrixWorld(true);
        this.solveArms(null);
        return;
      }
      const spinePos = this.spine.getWorldPosition(this.tmp2);
      this.root.worldToLocal(spinePos);
      holder.position.set(spinePos.x + 0.05, spinePos.y + 0.55, spinePos.z + 0.22);
      holder.rotation.set(-Math.PI / 2 + 0.25, 0, 0.6);
      holder.updateMatrixWorld(true);
      this.solveArms(null);
      return;
    }

    const aimT = this.aimT * (1 - this.sprintT);
    const kick = this.kick;
    // Shouldered (aim) vs low ready vs port arms across the chest (sprint).
    const ready = 1 - aimT;
    // Aiming: the butt in the shoulder pocket, the sights under the right eye (cheek on the
    // stock). Low ready: butt at the hip-shoulder, muzzle down and across the body.
    const eye = this.head.localToWorld(this.tmp2.set(0.035, 0.016, -0.09));
    this.root.worldToLocal(eye);
    let x = shoulderR.x - 0.06;
    let y = shoulderR.y - 0.02 - ready * 0.14;
    let z = shoulderR.z + 0.04 + kick * 0.05 - ready * 0.05;
    if (!w.handgun && aimT > 0) {
      x = x * (1 - aimT * 0.75) + eye.x * aimT * 0.75;
      y = y * (1 - aimT) + (eye.y - w.sightY - 0.012) * aimT;
    }
    let pitch = aimPitch * (1 - this.proneT * 0.5) - ready * 0.42 + kick * 0.09;
    let yawW = ready * 0.32;
    let roll = ready * 0.15;
    if (w.handgun) {
      // Arms out in front for a pistol.
      x = shoulderR.x - 0.18;
      y = shoulderR.y - 0.08 - ready * 0.15;
      z = shoulderR.z - 0.45 + ready * 0.12;
      pitch = aimPitch - ready * 0.35 + kick * 0.25;
      yawW = 0;
    }
    if (this.sprintT > 0.01) {
      // High port on the right side: muzzle up and across, the weapon held clear of the body so
      // it reads from behind (third person) as well as from the front.
      const t = this.sprintT;
      x = x * (1 - t) + (shoulderR.x - 0.02) * t;
      y = y * (1 - t) + (shoulderR.y - 0.22) * t;
      z = z * (1 - t) + (shoulderR.z - 0.3) * t;
      pitch = pitch * (1 - t) + 0.75 * t;
      yawW = yawW * (1 - t) + 0.45 * t;
      roll = 0.3 * t;
    }
    if (this.throwT > 0) {
      // Throwing: the weapon hangs in the left hand, low.
      const t = Math.min(1, this.throwT * 4) * Math.min(1, (1 - this.throwT) * 6);
      y -= 0.18 * t;
      x -= 0.12 * t;
      pitch -= 0.6 * t;
      yawW += 0.3 * t;
    }
    if (this.gestureT > 0) {
      // A hand signal: the weapon hangs in the left hand, low and across.
      const t = Math.min(1, this.gestureT * 5) * Math.min(1, (1 - this.gestureT) * 6);
      y -= 0.2 * t;
      x -= 0.14 * t;
      pitch -= 0.7 * t;
      yawW += 0.35 * t;
    }
    if (this.reloadT > 0.01) {
      const t = this.reloadT;
      y -= 0.12 * t;
      z -= 0.08 * t;
      pitch -= 0.45 * t;
      roll += 0.55 * t;
    }
    // Prone: the weapon rests just above the ground in front of the chest.
    if (this.proneT > 0.01) {
      const t = this.proneT;
      y = y * (1 - t) + (0.3 + shoulderR.y * 0) * t;
      if (w.handgun) z = z * (1 - t) + (shoulderR.z - 0.4) * t;
    }
    holder.position.set(x, y, z);
    holder.rotation.set(pitch, yawW, roll, "YXZ");
    holder.updateMatrixWorld(true);

    // Reloading: the support hand goes to the magazine.
    const fore = w.fore.clone();
    if (this.reloadT > 0.2) {
      const r = Math.sin(this.breath * 9) * 0.03;
      fore.set(0, -0.14 + r, w.grip.z - 0.12);
    }
    this.solveArms({ grip: w.grip, fore });
  }

  /** Move the right hand's IK target (world space) toward the pose of the current hand signal. */
  private gestureHand(target: THREE.Vector3) {
    const t = 1 - this.gestureT;
    // Ease in over the first fifth, hold, ease out over the last fifth.
    const w = Math.min(1, t * 5, (1 - t) * 5);
    const k = w * w * (3 - 2 * w);
    const hand = this.tmp.set(0, 0, 0);
    const Y = RIG.shoulderY;
    switch (this.gestureKind) {
      case "point":
        hand.set(0.22, Y + 0.08, -0.62);
        break;
      case "pointDown":
        hand.set(0.12, Y - 0.25, -0.55);
        break;
      case "wave": {
        // Arm up, sweeping forward from behind the head: "on me, move up!"
        const sw = Math.sin(t * Math.PI * 4);
        hand.set(0.2, Y + 0.5 - Math.max(0, sw) * 0.15, 0.05 - sw * 0.35);
        break;
      }
      case "salute":
        this.head.localToWorld(hand.set(0.07, 0.05, -0.08));
        this.spine.worldToLocal(hand);
        break;
      case "halt":
        hand.set(0.22, Y + 0.55, -0.05);
        break;
    }
    this.spine.localToWorld(hand);
    target.lerp(hand, k);
  }

  /** Two-bone IK: right hand to the grip, left hand to the fore-end (or hang / riser pose). */
  private solveArms(targets: { grip: THREE.Vector3; fore: THREE.Vector3 } | null) {
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      const sh = this.shoulder[i];
      const parent = sh.parent!;
      const target = this.tmp3;
      if (targets) {
        target.copy(i === 1 ? targets.grip : targets.fore);
        this.weaponHolder.localToWorld(target);
        if (i === 1 && this.throwT > 0) {
          // The throwing hand: back past the ear, then over and forward to the release.
          const tp = 1 - this.throwT;
          const back = this.tmp.set(0.2, RIG.shoulderY + 0.22, 0.22);
          const rel = this.tmp2.set(0.1, RIG.shoulderY + 0.12, -0.42);
          const hand = tp < 0.3 ? back.clone().multiplyScalar(tp / 0.3).add(new THREE.Vector3(0.22, RIG.shoulderY - 0.15, -0.1).multiplyScalar(1 - tp / 0.3)) : back.lerp(rel, Math.min(1, (tp - 0.3) / 0.25));
          this.spine.localToWorld(hand);
          const wgt = tp < 0.55 ? 1 : 1 - (tp - 0.55) / 0.45;
          target.lerp(hand, wgt);
        }
        if (i === 1 && this.gestureT > 0 && this.gestureKind) this.gestureHand(target);
      } else if (this.anim.chute === "open") {
        // Hands up on the risers.
        this.spine.localToWorld(target.set(side * 0.3, RIG.shoulderY + 0.5, 0.02));
      } else if (i === 1 && this.gestureT > 0 && this.gestureKind) {
        this.spine.localToWorld(target.set(side * 0.24, RIG.shoulderY - 0.5, -0.04));
        this.gestureHand(target);
      } else {
        // Arms hanging (dead / no weapon), swinging opposite the legs when walking.
        const swing = this.dead ? 0 : Math.sin(this.phase) * side * 0.28 * Math.min(1, this.speed / 3.5);
        this.spine.localToWorld(target.set(side * 0.24, RIG.shoulderY - 0.5 + Math.abs(swing) * 0.15, -0.04 + swing));
      }
      parent.worldToLocal(target);
      const S = sh.position;
      const pole = this.tmp2.set(S.x + side * 0.35, S.y - 0.45, S.z + 0.25);
      ik(sh, this.elbow[i], S, target, pole, RIG.upperArm, RIG.foreArm + 0.04, this.q);
    }
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/**
 * Point the upper limb (pivot `a`, extends along -Y) and lower limb (pivot `b` at -Y·l1) so the
 * end reaches `target`, bending toward `pole`. All points are in `a`'s parent frame.
 */
function ik(a: THREE.Object3D, b: THREE.Object3D, S: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number, q: THREE.Quaternion) {
  const toT = target.clone().sub(S);
  let d = toT.length();
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  const dir = toT.normalize();
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const angA = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const toPole = pole.clone().sub(S);
  const perp = toPole.sub(dir.clone().multiplyScalar(toPole.dot(dir)));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0);
  perp.normalize();
  const elbowDir = dir.clone().multiplyScalar(Math.cos(angA)).addScaledVector(perp, Math.sin(angA)).normalize();
  a.quaternion.setFromUnitVectors(DOWN, elbowDir);
  // Lower limb: direction from the elbow to the target, in the upper limb's frame.
  const elbow = S.clone().addScaledVector(elbowDir, l1);
  const lower = target.clone().sub(elbow).normalize().applyQuaternion(q.copy(a.quaternion).invert());
  b.quaternion.setFromUnitVectors(DOWN, lower);
}

/** First-person weapon with hands and sleeves, anchored to the camera. */
export class ViewModel {
  readonly root = new THREE.Group();
  private holder = new THREE.Group();
  private weapon: WeaponMesh | null = null;
  private cls: WeaponClass | null = null;
  private arms: THREE.Mesh[] = [];
  private kick = 0;
  private sleeve: THREE.MeshStandardMaterial;
  private nation: NationId = "usa";

  constructor() {
    this.root.add(this.holder);
    const cloth = clothTextures();
    this.sleeve = new THREE.MeshStandardMaterial({ color: 0x6b6a4a, roughness: 0.95, map: cloth.map, normalMap: cloth.normal, normalScale: new THREE.Vector2(0.5, 0.5) });
    const skin = mat(0xd7a983, 0.75);
    // Sleeves with a turned-back cuff, and hands that grip: palm, curled fingers, thumb, knuckles.
    const sleeveGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.05, 0.043, 0.42, 14).rotateX(Math.PI / 2).translate(0, 0, 0.27),
      new THREE.CylinderGeometry(0.052, 0.05, 0.05, 14).rotateX(Math.PI / 2).translate(0, 0, 0.075),
    ])!;
    const handGeo = mergeGeometries([
      new THREE.BoxGeometry(0.068, 0.03, 0.085).translate(0, 0, 0.0),
      new THREE.CapsuleGeometry(0.018, 0.05, 3, 8).rotateZ(Math.PI / 2).translate(0, -0.022, -0.04),
      new THREE.CapsuleGeometry(0.014, 0.04, 3, 8).rotateX(Math.PI / 2 - 0.5).translate(-0.035, -0.008, -0.03),
      new THREE.CylinderGeometry(0.03, 0.034, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0, 0.05),
    ])!;
    for (let i = 0; i < 2; i++) {
      const arm = new THREE.Mesh(sleeveGeo, this.sleeve);
      const hand = new THREE.Mesh(handGeo, skin);
      if (i === 1) hand.scale.x = -1;
      arm.add(hand);
      this.arms.push(arm);
      this.root.add(arm);
    }
  }

  setNation(n: NationDef) {
    this.nation = n.id;
    this.sleeve.color.set(n.uniformColor);
  }

  setWeaponClass(cls: WeaponClass) {
    if (cls === this.cls) return;
    this.cls = cls;
    if (this.weapon) this.holder.remove(this.weapon.group);
    this.weapon = buildWeapon(cls, this.nation);
    this.holder.add(this.weapon.group);
  }

  fired(amount: number) {
    this.kick = Math.min(1, this.kick + amount);
  }

  update(dt: number, aiming: boolean, moving: number, time: number, reloading: number) {
    const w = this.weapon;
    if (!w) return;
    this.kick = Math.max(0, this.kick - dt * 8);
    const bobX = Math.sin(time * 9) * 0.012 * moving;
    const bobY = Math.abs(Math.cos(time * 9)) * 0.012 * moving;
    const hip = w.handgun ? new THREE.Vector3(0.16, -0.17, -0.38) : new THREE.Vector3(0.16, -0.21, 0.06);
    // Aiming down the sights: the sight line on the camera axis, the stock tucked in under the
    // cheek (mostly behind the camera) so it doesn't fill the view.
    const ads = w.handgun ? new THREE.Vector3(0, -w.sightY, -0.42) : new THREE.Vector3(0, -w.sightY - 0.032, 0.16);
    const target = aiming ? ads : hip;
    this.holder.position.lerp(
      new THREE.Vector3(target.x + bobX, target.y + bobY - reloading * 0.12, target.z + this.kick * 0.05),
      Math.min(1, dt * 16),
    );
    this.holder.rotation.set(this.kick * 0.1 - reloading * 0.5, aiming ? 0 : 0.05, reloading * 0.4);
    this.holder.updateMatrix();
    // Forearms from below the screen to the two grip points.
    const grips = [w.grip, reloading > 0.5 ? new THREE.Vector3(0, -0.15, w.grip.z - 0.1) : w.fore];
    const elbows = [new THREE.Vector3(0.3, -0.42, 0.12), new THREE.Vector3(-0.14, -0.45, 0.0)];
    grips.forEach((g, i) => {
      const p = g.clone().applyMatrix4(this.holder.matrix);
      const arm = this.arms[i];
      arm.position.copy(p);
      // The capsule extends along +Z from the hand toward the elbow (below the screen).
      arm.quaternion.setFromUnitVectors(Z_AXIS, elbows[i].clone().sub(p).normalize());
    });
  }
}

let leafGeo: THREE.BufferGeometry | null = null;
/** A small sprig of leaves: three crossed leaf blades. */
function camoLeafGeometry(): THREE.BufferGeometry {
  if (leafGeo) return leafGeo;
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const leaf = new THREE.PlaneGeometry(0.05, 0.13).translate(0, 0.06, 0).rotateY((k * Math.PI) / 3).rotateZ((k - 1) * 0.35);
    parts.push(leaf.toNonIndexed());
  }
  leafGeo = mergeGeometries(parts)!;
  return leafGeo;
}

let scrimGeo: THREE.BufferGeometry | null = null;
function scrimGeometry(): THREE.BufferGeometry {
  return (scrimGeo ??= new THREE.PlaneGeometry(0.04, 0.32).translate(0, -0.16, 0));
}

const leafMats = new Map<number, THREE.MeshStandardMaterial>();
function leafMat(c: number): THREE.MeshStandardMaterial {
  let m = leafMats.get(c);
  if (!m) leafMats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, side: THREE.DoubleSide })));
  return m;
}


// ── Baked figures ───────────────────────────────────────────────────────────

const bakedCache = new Map<string, THREE.BufferGeometry>();
let bakedMat: THREE.MeshStandardMaterial | null = null;

/** The one material every baked figure shares (its colours are in the geometry). */
export function bakedFigureMaterial(): THREE.MeshStandardMaterial {
  return (bakedMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
}

/**
 * A full soldier model posed once and baked into a single vertex-coloured geometry (feet at
 * y = 0, facing -Z): the crews and embarked troops on boats (user request: realistic soldiers
 * rather than peg figures), one draw call each.
 *  - sailor: navy blue, steel helmet at action stations, no webbing, arms at his sides.
 *  - troop: the nation's infantryman in full kit, rifle held at the ready.
 */
export function bakedFigure(nation: NationDef, kind: "sailor" | "troop" | "airman", seed = 0): THREE.BufferGeometry {
  const key = `${nation.id}.${kind}.${seed % 4}`;
  const hit = bakedCache.get(key);
  if (hit) return hit;
  const navy = 0x262f45;
  const m = new SoldierModel(nation, {
    seed,
    role: kind === "airman" ? "pilot" : "regular",
    outfit: kind === "sailor" ? { top: navy, legs: navy, web: false, pack: false, kit: [], headColor: 0x4a4f52 } : undefined,
  });
  if (kind === "troop") m.setWeaponClass("rifle");
  // Aircrew: crouched at the gun, hands up on the grips.
  if (kind === "airman") m.setStance("crouch");
  m.anim.grounded = true;
  for (let i = 0; i < 30; i++) m.pose(0.1);
  m.root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(m.root.matrixWorld).invert();
  const parts: THREE.BufferGeometry[] = [];
  const mtx = new THREE.Matrix4();
  m.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    let g = (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh ? m.bakeBody() : mesh.geometry.clone();
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "color") g.deleteAttribute(name);
    const n = g.getAttribute("position").count;
    const base = mat.color ?? new THREE.Color(1, 1, 1);
    const src = g.getAttribute("color");
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = src && mat.vertexColors ? [src.getX(i), src.getY(i), src.getZ(i)] : [1, 1, 1];
      col[i * 3] = base.r * k[0];
      col[i * 3 + 1] = base.g * k[1];
      col[i * 3 + 2] = base.b * k[2];
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.applyMatrix4(mtx.multiplyMatrices(inv, mesh.matrixWorld));
    parts.push(g);
  });
  m.dispose();
  const out = mergeGeometries(parts)!;
  out.computeBoundingSphere();
  bakedCache.set(key, out);
  return out;
}

const HAIR = [0x2a1d14, 0x3b2a1a, 0x5a4028, 0x8a6a3a, 0x1a1612, 0x6b4a2a];
const IRIS = [0x4a3220, 0x3a5a78, 0x5a6a5a, 0x2a1d14, 0x456080];

/** Painted body geometries, per outfit and detail level (they share the shape's buffers). */
const bodyCache = new Map<string, THREE.BufferGeometry>();
function bodyGeometry(p: BodyPalette, level: 0 | 1): THREE.BufferGeometry {
  const key = [level, p.jacket, p.trousers, p.legWear, p.legTop, p.boot, p.skin, p.hair, p.iris, p.camo ? "camo" + p.camo.size : "", p.facePaint?.amount ?? 0].join("|");
  let g = bodyCache.get(key);
  if (!g) {
    g = paintedBody(bodyShape(level), p);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 1.9);
    bodyCache.set(key, g);
  }
  return g;
}

/** A nation's camouflage pattern as pixels, for painting smocks. */
const camoPix = new Map<string, { data: Uint8ClampedArray; size: number }>();
function camoPixels(nation: NationId) {
  let c = camoPix.get(nation);
  if (!c) {
    const img = camoTexture(nation).image as HTMLCanvasElement;
    const ctx = img.getContext("2d")!;
    c = { data: ctx.getImageData(0, 0, img.width, img.height).data, size: Math.min(img.width, img.height) };
    camoPix.set(nation, c);
  }
  return c;
}
