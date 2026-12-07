import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { NationDef, NationId } from "../data/nations";
import type { WeaponClass } from "../data/weapons";
import { weaponGeometry, weaponMaterials } from "./weaponModels";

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
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 14);

/**
 * A limb shaped like one (realism pass, user request): turned about the Y axis from its pivot
 * (y = 0) down to `len`, with a radius at the top, a fuller part (thigh, calf, deltoid, forearm)
 * at `midAt` of the way down, and a narrow end (knee, ankle, elbow, wrist); rounded caps.
 */
function limb(len: number, rTop: number, rMid: number, rEnd: number, midAt = 0.3, cap = 0.025): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0, -len - cap),
    new THREE.Vector2(rEnd * 0.75, -len - cap * 0.7),
    new THREE.Vector2(rEnd, -len + cap * 0.4),
    new THREE.Vector2((rEnd + rMid) / 2, -len * (0.62 + midAt * 0.3)),
    new THREE.Vector2(rMid, -len * midAt),
    new THREE.Vector2(rTop, -len * 0.06),
    new THREE.Vector2(rTop * 0.75, cap * 0.7),
    new THREE.Vector2(0, cap),
  ];
  return new THREE.LatheGeometry(pts, 14);
}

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
    // A field jacket: broad chest and shoulders, drawn in at the belt, the skirt flaring over the
    // hips; a turned-down collar, the button placket, two breast pockets with flaps, hip pockets.
    const chest = capsule(0.15, 0.2).scale(1.32, 1, 0.78).translate(0, 0.33, 0);
    const belly = cyl(0.165, 0.15, 0.22, 16, 0, 0.12, 0).scale(1.1, 1, 0.78);
    const skirt = cyl(0.152, 0.178, 0.2, 16, 0, -0.05, 0).scale(1.14, 1, 0.84);
    const collar = cyl(0.074, 0.095, 0.07, 14, 0, 0.5, 0);
    const fold = new THREE.TorusGeometry(0.088, 0.016, 5, 16).rotateX(Math.PI / 2).scale(1.05, 1, 0.95).translate(0, 0.475, 0.0);
    const shoulderL = new THREE.SphereGeometry(0.08, 14, 10).scale(1.05, 0.9, 1).translate(-RIG.shoulderX, RIG.shoulderY, 0);
    const shoulderR = new THREE.SphereGeometry(0.08, 14, 10).scale(1.05, 0.9, 1).translate(RIG.shoulderX, RIG.shoulderY, 0);
    const placket = box(0.024, 0.5, 0.012, 0, 0.2, -0.123);
    const parts = [chest, belly, skirt, collar, fold, shoulderL, shoulderR, placket];
    for (const sx of [-1, 1]) {
      parts.push(box(0.08, 0.085, 0.018, sx * 0.085, 0.345, -0.12).rotateX(-0.08));
      parts.push(box(0.088, 0.028, 0.024, sx * 0.085, 0.395, -0.124).rotateX(-0.08));
      parts.push(box(0.1, 0.1, 0.018, sx * 0.105, -0.05, -0.142).rotateY(sx * 0.25));
      // Shoulder straps (epaulettes).
      parts.push(box(0.045, 0.012, 0.12, sx * 0.15, 0.49, 0).rotateZ(sx * 0.32));
    }
    return merge(parts);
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

export function headGeometry(): { skin: THREE.BufferGeometry; dark: THREE.BufferGeometry; white: THREE.BufferGeometry } {
  const skin = cached("head.skin", () => {
    // Skull, a jaw and chin, cheekbones, a brow ridge over set-in eyes, the nose, ears and neck.
    const skull = new THREE.SphereGeometry(0.105, 18, 14).scale(0.9, 1.08, 1);
    const jaw = new THREE.SphereGeometry(0.07, 14, 10).scale(1.0, 0.75, 1.0).translate(0, -0.06, -0.022);
    const chin = new THREE.SphereGeometry(0.03, 10, 8).scale(1.1, 0.9, 0.9).translate(0, -0.095, -0.068);
    const cheeks = [-1, 1].map((sx) => new THREE.SphereGeometry(0.024, 10, 8).scale(1, 0.75, 0.55).translate(sx * 0.047, -0.026, -0.066));
    const brow = new THREE.CapsuleGeometry(0.011, 0.07, 3, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.8).translate(0, 0.036, -0.09);
    // The nose: a narrow bridge sloping out to the tip, the wings either side.
    const bridge = new THREE.CylinderGeometry(0.007, 0.013, 0.05, 6).rotateX(-0.35).translate(0, 0.0, -0.104);
    const tip = new THREE.SphereGeometry(0.012, 8, 6).translate(0, -0.024, -0.113);
    const nostrils = new THREE.SphereGeometry(0.011, 8, 6).scale(1.9, 0.7, 0.9).translate(0, -0.03, -0.105);
    const ears = [-1, 1].map((sx) => new THREE.SphereGeometry(0.028, 8, 8).scale(0.42, 1, 0.75).translate(sx * 0.095, 0, 0.008));
    const neck = cyl(0.05, 0.056, 0.11, 12, 0, -0.12, 0.008);
    return merge([skull, jaw, chin, ...cheeks, brow, bridge, tip, nostrils, ...ears, neck]);
  });
  const dark = cached("head.dark", () => {
    // Irises, eyebrows, the line of the mouth.
    const eyes = [-1, 1].map((sx) => new THREE.SphereGeometry(0.0068, 8, 6).translate(sx * 0.034, 0.014, -0.1005));
    const brows = [-1, 1].map((sx) => box(0.036, 0.008, 0.012, sx * 0.036, 0.04, -0.103).rotateZ(sx * -0.08));
    const mouth = box(0.032, 0.005, 0.01, 0, -0.056, -0.093);
    return merge([...eyes, ...brows, mouth]);
  });
  const white = cached("head.white", () => merge([-1, 1].map((sx) => new THREE.SphereGeometry(0.0125, 10, 8).scale(1.2, 0.72, 0.6).translate(sx * 0.034, 0.014, -0.094))));
  return { skin, dark, white };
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
    // Trousers cut loose at the thigh, narrowing to the knee; the calf; the arm with its deltoid
    // and forearm, tapering to the wrist.
    thigh: cached("thigh", () => limb(RIG.thigh, 0.094, 0.086, 0.064, 0.3).scale(1, 1, 1.06)),
    shin: cached("shin", () => limb(RIG.shin, 0.066, 0.07, 0.046, 0.32).translate(0, 0.0, 0.006)),
    lowerLeg: {
      jackboots: cached("leg.jackboots", () => merge([cyl(0.074, 0.06, 0.34, 14, 0, -RIG.shin + 0.17, 0.004), cyl(0.077, 0.077, 0.03, 14, 0, -RIG.shin + 0.335, 0.004)])),
      leggings: cached("leg.leggings", () => merge([cyl(0.072, 0.058, 0.26, 14, 0, -RIG.shin + 0.13, 0.004), ...[0.06, 0.12, 0.18].map((y) => cyl(0.074, 0.072, 0.012, 12, 0, -RIG.shin + y, 0.004))])),
      gaiters: cached("leg.gaiters", () => merge([cyl(0.066, 0.06, 0.11, 14, 0, -RIG.shin + 0.06, 0.004), ...[0.035, 0.08].map((y) => box(0.03, 0.012, 0.03, 0.062, -RIG.shin + y, 0.004))])),
      puttees: cached("leg.puttees", () => merge([0, 1, 2, 3, 4, 5].map((k) => cyl(0.066 - k * 0.0015, 0.063 - k * 0.0015, 0.045, 14, 0, -RIG.shin + 0.025 + k * 0.042, 0.004).rotateX(0.04 * (k % 2 ? 1 : -1))))),
    },
    // Ankle boot: a rounded toe cap, the heel and a welted sole.
    boot: cached("boot", () =>
      merge([
        box(0.094, 0.08, 0.16, 0, -0.045, -0.01),
        new THREE.SphereGeometry(0.052, 12, 8).scale(0.95, 0.72, 1.4).translate(0, -0.06, -0.11),
        box(0.1, 0.022, 0.29, 0, -0.088, -0.055),
        box(0.094, 0.03, 0.07, 0, -0.07, 0.06),
      ]),
    ),
    upperArm: cached("upperArm", () => limb(RIG.upperArm, 0.062, 0.06, 0.048, 0.28)),
    foreArm: cached("foreArm", () => merge([limb(RIG.foreArm, 0.05, 0.052, 0.034, 0.25), cyl(0.055, 0.052, 0.035, 12, 0, -RIG.foreArm + 0.03, 0)])),
    // A gripping hand: the palm, the fingers curled over as one roll, the thumb along the side.
    hand: cached("hand", () =>
      merge([
        box(0.066, 0.075, 0.032, 0, -RIG.foreArm - 0.035, 0),
        new THREE.CapsuleGeometry(0.019, 0.045, 3, 8).rotateZ(Math.PI / 2).translate(0, -RIG.foreArm - 0.078, -0.016),
        new THREE.CapsuleGeometry(0.013, 0.035, 3, 8).rotateX(0.5).translate(0, -RIG.foreArm - 0.045, -0.03),
      ]),
    ),
  };
}

// ── Cloth ─────────────────────────────────────────────────────────────────

let clothTex: { map: THREE.Texture; normal: THREE.Texture } | null = null;

/**
 * Wool / cotton drill for the uniform (realism pass): a fine twill weave, slubs and wear, and
 * soft creases running along the limbs — a near-white colour map (the uniform colour shows
 * through) and a normal map made from the same heights.
 */
export function clothTextures(): { map: THREE.Texture; normal: THREE.Texture } {
  if (clothTex) return clothTex;
  const N = 256;
  const h = new Float32Array(N * N);
  let seed = 4242;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Twill: diagonal ribs.
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = 0.5 + 0.05 * Math.sin(((x + y) / 3) * Math.PI);
  // Creases: long soft folds mostly along v (down the limb), wrapping around.
  for (let k = 0; k < 26; k++) {
    const cx = r() * N, w = 6 + r() * 14, depth = 0.08 + r() * 0.14, slant = (r() - 0.5) * 0.6;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let d = Math.abs(((x - cx - (y - N / 2) * slant) % N + N * 1.5) % N - N / 2);
        d = Math.min(d, N - d);
        if (d < w * 3) h[y * N + x] -= depth * Math.exp(-(d * d) / (w * w));
      }
  }
  // Slubs and speckle.
  for (let i = 0; i < 2500; i++) {
    const x = Math.floor(r() * N), y = Math.floor(r() * N);
    h[y * N + x] += (r() - 0.5) * 0.12;
  }
  const mk = (fill: (d: Uint8ClampedArray) => void, srgb: boolean) => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d")!;
    const img = g.createImageData(N, N);
    fill(img.data);
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const map = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      // Mostly the weave; the creases are left to the normal map (shading, not stripes).
      const v = Math.max(0, Math.min(255, Math.round(238 + (h[i] - 0.5) * 50)));
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
  }, true);
  const normal = mk((d) => {
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const at = (xx: number, yy: number) => h[((yy + N) % N) * N + ((xx + N) % N)];
        const dx = (at(x + 1, y) - at(x - 1, y)) * 2.5;
        const dy = (at(x, y + 1) - at(x, y - 1)) * 2.5;
        const len = Math.hypot(dx, dy, 1);
        const i = (y * N + x) * 4;
        d[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        d[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
        d[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
        d[i + 3] = 255;
      }
  }, false);
  clothTex = { map, normal };
  return clothTex;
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
  // Recognisable per-nation models (render/weaponModels.ts): two shared materials, two meshes.
  const g = new THREE.Group();
  const w = weaponGeometry(cls, nation, scoped);
  const m = weaponMaterials();
  for (const [geo, material] of [
    [w.wood, m.wood],
    [w.metal, m.metal],
  ] as const) {
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.userData.sharedGeo = true;
    g.add(mesh);
  }
  return { group: g, grip: w.grip.clone(), fore: w.fore.clone(), muzzle: w.muzzle.clone(), sightY: w.sightY, handgun: w.handgun };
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
