import * as THREE from "three";
import type { OrderType } from "../ai/tactics";
import type { Damageable } from "../core/World";
import type { Soldier } from "../systems/infantry";

const ORDER_COLORS: Record<OrderType, number> = {
  takeCover: 0x4fa3ff,
  hold: 0xf2d24b,
  fire: 0xff4a3a,
  follow: 0x7ddc6a,
  rush: 0xff9a2a,
};

function textSprite(text: string, color: string, scale = 0.5): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = color;
  g.font = "bold 34px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 32, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(scale, scale, 1);
  s.renderOrder = 10;
  return s;
}

interface Marker {
  obj: THREE.Object3D;
  life: number;
  target?: Damageable;
}

/** Ground rings / target arrows for squad orders, and slot numbers above squad members. */
export class SquadMarkers {
  private markers: Marker[] = [];
  private tags = new Map<Soldier, THREE.Sprite>();
  private ringGeo = new THREE.RingGeometry(0.7, 0.95, 32).rotateX(-Math.PI / 2);
  private arrowGeo = new THREE.ConeGeometry(0.25, 0.6, 4).rotateX(Math.PI);

  constructor(private scene: THREE.Scene) {}

  order(type: OrderType, point?: THREE.Vector3, target?: Damageable) {
    const mat = new THREE.MeshBasicMaterial({ color: ORDER_COLORS[type], transparent: true, depthWrite: false });
    let obj: THREE.Object3D;
    if (target) {
      obj = new THREE.Mesh(this.arrowGeo, mat);
    } else if (point) {
      obj = new THREE.Mesh(this.ringGeo, mat);
      obj.position.copy(point).add(new THREE.Vector3(0, 0.05, 0));
    } else {
      return;
    }
    this.scene.add(obj);
    this.markers.push({ obj, life: 3, target });
  }

  /** Slot number above each squad member (hidden for the controlled one). */
  syncTags(members: Soldier[], controlled: Soldier, commander: Soldier | null) {
    for (const m of members) {
      let tag = this.tags.get(m);
      if (!tag) {
        tag = textSprite(String(m.slot), "#9be07f");
        this.scene.add(tag);
        this.tags.set(m, tag);
      }
      tag.visible = m.isAlive() && m !== controlled;
      tag.position.copy(m.position).add(new THREE.Vector3(0, m.currentHeight() + 0.45, 0));
      (tag.material as THREE.SpriteMaterial).color.set(m === commander ? 0xffe28a : 0xffffff);
    }
  }

  update(dt: number) {
    const c = new THREE.Vector3();
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i];
      m.life -= dt;
      if (m.target) {
        m.target.centre(c);
        m.obj.position.set(c.x, c.y + 1.4 + Math.sin(m.life * 8) * 0.1, c.z);
        m.obj.rotation.y += dt * 3;
      } else {
        m.obj.scale.setScalar(1 + (3 - m.life) * 0.15);
      }
      ((m.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.min(1, m.life);
      if (m.life <= 0 || (m.target && !m.target.isAlive())) {
        this.scene.remove(m.obj);
        ((m.obj as THREE.Mesh).material as THREE.Material).dispose();
        this.markers.splice(i, 1);
      }
    }
  }
}
