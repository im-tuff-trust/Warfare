import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { HitZone } from "./damage";
import { GROUPS, type Damageable, type World } from "../core/World";
import type { Stance } from "../core/store";

export interface ZoneShape {
  zone: HitZone;
  /** Half extents (ball uses x as radius). */
  half: [number, number, number];
  ball?: boolean;
}

/** Local positions per stance, relative to the feet, facing -Z. */
type Layout = Record<Stance, [number, number, number][]>;

export const SHAPES: ZoneShape[] = [
  { zone: "head", half: [0.13, 0.13, 0.13], ball: true },
  { zone: "torso", half: [0.22, 0.3, 0.13] },
  { zone: "arm", half: [0.07, 0.3, 0.07] },
  { zone: "arm", half: [0.07, 0.3, 0.07] },
  { zone: "leg", half: [0.09, 0.42, 0.09] },
  { zone: "leg", half: [0.09, 0.42, 0.09] },
];

export const LAYOUT: Layout = {
  stand: [
    [0, 1.66, 0],
    [0, 1.22, 0],
    [-0.3, 1.2, 0],
    [0.3, 1.2, 0],
    [-0.11, 0.45, 0],
    [0.11, 0.45, 0],
  ],
  crouch: [
    [0, 1.12, -0.12],
    [0, 0.72, -0.05],
    [-0.3, 0.72, -0.1],
    [0.3, 0.72, -0.1],
    [-0.11, 0.3, 0.05],
    [0.11, 0.3, 0.05],
  ],
  prone: [
    [0, 0.25, -0.8],
    [0, 0.17, -0.3],
    [-0.3, 0.14, -0.55],
    [0.3, 0.14, -0.55],
    [-0.11, 0.1, 0.45],
    [0.11, 0.1, 0.45],
  ],
};

/** Prone stance lies the long boxes along Z instead of Y. */
export function halfFor(shape: ZoneShape, stance: Stance): [number, number, number] {
  if (stance !== "prone" || shape.ball) return shape.half;
  const [x, y, z] = shape.half;
  return [x, z, y];
}

/**
 * Per-zone hit colliders on a kinematic body that follows a soldier.
 * Shared by the player soldier, squad AI and target dummies.
 */
export class Hitboxes {
  readonly body: RAPIER.RigidBody;
  private colliders: RAPIER.Collider[] = [];
  private stance: Stance = "stand";
  private quat = new THREE.Quaternion();
  private euler = new THREE.Euler();

  constructor(
    private world: World,
    owner: Damageable,
    position: THREE.Vector3Like,
  ) {
    this.body = world.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(position.x, position.y, position.z),
    );
    SHAPES.forEach((s, i) => {
      const [x, y, z] = LAYOUT.stand[i];
      const desc = s.ball ? RAPIER.ColliderDesc.ball(s.half[0]) : RAPIER.ColliderDesc.cuboid(...s.half);
      desc.setTranslation(x, y, z).setSensor(true).setCollisionGroups(GROUPS.hitbox);
      const c = world.physics.createCollider(desc, this.body);
      world.registerHitbox(c, { owner, zone: s.zone });
      this.colliders.push(c);
    });
  }

  setStance(stance: Stance) {
    if (stance === this.stance) return;
    this.stance = stance;
    SHAPES.forEach((s, i) => {
      const c = this.colliders[i];
      const [x, y, z] = LAYOUT[stance][i];
      c.setTranslationWrtParent({ x, y, z });
      if (!s.ball) {
        const [hx, hy, hz] = halfFor(s, stance);
        c.setHalfExtents({ x: hx, y: hy, z: hz });
      }
    });
  }

  /** Move to the given feet position and yaw for the next physics step. */
  follow(feet: THREE.Vector3Like, yaw: number) {
    this.body.setNextKinematicTranslation({ x: feet.x, y: feet.y, z: feet.z });
    this.quat.setFromEuler(this.euler.set(0, yaw, 0));
    this.body.setNextKinematicRotation(this.quat);
  }

  setEnabled(enabled: boolean) {
    for (const c of this.colliders) c.setEnabled(enabled);
  }

  dispose() {
    for (const c of this.colliders) this.world.unregisterHitbox(c);
    this.world.physics.removeRigidBody(this.body);
  }
}
