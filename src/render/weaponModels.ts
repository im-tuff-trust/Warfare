import * as THREE from "three";
import type { NationId } from "../data/nations";
import type { WeaponClass } from "../data/weapons";

/**
 * Recognisable low-poly infantry weapons (user request: better gun graphics). One model per
 * nation and weapon class — the Garand, the Lee-Enfield, the MP 40, the PPSh with its drum, the
 * MG 42's perforated jacket, the Bren's curved top magazine, the Panzerschreck's shield… — built
 * from boxes, cylinders and tapered prisms. Every part is vertex-coloured into two materials
 * (wood and furniture; metal), so a weapon is still two draw calls and geometry is shared.
 *
 * Convention (as soldierParts.buildWeapon): the weapon points along -Z, the butt at z ≈ 0, y up.
 * `grip` is the firing hand, `fore` the support hand, `muzzle` the barrel tip, `sightY` the
 * line of sight above the bore axis origin.
 */

export interface WeaponGeometry {
  wood: THREE.BufferGeometry | null;
  metal: THREE.BufferGeometry | null;
  grip: THREE.Vector3;
  fore: THREE.Vector3;
  muzzle: THREE.Vector3;
  sightY: number;
  handgun: boolean;
}

// ── Palette ───────────────────────────────────────────────────────────────
const C = {
  walnut: 0x5b3a22,
  beech: 0x7a4f2c,
  birch: 0x8a5a30,
  darkWood: 0x3f2a1a,
  bakelite: 0x3b2618,
  blued: 0x3b3e43,
  parkerized: 0x5a5c52,
  black: 0x1c1d1f,
  brass: 0x9b7a3a,
  olive: 0x4b5232,
  fieldGrey: 0x5c5e54,
  sheet: 0x3a3c3e,
  canvas: 0x6e6648,
};

// ── Primitive parts (non-indexed, position + normal + color) ───────────────
type Part = THREE.BufferGeometry;

function finish(g: THREE.BufferGeometry, color: number): Part {
  const ni = g.index ? g.toNonIndexed() : g;
  ni.deleteAttribute("uv");
  const n = ni.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ni.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return ni;
}

/**
 * A chamfered block lofted along Z (realism pass, user request): an octagonal section — a box
 * with its long edges bevelled by `chamfer` of the smaller half-size — from z0 (back) to z1
 * (front), each end with its own width, top and bottom. Flat-shaded, so machined receivers read
 * crisp and wooden stocks (bigger chamfer) read rounded. Winding is fixed outward per triangle.
 */
function loft(color: number, x: number, z0: number, z1: number, top0: number, bot0: number, top1: number, bot1: number, w0: number, w1: number, chamfer: number): Part {
  const ring = (z: number, top: number, bot: number, w: number) => {
    const a = w / 2;
    const b = (top - bot) / 2;
    const yc = (top + bot) / 2;
    const c = Math.min(a, b) * chamfer;
    return [
      [a - c, b], [a, b - c], [a, -b + c], [a - c, -b], [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b],
    ].map(([px, py]) => new THREE.Vector3(x + px, yc + py, z));
  };
  const r0 = ring(z0, top0, bot0, w0);
  const r1 = ring(z1, top1, bot1, w1);
  const centre = new THREE.Vector3(x, (top0 + bot0 + top1 + bot1) / 4, (z0 + z1) / 2);
  const pos: number[] = [];
  const tri = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
    // Outward: the face normal points away from the part's centre.
    const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(r, p));
    const mid = new THREE.Vector3().add(p).add(q).add(r).divideScalar(3).sub(centre);
    if (n.dot(mid) < 0) [q, r] = [r, q];
    pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
  };
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    tri(r0[i], r0[j], r1[j]);
    tri(r0[i], r1[j], r1[i]);
  }
  for (const r of [r0, r1]) for (let i = 1; i < 7; i++) tri(r[0], r[i], r[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return finish(g, color);
}

/** Box centred at (x, y, z): edges bevelled unless it's a tiny part. */
const B = (color: number, w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  Math.min(w, h, d) < 0.012 ? finish(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color) : loft(color, x, z + d / 2, z - d / 2, y + h / 2, y - h / 2, y + h / 2, y - h / 2, w, w, 0.22);

/** Cylinder along Z (r1 toward the butt / +z end, r2 toward the muzzle), centred at (x, y, z). */
const Z = (color: number, rBack: number, rFront: number, len: number, x = 0, y = 0, z = 0, seg = 10) =>
  finish(new THREE.CylinderGeometry(rBack, rFront, len, seg).rotateX(Math.PI / 2).translate(x, y, z), color);

/** Cylinder along Y. */
const Y = (color: number, r: number, h: number, x = 0, y = 0, z = 0, seg = 10) => finish(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z), color);

/** Cylinder along X (a drum or pan magazine lying sideways). */
const X = (color: number, r: number, w: number, x = 0, y = 0, z = 0, seg = 14) => finish(new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2).translate(x, y, z), color);

/**
 * Tapered stock / magazine shape: width w, from z0 (back) to z1 (front); top and bottom y at each
 * end. Heavily chamfered so stocks and grips read rounded, the way wood is shaped.
 */
function P(color: number, w: number, z0: number, z1: number, top0: number, bot0: number, top1: number, bot1: number, x = 0): Part {
  return loft(color, x, z0, z1, top0, bot0, top1, bot1, w, w * 0.94, 0.5);
}

/** A tilted copy (magazines raked forward, bolt handles turned down). */
const tilt = (p: Part, rx: number, rz = 0, about = new THREE.Vector3()) => {
  p.translate(-about.x, -about.y, -about.z);
  p.rotateX(rx);
  if (rz) p.rotateZ(rz);
  p.translate(about.x, about.y, about.z);
  return p;
};

function mergeParts(parts: Part[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;
  let n = 0;
  for (const p of parts) n += p.getAttribute("position").count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    const c = p.getAttribute("position").count;
    pos.set(p.getAttribute("position").array as Float32Array, o * 3);
    nor.set(p.getAttribute("normal").array as Float32Array, o * 3);
    col.set(p.getAttribute("color").array as Float32Array, o * 3);
    o += c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  // Texture coordinates projected from the position: u runs along the weapon (wood grain, the
  // length of the steel), v around it — the side facing away from the projection gets x mixed in.
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const nx = Math.abs(nor[i * 3]), ny = Math.abs(nor[i * 3 + 1]);
    uv[i * 2] = z * 2.2;
    uv[i * 2 + 1] = (ny > nx ? x : y) * 9 + (ny > nx ? 0.37 : 0);
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

// ── Shared sub-assemblies ──────────────────────────────────────────────────

/** A bolt-action / semi-auto rifle stock from butt (z = 0) to the nose cap. */
function rifleStock(wood: number, len: number, opts: { pistolGrip?: boolean; handguard?: number; split?: boolean } = {}): Part[] {
  const out: Part[] = [];
  // Butt: deep at the heel, narrowing to the wrist.
  out.push(P(wood, 0.042, 0, -0.27, 0.012, -0.115, 0.0, -0.048));
  // Wrist (a pistol-grip bulge on some).
  out.push(P(wood, 0.036, -0.27, -0.36, 0.0, -0.048, 0.006, -0.042));
  if (opts.pistolGrip) out.push(P(wood, 0.034, -0.27, -0.33, -0.04, -0.1, -0.04, -0.09));
  if (opts.split) {
    // Lee-Enfield: separate butt bolted to the receiver; the fore-end starts right after.
    out.push(B(C.blued, 0.04, 0.05, 0.03, 0, -0.02, -0.365));
  }
  // Fore-end to the nose cap.
  out.push(P(wood, 0.04, -0.36, -len, 0.01, -0.048, 0.006, -0.03));
  // Upper handguard over the barrel.
  if (opts.handguard) out.push(P(wood, 0.032, -0.5, -0.5 - opts.handguard, 0.03, 0.008, 0.026, 0.008));
  return out;
}

/** Barrel with front sight, from z0 forward `len`. */
function barrel(r: number, z0: number, len: number, y = 0.012, sight = true): Part[] {
  const out = [Z(C.blued, r, r * 0.92, len, 0, y, z0 - len / 2)];
  if (sight) out.push(B(C.blued, 0.008, 0.022, 0.012, 0, y + r + 0.009, z0 - len + 0.025));
  return out;
}

function barrelBand(z: number, w = 0.046, h = 0.06, y = -0.012) {
  return B(C.blued, w, h, 0.014, 0, y, z);
}

function sling(z0: number, z1: number) {
  // A slack canvas sling along the left side.
  return P(C.canvas, 0.006, z0, z1, -0.06, -0.075, -0.035, -0.045, -0.026);
}

/** Box / stick magazine. */
function mag(color: number, w: number, h: number, d: number, x: number, y: number, z: number, rake = 0) {
  return tilt(B(color, w, h, d, x, y, z), rake, 0, new THREE.Vector3(x, y + h / 2, z));
}

// ── Models ────────────────────────────────────────────────────────────────

type Build = { wood: Part[]; metal: Part[]; grip: THREE.Vector3; fore: THREE.Vector3; muzzle: THREE.Vector3; sightY: number; handgun?: boolean };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function rifle(nation: NationId, carbine: boolean): Build {
  const wood: Part[] = [];
  const metal: Part[] = [];
  let fore = V(0, -0.03, -0.62);
  let muzzle = V(0, 0.012, -1.1);
  const grip = V(0, -0.05, -0.26);
  if (carbine) {
    // M1 Carbine: short, slim, a curved 15-round magazine, handguard over the barrel.
    wood.push(...rifleStock(C.birch, 0.66, { handguard: 0.2 }));
    metal.push(B(C.parkerized, 0.034, 0.04, 0.2, 0, 0.022, -0.42), ...barrel(0.009, -0.6, 0.3), barrelBand(-0.62, 0.044, 0.06, -0.005));
    metal.push(mag(C.parkerized, 0.022, 0.09, 0.04, 0, -0.07, -0.44, 0.12));
    metal.push(B(C.parkerized, 0.012, 0.018, 0.03, 0, 0.052, -0.33)); // rear sight
    metal.push(B(C.parkerized, 0.01, 0.01, 0.03, 0.022, 0.02, -0.38)); // op-rod handle
    wood.push(sling(-0.1, -0.55));
    return { wood, metal, grip, fore: V(0, -0.03, -0.52), muzzle: V(0, 0.012, -0.9), sightY: 0.05 };
  }
  switch (nation) {
    case "usa": {
      // M1 Garand: walnut, long handguards, the en-bloc receiver and rear aperture sight.
      wood.push(...rifleStock(C.walnut, 0.86, { handguard: 0.32 }));
      metal.push(B(C.parkerized, 0.038, 0.048, 0.24, 0, 0.02, -0.44), B(C.parkerized, 0.026, 0.03, 0.05, 0, 0.055, -0.33));
      metal.push(...barrel(0.011, -0.86, 0.3), B(C.parkerized, 0.012, 0.01, 0.2, 0.024, 0.016, -0.62)); // op rod
      metal.push(barrelBand(-0.86, 0.046, 0.06, -0.008), B(C.parkerized, 0.006, 0.05, 0.02, 0, -0.04, -0.6)); // gas cylinder lug / swivel
      metal.push(B(C.parkerized, 0.04, 0.012, 0.06, 0, -0.05, -0.33)); // trigger guard
      wood.push(sling(-0.12, -0.7));
      break;
    }
    case "uk": {
      // Lee-Enfield No. 4: two-piece stock, the box magazine, bolt knob on the right, spike bayonet lug.
      wood.push(...rifleStock(C.beech, 0.9, { split: true, handguard: 0.38 }));
      metal.push(B(C.blued, 0.036, 0.046, 0.22, 0, 0.022, -0.45), mag(C.blued, 0.03, 0.075, 0.07, 0, -0.07, -0.45));
      metal.push(B(C.blued, 0.05, 0.01, 0.012, 0.03, 0.03, -0.35), Y(C.blued, 0.011, 0.014, 0.056, 0.03, -0.35)); // bolt handle + knob
      metal.push(...barrel(0.011, -0.9, 0.24), barrelBand(-0.62), B(C.blued, 0.018, 0.03, 0.03, 0, 0.055, -0.36)); // aperture sight
      metal.push(B(C.blued, 0.04, 0.012, 0.07, 0, -0.05, -0.36));
      wood.push(sling(-0.12, -0.75));
      muzzle = V(0, 0.012, -1.13);
      break;
    }
    case "ussr": {
      // SVT-40: shellacked birch, the muzzle brake, the cleaning rod and the 10-round magazine.
      wood.push(...rifleStock(0x8f4f22, 0.78, { handguard: 0.2 }));
      metal.push(B(C.blued, 0.036, 0.046, 0.22, 0, 0.02, -0.44), mag(C.blued, 0.03, 0.08, 0.075, 0, -0.07, -0.45, 0.1));
      metal.push(...barrel(0.011, -0.78, 0.36), Z(C.blued, 0.017, 0.017, 0.07, 0, 0.012, -1.17, 8)); // brake
      metal.push(P(C.blued, 0.03, -0.78, -0.95, 0.04, 0.0, 0.032, 0.0)); // metal handguard with vents
      metal.push(Z(C.blued, 0.004, 0.004, 0.55, 0, -0.035, -0.9, 5)); // cleaning rod
      metal.push(B(C.blued, 0.04, 0.012, 0.06, 0, -0.05, -0.34));
      wood.push(sling(-0.1, -0.7));
      muzzle = V(0, 0.012, -1.2);
      fore = V(0, -0.03, -0.6);
      break;
    }
    case "france": {
      // RSC Mle 1917: very long, a slab-sided receiver and a long barrel past the fore-end.
      wood.push(...rifleStock(C.walnut, 0.95, { handguard: 0.26 }));
      metal.push(B(C.blued, 0.04, 0.06, 0.26, 0, 0.02, -0.45), B(C.blued, 0.01, 0.04, 0.1, 0.024, 0.03, -0.44));
      metal.push(...barrel(0.011, -0.95, 0.3), barrelBand(-0.66), barrelBand(-0.92));
      metal.push(B(C.blued, 0.04, 0.012, 0.08, 0, -0.06, -0.36));
      wood.push(sling(-0.12, -0.8));
      muzzle = V(0, 0.012, -1.25);
      fore = V(0, -0.03, -0.68);
      break;
    }
    default: {
      // Gewehr 43: short fore-end, gas system on top, detachable 10-round magazine, scope rail.
      wood.push(...rifleStock(C.darkWood, 0.76, { handguard: 0.22 }));
      metal.push(B(C.blued, 0.036, 0.046, 0.24, 0, 0.022, -0.44), mag(C.blued, 0.032, 0.09, 0.08, 0, -0.075, -0.45, 0.06));
      metal.push(...barrel(0.011, -0.76, 0.34), Z(C.blued, 0.009, 0.009, 0.26, 0, 0.045, -0.7, 6)); // gas tube
      metal.push(B(C.blued, 0.04, 0.012, 0.07, 0, -0.05, -0.34), B(C.blued, 0.012, 0.012, 0.04, 0.026, 0.03, -0.38)); // trigger guard, charging handle
      wood.push(sling(-0.1, -0.68));
      muzzle = V(0, 0.012, -1.1);
      break;
    }
  }
  return { wood, metal, grip, fore, muzzle, sightY: 0.048 };
}

function smg(nation: NationId): Build {
  const wood: Part[] = [];
  const metal: Part[] = [];
  const grip = V(0, -0.07, -0.26);
  let fore: THREE.Vector3;
  let muzzle: THREE.Vector3;
  switch (nation) {
    case "germany": {
      // MP 40: folding steel stock, bakelite grip frame, long straight magazine, ribbed receiver.
      metal.push(B(C.blued, 0.012, 0.012, 0.25, 0.022, 0.0, -0.12), B(C.blued, 0.012, 0.012, 0.25, -0.022, 0.0, -0.12), B(C.blued, 0.05, 0.07, 0.012, 0, -0.02, 0.0));
      metal.push(Z(C.blued, 0.024, 0.024, 0.3, 0, 0.02, -0.4, 10), ...barrel(0.011, -0.55, 0.2, 0.02));
      for (let k = 0; k < 4; k++) metal.push(Z(C.black, 0.026, 0.026, 0.01, 0, 0.02, -0.3 - k * 0.04, 10));
      metal.push(mag(C.blued, 0.026, 0.22, 0.04, 0, -0.12, -0.46), B(C.blued, 0.012, 0.03, 0.08, 0, -0.025, -0.58)); // magazine, barrel rest
      wood.push(P(C.bakelite, 0.032, -0.22, -0.32, -0.02, -0.04, -0.02, -0.04), tilt(B(C.bakelite, 0.03, 0.1, 0.045, 0, -0.08, -0.27), -0.25, 0, V(0, -0.03, -0.27)));
      fore = V(0, -0.06, -0.45);
      muzzle = V(0, 0.02, -0.76);
      break;
    }
    case "ussr": {
      // PPSh-41: wooden stock, perforated barrel jacket with the slanted compensator, 71-round drum.
      wood.push(P(C.birch, 0.042, 0, -0.32, 0.01, -0.11, 0.015, -0.04), P(C.birch, 0.04, -0.32, -0.42, 0.015, -0.045, 0.012, -0.035));
      metal.push(B(C.blued, 0.044, 0.05, 0.2, 0, 0.022, -0.46), Z(C.blued, 0.025, 0.025, 0.22, 0, 0.025, -0.66, 8));
      for (let k = 0; k < 4; k++) metal.push(B(C.black, 0.052, 0.012, 0.022, 0, 0.025, -0.58 - k * 0.05));
      metal.push(tilt(B(C.blued, 0.05, 0.04, 0.012, 0, 0.03, -0.78), 0.5, 0, V(0, 0.03, -0.78)));
      metal.push(X(C.blued, 0.085, 0.05, 0, -0.11, -0.44, 16), X(C.black, 0.03, 0.054, 0, -0.11, -0.44, 10));
      metal.push(B(C.blued, 0.035, 0.012, 0.06, 0, -0.03, -0.34));
      fore = V(0, -0.15, -0.44);
      muzzle = V(0, 0.025, -0.79);
      break;
    }
    case "uk": {
      // Sten Mk II: skeleton tube stock, tube receiver, magazine sticking out to the LEFT.
      metal.push(Z(C.blued, 0.009, 0.009, 0.3, 0, -0.02, -0.13, 6), B(C.blued, 0.012, 0.1, 0.012, 0, -0.06, 0.0), Z(C.blued, 0.009, 0.009, 0.12, 0, -0.1, -0.05, 6));
      metal.push(Z(C.blued, 0.024, 0.024, 0.34, 0, 0.02, -0.42, 10), Z(C.blued, 0.014, 0.012, 0.12, 0, 0.02, -0.65, 8));
      metal.push(tilt(B(C.blued, 0.2, 0.026, 0.04, -0.12, 0.02, -0.46), 0, 0));
      metal.push(B(C.blued, 0.025, 0.1, 0.035, 0, -0.06, -0.27), B(C.blued, 0.03, 0.012, 0.05, 0, -0.02, -0.32));
      fore = V(-0.1, 0.0, -0.46);
      muzzle = V(0, 0.02, -0.72);
      break;
    }
    case "france": {
      // MAS-38: compact, wooden stock in line with the bent receiver.
      wood.push(P(C.walnut, 0.04, 0, -0.26, 0.0, -0.1, 0.012, -0.045), P(C.walnut, 0.038, -0.26, -0.32, 0.012, -0.05, 0.008, -0.04));
      metal.push(Z(C.blued, 0.024, 0.024, 0.26, 0, 0.02, -0.44, 10), ...barrel(0.01, -0.57, 0.14, 0.02));
      metal.push(mag(C.blued, 0.024, 0.15, 0.035, 0, -0.09, -0.45, 0.05), B(C.blued, 0.035, 0.012, 0.06, 0, -0.04, -0.33));
      muzzle = V(0, 0.02, -0.71);
      fore = V(0, -0.06, -0.46);
      break;
    }
    default: {
      // M1 Thompson: walnut stock, pistol grip and vertical fore-grip, finned-less barrel, 30-round stick.
      wood.push(P(C.walnut, 0.042, 0, -0.27, 0.0, -0.11, 0.01, -0.045));
      wood.push(tilt(B(C.walnut, 0.032, 0.1, 0.045, 0, -0.075, -0.3), -0.2, 0, V(0, -0.03, -0.3)));
      wood.push(P(C.walnut, 0.04, -0.5, -0.62, 0.0, -0.045, 0.0, -0.04));
      metal.push(B(C.parkerized, 0.046, 0.06, 0.25, 0, 0.012, -0.4), ...barrel(0.012, -0.52, 0.28, 0.02));
      metal.push(mag(C.parkerized, 0.028, 0.18, 0.045, 0, -0.1, -0.44, 0.04), B(C.parkerized, 0.012, 0.02, 0.03, 0, 0.055, -0.3));
      fore = V(0, -0.06, -0.57);
      muzzle = V(0, 0.02, -0.8);
      break;
    }
  }
  return { wood, metal, grip, fore, muzzle, sightY: 0.05 };
}

function assaultRifle(): Build {
  // StG 44: pressed-steel receiver, curved 30-round magazine, wooden butt, gas tube, muzzle nut.
  const wood = [P(C.darkWood, 0.042, 0, -0.26, 0.0, -0.1, 0.012, -0.05), tilt(B(C.bakelite, 0.03, 0.1, 0.045, 0, -0.08, -0.33), -0.25, 0, V(0, -0.03, -0.33))];
  const metal: Part[] = [B(C.fieldGrey, 0.046, 0.06, 0.32, 0, 0.012, -0.42), P(C.fieldGrey, 0.04, -0.58, -0.7, 0.04, -0.03, 0.035, -0.02)];
  metal.push(...barrel(0.011, -0.7, 0.24, 0.015), Z(C.fieldGrey, 0.012, 0.012, 0.18, 0, 0.05, -0.62, 6));
  const m = B(C.fieldGrey, 0.03, 0.2, 0.055, 0, -0.12, -0.46);
  metal.push(tilt(m, 0.32, 0, V(0, -0.03, -0.46)), B(C.fieldGrey, 0.014, 0.025, 0.04, 0, 0.055, -0.4));
  return { wood, metal, grip: V(0, -0.07, -0.31), fore: V(0, -0.03, -0.62), muzzle: V(0, 0.015, -0.94), sightY: 0.055 };
}

function lmg(nation: NationId): Build {
  const wood: Part[] = [];
  const metal: Part[] = [];
  let grip = V(0, -0.07, -0.33);
  let fore = V(0, -0.01, -0.7);
  let muzzle: THREE.Vector3;
  let sightY = 0.07;
  const bipod = (z: number, len = 0.34) => [B(C.blued, 0.01, 0.01, len, 0.026, -0.02, z - len / 2), B(C.blued, 0.01, 0.01, len, -0.026, -0.02, z - len / 2)];
  switch (nation) {
    case "germany": {
      // MG 42: bakelite butt, square perforated barrel jacket, bipod, a 50-round belt drum.
      wood.push(P(C.bakelite, 0.046, 0, -0.28, 0.0, -0.11, 0.02, -0.04), tilt(B(C.bakelite, 0.032, 0.1, 0.045, 0, -0.08, -0.34), -0.3, 0, V(0, -0.03, -0.34)));
      metal.push(B(C.fieldGrey, 0.06, 0.08, 0.32, 0, 0.022, -0.44), B(C.fieldGrey, 0.055, 0.06, 0.52, 0, 0.025, -0.86));
      for (let k = 0; k < 6; k++) metal.push(B(C.black, 0.058, 0.03, 0.035, 0.001, 0.028, -0.67 - k * 0.07));
      metal.push(Z(C.blued, 0.018, 0.022, 0.1, 0, 0.025, -1.16, 10), ...bipod(-0.95));
      metal.push(Y(C.fieldGrey, 0.07, 0.07, 0.085, -0.04, -0.46), B(C.brass, 0.02, 0.012, 0.06, 0.04, 0.02, -0.46));
      muzzle = V(0, 0.025, -1.22);
      break;
    }
    case "ussr": {
      // DP-28: wooden butt, the flat 47-round pan magazine on top, ribbed barrel shroud.
      wood.push(P(C.birch, 0.044, 0, -0.3, 0.0, -0.11, 0.01, -0.05), P(C.birch, 0.04, -0.3, -0.36, 0.01, -0.05, 0.01, -0.04));
      metal.push(B(C.blued, 0.05, 0.06, 0.26, 0, 0.015, -0.48), Z(C.blued, 0.03, 0.03, 0.4, 0, 0.02, -0.82, 10), ...barrel(0.012, -1.02, 0.25, 0.02));
      metal.push(Y(C.blued, 0.13, 0.03, 0, 0.075, -0.48, 20), Y(C.black, 0.04, 0.034, 0, 0.075, -0.48, 10));
      metal.push(...bipod(-1.0, 0.32));
      muzzle = V(0, 0.02, -1.27);
      sightY = 0.1;
      break;
    }
    case "uk": {
      // Bren: the curved 30-round magazine on top (sights offset left), carry handle, bipod.
      wood.push(P(C.walnut, 0.04, -0.3, -0.36, 0.02, -0.06, 0.02, -0.05), tilt(B(C.walnut, 0.032, 0.1, 0.045, 0, -0.08, -0.33), -0.25, 0, V(0, -0.03, -0.33)));
      metal.push(P(C.blued, 0.044, 0, -0.3, 0.0, -0.09, 0.02, -0.03), B(C.blued, 0.05, 0.065, 0.36, 0, 0.015, -0.5));
      metal.push(...barrel(0.014, -0.68, 0.48, 0.02), Z(C.blued, 0.022, 0.018, 0.08, 0, 0.02, -1.13, 10));
      metal.push(tilt(B(C.blued, 0.03, 0.16, 0.07, 0, 0.12, -0.46), -0.35, 0, V(0, 0.05, -0.46)));
      metal.push(B(C.blued, 0.012, 0.05, 0.1, 0, 0.07, -0.72), ...bipod(-0.9));
      fore = V(0, -0.02, -0.66);
      muzzle = V(0, 0.02, -1.17);
      sightY = 0.065;
      break;
    }
    case "france": {
      // FM 24/29: wooden butt, twin triggers, a box magazine on top, bipod.
      wood.push(P(C.walnut, 0.044, 0, -0.3, 0.0, -0.11, 0.01, -0.05), tilt(B(C.walnut, 0.032, 0.1, 0.045, 0, -0.08, -0.34), -0.2, 0, V(0, -0.03, -0.34)));
      wood.push(P(C.walnut, 0.04, -0.52, -0.7, 0.0, -0.045, 0.0, -0.04));
      metal.push(B(C.blued, 0.05, 0.065, 0.3, 0, 0.015, -0.48), ...barrel(0.013, -0.7, 0.38, 0.02));
      metal.push(tilt(B(C.blued, 0.03, 0.15, 0.075, 0, 0.11, -0.46), -0.15, 0, V(0, 0.05, -0.46)), ...bipod(-0.92));
      muzzle = V(0, 0.02, -1.08);
      break;
    }
    default: {
      // BAR M1918: long walnut stock, 20-round box magazine below, bipod near the muzzle.
      wood.push(...rifleStock(C.walnut, 0.62));
      metal.push(B(C.parkerized, 0.05, 0.07, 0.34, 0, 0.015, -0.5), ...barrel(0.014, -0.66, 0.52, 0.02), Z(C.parkerized, 0.009, 0.009, 0.3, 0, -0.02, -0.82, 6));
      metal.push(mag(C.parkerized, 0.04, 0.12, 0.07, 0, -0.08, -0.48), Z(C.parkerized, 0.02, 0.018, 0.07, 0, 0.02, -1.18, 8), ...bipod(-1.05, 0.3));
      metal.push(B(C.parkerized, 0.04, 0.012, 0.07, 0, -0.05, -0.36));
      muzzle = V(0, 0.02, -1.21);
      grip = V(0, -0.05, -0.3);
      break;
    }
  }
  return { wood, metal, grip, fore, muzzle, sightY };
}

function antiTank(nation: NationId): Build {
  const wood: Part[] = [];
  const metal: Part[] = [];
  let grip = V(0, -0.08, -0.3);
  let fore = V(0, -0.06, -0.62);
  let muzzle: THREE.Vector3;
  let sightY = 0.14;
  switch (nation) {
    case "germany": {
      // Panzerschreck: long tube with its blast shield and sight window, two grips.
      metal.push(Z(C.fieldGrey, 0.046, 0.046, 1.5, 0, 0.07, -0.45, 14), Z(C.black, 0.05, 0.05, 0.03, 0, 0.07, 0.29, 14), Z(C.black, 0.05, 0.05, 0.03, 0, 0.07, -1.19, 14));
      metal.push(B(C.fieldGrey, 0.36, 0.3, 0.008, 0, 0.13, -0.72), B(0x9fb3b8, 0.08, 0.06, 0.01, -0.06, 0.16, -0.725)); // shield + window
      metal.push(B(C.fieldGrey, 0.03, 0.12, 0.05, 0, -0.03, -0.3), B(C.fieldGrey, 0.03, 0.1, 0.05, 0, -0.02, -0.6), B(C.fieldGrey, 0.012, 0.06, 0.012, 0.06, 0.13, -0.5));
      muzzle = V(0, 0.07, -1.2);
      break;
    }
    case "ussr": {
      // PTRD-41: a two-metre anti-tank rifle with a padded butt, muzzle brake and bipod.
      wood.push(P(C.birch, 0.04, -0.02, -0.12, 0.02, -0.1, 0.02, -0.06), B(C.canvas, 0.05, 0.12, 0.04, 0, -0.03, 0.0));
      metal.push(Z(C.blued, 0.024, 0.024, 0.24, 0, 0.015, -0.18, 10), B(C.blued, 0.05, 0.06, 0.16, 0, 0.015, -0.36));
      metal.push(Z(C.blued, 0.02, 0.016, 1.2, 0, 0.02, -1.04, 10), B(C.blued, 0.07, 0.04, 0.09, 0, 0.02, -1.66), B(C.blued, 0.012, 0.012, 0.4, 0.04, -0.06, -0.7), B(C.blued, 0.012, 0.012, 0.4, -0.04, -0.06, -0.7));
      wood.push(tilt(B(C.birch, 0.032, 0.1, 0.045, 0, -0.07, -0.32), -0.25, 0, V(0, -0.02, -0.32)));
      muzzle = V(0, 0.02, -1.7);
      fore = V(0, -0.02, -0.5);
      sightY = 0.06;
      break;
    }
    case "uk": {
      // PIAT: a boxy body with the padded butt, the trough at the front, monopod.
      metal.push(B(C.olive, 0.09, 0.1, 0.6, 0, 0.04, -0.4), Z(C.olive, 0.045, 0.045, 0.36, 0, 0.05, -0.86, 12), B(C.black, 0.1, 0.14, 0.05, 0, 0.0, -0.08));
      metal.push(B(C.olive, 0.03, 0.12, 0.05, 0, -0.06, -0.32), B(C.olive, 0.012, 0.06, 0.04, 0.05, 0.12, -0.58), B(C.olive, 0.012, 0.3, 0.012, 0, -0.12, -0.9));
      muzzle = V(0, 0.05, -1.05);
      sightY = 0.1;
      break;
    }
    case "france": {
      // VB: a rifle with the grenade-launching cup on the muzzle.
      const r = rifle("france", false);
      r.metal.push(Z(C.blued, 0.026, 0.024, 0.18, 0, 0.012, -1.32, 12), Z(C.olive, 0.024, 0.02, 0.1, 0, 0.012, -1.42, 10));
      return { ...r, muzzle: V(0, 0.012, -1.45), sightY: 0.048 };
    }
    default: {
      // M1 Bazooka: tube with wooden shoulder stock, two grips, the wire flash deflector.
      metal.push(Z(C.olive, 0.034, 0.034, 1.37, 0, 0.07, -0.42, 14), Z(C.olive, 0.042, 0.04, 0.08, 0, 0.07, 0.25, 14));
      wood.push(P(C.walnut, 0.03, 0.05, -0.3, 0.035, -0.04, 0.035, -0.02), B(C.walnut, 0.03, 0.11, 0.05, 0, -0.02, -0.34), B(C.walnut, 0.03, 0.1, 0.05, 0, -0.01, -0.6));
      metal.push(B(C.olive, 0.012, 0.05, 0.012, 0.045, 0.11, -0.5), B(C.olive, 0.012, 0.06, 0.012, -0.045, 0.12, -0.85));
      for (const s of [-1, 1]) metal.push(B(C.olive, 0.005, 0.18, 0.005, s * 0.11, 0.1, -1.06));
      muzzle = V(0, 0.07, -1.11);
      grip = V(0, -0.08, -0.34);
      break;
    }
  }
  return { wood, metal, grip, fore, muzzle, sightY };
}

function pistol(nation: NationId): Build {
  const wood: Part[] = [];
  const metal: Part[] = [];
  let muzzle: THREE.Vector3;
  if (nation === "uk") {
    // Enfield No. 2: a top-break revolver — cylinder, round barrel, bird's-head grip.
    metal.push(Z(C.blued, 0.008, 0.008, 0.12, 0, 0.01, -0.12, 8), X(C.blued, 0.022, 0.04, 0, -0.002, -0.045, 8), B(C.blued, 0.028, 0.035, 0.07, 0, 0.0, -0.03));
    wood.push(tilt(B(C.bakelite, 0.026, 0.09, 0.04, 0, -0.06, 0.01), -0.4, 0, V(0, -0.02, 0.0)));
    metal.push(B(C.blued, 0.004, 0.03, 0.03, 0, -0.03, -0.04));
    muzzle = V(0, 0.01, -0.18);
  } else {
    // Self-loaders: slide, frame, grip (Walther P38's open slide, the 1911's, TT, MAS 1935).
    const slideColor = nation === "usa" ? C.parkerized : C.blued;
    const len = nation === "usa" ? 0.21 : 0.19;
    metal.push(B(slideColor, 0.028, 0.034, len, 0, 0.008, -0.06 - (len - 0.19) / 2), B(slideColor, 0.024, 0.016, 0.12, 0, -0.016, -0.06));
    if (nation === "germany") metal.push(Z(C.blued, 0.008, 0.008, 0.06, 0, 0.012, -0.15, 8));
    wood.push(tilt(B(nation === "usa" ? C.walnut : C.bakelite, 0.03, 0.1, 0.045, 0, -0.065, 0.005), -0.25, 0, V(0, -0.02, 0.0)));
    metal.push(B(slideColor, 0.004, 0.026, 0.035, 0, -0.03, -0.045));
    muzzle = V(0, 0.008, -0.06 - len / 2 - 0.01 - (len - 0.19) / 2);
  }
  return { wood, metal, grip: V(0, -0.06, 0.0), fore: V(-0.015, -0.07, 0.02), muzzle, sightY: 0.03, handgun: true };
}

function scopeParts(): Part[] {
  // Telescopic sight on a side mount: tube, objective and ocular bells, turrets.
  return [
    Z(C.black, 0.017, 0.017, 0.2, 0, 0.085, -0.42, 12),
    Z(C.black, 0.017, 0.024, 0.05, 0, 0.085, -0.545, 12),
    Z(C.black, 0.022, 0.017, 0.04, 0, 0.085, -0.3, 12),
    Y(C.black, 0.008, 0.018, 0, 0.11, -0.42, 8),
    Y(C.black, 0.008, 0.018, 0.022, 0.085, -0.42, 8).rotateZ(0),
    B(C.blued, 0.02, 0.04, 0.03, 0, 0.055, -0.36),
    B(C.blued, 0.02, 0.04, 0.03, 0, 0.055, -0.5),
  ];
}

const cache = new Map<string, WeaponGeometry>();

/** Geometry for this nation's weapon of this class (shared, cached). */
export function weaponGeometry(cls: WeaponClass, nation: NationId, scoped: boolean): WeaponGeometry {
  const key = `${cls}.${nation}.${scoped}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let b: Build;
  switch (cls) {
    case "rifle":
      b = rifle(nation, false);
      break;
    case "carbine":
      b = rifle(nation, true);
      break;
    case "smg":
      b = smg(nation);
      break;
    case "assault_rifle":
      b = assaultRifle();
      break;
    case "lmg":
      b = lmg(nation);
      break;
    case "anti_tank":
      b = antiTank(nation);
      break;
    default:
      b = pistol(nation);
  }
  let sightY = b.sightY;
  // Details every gun has: the dark bore at the muzzle, a trigger in its guard, a steel butt
  // plate on a wooden butt.
  const m = b.muzzle;
  b.metal.push(Z(0x050505, 0.0062, 0.0062, 0.004, m.x, m.y, m.z - 0.0015, 8));
  if (!b.handgun && cls !== "anti_tank") {
    b.metal.push(tilt(B(C.black, 0.006, 0.032, 0.007, 0, b.grip.y + 0.022, b.grip.z - 0.065), 0.25, 0, V(0, b.grip.y + 0.035, b.grip.z - 0.065)));
    b.metal.push(finish(new THREE.TorusGeometry(0.028, 0.0045, 4, 12, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI).translate(0, b.grip.y + 0.04, b.grip.z - 0.065), C.blued));
  }
  if (cls === "rifle" || cls === "carbine") b.metal.push(B(C.blued, 0.046, 0.13, 0.008, 0, -0.051, 0.002));
  if (scoped && !b.handgun) {
    b.metal.push(...scopeParts());
    sightY = 0.085;
  }
  const out: WeaponGeometry = {
    wood: mergeParts(b.wood),
    metal: mergeParts(b.metal),
    grip: b.grip,
    fore: b.fore,
    muzzle: b.muzzle,
    sightY,
    handgun: !!b.handgun,
  };
  cache.set(key, out);
  return out;
}

let woodMat: THREE.MeshStandardMaterial | null = null;
let metalMat: THREE.MeshStandardMaterial | null = null;

/** Seeded noise for the weapon textures (the same every load). */
function texRng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb: boolean): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Wood grain: long streaks along the stock, light and dark, a little wavy; near white so the vertex colour (walnut, beech, birch) shows through. */
function woodGrain(): THREE.Texture {
  return canvasTexture(256, 128, (g) => {
    const r = texRng(77);
    g.fillStyle = "#e8e8e8";
    g.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 140; i++) {
      const y0 = r() * 128;
      const shade = r() < 0.6 ? Math.round(150 + r() * 70) : Math.round(235 + r() * 20);
      g.strokeStyle = `rgba(${shade},${shade},${shade},${0.35 + r() * 0.5})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      const amp = 1 + r() * 3;
      const f = 0.01 + r() * 0.03;
      const ph = r() * 6;
      for (let x = -4; x <= 260; x += 8) {
        const yy = y0 + Math.sin(x * f + ph) * amp;
        if (x === -4) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
    // Pores and a few dark knots of figure.
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(90,90,90,${0.15 + r() * 0.2})`;
      g.fillRect(r() * 256, r() * 128, 1 + r() * 3, 0.7);
    }
  }, true);
}

/** Steel finish: mottled bluing / parkerizing with fine scratches and worn, lighter streaks. */
function steelFinish(): { map: THREE.Texture; rough: THREE.Texture } {
  const map = canvasTexture(128, 128, (g) => {
    const r = texRng(31);
    g.fillStyle = "#f0f0f0";
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 220; i++) {
      const v = Math.round(200 + r() * 55);
      g.fillStyle = `rgba(${v},${v},${v},0.25)`;
      g.beginPath();
      g.arc(r() * 128, r() * 128, 2 + r() * 9, 0, Math.PI * 2);
      g.fill();
    }
    g.lineWidth = 0.6;
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.25 + r() * 0.35})`;
      const x = r() * 128, y = r() * 128;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 6 + r() * 18, y + (r() - 0.5) * 4);
      g.stroke();
    }
  }, true);
  const rough = canvasTexture(128, 128, (g) => {
    const r = texRng(53);
    g.fillStyle = "#8a8a8a";
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 400; i++) {
      const v = Math.round(90 + r() * 120);
      g.fillStyle = `rgba(${v},${v},${v},0.3)`;
      g.fillRect(r() * 128, r() * 128, 2 + r() * 8, 1 + r() * 3);
    }
  }, false);
  return { map, rough };
}

/** The two shared weapon materials: oiled wood and furniture; blued / parkerized steel. */
export function weaponMaterials(): { wood: THREE.MeshStandardMaterial; metal: THREE.MeshStandardMaterial } {
  // Oiled wood: a soft sheen, not a mirror of the sky (which turned dark walnut grey-blue).
  woodMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0, map: woodGrain(), envMapIntensity: 0.45 });
  if (!metalMat) {
    const f = steelFinish();
    metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5, color: 0xffffff, map: f.map, roughnessMap: f.rough, envMapIntensity: 0.55 });
  }
  return { wood: woodMat, metal: metalMat };
}
