import * as THREE from "three";
import type { NationDef } from "../data/nations";
import type { PlaneDef } from "../data/planes";
import { planeLook, type PlaneLook } from "../data/planeLooks";
import { paintedLook, type PlaneCustom } from "../data/planePaint";
import type { PlaneLoadoutSpec } from "../systems/planeLoadout";
import { BALANCE } from "../config/balance";
import { bakedFigure, bakedFigureMaterial } from "./models";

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
      disc(30, "#e2c044");
      disc(27, "#1f3f8f");
      disc(18, "#fff");
      disc(9, "#c62828");
      break;
    case "tricolour_roundel":
      disc(30, "#1f3f8f");
      disc(20, "#fff");
      disc(10, "#c62828");
      break;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CAMO_INDEX: Record<PlaneLook["camo"], number> = { plain: 0, splinter: 1, mottle: 2, wave: 3, blotch: 4, metal: 5 };

const SKIN_HEAD = /* glsl */ `
varying vec3 vPP;
varying vec3 vPN;
uniform vec3 uTop0; uniform vec3 uTop1; uniform vec3 uTop2; uniform vec3 uUnder;
uniform vec3 uNose; uniform vec3 uTail; uniform vec3 uF0; uniform vec3 uF1; uniform vec3 uF2;
uniform float uCamo; uniform float uPart; uniform float uLen; uniform float uSpan; uniform float uBurnt;
uniform float uNoseOn; uniform float uTailOn; uniform float uStripes; uniform float uCorr;
uniform vec3 uFlash; uniform float uFlashOn;
float pH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pN(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pH(i), pH(i + vec2(1.0, 0.0)), f.x), mix(pH(i + vec2(0.0, 1.0)), pH(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 planeSkin() {
  vec3 P = vPP; vec3 N = normalize(vPN);
  bool isFlat = abs(N.y) > 0.55;
  vec2 q = isFlat ? P.xz : vec2(P.z, P.y);
  vec3 col = uTop0;
  if (uCamo > 0.5 && uCamo < 1.5) {
    float s = step(0.0, sin(q.x * 0.42 + q.y * 0.31 + 0.7)) + step(0.0, sin(-q.x * 0.27 + q.y * 0.53 + 2.1)) + step(0.0, sin(q.x * 0.61 - q.y * 0.12 + 4.0));
    col = mod(s, 2.0) < 0.5 ? uTop0 : uTop1;
  } else if (uCamo < 2.5 && uCamo > 1.5) {
    col = pN(q * 0.28 + 3.1) > 0.5 ? uTop0 : uTop1;
    if (!isFlat) col = mix(uTop1, uTop2, step(0.62, pN(q * 1.7)) * 0.85);
  } else if (uCamo < 3.5 && uCamo > 2.5) {
    col = pN(q * 0.21 + 7.0) + 0.25 * pN(q * 0.8) > 0.66 ? uTop1 : uTop0;
  } else if (uCamo < 4.5 && uCamo > 3.5) {
    col = pN(q * 0.3 + 11.0) > 0.58 ? uTop1 : (pN(q * 0.3 + 23.0) > 0.6 ? uTop2 : uTop0);
  } else if (uCamo > 4.5) {
    col = uTop0 * (0.93 + 0.12 * pN(q * 0.7));
  }
  col = mix(col, uUnder, 1.0 - smoothstep(-0.45, -0.2, N.y));
  // Bands, stripes and fin colours.
  if (uPart < 0.5) {
    if (uNoseOn > 0.5 && P.z < -uLen * 0.5 + 0.75) col = uNose;
    if (uTailOn > 0.5 && P.z > uLen * 0.36 && P.z < uLen * 0.36 + 0.4) col = uTail;
    if (uStripes > 0.5 && P.z > uLen * 0.2 && P.z < uLen * 0.2 + 1.5) col = mod(floor((P.z - uLen * 0.2) / 0.3), 2.0) < 0.5 ? vec3(0.85) : vec3(0.02);
  } else if (uPart < 1.5) {
    float ax = abs(P.x) - uSpan * 0.17;
    if (uStripes > 0.5 && ax > 0.0 && ax < 2.0) col = mod(floor(ax / 0.4), 2.0) < 0.5 ? vec3(0.85) : vec3(0.02);
  } else if (uFlashOn > 0.5 && P.z > uFlash.x && P.z < uFlash.y && P.y < uFlash.z) {
    float k = floor((P.z - uFlash.x) / (uFlash.y - uFlash.x) * 3.0);
    col = k < 0.5 ? uF0 : (k < 1.5 ? uF1 : uF2);
  }
  // Panel lines, corrugation, a little grime.
  float pl = uPart < 0.5 ? step(fract(P.z * 1.05), 0.03) : step(fract(abs(P.x) * 0.8), 0.025);
  col *= 1.0 - pl * 0.2;
  if (uCorr > 0.5) col *= 0.9 + 0.1 * sin(uPart < 0.5 ? atan(P.y, P.x) * 46.0 : P.x * 28.0);
  col *= 0.94 + 0.08 * pN(q * 3.0);
  return mix(col, vec3(0.012, 0.011, 0.01), uBurnt);
}
`;

const lin = (hex: number) => new THREE.Color(hex);

/** Squadron code letters, painted in a colour that stands off the camouflage. */
function codeMat(code: string, under: number): THREE.Material {
  const c = document.createElement("canvas");
  c.width = 64 * code.length;
  c.height = 96;
  const g = c.getContext("2d")!;
  const col = new THREE.Color(under);
  const light = col.r + col.g + col.b > 1.2;
  g.fillStyle = light ? "#d8d4c6" : "#bfc6b0";
  g.font = "bold 84px 'Arial Narrow', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i < code.length; i++) g.fillText(code[i], 32 + i * 64, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
}

/**
 * Aircraft built from PLANE_LOOKS: lathed fuselage (inline/radial/rounded nose), extruded wing
 * planforms (elliptic, tapered, inverted gull), its own canopy, fin, gear, radiators, nacelles and
 * propellers, and a procedural paint scheme per type. Nose points along -Z.
 */
export class PlaneModel {
  readonly root = new THREE.Group();
  /** The pilot's head (local): the cockpit interior is built around it. */
  readonly pilotHead = new THREE.Vector3(0, 0.6, 0);
  readonly look: PlaneLook;
  private props: THREE.Object3D[] = [];
  private discs: THREE.Mesh[] = [];
  /** Engines shot out (multi-engined): their props stand still. */
  private deadEngines = new Set<number>();
  private gear = new THREE.Group();
  private payload = new THREE.Group();
  private payloadL = new THREE.Group();
  private payloadR = new THREE.Group();
  /** Where stores hang: belly height at z, wing underside at |x|, wing chord centre, nacelle span. */
  private mounts!: { belly: (z: number) => number; wingUnder: (x: number) => number; wingZ: number; chordMid: number; semi: number; nacelle: boolean };
  private burnt = { value: 0 };
  readonly wingL = new THREE.Group();
  readonly wingR = new THREE.Group();
  /**
   * Control surfaces (user request: plane animations), each a hinge group whose child turns about
   * local X (the hinge line): ailerons, elevators, rudders, flaps. `k` maps the control to an angle.
   */
  private surfaces: { pivot: THREE.Object3D; kind: "aileron" | "elevator" | "rudder" | "flap"; k: number }[] = [];
  private ctl = { pitch: 0, roll: 0, yaw: 0, flaps: 0 };
  private gearT = 1;
  /** Bomber turrets: a yaw ring, the guns' pitch cradle in it, and the mount point (local). */
  private turrets = new Map<string, { yaw: THREE.Object3D; pitch: THREE.Object3D; mount: THREE.Vector3; back: boolean }>();
  /** The crewman at each gun (hidden while the player sits there). */
  private gunners = new Map<string, THREE.Object3D>();
  /** Bomb bay: the two door panels' hinges, how open they are (0..1), the bombs in the rack. */
  private bay: { doors: THREE.Object3D[]; z: number; len: number; y: number; rack: THREE.InstancedMesh } | null = null;
  private bayT = 0;
  private bayWant = false;

  constructor(
    readonly def: PlaneDef,
    nation: NationDef,
    visuals: PlaneLoadoutSpec["visuals"] = { pods: [], dropTank: false },
    custom: PlaneCustom | null = null,
  ) {
    const look = (this.look = paintedLook(planeLook(def.id), custom));
    const L = def.lengthM;
    const S = def.wingspanM;
    const s = S / 2;
    const R = (look.fat ?? 1) * (0.42 + def.massKg / 40000);
    const transport = look.canopy === "cabin";
    const metal = look.camo === "metal";

    const dark = new THREE.MeshStandardMaterial({ color: 0x1e1e1c, roughness: 0.55, metalness: 0.3 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x55565a, roughness: 0.45, metalness: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.5 });
    const frameMat = new THREE.MeshStandardMaterial({ color: look.top[0], roughness: 0.6 });
    const underMat = new THREE.MeshStandardMaterial({ color: look.under, roughness: 0.6 });
    const mark = new THREE.MeshBasicMaterial({ map: markTexture(nation), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });

    // Fuselage profile (fraction of length → fraction of max radius).
    const PROFILE: Record<string, [number, number][]> = {
      inline: [[0, 0.38], [0.05, 0.62], [0.15, 0.86], [0.3, 1], [0.46, 1], [0.7, 0.62], [0.92, 0.3], [1, 0.1]],
      radial: [[0, 0.88], [0.03, 0.97], [0.1, 1], [0.42, 1], [0.7, 0.6], [0.92, 0.3], [1, 0.1]],
      // Heavy bomber: blunt glazed nose, long parallel body, tapering to the tail stinger.
      bomber: [[0, 0.5], [0.04, 0.78], [0.12, 0.94], [0.2, 1], [0.5, 0.97], [0.82, 0.55], [1, 0.22]],
      round: [[0, 0.02], [0.02, 0.5], [0.06, 0.78], [0.14, 0.97], [0.22, 1], [0.6, 0.95], [0.86, 0.5], [1, 0.12]],
    };
    const noseKind = look.engine === "inline" ? "inline" : look.engine === "radial" || look.engine === "tri_radial" ? "radial" : look.engine === "quad_radial" ? "bomber" : "round";
    const lathe = (prof: [number, number][], len: number, rad: number, z0: number) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        let k = 1;
        while (k < prof.length - 1 && prof[k][0] < t) k++;
        const [ta, ra] = prof[k - 1];
        const [tb, rb] = prof[k];
        const u = Math.min(1, Math.max(0, (t - ta) / (tb - ta)));
        const r = ra + (rb - ra) * (u * u * (3 - 2 * u));
        pts.push(new THREE.Vector2(Math.max(0.01, r * rad), z0 + t * len));
      }
      return new THREE.LatheGeometry(pts, 18).rotateX(Math.PI / 2);
    };
    const radiusAt = (prof: [number, number][], t: number) => {
      let k = 1;
      while (k < prof.length - 1 && prof[k][0] < t) k++;
      const [ta, ra] = prof[k - 1];
      const [tb, rb] = prof[k];
      return ra + (rb - ra) * Math.min(1, Math.max(0, (t - ta) / (tb - ta)));
    };

    // Skin materials (body, wings, fin) share the scheme; geometry is baked in root space.
    const skin = (part: number, flash: THREE.Vector3 | null, movable = false) => {
      const m = new THREE.MeshStandardMaterial({ roughness: look.gloss ? 0.22 : metal ? 0.32 : 0.72, metalness: metal ? 0.35 : look.gloss ? 0.15 : 0.08 });
      const flashCols = look.flash === "raf" ? [0xb8312b, 0xf0eee6, 0x1f3f8f] : [0x1f3f8f, 0xf0eee6, 0xc62828];
      const uniforms = {
        uTop0: { value: lin(look.top[0]) },
        uTop1: { value: lin(look.top[1] ?? look.top[0]) },
        uTop2: { value: lin(look.top[2] ?? look.top[1] ?? look.top[0]) },
        uUnder: { value: lin(look.under) },
        uNose: { value: lin(look.noseBand ?? 0) },
        uTail: { value: lin(look.tailBand ?? 0) },
        uF0: { value: lin(flashCols[0]) },
        uF1: { value: lin(flashCols[1]) },
        uF2: { value: lin(flashCols[2]) },
        uCamo: { value: CAMO_INDEX[look.camo] },
        uPart: { value: part },
        uLen: { value: L },
        uSpan: { value: S },
        uBurnt: this.burnt,
        uNoseOn: { value: look.noseBand !== undefined ? 1 : 0 },
        uTailOn: { value: look.tailBand !== undefined ? 1 : 0 },
        uStripes: { value: look.stripes ? 1 : 0 },
        uCorr: { value: look.corrugated ? 1 : 0 },
        uFlash: { value: flash ?? new THREE.Vector3() },
        uFlashOn: { value: flash && look.flash ? 1 : 0 },
      };
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vPP;\nvarying vec3 vPN;" + (movable ? "\nattribute vec3 pp;\nattribute vec3 pn;" : ""))
          .replace("#include <begin_vertex>", movable ? "#include <begin_vertex>\nvPP = pp;\nvPN = pn;" : "#include <begin_vertex>\nvPP = position;\nvPN = normal;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\n" + SKIN_HEAD)
          .replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( planeSkin(), opacity );");
      };
      m.customProgramCacheKey = () => (movable ? "plane-skin-pp" : "plane-skin");
      return m;
    };
    const body = skin(0, null);
    const wingMat = skin(1, null);

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      geo.translate(x, y, z);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    /** Meshes that move (props) keep a position instead of baked geometry. */
    const place = (parent: THREE.Object3D, obj: THREE.Object3D, x: number, y: number, z: number) => {
      obj.position.set(x, y, z);
      parent.add(obj);
      return obj;
    };

    // ---- Fuselage ----------------------------------------------------------------------
    const bodyLen = look.twinBoom ? L * 0.5 : L;
    const z0 = -L / 2;
    const prof = PROFILE[look.twinBoom ? "round" : noseKind];
    add(this.root, lathe(prof, bodyLen, R, z0).scale(0.9, 1, 1), body);
    const rAt = (z: number) => R * radiusAt(prof, (z - z0) / bodyLen);

    // ---- Engines and propellers ----------------------------------------------------------
    const propD = transport ? 3.0 : Math.min(3.5, 2.7 + R * 0.9);
    const engineNose = (kind: "inline" | "radial", x: number, y: number, zf: number, rad: number, parent: THREE.Object3D, d: number) => {
      if (kind === "radial") {
        add(parent, new THREE.CircleGeometry(rad * 0.86, 20).rotateY(Math.PI), dark, x, y, zf + 0.04);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          add(parent, new THREE.BoxGeometry(rad * 0.22, rad * 0.22, 0.18), steel, x + Math.cos(a) * rad * 0.6, y + Math.sin(a) * rad * 0.6, zf + 0.12);
        }
      } else {
        for (const sx of [-1, 1])
          for (let i = 0; i < 6; i++) add(parent, new THREE.BoxGeometry(0.1, 0.07, 0.12).rotateZ(sx * 0.3), dark, x + sx * rad * 0.78, y + rad * 0.32, zf + 0.35 + i * 0.22);
      }
      const prop = this.makeProp(dark, d, look.blades, look.spinner, kind === "radial" ? rad * 0.32 : rad * 0.42, look.propTips ?? false);
      place(parent, prop, x, y, zf - (kind === "radial" ? 0.15 : 0.1));
      this.props.push(prop);
    };
    if (look.engine === "inline" && !look.twinBoom) engineNose("inline", 0, 0, z0, R * 0.95, this.root, propD);
    if (look.engine === "radial" || look.engine === "tri_radial") engineNose("radial", 0, 0, z0, R * 0.95, this.root, look.engine === "tri_radial" ? 2.8 : propD);

    // ---- Canopy and crew -----------------------------------------------------------------
    const hoop = (z: number, r: number, y: number) => add(this.root, new THREE.TorusGeometry(r, 0.025, 3, 10, Math.PI), frameMat, 0, y, z);
    const framed = (zc: number, len: number, bars: number) => {
      const r = Math.max(0.32, rAt(zc) * 0.62);
      const y = rAt(zc) * 0.7;
      add(this.root, new THREE.CylinderGeometry(r, r, len, 6, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2), glass, 0, y, zc);
      for (let i = 0; i <= bars; i++) hoop(zc - len / 2 + (i / bars) * len, r, y);
      add(this.root, new THREE.BoxGeometry(0.04, 0.04, len), frameMat, 0, y + r * 0.98, zc);
      return y;
    };
    let headY = 0;
    let headZ = 0;
    if (look.canopy === "bubble") {
      const zc = look.twinBoom ? -L * 0.22 : -L * 0.07;
      const r = Math.max(0.34, rAt(zc) * 0.6);
      const y = rAt(zc) * 0.72;
      add(this.root, new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.95, 1.05, 2.1), glass, 0, y, zc);
      hoop(zc - r * 1.3, r * 0.82, y);
      headY = y + 0.16;
      headZ = zc;
    } else if (look.canopy === "framed") {
      headY = framed(-L * 0.06, Math.max(1.3, L * 0.15), 3) + 0.16;
      headZ = -L * 0.06;
    } else if (look.canopy === "long") {
      headY = framed(-L * 0.03, L * 0.3, 5) + 0.16;
      headZ = -L * 0.08;
      add(this.root, new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.9 }), 0, headY, L * 0.06);
    } else if (look.canopy === "glazed_nose") {
      add(this.root, new THREE.SphereGeometry(R * 0.8, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(-Math.PI / 2), glass, 0, 0, z0 + R * 0.7);
      headY = framed(-L * 0.22, L * 0.18, 3) + 0.16;
      headZ = -L * 0.22;
    } else {
      // Cabin: stepped windscreen up front and a row of windows down each side.
      const zc = z0 + L * 0.11;
      const r = rAt(zc);
      add(this.root, new THREE.BoxGeometry(r * 1.1, r * 0.32, L * 0.06).rotateX(-0.5), glass, 0, r * 0.72, zc);
      const winMat = new THREE.MeshStandardMaterial({ color: 0x1c2a30, roughness: 0.1, metalness: 0.5 });
      const n = Math.max(3, Math.round(L / 2.4));
      for (let i = 0; i < n; i++) {
        const z = z0 + L * (0.24 + (i / n) * 0.42);
        for (const sx of [-1, 1]) add(this.root, new THREE.BoxGeometry(0.05, 0.36, 0.42), winMat, sx * rAt(z) * 0.9, r * 0.2, z);
      }
    }
    this.pilotHead.set(0, headY > 0 ? headY : 0.6, headZ);
    if (headY > 0) {
      const head = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.9 });
      add(this.root, new THREE.SphereGeometry(0.13, 8, 6), head, 0, headY, headZ);
    }

    // ---- Wings ---------------------------------------------------------------------------
    const c0 = L * (look.wing === "rect" || transport ? 0.17 : 0.21);
    const th = Math.max(0.1, c0 * 0.1);
    const wingZ = look.twinBoom ? -L * 0.12 : -L * 0.1;
    const wingY = look.wingPos === "high" ? R * 0.85 : look.wingPos === "mid" ? -R * 0.05 : -R * 0.55;
    const taper = look.wing === "rect" ? 0.85 : (look.taper ?? 0.5);
    const sweep = (look.sweep ?? 0) * c0;
    const tipRound = (x: number, span: number) => {
      const u = (x - 0.93 * span) / (0.07 * span);
      return u > 0 ? Math.sqrt(Math.max(0, 1 - u * u)) * 0.75 + 0.25 : 1;
    };
    type Planform = { chord: (x: number) => number; le: (x: number) => number };
    const planform = (span: number, root: number, zRef: number, elliptic: boolean, tr: number, sw: number): Planform => {
      const chord = (x: number) => (elliptic ? root * Math.max(0.12, Math.sqrt(Math.max(0, 1 - (x / span) ** 2))) : root * (1 - (1 - tr) * (x / span)) * tipRound(x, span));
      return { chord, le: (x: number) => zRef - chord(x) * (elliptic ? 0.32 : 0.26) + sw * (x / span) };
    };
    /** One wing panel from x0 to x1 (abs), tilted by its dihedral about its root, baked in root space. */
    const panel = (side: number, pf: Planform, x0: number, x1: number, dihedralDeg: number, y0: number, thick: number, tip: boolean, pivotX = x0) => {
      const shape = new THREE.Shape();
      const N = 16;
      const xs: number[] = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        xs.push(x0 + (x1 - x0) * (tip ? 1 - (1 - u) ** 1.8 : u));
      }
      xs.forEach((x, i) => (i === 0 ? shape.moveTo(side * x, pf.le(x)) : shape.lineTo(side * x, pf.le(x))));
      for (let i = N; i >= 0; i--) shape.lineTo(side * xs[i], pf.le(xs[i]) + pf.chord(xs[i]));
      const m = new THREE.Matrix4()
        .makeTranslation(side * pivotX, y0, 0)
        .multiply(new THREE.Matrix4().makeRotationZ((side * dihedralDeg * Math.PI) / 180))
        .multiply(new THREE.Matrix4().makeTranslation(-side * pivotX, 0, 0));
      const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 });
      g.rotateX(Math.PI / 2).translate(0, thick / 2, 0).applyMatrix4(m);
      return { geo: g, m };
    };
    /** The rear `frac` of a planform's chord: a control surface's own planform. */
    const rearOf = (pf: Planform, frac: number): Planform => ({ chord: (x) => pf.chord(x) * frac, le: (x) => pf.le(x) + pf.chord(x) * (1 - frac) });
    const surfMat = skin(1, null, true);
    /**
     * Hang a surface (geometry in root space) on the hinge line A→B: a group at A with local X
     * along the hinge, the mesh under a pivot that turns about it. The camouflage keeps sampling
     * the root-space position (pp), so the pattern doesn't slide when the surface moves.
     */
    const hinge = (parent: THREE.Object3D, geo: THREE.BufferGeometry, A: THREE.Vector3, Bp: THREE.Vector3, mat: THREE.Material, kind: "aileron" | "elevator" | "rudder" | "flap", k: number) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.computeVertexNormals();
      g.setAttribute("pp", g.getAttribute("position").clone());
      g.setAttribute("pn", g.getAttribute("normal").clone());
      const grp = new THREE.Group();
      grp.position.copy(A);
      grp.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), Bp.clone().sub(A).normalize());
      grp.updateMatrix();
      g.applyMatrix4(grp.matrix.clone().invert());
      const pivot = new THREE.Group();
      grp.add(pivot);
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = true;
      pivot.add(mesh);
      parent.add(grp);
      this.surfaces.push({ pivot, kind, k });
    };
    /** A hinged wing-type surface cut from planform `pf` between |x| x0 and x1. */
    const flapSurface = (parent: THREE.Object3D, side: number, pf: Planform, frac: number, x0: number, x1: number, dihedralDeg: number, y0: number, thick: number, pivotX: number, kind: "aileron" | "elevator" | "flap", k: number) => {
      const rp = rearOf(pf, frac);
      const { geo, m } = panel(side, rp, x0, x1, dihedralDeg, y0, thick * 1.08, false, pivotX);
      const A = new THREE.Vector3(side * x0, 0, rp.le(x0)).applyMatrix4(m);
      const Bp = new THREE.Vector3(side * x1, 0, rp.le(x1)).applyMatrix4(m);
      // The hinge line points outward on both wings: the same angle moves the two trailing edges
      // opposite ways (ailerons); elevators and flaps flip it per side so both move together.
      hinge(parent, geo, A, Bp, surfMat, kind, k * (kind === "aileron" ? 1 : side));
    };
    const wingPf = planform(s, c0, wingZ, look.wing === "elliptic", taper, sweep);
    const gull = look.wing === "invgull";
    const knee = gull ? s * 0.3 : 0;
    const kneeDrop = gull ? -knee * Math.sin((14 * Math.PI) / 180) : 0;
    const dihedral = look.dihedral ?? 5;
    /** Height of the wing at |x| (for things hung under it). */
    const wingYAt = (x: number) => (gull ? (x < knee ? wingY + (x / knee) * kneeDrop : wingY + kneeDrop + (x - knee) * Math.tan((9 * Math.PI) / 180)) : wingY + x * Math.tan((dihedral * Math.PI) / 180));
    this.mounts = {
      belly: (z: number) => -rAt(z),
      wingUnder: (x: number) => wingYAt(x) - th / 2,
      wingZ,
      chordMid: c0 * 0.22,
      semi: s,
      nacelle: look.engine === "twin_radial" || look.engine === "tri_radial" || look.engine === "twin_inline" || look.engine === "quad_radial",
    };
    for (const [side, group] of [[-1, this.wingL], [1, this.wingR]] as const) {
      this.root.add(group);
      group.add(side < 0 ? this.payloadL : this.payloadR);
      let outer;
      if (gull) {
        add(group, panel(side, wingPf, 0, knee, -14, wingY, th, false).geo, wingMat);
        outer = panel(side, wingPf, knee, s, 9, wingY + kneeDrop, th, true);
      } else outer = panel(side, wingPf, 0, s, dihedral, wingY, th, true);
      add(group, outer.geo, wingMat);
      // Ailerons on the outer trailing edge, split flaps inboard.
      if (gull) {
        flapSurface(group, side, wingPf, 0.24, s * 0.58, s * 0.9, 9, wingY + kneeDrop, th, knee, "aileron", -0.38);
        flapSurface(group, side, wingPf, 0.22, Math.max(R * 1.05, s * 0.12), knee * 0.95, -14, wingY, th, 0, "flap", 0.65);
      } else {
        flapSurface(group, side, wingPf, 0.24, s * 0.58, s * 0.9, dihedral, wingY, th, 0, "aileron", -0.38);
        flapSurface(group, side, wingPf, 0.22, look.twinBoom ? S * 0.21 : Math.max(R * 1.05, s * 0.12), s * 0.55, dihedral, wingY, th, 0, "flap", 0.65);
      }
      // National markings on top and underneath the outer wing.
      const mx = s * 0.72;
      const ms = wingPf.chord(mx) * 0.78;
      for (const up of [1, -1]) {
        const g = new THREE.PlaneGeometry(ms, ms).rotateX(-up * (Math.PI / 2)).translate(side * mx, up * (th / 2 + 0.012), wingPf.le(mx) + wingPf.chord(mx) / 2);
        g.applyMatrix4(outer.m);
        const m = new THREE.Mesh(g, mark);
        group.add(m);
      }
      if (look.radiator === "wing") {
        const x = s * 0.3;
        add(group, new THREE.BoxGeometry(0.42, 0.2, c0 * 0.45), underMat, side * x, wingYAt(x) - th / 2 - 0.1, wingZ + c0 * 0.1);
        add(group, new THREE.BoxGeometry(0.36, 0.14, 0.03), dark, side * x, wingYAt(x) - th / 2 - 0.1, wingZ + c0 * 0.1 - c0 * 0.225);
      }
      // Engine nacelles on the wings (twins, tri-motor).
      if (look.engine === "quad_radial") {
        // Four engines: two nacelles a side, the inner ones carrying the main gear.
        for (const f of [0.15, 0.3]) {
          const nx = S * f;
          const ny = wingYAt(nx);
          const rn = R * 0.62;
          const nl = L * 0.22;
          const nz = wingZ - c0 * 0.25 - nl * 0.25;
          add(group, lathe(PROFILE.radial, nl, rn, nz).scale(0.95, 1, 1), body, side * nx, ny, 0);
          engineNose("radial", side * nx, ny, nz, rn, group, propD);
        }
      }
      if (look.engine === "twin_radial" || look.engine === "tri_radial" || (look.engine === "twin_inline" && !look.twinBoom)) {
        const nx = S * 0.17;
        const ny = wingYAt(nx);
        const rn = transport ? R * 0.55 : R * 0.7;
        const nl = transport ? L * 0.28 : L * 0.42;
        const kind = look.engine === "twin_inline" ? "inline" : "radial";
        const nz = wingZ - c0 * 0.3 - nl * 0.3;
        add(group, lathe(PROFILE[kind], nl, rn, nz).scale(0.95, 1, 1), body, side * nx, ny, 0);
        engineNose(kind, side * nx, ny, nz, rn, group, look.engine === "tri_radial" ? 2.8 : propD);
      }
    }

    // ---- Twin booms (P-38) -----------------------------------------------------------------
    const bx = S * 0.17;
    if (look.twinBoom) {
      const rb = R * 0.62;
      const bz = -L * 0.42;
      const bl = L / 2 - bz;
      for (const sx of [-1, 1]) {
        add(this.root, lathe([[0, 0.4], [0.06, 0.8], [0.18, 1], [0.38, 1], [0.6, 0.6], [1, 0.4]], bl, rb, bz).scale(0.9, 1.05, 1), body, sx * bx, wingYAt(bx), 0);
        engineNose("inline", sx * bx, wingYAt(bx), bz, rb, this.root, propD);
        // Supercharger scoop on the boom side.
        add(this.root, new THREE.BoxGeometry(0.16, 0.3, 0.7), underMat, sx * (bx + rb * 0.85), wingYAt(bx), wingZ + c0 * 0.6);
      }
    }

    // ---- Tail ------------------------------------------------------------------------------
    const ct = c0 * 0.62;
    const zTail = L / 2 - ct * 0.75;
    const st = look.twinBoom ? bx : S * (transport ? 0.2 : 0.17);
    const tailY = look.twinBoom ? wingYAt(bx) + 0.1 : R * 0.12;
    const tailPf = planform(st, ct, zTail, look.wing === "elliptic", look.twinBoom ? 0.95 : 0.6, ct * 0.15);
    const tailDih = look.wing === "invgull" ? 0 : 2;
    for (const side of [-1, 1]) {
      add(this.root, panel(side, tailPf, 0, st, tailDih, tailY, 0.08, !look.twinBoom).geo, wingMat);
      flapSurface(this.root, side, tailPf, 0.36, look.twinBoom ? 0 : R * 0.4, st * 0.93, tailDih, tailY, 0.08, 0, "elevator", -0.4);
    }
    const fh = R * (transport ? 2.1 : look.engine === "quad_radial" ? 3.1 : look.fin === "twin" ? 1.5 : 2.0);
    const fc = ct * (transport ? 1.2 : 1.05);
    const finShape = (h: number) => {
      const f0 = L / 2 - fc;
      const f1 = L / 2 + 0.05;
      const sh = new THREE.Shape();
      sh.moveTo(f0, 0);
      if (look.fin === "square") {
        sh.lineTo(f0 + fc * 0.45, h);
        sh.lineTo(f1 - fc * 0.08, h);
        sh.lineTo(f1, h * 0.85);
      } else {
        sh.quadraticCurveTo(f0 + fc * 0.32, h * 0.95, f0 + fc * 0.72, h);
        sh.quadraticCurveTo(f1 + 0.06, h * 0.98, f1, h * 0.5);
      }
      sh.lineTo(f1, 0);
      sh.lineTo(f0, 0);
      return { sh, f0, f1 };
    };
    const fin = (x: number, yBase: number, h: number) => {
      const { sh, f0, f1 } = finShape(h);
      const flash = look.flash === "raf" ? new THREE.Vector3(f0 + fc * 0.18, f0 + fc * 0.55, yBase + h * 0.6) : new THREE.Vector3(f0 + fc * 0.62, f1 + 0.08, yBase + h + 1);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.09, bevelEnabled: false, curveSegments: 6 }).rotateY(-Math.PI / 2).translate(x + 0.045, yBase, 0);
      add(this.root, g, skin(2, flash));
      // The rudder: the rear third of the fin, hinged on a vertical line.
      const fr = f1 - fc * 0.34;
      const rs = new THREE.Shape();
      rs.moveTo(fr, h * 0.04);
      rs.lineTo(f1, h * 0.04);
      rs.lineTo(f1, look.fin === "square" ? h * 0.82 : h * 0.46);
      rs.lineTo(fr, look.fin === "square" ? h * 0.97 : h * 0.86);
      rs.lineTo(fr, h * 0.04);
      const rg = new THREE.ExtrudeGeometry(rs, { depth: 0.1, bevelEnabled: false, curveSegments: 1 }).rotateY(-Math.PI / 2).translate(x + 0.05, yBase, 0);
      hinge(this.root, rg, new THREE.Vector3(x, yBase, fr), new THREE.Vector3(x, yBase + h, fr), skin(2, flash, true), "rudder", 0.4);
    };
    if (look.fin === "twin") {
      const fx = look.twinBoom ? bx : st;
      for (const sx of [-1, 1]) fin(sx * fx, tailY - fh * 0.3, fh);
    } else fin(0, R * 0.15, fh);
    // Fuselage markings.
    const mz = look.twinBoom ? L * 0.15 : L * 0.12;
    for (const side of [-1, 1]) {
      const mx = look.twinBoom ? side * (bx + R * 0.6) : side * (rAt(mz) * 0.9 + 0.02);
      const ms = R * (look.twinBoom ? 0.9 : 1.1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(ms, ms).rotateY((side * Math.PI) / 2).translate(mx, look.twinBoom ? wingYAt(bx) : 0, mz), mark);
      this.root.add(m);
      // Squadron code letters ahead of the insignia (paint shop).
      if (look.code && !look.twinBoom) {
        const h = R * 0.8;
        const w = h * 0.62 * look.code.length;
        const cz = mz - ms / 2 - w / 2 - 0.12;
        const g = new THREE.PlaneGeometry(w, h).rotateY((side * Math.PI) / 2).translate(side * (rAt(cz) * 0.9 + 0.03), 0, cz);
        this.root.add(new THREE.Mesh(g, codeMat(look.code, look.under)));
      }
    }

    // ---- Radiators -------------------------------------------------------------------------
    if (look.radiator === "belly") {
      add(this.root, new THREE.BoxGeometry(R * 0.75, R * 0.5, L * 0.2), underMat, 0, -R * 0.88, L * 0.04);
      add(this.root, new THREE.BoxGeometry(R * 0.6, R * 0.34, 0.03), dark, 0, -R * 0.9, L * 0.04 - L * 0.1);
    } else if (look.radiator === "chin") {
      add(this.root, new THREE.BoxGeometry(R * 0.8, R * 0.55, L * 0.12), underMat, 0, -R * 0.75, z0 + L * 0.12);
      add(this.root, new THREE.BoxGeometry(R * 0.66, R * 0.4, 0.03), dark, 0, -R * 0.78, z0 + L * 0.06);
    }

    // ---- Heavy bomber: gun turrets with their gunners, waist windows, bomb bay ---------------
    if (def.turrets?.length) this.buildBomber(def, nation, { L, R, z0, rAt, wingZ, c0, glass, steel, dark, add });

    // ---- Landing gear ------------------------------------------------------------------------
    const ground = -1.9; // BALANCE.air.gearHeightM
    const wheel = (parent: THREE.Object3D, x: number, z: number, r: number) =>
      add(parent, new THREE.CylinderGeometry(r, r, r * 0.6, 14).rotateZ(Math.PI / 2), dark, x, ground + r, z);
    const leg = (parent: THREE.Object3D, x: number, yTop: number, z: number, r: number) => {
      const h = yTop - (ground + r);
      add(parent, new THREE.CylinderGeometry(0.06, 0.07, h, 6), steel, x, ground + r + h / 2, z);
      wheel(parent, x, z, r);
    };
    const mainZ = wingZ - c0 * 0.05;
    const heavy = transport || look.engine === "quad_radial";
    const wr = heavy ? 0.55 : 0.33;
    if (look.gear === "retract") {
      const gx = look.engine === "quad_radial" ? S * 0.15 : transport ? S * 0.17 : s * (look.wing === "elliptic" ? 0.2 : 0.28);
      for (const sx of [-1, 1]) {
        leg(this.gear, sx * gx, wingYAt(gx), mainZ, wr);
        add(this.gear, new THREE.BoxGeometry(0.04, Math.max(0.3, wingYAt(gx) - ground - wr * 2) * 0.8, c0 * 0.22), underMat, sx * (gx + 0.15), (wingYAt(gx) + ground + wr * 2) / 2, mainZ);
      }
    } else if (look.gear === "spats" || look.gear === "fixed") {
      const gx = look.gear === "spats" ? knee : S * 0.17;
      for (const sx of [-1, 1]) {
        const top = wingYAt(gx);
        const r = look.gear === "spats" ? 0.33 : 0.55;
        const h = top - (ground + r);
        add(this.root, new THREE.CylinderGeometry(0.16, 0.3, h, 10), wingMat, sx * gx, ground + r + h / 2, mainZ);
        add(this.root, new THREE.SphereGeometry(r * 1.15, 12, 8).scale(0.55, 1, 1.6), wingMat, sx * gx, ground + r * 1.2, mainZ);
        wheel(this.root, sx * gx, mainZ, r);
      }
    } else if (look.gear === "tricycle") {
      for (const sx of [-1, 1]) leg(this.gear, sx * bx, wingYAt(bx), wingZ + c0 * 0.5, 0.36);
      leg(this.gear, 0, -R * 0.6, -L * 0.36, 0.28);
    } else {
      add(this.root, new THREE.BoxGeometry(0.18, 0.14, L * 0.4), steel, 0, -R * 1.02, -L * 0.1);
      for (const sx of [-1, 1]) leg(this.gear, sx * R * 0.9, -R * 0.6, wingZ, 0.42);
    }
    if (look.gear !== "tricycle" && look.gear !== "skid") {
      const tz = L / 2 - 0.55;
      const by = -rAt(tz) * 0.9;
      add(this.gear, new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6), steel, 0, by - 0.22, tz);
      add(this.gear, new THREE.CylinderGeometry(0.13, 0.13, 0.08, 10).rotateZ(Math.PI / 2), dark, 0, by - 0.47, tz);
    }
    this.root.add(this.gear);
    this.root.add(this.payload);

    // ---- Hangar items: gun pods / cannon gondolas under the wings, a drop tank on the belly. --
    visuals.pods.forEach((kind, i) => {
      const r = kind === "hmg" ? 0.12 : kind === "cannon" ? 0.16 : 0.22;
      const len = kind === "at" ? L * 0.42 : L * 0.28;
      for (const side of [-1, 1]) {
        const x = S * (0.2 + i * 0.07);
        const y = wingYAt(x) - th / 2 - r - 0.08;
        add(this.root, new THREE.CylinderGeometry(r, r * 1.2, len, 8).rotateX(Math.PI / 2), dark, side * x, y, wingZ - len * 0.2);
        add(this.root, new THREE.CylinderGeometry(r * 0.35, r * 0.35, len * 0.5, 6).rotateX(Math.PI / 2), dark, side * x, y, wingZ - len * 0.7);
      }
    });
    if (visuals.dropTank) add(this.root, new THREE.CapsuleGeometry(0.32, L * 0.22, 4, 10).rotateX(Math.PI / 2), metal ? body : underMat, 0, -R * 1.05 - 0.35, -L * 0.02);
  }

  /**
   * B-17 fittings (user request: a five-man crew with a ball gunner): chin, top, ball and tail
   * turrets with twin .50s that the gunners swing about, the crewmen themselves (baked figures in
   * flying kit, one per gun position), waist windows and a bomb bay with doors and a full rack.
   */
  private buildBomber(
    def: PlaneDef,
    nation: NationDef,
    k: {
      L: number;
      R: number;
      z0: number;
      rAt: (z: number) => number;
      wingZ: number;
      c0: number;
      glass: THREE.Material;
      steel: THREE.Material;
      dark: THREE.Material;
      add: (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh;
    },
  ) {
    const { L, R, z0, rAt, wingZ, c0, glass, steel, dark, add } = k;
    const turretMetal = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.35, metalness: 0.6 });
    const figMat = bakedFigureMaterial();
    /** A gunner (crouched at his gun), scaled to fit the position, his head near `head`. */
    const gunner = (parent: THREE.Object3D, seed: number, scale: number, head: THREE.Vector3, facing = 0) => {
      const g = bakedFigure(nation, "airman", seed);
      g.computeBoundingBox();
      const top = g.boundingBox!.max.y;
      const m = new THREE.Mesh(g, figMat);
      m.scale.setScalar(scale);
      m.rotation.y = facing;
      m.position.set(head.x, head.y - (top - 0.12) * scale, head.z);
      m.castShadow = false;
      parent.add(m);
      return m;
    };
    /** Twin .50 barrels with their cooling jackets, pointing down -Z from the cradle. */
    const twin = (parent: THREE.Object3D, spread: number, len = 1.3) => {
      for (const sx of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, len, 6).rotateX(Math.PI / 2).translate(sx * spread, 0, -len / 2), dark);
        const j = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len * 0.45, 8).rotateX(Math.PI / 2).translate(sx * spread, 0, -len * 0.22), steel);
        parent.add(b, j);
      }
    };
    const turret = (id: string, mount: THREE.Vector3, back = false) => {
      const yaw = new THREE.Group();
      yaw.position.copy(mount);
      const pitch = new THREE.Group();
      yaw.add(pitch);
      this.root.add(yaw);
      this.turrets.set(id, { yaw, pitch, mount: mount.clone(), back });
      return { yaw, pitch };
    };
    const ids = new Set((def.turrets ?? []).map((t) => t.id));

    // Chin turret under the glazed nose; the bombardier sits behind the nose glass above it.
    if (ids.has("chin")) {
      const z = z0 + L * 0.07;
      const t = turret("chin", new THREE.Vector3(0, -rAt(z) * 0.82, z));
      add(t.yaw, new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), turretMetal);
      twin(t.pitch, 0.14, 1.1);
      this.gunners.set("chin", gunner(this.root, 11, 0.85, new THREE.Vector3(0, R * 0.05, z0 + L * 0.06), 0));
    }
    // Top turret behind the cockpit: a Plexiglas dome on a ring.
    if (ids.has("top")) {
      const z = -L * 0.11;
      const y = rAt(z) * 0.92;
      const t = turret("top", new THREE.Vector3(0, y + 0.32, z));
      add(this.root, new THREE.CylinderGeometry(0.62, 0.66, 0.16, 18), turretMetal, 0, y + 0.06, z);
      add(t.yaw, new THREE.SphereGeometry(0.58, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, -0.18, 0);
      twin(t.pitch, 0.16, 1.4);
      this.gunners.set("top", gunner(t.yaw, 12, 0.95, new THREE.Vector3(0, 0.05, 0.12), 0));
    }
    // Ball turret under the belly, aft of the wing: the gunner curled up inside the sphere.
    if (ids.has("ball")) {
      const z = wingZ + c0 * 1.75;
      // Half sunk into the belly, as on the real aircraft (it clears the ground on its wheels).
      const t = turret("ball", new THREE.Vector3(0, -rAt(z) * 0.8, z));
      // A big ball (user request), open-faced behind a wide window so the gunner shows, curled
      // up between his guns with his eye at the sight.
      const rb = 0.76;
      add(t.pitch, new THREE.SphereGeometry(rb, 24, 16, Math.PI * 0.32, Math.PI * 1.36), turretMetal);
      add(t.pitch, new THREE.SphereGeometry(rb, 20, 14, -Math.PI * 0.68, Math.PI * 0.36).scale(0.99, 0.99, 0.99), glass);
      add(t.pitch, new THREE.TorusGeometry(rb * 0.72, 0.035, 6, 20), turretMetal, 0, 0, -rb * 0.7);
      twin(t.pitch, 0.34, 1.7);
      this.gunners.set("ball", gunner(t.pitch, 13, 0.56, new THREE.Vector3(0, 0.16, -0.34), 0));
    }
    // Tail guns in a glazed stinger at the very end.
    if (ids.has("tail")) {
      const z = L * 0.5;
      const y = Math.max(0.15, rAt(z - 0.5) * 0.3);
      add(this.root, new THREE.BoxGeometry(0.62, 0.66, 1.2), glass, 0, y + 0.12, z - 0.1);
      const t = turret("tail", new THREE.Vector3(0, y, z + 0.55), true);
      twin(t.pitch, 0.14, 1.0);
      this.gunners.set("tail", gunner(this.root, 14, 0.5, new THREE.Vector3(0, y + 0.32, z - 0.15), Math.PI));
    }
    // Waist gun windows down each side.
    const wz = L * 0.31;
    for (const sx of [-1, 1]) add(this.root, new THREE.BoxGeometry(0.06, 0.55, 0.9), dark, sx * rAt(wz) * 0.95, rAt(wz) * 0.2, wz);

    // Bomb bay between the wing spars: doors hinged on the belly, a rack of bombs inside.
    // DESIGN-NOTE: the bay sits just aft of the wing (the low wing's centre section fills the belly
    // under it here), between the wing and the ball turret.
    const len = c0 * 0.62;
    const bz = wingZ + c0 * 1.08;
    const by = -rAt(bz) * 0.92;
    add(this.root, new THREE.BoxGeometry(R * 1.1, 0.05, len), dark, 0, by + 0.02, bz);
    const doors: THREE.Object3D[] = [];
    for (const sx of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(sx * R * 0.55, by, bz);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(R * 0.55, 0.04, len).translate(-sx * R * 0.275, 0, 0), turretMetal);
      hinge.add(panel);
      this.root.add(hinge);
      doors.push(hinge);
    }
    const n = def.bombBay?.count ?? 0;
    const bombGeo = new THREE.CapsuleGeometry(0.09, 0.42, 3, 8).rotateX(Math.PI / 2);
    const rack = new THREE.InstancedMesh(bombGeo, PlaneModel.storeMat, Math.max(1, n));
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      m.makeTranslation(this.bayLocal(i, bz, len, by, R, new THREE.Vector3()));
      rack.setMatrixAt(i, m);
    }
    rack.count = n;
    this.root.add(rack);
    this.bay = { doors, z: bz, len, y: by, rack };
    // Rack layout depends on R; remember it for bayPoint().
    this.bayR = R;
  }

  private bayR = 1;

  /** Where bomb `i` sits in the rack (local): five stacks a side, five deep. */
  private bayLocal(i: number, z: number, len: number, y: number, R: number, out: THREE.Vector3) {
    const col = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2) % 5;
    const tier = Math.floor(i / 10);
    return out.set(col * R * 0.26, y + 0.22 + tier * 0.2, z - len * 0.36 + row * len * 0.18);
  }

  /** The release point of the bomb leaving the rack now (local), `left` bombs still aboard. */
  bayPoint(left: number): THREE.Vector3 {
    const b = this.bay;
    if (!b) return new THREE.Vector3(0, -1.6, 0);
    const p = this.bayLocal(left, b.z, b.len, b.y, this.bayR, new THREE.Vector3());
    p.y = b.y - 0.35;
    return p;
  }

  /** Bomb-bay doors: open or shut (they swing over BALANCE.bomber.bayDoorSec). */
  setBayOpen(open: boolean) {
    this.bayWant = open;
  }

  /** How far open the bay doors are (0..1; 1 with no bay). */
  bayDoors(): number {
    return this.bay ? this.bayT : 1;
  }

  /** Engine `i` (wing engines left to right, inner first) shot out: its prop stops (feathered). */
  setEngineOut(i: number, out: boolean) {
    if (out) this.deadEngines.add(i);
    else this.deadEngines.delete(i);
  }

  /** Where engine `i`'s prop is (local), for its smoke. */
  enginePos(i: number, out: THREE.Vector3): THREE.Vector3 {
    const p = this.props[i];
    return p ? out.copy(p.position).applyMatrix4(p.parent && p.parent !== this.root ? p.parent.matrix : new THREE.Matrix4()) : out.set(0, 0, -this.def.lengthM / 2);
  }

  /** How many engines with props the model has. */
  engineCount(): number {
    return this.props.length;
  }

  /** Show or hide the crewman at a gun (the player takes his place). */
  setGunnerVisible(id: string, on: boolean) {
    const g = this.gunners.get(id);
    if (g) g.visible = on;
  }

  /** A turret's mount point (local). */
  turretMount(id: string, out: THREE.Vector3): THREE.Vector3 {
    const t = this.turrets.get(id);
    return t ? out.copy(t.mount) : out.set(0, 0, 0);
  }

  /** Point a turret: yaw from straight ahead (radians, + right), pitch from level (+ up). */
  setTurret(id: string, yaw: number, pitch: number) {
    const t = this.turrets.get(id);
    if (!t) return;
    t.yaw.rotation.y = -yaw;
    t.pitch.rotation.x = pitch;
  }

  private makeProp(mat: THREE.Material, d: number, blades: number, spinner: number, spinR: number, tips: boolean): THREE.Object3D {
    const g = new THREE.Group();
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xd8b22a, roughness: 0.6 });
    for (let i = 0; i < blades; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / blades;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, d / 2 - 0.1, 0.04).rotateY(0.35), mat);
      b.position.y = d / 4;
      arm.add(b);
      if (tips) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.16, 0.045).rotateY(0.35), tipMat);
        t.position.y = d / 2 - 0.13;
        arm.add(t);
      }
      g.add(arm);
    }
    if (spinner) {
      const len = spinR * 2.1;
      const pts = [new THREE.Vector2(0.01, -len), new THREE.Vector2(spinR * 0.55, -len * 0.62), new THREE.Vector2(spinR * 0.9, -len * 0.22), new THREE.Vector2(spinR, 0.05)];
      g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 14).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: spinner, roughness: 0.45, metalness: 0.2 })));
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(d / 2, 28), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    g.add(disc);
    this.discs.push(disc);
    return g;
  }

  private static storeMat = new THREE.MeshStandardMaterial({ color: 0x3d4030, roughness: 0.8 });
  private static pylonMat = new THREE.MeshStandardMaterial({ color: 0x2a2b26, roughness: 0.6, metalness: 0.3 });
  private static noseMat = new THREE.MeshStandardMaterial({ color: 0x8a6a2a, roughness: 0.6 });

  /**
   * Bombs and rockets for what is still loaded, hung on pylons and rails that meet the belly or the
   * wing underside (wing stores ride on the wing, so they go with it if it is shot off).
   */
  setPayload(bombs: number[], rockets: number) {
    for (const g of [this.payload, this.payloadL, this.payloadR]) g.clear();
    // A bomb bay shows its load in the rack; nothing hangs outside.
    if (this.def.bombBay) {
      if (this.bay) this.bay.rack.count = bombs.length;
      return;
    }
    const M = this.mounts;
    const mat = PlaneModel.storeMat;
    const pylonMat = PlaneModel.pylonMat;
    const box = (g: THREE.Group, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    };
    /** A bomb whose top touches `top`, with its pylon, tail fins and fuze. */
    const bomb = (g: THREE.Group, kg: number, x: number, top: number, z: number) => {
      const r = 0.1 + Math.cbrt(kg) * 0.03;
      const len = r * 3.4;
      const pylon = 0.1 + r * 0.25;
      box(g, 0.07, pylon + 0.04, len * 0.55, pylonMat, x, top - pylon / 2 + 0.02, z);
      const y = top - pylon - r;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10).rotateX(Math.PI / 2), mat);
      body.position.set(x, y, z);
      g.add(body);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(r * 0.35, 6, 4), PlaneModel.noseMat);
      nose.position.set(x, y, z - len / 2 - r * 0.85);
      g.add(nose);
      // Cruciform tail fins.
      const tz = z + len / 2 + r * 0.6;
      box(g, r * 2.6, 0.02, r * 1.1, mat, x, y, tz);
      box(g, 0.02, r * 2.6, r * 1.1, mat, x, y, tz);
    };
    const stations = M.nacelle ? [0.55, 0.68] : [0.3, 0.42, 0.54];
    bombs.forEach((kg, i) => {
      if (i === 0) {
        const z = M.wingZ + M.chordMid;
        bomb(this.payload, kg, 0, M.belly(z) + 0.04, z);
        return;
      }
      const side = i % 2 === 1 ? 1 : -1;
      const x = stations[Math.min(stations.length - 1, Math.floor((i - 1) / 2))] * M.semi;
      bomb(side < 0 ? this.payloadL : this.payloadR, kg, side * x, M.wingUnder(x) + 0.03, M.wingZ + M.chordMid);
    });
    const wingBombs = Math.max(0, bombs.length - 1);
    const start = M.nacelle ? 0.66 + (wingBombs ? 0.12 : 0) : wingBombs ? stations[Math.min(stations.length - 1, Math.ceil(wingBombs / 2) - 1)] + 0.12 : 0.42;
    for (let i = 0; i < rockets; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const x = Math.min(0.88, start + Math.floor(i / 2) * 0.07) * M.semi;
      const g = side < 0 ? this.payloadL : this.payloadR;
      const under = M.wingUnder(x) + 0.02;
      const z = M.wingZ + M.chordMid - 0.15;
      // Launch rail on two short posts, the rocket slung beneath it.
      box(g, 0.05, 0.03, 1.3, pylonMat, side * x, under - 0.09, z);
      for (const dz of [-0.4, 0.4]) box(g, 0.03, 0.1, 0.04, pylonMat, side * x, under - 0.05, z + dz);
      const rocket = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.3, 8).rotateX(Math.PI / 2), mat);
      rocket.position.set(side * x, under - 0.165, z - 0.05);
      g.add(rocket);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 8).rotateX(-Math.PI / 2), PlaneModel.noseMat);
      head.position.set(side * x, under - 0.165, z - 0.8);
      g.add(head);
      for (const fx of [-1, 1]) box(g, 0.02, 0.14, 0.16, mat, side * x + fx * 0.05, under - 0.165, z + 0.55);
    }
  }

  update(dt: number, throttle: number, engineOn: boolean, gearDown: boolean, wingL: boolean, wingR: boolean) {
    const spin = engineOn ? 8 + throttle * 50 : 0.5;
    this.props.forEach((p, i) => {
      if (!this.deadEngines.has(i)) p.rotation.z += dt * spin;
    });
    this.discs.forEach((d, i) => ((d.material as THREE.MeshBasicMaterial).opacity = engineOn && !this.deadEngines.has(i) ? 0.06 + throttle * 0.1 : 0));
    // Gear folds up into the wing (and back down) over about a second and a half.
    this.gearT = THREE.MathUtils.clamp(this.gearT + (gearDown ? dt : -dt) / 1.4, 0, 1);
    const gt = this.gearT * this.gearT * (3 - 2 * this.gearT);
    this.gear.visible = gt > 0.02;
    this.gear.scale.set(1, Math.max(0.02, gt), 1);
    // Control surfaces ease toward the stick.
    const a = 1 - Math.exp(-dt * 10);
    for (const sf of this.surfaces) {
      const want = sf.kind === "aileron" ? this.ctl.roll : sf.kind === "elevator" ? this.ctl.pitch : sf.kind === "rudder" ? this.ctl.yaw : this.ctl.flaps;
      sf.pivot.rotation.x += (want * sf.k - sf.pivot.rotation.x) * (dt > 0 ? a : 1);
    }
    this.wingL.visible = wingL;
    this.wingR.visible = wingR;
    if (this.bay) {
      this.bayT = THREE.MathUtils.clamp(this.bayT + (this.bayWant ? dt : -dt) / BALANCE.bomber.bayDoorSec, 0, 1);
      const o = this.bayT * this.bayT * (3 - 2 * this.bayT);
      this.bay.doors.forEach((d, i) => (d.rotation.z = (i === 0 ? 1 : -1) * o * 1.45));
    }
  }

  /** Stick, rudder and flaps for the control surfaces (-1…1; flaps 0/1). */
  setControls(pitch: number, roll: number, yaw: number, flaps: boolean) {
    this.ctl.pitch = THREE.MathUtils.clamp(pitch, -1, 1);
    this.ctl.roll = THREE.MathUtils.clamp(roll, -1, 1);
    this.ctl.yaw = THREE.MathUtils.clamp(yaw, -1, 1);
    this.ctl.flaps = flaps ? 1 : 0;
  }

  setDestroyed(on: boolean, _color?: number) {
    this.burnt.value = on ? 1 : 0;
  }
}
