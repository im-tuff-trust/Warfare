import * as THREE from "three";
import type { ObjectiveState } from "../systems/objectives";

// DESIGN-NOTE: plain team-coloured flags (friendly blue, enemy red, neutral white) rather than
// national flags: they read at a glance, match the minimap and HUD, and carry no symbols.
const COLORS = { [-1]: 0xe8e4d4, 0: 0x3f86d8, 1: 0xd0482e } as const;

interface Marker {
  flag: THREE.Mesh;
  flagMat: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  flagGeo: THREE.PlaneGeometry;
  base: Float32Array;
}

const POLE_H = 9;
const FLAG_W = 2.4;
const FLAG_H = 1.5;

/**
 * A flagpole at each capture point: the flag is the holder's colour and rises with their control
 * (half-mast and white when neutral). A ring on the ground marks the capture radius.
 */
export class ObjectiveMarkers {
  private markers: Marker[] = [];

  constructor(
    private scene: THREE.Scene,
    points: readonly ObjectiveState[],
    label: (text: string) => THREE.Sprite,
    groundY: (x: number, z: number) => number,
  ) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.5, metalness: 0.5 });
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, POLE_H, 8).translate(0, POLE_H / 2, 0);
    for (const p of points) {
      const y = groundY(p.x, p.z);
      const g = new THREE.Group();
      g.position.set(p.x, y, p.z);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.castShadow = true;
      g.add(pole);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), poleMat);
      knob.position.y = POLE_H + 0.1;
      g.add(knob);
      const flagGeo = new THREE.PlaneGeometry(FLAG_W, FLAG_H, 8, 3).translate(FLAG_W / 2 + 0.08, 0, 0);
      const flagMat = new THREE.MeshStandardMaterial({ color: COLORS[p.owner], roughness: 0.9, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.castShadow = true;
      g.add(flag);
      const ringMat = new THREE.MeshBasicMaterial({ color: COLORS[p.owner], transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(p.r - 1.4, p.r, 72).rotateX(-Math.PI / 2), ringMat);
      ring.position.y = 0.08;
      ring.renderOrder = 1;
      g.add(ring);
      const sign = label(`${p.id} · ${p.name}`);
      sign.position.y = POLE_H + 1.2;
      sign.scale.multiplyScalar(1.6);
      g.add(sign);
      scene.add(g);
      this.markers.push({ flag, flagMat, ring, ringMat, flagGeo, base: (flagGeo.attributes.position.array as Float32Array).slice() });
    }
  }

  update(points: readonly ObjectiveState[], time: number) {
    points.forEach((p, i) => {
      const m = this.markers[i];
      if (!m) return;
      // Neutral flags sit at half-mast; a held flag climbs with its holder's control.
      const lead = p.control > 0 ? 0 : 1;
      const color = p.owner !== -1 ? COLORS[p.owner] : Math.abs(p.control) > 0.02 ? COLORS[lead as 0 | 1] : COLORS[-1];
      m.flagMat.color.setHex(p.owner === -1 ? new THREE.Color(COLORS[-1]).lerp(new THREE.Color(color), Math.abs(p.control) * 0.6).getHex() : color);
      m.ringMat.color.setHex(color);
      const contested = p.present[0] > 0 && p.present[1] > 0;
      m.ringMat.opacity = contested ? 0.35 + 0.3 * Math.abs(Math.sin(time * 6)) : 0.55;
      m.flag.position.y = POLE_H * 0.5 + Math.abs(p.control) * (POLE_H * 0.5 - FLAG_H / 2 - 0.15);
      // Flutter.
      const pos = m.flagGeo.attributes.position;
      const a = pos.array as Float32Array;
      for (let k = 0; k < pos.count; k++) {
        const x = m.base[k * 3];
        const t = x / FLAG_W;
        a[k * 3 + 2] = Math.sin(time * 5 + x * 2.2 + i) * 0.18 * t;
        a[k * 3 + 1] = m.base[k * 3 + 1] - t * t * 0.12;
      }
      pos.needsUpdate = true;
    });
  }

  dispose() {
    for (const m of this.markers) this.scene.remove(m.flag.parent!);
  }
}
