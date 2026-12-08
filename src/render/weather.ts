import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { TIMES_OF_DAY, WEATHER, type TimeOfDay, type WeatherId } from "../data/weather";

/**
 * The battle's weather and hour (see data/weather.ts): relights the scene the map built (sun,
 * sky fill, fog, sky dome), draws rain round the camera, and at night sends illumination flares
 * up over the fighting — each a bright light drifting down under a little parachute, which lets
 * men see each other again near it (`visibilityAt`).
 */
interface Flare {
  light: THREE.PointLight;
  glow: THREE.Sprite;
  pos: THREE.Vector3;
  t: number;
}

export class Atmosphere {
  /** Base visibility (weather × hour): multiplies how far men can spot each other. */
  readonly visibility: number;
  private rain: THREE.LineSegments | null = null;
  private rainVel: Float32Array | null = null;
  private flares: Flare[] = [];
  private flareMat: THREE.SpriteMaterial | null = null;
  private spare: THREE.PointLight[] = [];
  private flareNext: number = BALANCE.weather.flareFirstSec;
  readonly flaresUp: boolean;

  constructor(
    private scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    readonly weather: WeatherId,
    readonly time: TimeOfDay,
  ) {
    const W = WEATHER[weather];
    const T = TIMES_OF_DAY[time];
    this.visibility = W.visibility * T.visibility;
    this.flaresUp = T.flares;
    if (weather === "clear" && time === "day") return;

    // Sun: colour, strength and angle (at night it's the moon, higher up and faint).
    const sun = scene.getObjectByName("sun") as THREE.DirectionalLight | undefined;
    const toSun = sun?.userData.toSun as THREE.Vector3 | undefined;
    const theta = toSun ? Math.atan2(toSun.x, toSun.z) : 0;
    const lightElev = time === "night" ? 35 : Math.max(10, T.elevationDeg);
    if (sun) {
      sun.color.multiply(new THREE.Color(T.sunColor));
      sun.intensity *= W.sun * T.sun;
      sun.userData.toSun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - lightElev), theta);
    }
    scene.traverse((o) => {
      const h = o as THREE.HemisphereLight;
      if (h.isHemisphereLight) h.intensity *= W.fill * T.fill;
    });
    scene.environmentIntensity *= W.fill * T.fill;
    renderer.toneMappingExposure *= T.exposure;

    // Sky dome: the sun goes down in it; under cloud or fog it's hidden behind flat grey.
    const sky = scene.getObjectByName("sky") as (THREE.Mesh & { material: THREE.ShaderMaterial }) | undefined;
    if (sky?.material.uniforms?.["sunPosition"]) {
      sky.material.uniforms["sunPosition"].value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - T.elevationDeg), theta);
    }
    const fog = scene.fog as THREE.Fog | null;
    const fogColor = new THREE.Color(W.fogColor ?? fog?.color.getHex() ?? 0xb0b8c0).multiply(new THREE.Color(T.tint));
    if (fog) {
      fog.color.copy(fogColor);
      fog.near = W.fogNear;
      fog.far = time === "night" ? Math.min(W.fogFar, 900) : W.fogFar;
    }
    if (W.hideSky || time === "night") {
      if (sky) sky.visible = false;
      scene.background = fogColor;
    }
    if (W.rain) this.makeRain();
    // Flare lights made up front (adding lights later recompiles every material: a hitch).
    if (this.flaresUp)
      for (let i = 0; i < BALANCE.weather.flareMax; i++) {
        const l = new THREE.PointLight(0xfff0d0, 0, BALANCE.weather.flareRadiusM, 1.2);
        l.position.set(0, -100, 0);
        scene.add(l);
        this.spare.push(l);
      }
  }

  private makeRain() {
    const R = BALANCE.weather;
    const n = R.rainDrops;
    const pos = new Float32Array(n * 6);
    this.rainVel = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * R.rainBoxM;
      const y = Math.random() * R.rainBoxM * 0.6;
      const z = (Math.random() - 0.5) * R.rainBoxM;
      pos.set([x, y, z, x, y - R.streakM, z], i * 6);
      this.rainVel[i] = R.rainSpeed * (0.8 + Math.random() * 0.4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.LineBasicMaterial({ color: 0xaab4bc, transparent: true, opacity: 0.35, fog: true, depthWrite: false });
    this.rain = new THREE.LineSegments(g, m);
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  /**
   * Per frame: rain follows the camera; at night flares go up over `hotSpots` (the points being
   * fought over) every so often.
   */
  update(dt: number, camera: THREE.Camera, hotSpots: () => THREE.Vector3[]) {
    const R = BALANCE.weather;
    if (this.rain && this.rainVel) {
      this.rain.position.set(camera.position.x, camera.position.y - R.rainBoxM * 0.3, camera.position.z);
      const p = this.rain.geometry.getAttribute("position") as THREE.BufferAttribute;
      const a = p.array as Float32Array;
      const top = R.rainBoxM * 0.6;
      for (let i = 0; i < this.rainVel.length; i++) {
        const k = i * 6;
        let y = a[k + 1] - this.rainVel[i] * dt;
        if (y < 0) y += top;
        a[k + 1] = y;
        a[k + 4] = y - R.streakM;
        // A slight slant in the wind.
        a[k + 3] = a[k] + R.streakM * 0.12;
      }
      p.needsUpdate = true;
    }
    if (this.flaresUp) {
      this.flareNext -= dt;
      if (this.flareNext <= 0) {
        this.flareNext = R.flareEverySec * (0.6 + Math.random() * 0.8);
        const spots = hotSpots();
        const at = spots[Math.floor(Math.random() * spots.length)];
        if (at) this.flare(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 80, 0, (Math.random() - 0.5) * 80)));
      }
    }
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.t += dt;
      f.pos.y -= R.flareSinkMps * dt;
      f.pos.x += Math.sin(f.t * 0.7) * 0.6 * dt;
      f.light.position.copy(f.pos);
      f.glow.position.copy(f.pos);
      // Flickers as it burns, fading at the end.
      const life = 1 - f.t / R.flareBurnSec;
      const flick = 0.85 + Math.random() * 0.3;
      f.light.intensity = R.flareIntensity * flick * Math.min(1, life * 4);
      f.glow.material.opacity = Math.min(1, life * 4);
      if (life <= 0 || f.pos.y < 2) {
        f.light.intensity = 0;
        f.light.position.set(0, -100, 0);
        this.spare.push(f.light);
        f.glow.removeFromParent();
        this.flares.splice(i, 1);
      }
    }
  }

  /** Fire an illumination flare to burst above a point. */
  flare(over: THREE.Vector3) {
    const R = BALANCE.weather;
    const light = this.spare.pop();
    if (!light) return;
    const pos = over.clone().setY(over.y + R.flareBurstM);
    light.position.copy(pos);
    this.flareMat ??= new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff4dc, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const glow = new THREE.Sprite(this.flareMat.clone());
    glow.scale.setScalar(14);
    glow.position.copy(pos);
    this.scene.add(glow);
    this.flares.push({ light, glow, pos, t: 0 });
  }

  /** How well men can see at a point: the base visibility, up to clear under a flare. */
  visibilityAt(p: THREE.Vector3): number {
    let v = this.visibility;
    for (const f of this.flares) {
      const d = Math.hypot(p.x - f.pos.x, p.z - f.pos.z);
      if (d < BALANCE.weather.flareRadiusM * 0.8) v = Math.max(v, Math.min(1, WEATHER[this.weather].visibility));
    }
    return v;
  }

  /** Active flares (tests). */
  flareCount(): number {
    return this.flares.length;
  }

  dispose() {
    this.rain?.removeFromParent();
    this.rain?.geometry.dispose();
    for (const f of this.flares) {
      f.light.removeFromParent();
      f.glow.removeFromParent();
    }
    for (const l of this.spare) l.removeFromParent();
    this.flares = [];
    this.spare = [];
  }
}

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.2, "rgba(255,240,200,0.8)");
    r.addColorStop(1, "rgba(255,220,160,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  }
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
