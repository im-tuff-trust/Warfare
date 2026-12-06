import * as THREE from "three";

/** One aircraft as the mid-air collision check sees it. */
export interface Flier {
  /** Where it was at the start of the tick, and is now. */
  before: THREE.Vector3;
  pos: THREE.Vector3;
  /** Collision radius (m): half the wingspan or rotor disc, scaled by BALANCE.ramming.reachMult. */
  reach: number;
  /** Built to ram (armoured nose): wins at a little less speed. */
  rammer: boolean;
}

const rel0 = new THREE.Vector3();
const relMove = new THREE.Vector3();

/**
 * Pairs that touched during the tick. Swept over the tick (closest approach of the two straight
 * paths), so fighters closing at 1,000 km/h can't skip through each other between ticks.
 */
export function sweptContacts(f: readonly Flier[]): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < f.length; a++) {
    const A = f[a];
    for (let b = a + 1; b < f.length; b++) {
      const B = f[b];
      const reach = A.reach + B.reach;
      // Cheap reject: too far apart at the end of the tick to have met during it.
      const moved = A.pos.distanceTo(A.before) + B.pos.distanceTo(B.before);
      if (A.pos.distanceToSquared(B.pos) > (reach + moved) ** 2) continue;
      rel0.copy(B.before).sub(A.before);
      relMove.copy(B.pos).sub(B.before).sub(A.pos).add(A.before);
      const t = Math.max(0, Math.min(1, -rel0.dot(relMove) / Math.max(1e-6, relMove.lengthSq())));
      if (rel0.addScaledVector(relMove, t).length() <= reach) out.push([a, b]);
    }
  }
  return out;
}

/**
 * Which of two colliding aircraft goes down (user request: one goes down, not both). A ramming
 * plane always wins against anything that isn't one (user request: it destroys any plane it rams).
 * Otherwise the slower one loses (two rammers count the same edge); at near-equal speeds a coin decides.
 */
export function collisionLoser(speedA: number, speedB: number, rammerA: boolean, rammerB: boolean, rammerEdge: number, tieMps: number, rand = Math.random): 0 | 1 {
  if (rammerA !== rammerB) return rammerA ? 1 : 0;
  const a = speedA / (rammerA ? rammerEdge : 1);
  const b = speedB / (rammerB ? rammerEdge : 1);
  if (Math.abs(a - b) < tieMps) return rand() < 0.5 ? 0 : 1;
  return a < b ? 0 : 1;
}
