import * as THREE from "three";

/** Something flying that gets a friend-or-foe marker. */
export interface MarkedAircraft {
  /** Stable key (the aircraft object itself). */
  key: object;
  pos: THREE.Vector3;
  /** 0 = the player's side. */
  team: number;
}

function markerTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  // Downward chevron pointing at the aircraft, dark outline so it reads against sky and ground.
  g.beginPath();
  g.moveTo(10, 14);
  g.lineTo(54, 14);
  g.lineTo(32, 46);
  g.closePath();
  g.lineJoin = "round";
  g.lineWidth = 6;
  g.strokeStyle = "rgba(10,10,10,0.85)";
  g.stroke();
  g.fillStyle = color;
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Friend-or-foe markers over aircraft (user request): a blue chevron over friendly planes and
 * helicopters, red over the enemy's. Constant size on screen, drawn over everything, and faded
 * out with distance.
 */
export class AircraftMarkers {
  private readonly mats: [THREE.SpriteMaterial, THREE.SpriteMaterial];
  private sprites = new Map<object, THREE.Sprite>();
  private readonly group = new THREE.Group();

  constructor(
    private scene: THREE.Scene,
    private maxRangeM = 4000,
  ) {
    const mat = (color: string) => new THREE.SpriteMaterial({ map: markerTexture(color), depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true });
    this.mats = [mat("#4aa0ff"), mat("#ff4a3a")];
    this.group.renderOrder = 999;
    scene.add(this.group);
  }

  update(list: readonly MarkedAircraft[], camera: THREE.Camera) {
    const seen = new Set<object>();
    for (const a of list) {
      const d = a.pos.distanceTo(camera.position);
      if (d > this.maxRangeM || d < 15) continue;
      seen.add(a.key);
      let s = this.sprites.get(a.key);
      if (!s) {
        s = new THREE.Sprite(this.mats[0]);
        s.renderOrder = 999;
        s.scale.set(0.06, 0.06, 1);
        this.sprites.set(a.key, s);
        this.group.add(s);
      }
      s.material = this.mats[a.team === 0 ? 0 : 1];
      // A little above the aircraft, more so close up so it doesn't sit on the fuselage.
      s.position.copy(a.pos).setY(a.pos.y + 3 + d * 0.006);
      s.visible = true;
    }
    for (const [k, s] of this.sprites)
      if (!seen.has(k)) {
        this.group.remove(s);
        this.sprites.delete(k);
      }
    // Far markers shrink a little so a crowded sky stays readable.
    for (const s of this.sprites.values()) {
      const d = s.position.distanceTo(camera.position);
      const k = 0.06 * (1 - Math.min(0.35, d / this.maxRangeM));
      s.scale.set(k, k, 1);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const m of this.mats) {
      m.map?.dispose();
      m.dispose();
    }
  }
}
