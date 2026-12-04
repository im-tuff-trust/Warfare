import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { NationDef, NationId } from "../data/nations";
import type { WeaponClass } from "../data/weapons";

/**
 * Low-poly soldier and weapon parts built from primitives (README §12: no external assets).
 * Geometry is cached and shared between every soldier; per-segment pieces are merged so each
 * body segment is one draw call per material.
 */

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

/** Merge primitives into one geometry (all three.js primitives are indexed with position/normal/uv). */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts, false)!;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (rt: number, rb: number, h: number, seg = 10, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);

// ── Materials (shared per colour) ─────────────────────────────────────────

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, roughness = 0.85, metalness = 0): THREE.MeshStandardMaterial {
  const key = `${color}:${roughness}:${metalness}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    matCache.set(key, m);
  }
  return m;
}

const SKIN_TONES = [0xd7a983, 0xc99a74, 0xe0b693, 0xb98b66];
const WOOD = 0x5b3a22;
const STEEL = 0x3c3e41;

export interface NationLook {
  helmet: "m1" | "stahlhelm" | "brodie" | "ssh40" | "adrian";
  /** Lower-leg wear: tall boots, canvas leggings, web gaiters, puttees. */
  legs: "jackboots" | "leggings" | "gaiters" | "puttees";
  legColor: number;
  bootColor: number;
  webColor: number;
}

export const NATION_LOOK: Record<NationId, NationLook> = {
  germany: { helmet: "stahlhelm", legs: "jackboots", legColor: 0x1d1b19, bootColor: 0x1d1b19, webColor: 0x2a2622 },
  ussr: { helmet: "ssh40", legs: "jackboots", legColor: 0x24201c, bootColor: 0x24201c, webColor: 0x5a4a32 },
  uk: { helmet: "brodie", legs: "gaiters", legColor: 0x8c8460, bootColor: 0x2a1d14, webColor: 0x8c8460 },
  france: { helmet: "adrian", legs: "puttees", legColor: 0x7d7255, bootColor: 0x2e2118, webColor: 0x4a3a28 },
  usa: { helmet: "m1", legs: "leggings", legColor: 0xa39570, bootColor: 0x3a2a1c, webColor: 0x8f8a62 },
};

export function skinTone(seed: number): number {
  return SKIN_TONES[Math.abs(seed) % SKIN_TONES.length];
}

// ── Body segments ─────────────────────────────────────────────────────────

export const RIG = {
  thigh: 0.45,
  shin: 0.44,
  ankle: 0.09,
  upperArm: 0.29,
  foreArm: 0.27,
  hipWidth: 0.1,
  shoulderX: 0.2,
  shoulderY: 0.45,
  neckY: 0.5,
} as const;
export const HIP_HEIGHT = RIG.thigh + RIG.shin + RIG.ankle;

/** Torso: uniform tunic (one geometry) and webbing (another), relative to the spine joint. */
export function torsoGeometry(): { cloth: THREE.BufferGeometry; web: THREE.BufferGeometry; pack: THREE.BufferGeometry } {
  const cloth = cached("torso.cloth", () => {
    const chest = capsule(0.15, 0.2).scale(1.3, 1, 0.78).translate(0, 0.33, 0);
    const belly = cyl(0.17, 0.16, 0.24, 12, 0, 0.1, 0).scale(1.15, 1, 0.8);
    const pelvis = cyl(0.16, 0.15, 0.16, 12, 0, -0.04, 0).scale(1.2, 1, 0.85);
    const collar = cyl(0.075, 0.09, 0.07, 10, 0, 0.5, 0);
    const shoulderL = new THREE.SphereGeometry(0.075, 10, 8).translate(-RIG.shoulderX, RIG.shoulderY, 0);
    const shoulderR = new THREE.SphereGeometry(0.075, 10, 8).translate(RIG.shoulderX, RIG.shoulderY, 0);
    return merge([chest, belly, pelvis, collar, shoulderL, shoulderR]);
  });
  const web = cached("torso.web", () => {
    const belt = new THREE.CylinderGeometry(0.2, 0.2, 0.055, 14, 1, true).scale(1.0, 1, 0.74).translate(0, 0.06, 0);
    const parts: THREE.BufferGeometry[] = [belt];
    // Ammunition pouches on the front of the belt, canteen on the hip.
    for (const x of [-0.14, -0.05, 0.05, 0.14]) parts.push(box(0.075, 0.08, 0.05, x, 0.05, -0.155));
    parts.push(cyl(0.05, 0.05, 0.13, 8, 0.2, 0.0, 0.05));
    // Braces over the shoulders, front and back.
    for (const side of [-1, 1]) {
      parts.push(box(0.04, 0.42, 0.015, side * 0.1, 0.3, -0.125).rotateZ(side * 0.06));
      parts.push(box(0.04, 0.42, 0.015, side * 0.1, 0.3, 0.125));
    }
    return merge(parts);
  });
  const pack = cached("torso.pack", () => {
    const bag = box(0.28, 0.24, 0.1, 0, 0.3, 0.17);
    const roll = cyl(0.045, 0.045, 0.3, 8).rotateZ(Math.PI / 2).translate(0, 0.45, 0.17);
    const shovel = box(0.06, 0.22, 0.03, 0.12, 0.05, 0.16);
    return merge([bag, roll, shovel]);
  });
  return { cloth, web, pack };
}

export function headGeometry(): { skin: THREE.BufferGeometry; dark: THREE.BufferGeometry } {
  const skin = cached("head.skin", () => {
    const skull = new THREE.SphereGeometry(0.105, 14, 12).scale(0.92, 1.08, 1);
    const jaw = box(0.13, 0.06, 0.12, 0, -0.07, -0.015);
    const nose = box(0.026, 0.05, 0.035, 0, -0.01, -0.105);
    const earL = new THREE.SphereGeometry(0.025, 6, 6).scale(0.5, 1, 1).translate(-0.098, 0, 0.005);
    const earR = new THREE.SphereGeometry(0.025, 6, 6).scale(0.5, 1, 1).translate(0.098, 0, 0.005);
    const neck = cyl(0.05, 0.055, 0.1, 8, 0, -0.12, 0.005);
    return merge([skull, jaw, nose, earL, earR, neck]);
  });
  const dark = cached("head.dark", () => {
    const eyeL = new THREE.SphereGeometry(0.013, 6, 6).translate(-0.036, 0.018, -0.094);
    const eyeR = new THREE.SphereGeometry(0.013, 6, 6).translate(0.036, 0.018, -0.094);
    const browL = box(0.04, 0.01, 0.012, -0.036, 0.042, -0.097);
    const browR = box(0.04, 0.01, 0.012, 0.036, 0.042, -0.097);
    const mouth = box(0.045, 0.008, 0.01, 0, -0.05, -0.1);
    return merge([eyeL, eyeR, browL, browR, mouth]);
  });
  return { skin, dark };
}

/** Nation helmet, relative to the head centre. */
export function helmetGeometry(kind: NationLook["helmet"]): THREE.BufferGeometry {
  return cached(`helmet.${kind}`, () => {
    const dome = (r: number, sy: number) => new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, sy, 1.06);
    const strap = box(0.012, 0.13, 0.012, -0.1, -0.06, 0).rotateZ(0.05);
    const strap2 = box(0.012, 0.13, 0.012, 0.1, -0.06, 0).rotateZ(-0.05);
    switch (kind) {
      case "m1":
        return merge([dome(0.135, 0.95).translate(0, 0.02, 0), cyl(0.145, 0.145, 0.018, 18, 0, 0.02, 0).scale(1, 1, 1.07), strap, strap2]);
      case "stahlhelm": {
        // Dome with the flared skirt down over the ears and neck.
        const skirt = new THREE.CylinderGeometry(0.135, 0.158, 0.08, 18, 1, true).translate(0, -0.015, 0.008).scale(1, 1, 1.08);
        const visor = box(0.18, 0.014, 0.05, 0, 0.02, -0.14);
        return merge([dome(0.135, 1.0).translate(0, 0.02, 0), skirt, visor, strap, strap2]);
      }
      case "brodie": {
        const brim = cyl(0.21, 0.21, 0.012, 20, 0, 0.035, 0).scale(1, 1, 1.12);
        return merge([dome(0.12, 0.7).translate(0, 0.035, 0), brim, strap, strap2]);
      }
      case "ssh40": {
        const lip = new THREE.CylinderGeometry(0.138, 0.15, 0.04, 18, 1, true).translate(0, 0.0, 0).scale(1, 1, 1.07);
        return merge([dome(0.138, 1.0).translate(0, 0.02, 0), lip, strap, strap2]);
      }
      case "adrian": {
        const brim = cyl(0.165, 0.175, 0.014, 18, 0, 0.025, 0).scale(1, 1, 1.25);
        const crest = box(0.025, 0.05, 0.22, 0, 0.15, 0);
        return merge([dome(0.13, 0.95).translate(0, 0.025, 0), brim, crest, strap, strap2]);
      }
    }
  });
}

export function limbGeometry(): {
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  lowerLeg: Record<NationLook["legs"], THREE.BufferGeometry>;
  boot: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  foreArm: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
} {
  return {
    thigh: cached("thigh", () => capsule(0.082, RIG.thigh - 0.12).translate(0, -RIG.thigh / 2, 0)),
    shin: cached("shin", () => capsule(0.062, RIG.shin - 0.1).translate(0, -RIG.shin / 2 + 0.02, 0)),
    lowerLeg: {
      jackboots: cached("leg.jackboots", () => cyl(0.068, 0.062, 0.34, 10, 0, -RIG.shin + 0.17, 0)),
      leggings: cached("leg.leggings", () => cyl(0.068, 0.063, 0.26, 10, 0, -RIG.shin + 0.13, 0)),
      gaiters: cached("leg.gaiters", () => cyl(0.066, 0.064, 0.11, 10, 0, -RIG.shin + 0.06, 0)),
      puttees: cached("leg.puttees", () => cyl(0.066, 0.06, 0.24, 10, 0, -RIG.shin + 0.12, 0)),
    },
    boot: cached("boot", () => merge([box(0.1, 0.085, 0.26, 0, -0.045, -0.05), box(0.105, 0.02, 0.27, 0, -0.085, -0.05)])),
    upperArm: cached("upperArm", () => capsule(0.058, RIG.upperArm - 0.09).translate(0, -RIG.upperArm / 2, 0)),
    foreArm: cached("foreArm", () => capsule(0.05, RIG.foreArm - 0.08).translate(0, -RIG.foreArm / 2, 0)),
    hand: cached("hand", () => box(0.06, 0.09, 0.035, 0, -RIG.foreArm - 0.04, 0)),
  };
}

// ── Weapons ───────────────────────────────────────────────────────────────

export interface WeaponMesh {
  group: THREE.Group;
  /** Weapon-local grip points for the right (trigger) and left (support) hands. */
  grip: THREE.Vector3;
  fore: THREE.Vector3;
  /** Weapon-local muzzle. */
  muzzle: THREE.Vector3;
  /** Height of the sight line above the weapon origin. */
  sightY: number;
  /** Held out in front with straight arms (pistols) rather than at the shoulder. */
  handgun: boolean;
}

/**
 * A weapon modelled with the butt at the origin and the muzzle toward -Z.
 * `scoped` adds a telescopic sight (Recon in Semi mode).
 */
export function buildWeapon(cls: WeaponClass, nation: NationId, scoped = false): WeaponMesh {
  const g = new THREE.Group();
  const wood = mat(WOOD, 0.7);
  const steel = mat(STEEL, 0.5, 0.25);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  const key = `w.${cls}.${nation}.${scoped}`;
  let grip = new THREE.Vector3(0, -0.05, -0.24);
  let fore = new THREE.Vector3(0, -0.035, -0.6);
  let muzzle = new THREE.Vector3(0, 0.01, -1.12);
  let sightY = 0.045;
  let handgun = false;

  switch (cls) {
    case "rifle":
    case "carbine": {
      const k = cls === "carbine" ? 0.82 : 1;
      add(
        cached(`${key}.wood`, () =>
          merge([
            box(0.045, 0.1, 0.3, 0, -0.025, -0.15).scale(1, 1, 1),
            box(0.04, 0.05, 0.1, 0, -0.05, -0.32),
            box(0.045, 0.05, 0.5 * k, 0, -0.005, -0.32 - 0.25 * k),
          ]),
        ),
        wood,
      );
      add(
        cached(`${key}.steel`, () =>
          merge([
            box(0.035, 0.045, 0.2, 0, 0.02, -0.38),
            cyl(0.011, 0.011, 0.4 * k, 8).rotateX(Math.PI / 2).translate(0, 0.012, -0.55 - 0.32 * k),
            box(0.01, 0.025, 0.06, 0.025, 0.025, -0.34),
            box(0.01, 0.02, 0.01, 0, 0.04, -0.4 - 0.62 * k),
          ]),
        ),
        steel,
      );
      muzzle = new THREE.Vector3(0, 0.012, -0.55 - 0.52 * k);
      fore = new THREE.Vector3(0, -0.03, -0.5 - 0.12 * k);
      break;
    }
    case "smg":
    case "assault_rifle": {
      const ar = cls === "assault_rifle";
      add(cached(`${key}.wood`, () => merge([box(0.045, 0.1, 0.24, 0, -0.03, -0.12), box(0.04, 0.09, 0.045, 0, -0.08, -0.27)])), wood);
      add(
        cached(`${key}.steel`, () =>
          merge([
            box(0.045, 0.06, 0.32, 0, 0.015, -0.4),
            cyl(0.013, 0.013, 0.22, 8).rotateX(Math.PI / 2).translate(0, 0.02, -0.66),
            // Magazine: a curved-ish box (assault rifle) or straight stick.
            box(0.03, ar ? 0.2 : 0.17, 0.06, 0, -0.1, -0.42).rotateX(ar ? 0.25 : 0.05),
            box(0.035, 0.05, 0.1, 0, -0.02, -0.56),
          ]),
        ),
        steel,
      );
      grip = new THREE.Vector3(0, -0.07, -0.26);
      fore = new THREE.Vector3(0, -0.02, -0.55);
      muzzle = new THREE.Vector3(0, 0.02, -0.78);
      break;
    }
    case "lmg": {
      add(cached(`${key}.wood`, () => merge([box(0.05, 0.11, 0.3, 0, -0.03, -0.15), box(0.04, 0.09, 0.05, 0, -0.08, -0.32)])), wood);
      add(
        cached(`${key}.steel`, () =>
          merge([
            box(0.055, 0.075, 0.4, 0, 0.02, -0.5),
            cyl(0.022, 0.022, 0.5, 10).rotateX(Math.PI / 2).translate(0, 0.025, -0.95),
            cyl(0.012, 0.012, 0.12, 8).rotateX(Math.PI / 2).translate(0, 0.025, -1.24),
            // Bipod folded under the barrel, carry handle and magazine / belt box.
            box(0.012, 0.012, 0.32, 0.025, -0.02, -1.0),
            box(0.012, 0.012, 0.32, -0.025, -0.02, -1.0),
            box(0.03, 0.06, 0.14, 0, 0.09, -0.62),
            nation === "uk" || nation === "france" ? box(0.03, 0.16, 0.08, 0, 0.12, -0.45).rotateX(-0.2) : box(0.09, 0.11, 0.1, 0.07, -0.06, -0.48),
          ]),
        ),
        steel,
      );
      grip = new THREE.Vector3(0, -0.07, -0.33);
      fore = new THREE.Vector3(0, -0.01, -0.7);
      muzzle = new THREE.Vector3(0, 0.025, -1.3);
      sightY = 0.07;
      break;
    }
    case "anti_tank": {
      add(
        cached(`${key}.tube`, () =>
          merge([
            cyl(0.045, 0.045, 1.45, 14).rotateX(Math.PI / 2).translate(0, 0.07, -0.42),
            cyl(0.055, 0.045, 0.12, 14).rotateX(Math.PI / 2).translate(0, 0.07, 0.26),
            box(0.03, 0.12, 0.05, 0, -0.03, -0.3),
            box(0.03, 0.1, 0.05, 0, -0.02, -0.62),
            nation === "germany" ? box(0.36, 0.3, 0.012, 0, 0.12, -0.66) : box(0.015, 0.05, 0.06, 0.06, 0.11, -0.5),
          ]),
        ),
        mat(nation === "germany" ? 0x4b4a34 : 0x3e4430, 0.6, 0.3),
      );
      grip = new THREE.Vector3(0, -0.08, -0.3);
      fore = new THREE.Vector3(0, -0.06, -0.62);
      muzzle = new THREE.Vector3(0, 0.07, -1.15);
      sightY = 0.14;
      break;
    }
    case "pistol": {
      add(cached(`${key}.steel`, () => merge([box(0.03, 0.04, 0.19, 0, 0.0, -0.06), box(0.028, 0.1, 0.045, 0, -0.06, 0.0).rotateX(-0.25)])), steel);
      grip = new THREE.Vector3(0, -0.06, 0.0);
      fore = new THREE.Vector3(-0.015, -0.07, 0.02);
      muzzle = new THREE.Vector3(0, 0.0, -0.16);
      sightY = 0.03;
      handgun = true;
      break;
    }
  }
  if (scoped && !handgun) {
    add(
      cached(`${key}.scope`, () =>
        merge([cyl(0.017, 0.017, 0.26, 10).rotateX(Math.PI / 2).translate(0, 0.085, -0.42), box(0.02, 0.04, 0.03, 0, 0.055, -0.36), box(0.02, 0.04, 0.03, 0, 0.055, -0.5)]),
      ),
      steel,
    );
    sightY = 0.085;
  }
  return { group: g, grip, fore, muzzle, sightY, handgun };
}

export function nationLook(n: NationDef): NationLook {
  return NATION_LOOK[n.id];
}

// ── Role outfits ──────────────────────────────────────────────────────────

/** Headgear: the nation's steel helmet or a role's soft headgear. */
export type Headgear = NationLook["helmet"] | "netted" | "tanker" | "flying" | "beret" | "fieldcap";

/** Extra kit pieces worn on the torso (spine frame). */
export type KitPiece = "bandolier" | "chestPouches" | "barrelCase" | "binoculars" | "maeWest" | "furCollar" | "seatPack" | "holster" | "bigPack";

export interface Outfit {
  /** Tunic / jacket colour (torso and arms); null = the nation's uniform. */
  top: number | null;
  /** Trouser colour; null = the nation's uniform. */
  legs: number | null;
  /** Camouflage smock over the torso (recon). */
  camo: boolean;
  headgear: Headgear;
  headColor: number | null;
  web: boolean;
  pack: boolean;
  kit: { piece: KitPiece; color: number }[];
}

type RoleKey = "regular" | "light" | "heavy" | "recon" | "crew" | "pilot" | "sniper" | "spotter";

/** Tank crew dress by nation: coveralls / wraps and soft headgear. */
const CREW_LOOK: Record<NationId, { top: number; legs: number; headgear: Headgear; head: number }> = {
  germany: { top: 0x1c1c1e, legs: 0x1c1c1e, headgear: "fieldcap", head: 0x1c1c1e },
  ussr: { top: 0x2f3442, legs: 0x2f3442, headgear: "tanker", head: 0x2a2420 },
  usa: { top: 0x5b5a3c, legs: 0x5b5a3c, headgear: "tanker", head: 0x3a2c1e },
  uk: { top: 0x7d7556, legs: 0x7d7556, headgear: "beret", head: 0x161616 },
  france: { top: 0x4a3626, legs: 0x3d3a30, headgear: "tanker", head: 0x3a2a1c },
};

/** What each role wears (README §3: soldiers should read at a glance). */
export function roleOutfit(role: string, nation: NationId): Outfit {
  const look = NATION_LOOK[nation];
  const base: Outfit = { top: null, legs: null, camo: false, headgear: look.helmet, headColor: null, web: true, pack: true, kit: [] };
  switch (role as RoleKey) {
    case "light":
      // Assault kit: no pack, magazine pouches on the chest, netting on the helmet.
      return { ...base, pack: false, headgear: "netted", kit: [{ piece: "chestPouches", color: look.webColor }] };
    case "heavy":
      return {
        ...base,
        kit: [
          { piece: "bandolier", color: 0x8a6a2a },
          { piece: "barrelCase", color: look.webColor },
          { piece: "bigPack", color: look.webColor },
        ],
      };
    case "recon":
    case "sniper":
    case "spotter":
      return { ...base, camo: true, pack: false, kit: [{ piece: "binoculars", color: 0x1e1e1c }] };
    case "crew": {
      const c = CREW_LOOK[nation];
      return { ...base, top: c.top, legs: c.legs, web: false, pack: false, headgear: c.headgear, headColor: c.head, kit: [{ piece: "holster", color: 0x2a1d14 }] };
    }
    case "pilot":
      return {
        ...base,
        top: 0x5a3a22,
        legs: nation === "ussr" ? 0x3a3e30 : 0x4d4a3a,
        web: false,
        pack: false,
        headgear: "flying",
        headColor: 0x4a2f1c,
        kit: [
          { piece: "furCollar", color: 0xcfc2a2 },
          ...(nation === "ussr" ? [] : [{ piece: "maeWest" as const, color: 0xc9a33a }]),
          { piece: "seatPack", color: 0x8a8462 },
        ],
      };
    default:
      return base;
  }
}

/** Soft headgear and helmet variants, relative to the head centre. */
export function headgearGeometry(kind: Headgear): THREE.BufferGeometry {
  switch (kind) {
    case "netted":
      return cached("hg.netted", () => {
        // A camouflage net over the helmet: the dome a size up with tufts of scrim.
        const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.142, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.98, 1.06).translate(0, 0.022, 0)];
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          parts.push(box(0.05, 0.03, 0.04, Math.cos(a) * 0.1, 0.1 + (i % 2) * 0.02, Math.sin(a) * 0.1).rotateY(a));
        }
        return merge(parts);
      });
    case "tanker":
      return cached("hg.tanker", () => {
        // Padded crash helmet: dome with ribs and ear flaps.
        const dome = new THREE.SphereGeometry(0.122, 14, 8, 0, Math.PI * 2, 0, Math.PI / 1.8).scale(1, 0.95, 1.08).translate(0, 0.01, 0);
        const parts: THREE.BufferGeometry[] = [dome];
        for (const x of [-0.05, 0, 0.05]) parts.push(box(0.022, 0.03, 0.24, x, 0.11, 0.0).rotateX(0));
        for (const side of [-1, 1]) parts.push(box(0.03, 0.09, 0.08, side * 0.112, -0.035, 0.01));
        return merge(parts);
      });
    case "flying":
      return cached("hg.flying", () => {
        // Leather flying helmet with ear cups, goggles pushed up on the forehead.
        const cap = new THREE.SphereGeometry(0.118, 14, 8, 0, Math.PI * 2, 0, Math.PI / 1.7).scale(1, 0.95, 1.06).translate(0, 0.005, 0);
        const cups = [-1, 1].map((s) => cyl(0.04, 0.04, 0.03, 10).rotateZ(Math.PI / 2).translate(s * 0.112, -0.01, 0.0));
        const goggles = [-1, 1].map((s) => cyl(0.03, 0.03, 0.03, 10).rotateX(Math.PI / 2).translate(s * 0.038, 0.075, -0.1));
        const strap = box(0.24, 0.018, 0.02, 0, 0.075, -0.09);
        return merge([cap, ...cups, ...goggles, strap]);
      });
    case "beret":
      return cached("hg.beret", () => {
        const b = new THREE.SphereGeometry(0.13, 14, 6).scale(1.05, 0.32, 1.1).rotateZ(-0.25).translate(0.02, 0.085, 0);
        const band = cyl(0.11, 0.11, 0.025, 14, 0, 0.055, 0).scale(1, 1, 1.08);
        return merge([b, band]);
      });
    case "fieldcap":
      return cached("hg.fieldcap", () => {
        // Side cap: a narrow boat shape.
        const cap = box(0.12, 0.07, 0.25, 0, 0.1, 0).scale(1, 1, 1);
        const top = cyl(0.04, 0.06, 0.25, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(0.9, 0.8, 1).translate(0, 0.13, 0);
        return merge([cap, top]);
      });
    default:
      return helmetGeometry(kind);
  }
}

/** Kit worn on the torso (spine frame; front is -Z). */
export function kitGeometry(piece: KitPiece): THREE.BufferGeometry {
  return cached(`kit.${piece}`, () => {
    switch (piece) {
      case "bandolier": {
        // A belt of rounds slung across the chest, shoulder to hip, front and back.
        const parts: THREE.BufferGeometry[] = [];
        for (const z of [-0.13, 0.13]) {
          const strap = box(0.07, 0.56, 0.03, 0, 0.27, z).rotateZ(0.62);
          parts.push(strap);
        }
        for (let i = 0; i < 6; i++) parts.push(box(0.025, 0.06, 0.03, -0.14 + i * 0.055, 0.12 + i * 0.07, -0.145).rotateZ(0.62));
        return merge(parts);
      }
      case "chestPouches":
        return merge([-0.09, 0, 0.09].map((x) => box(0.075, 0.14, 0.05, x, 0.27, -0.14)));
      case "barrelCase":
        return cyl(0.035, 0.035, 0.62, 8).rotateZ(0.5).translate(0, 0.32, 0.2);
      case "bigPack":
        return merge([box(0.32, 0.3, 0.14, 0, 0.3, 0.19), box(0.3, 0.08, 0.1, 0, 0.5, 0.18)]);
      case "binoculars":
        return merge([-1, 1].map((s) => cyl(0.025, 0.025, 0.09, 8).rotateX(Math.PI / 2).translate(s * 0.03, 0.22, -0.155)));
      case "maeWest":
        return merge([
          new THREE.TorusGeometry(0.1, 0.04, 6, 14).rotateX(Math.PI / 2).translate(0, 0.46, 0),
          box(0.12, 0.2, 0.05, -0.07, 0.32, -0.13),
          box(0.12, 0.2, 0.05, 0.07, 0.32, -0.13),
        ]);
      case "furCollar":
        return new THREE.TorusGeometry(0.095, 0.035, 6, 14).rotateX(Math.PI / 2).translate(0, 0.49, 0.01);
      case "seatPack":
        return merge([box(0.34, 0.12, 0.3, 0, -0.14, 0.12), box(0.05, 0.5, 0.02, -0.11, 0.2, 0.13), box(0.05, 0.5, 0.02, 0.11, 0.2, 0.13)]);
      case "holster":
        return box(0.06, 0.13, 0.04, -0.2, 0.0, -0.03);
    }
  });
}

const camoCache = new Map<NationId, THREE.Texture>();
/** Smock camouflage by nation: blotches / brush strokes on a base colour. */
export function camoTexture(nation: NationId): THREE.Texture {
  let t = camoCache.get(nation);
  if (t) return t;
  const P: Record<NationId, { base: string; spots: string[]; strokes: boolean }> = {
    germany: { base: "#8d8a68", spots: ["#4f5a33", "#6a4a2e"], strokes: true },
    ussr: { base: "#6c7448", spots: ["#2f3424"], strokes: false },
    usa: { base: "#5f6a44", spots: ["#3a3f28", "#7a6a48"], strokes: false },
    uk: { base: "#b4a47a", spots: ["#5e5a34", "#6e4a2e"], strokes: true },
    france: { base: "#8c8558", spots: ["#4e5a32", "#5c4630"], strokes: true },
  };
  const p = P[nation];
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = p.base;
  g.fillRect(0, 0, 64, 64);
  let s = nation.length * 97;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = p.spots[i % p.spots.length];
    const x = r() * 64;
    const y = r() * 64;
    if (p.strokes) {
      g.save();
      g.translate(x, y);
      g.rotate(-0.6 + r() * 0.4);
      g.fillRect(-9, -2.5, 18, 5);
      g.restore();
    } else {
      g.beginPath();
      g.ellipse(x, y, 4 + r() * 6, 3 + r() * 4, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  camoCache.set(nation, t);
  return t;
}
