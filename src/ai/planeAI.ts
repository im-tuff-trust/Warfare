import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { Damageable, World } from "../core/World";
import { forwardOf, mouseAimControls } from "../systems/flight";
import { emptyPlaneIntent, type Plane, type PlaneIntent } from "../systems/plane";
import { concealmentOf, isMounted } from "./squadAI";

const DEG = Math.PI / 180;
const rand = ([a, b]: readonly number[]) => a + Math.random() * (b - a);

type Mode = "patrol" | "intercept" | "approach" | "dive" | "egress";

/**
 * An AI pilot (README §9: enemy aircraft). Fighters go after any airborne enemy plane nearby
 * (the player's fighter, or a transport full of paratroopers); otherwise they patrol and every so
 * often make a diving attack on something on the ground: guns, rockets and bombs, released on a
 * proper ballistic solution, then pull out low and climb away.
 */
export class PlaneBrain {
  mode: Mode = "patrol";
  /** Escorting a formation: stay with it (no ground-attack runs). */
  escort = false;
  private target: Damageable | null = null;
  private lastTargetPos = new THREE.Vector3();
  private targetVel = new THREE.Vector3();
  private thinkTimer = Math.random();
  private nextRunIn = rand(BALANCE.planeAI.firstRunSec);
  private egressFor = 0;
  private intent: PlaneIntent = emptyPlaneIntent();

  constructor(
    readonly plane: Plane,
    private world: World,
    /** Patrol circle: centre (x, alt, z) and radius. */
    private patrol: { centre: THREE.Vector3; radius: number },
  ) {}

  reset() {
    this.mode = "patrol";
    this.target = null;
    this.nextRunIn = rand(BALANCE.planeAI.runIntervalSec);
  }

  private pickAir(): Damageable | null {
    const P = BALANCE.planeAI;
    const me = this.plane.state.pos;
    let best: Damageable | null = null;
    let bestD: number = P.interceptRangeM;
    const c = new THREE.Vector3();
    for (const d of this.world.allDamageables()) {
      if (d.team === this.plane.team || !d.isAlive()) continue;
      // Anyone hanging under a parachute or in free fall (bailed-out pilots, paratroopers) is
      // fair game too; planes come first.
      const chute = (d as Damageable & { chute?: string }).chute;
      const vehicle = (d as Damageable & { vehicle?: unknown }).vehicle;
      if (!d.isAircraft && !(chute && chute !== "none" && !vehicle)) continue;
      if (d.isAircraft) {
        const p = d as Plane;
        if (p.state?.onGround || p.lost) continue;
      }
      const dist = d.centre(c).distanceTo(me) * (d.isAircraft ? 1 : 1.3);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  }

  private pickGround(): Damageable | null {
    const P = BALANCE.planeAI;
    const c = this.patrol.centre;
    const v = new THREE.Vector3();
    let best: Damageable | null = null;
    let bestScore = Infinity;
    for (const d of this.world.allDamageables()) {
      if (d.isAircraft || d.team === this.plane.team || !d.isAlive()) continue;
      if (!d.isVehicle && isMounted(d)) continue;
      d.centre(v);
      const dist = Math.hypot(v.x - c.x, v.z - c.z);
      if (dist > P.groundSearchM) continue;
      // Well-hidden soldiers aren't seen from the air.
      if (!d.isVehicle && concealmentOf(d) < 0.5) continue;
      // Armour is worth the run; otherwise anyone, nearer the patrol area first. Some randomness
      // so it isn't always the same man.
      const score = dist * (d.isVehicle ? 0.4 : 1) * (0.7 + Math.random() * 0.6);
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  private think() {
    const air = this.pickAir();
    if (air) {
      if (this.target !== air) this.setTarget(air);
      if (this.mode !== "egress") this.mode = "intercept";
      return;
    }
    if (this.mode === "intercept") this.mode = "patrol";
    if (this.target && !this.target.isAlive()) this.target = null;
  }

  private setTarget(t: Damageable) {
    this.target = t;
    t.centre(this.lastTargetPos);
    this.targetVel.set(0, 0, 0);
  }

  update(dt: number): PlaneIntent {
    const P = BALANCE.planeAI;
    const p = this.plane;
    const i = this.intent;
    Object.assign(i, emptyPlaneIntent());
    if (!p.alive || p.lost || p.occupant) return i;
    // Pilot dead: nobody flying.
    if (p.health.pilot <= 0) return i;
    const st = p.state;
    const pos = st.pos;
    i.throttle = st.throttle < 0.95 ? 1 : 0;

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 0.4;
      this.think();
      if (this.target) {
        const c = this.target.centre(new THREE.Vector3());
        const v = c.clone().sub(this.lastTargetPos).divideScalar(0.4);
        if (v.length() < 400) this.targetVel.lerp(v, 0.5);
        this.lastTargetPos.copy(c);
      }
    }

    let aim: THREE.Vector3;
    const fwd = forwardOf(st.quat);
    const tgt = this.target?.isAlive() ? this.target.centre(new THREE.Vector3()) : null;

    switch (this.mode) {
      case "patrol": {
        this.nextRunIn -= dt;
        if (this.nextRunIn <= 0 && !this.escort) {
          const g = this.pickGround();
          if (g) {
            this.setTarget(g);
            this.mode = "approach";
          } else this.nextRunIn = 5;
        }
        const c = this.patrol.centre;
        const a = Math.atan2(pos.z - c.z, pos.x - c.x) + 0.45;
        aim = new THREE.Vector3(c.x + Math.cos(a) * this.patrol.radius, c.y, c.z + Math.sin(a) * this.patrol.radius);
        break;
      }
      case "intercept": {
        if (!tgt) {
          this.mode = "patrol";
          aim = pos.clone().addScaledVector(fwd, 100);
          break;
        }
        const dist = tgt.distanceTo(pos);
        // A ramming plane flies at where the target will be when they meet, full throttle, and
        // doesn't break off (README §5). Everyone else leads by the bullets' time of flight.
        const ramming = p.def.rammer && !!this.target?.isAircraft;
        const closing = Math.max(30, st.speed - this.targetVel.dot(fwd) * 0.5);
        const tof = ramming ? Math.min(6, dist / closing) : dist / (P.bulletSpeed + st.speed * 0.5);
        aim = tgt.clone().addScaledVector(this.targetVel, tof);
        const off = fwd.angleTo(aim.clone().sub(pos));
        i.fireGuns = dist < P.gunRangeM && off < P.gunConeDeg * DEG;
        if (ramming) i.throttle = 1;
        // Overshooting head-on: break off and come round again.
        if (dist < 60 && !ramming) {
          this.mode = "egress";
          this.egressFor = 3;
        }
        break;
      }
      case "approach": {
        if (!tgt) {
          this.reset();
          aim = pos.clone().addScaledVector(fwd, 100);
          break;
        }
        // Get above and short of the target, then roll in.
        const flat = Math.hypot(tgt.x - pos.x, tgt.z - pos.z);
        aim = new THREE.Vector3(tgt.x, P.attackAltM, tgt.z);
        if (flat < P.rollInM && pos.y > P.attackAltM * 0.7) this.mode = "dive";
        break;
      }
      case "dive": {
        if (!tgt) {
          this.mode = "egress";
          this.egressFor = 6;
          aim = pos.clone().addScaledVector(fwd, 100);
          break;
        }
        const dist = tgt.distanceTo(pos);
        const tof = dist / (P.bulletSpeed + st.speed);
        aim = tgt.clone().addScaledVector(this.targetVel, tof);
        const off = fwd.angleTo(aim.clone().sub(pos));
        i.fireGuns = dist < P.strafeRangeM && off < P.gunConeDeg * 1.5 * DEG;
        i.fireRockets = !!this.target?.isVehicle && dist < P.rocketRangeM && off < P.gunConeDeg * DEG;
        // Bombs: release when the bomb's free-fall impact point lands on the target.
        if (p.bombs.length > 0) {
          const h = pos.y - tgt.y;
          const vy = p.velocity.y;
          const g = -BALANCE.physics.gravity;
          const t = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, h))) / g;
          const ix = pos.x + p.velocity.x * t;
          const iz = pos.z + p.velocity.z * t;
          if (Math.hypot(ix - tgt.x, iz - tgt.z) < P.bombReleaseErrM) i.dropBomb = true;
        }
        if (pos.y - tgt.y < P.pullOutAltM || dist < P.breakOffM) {
          this.mode = "egress";
          this.egressFor = rand(P.egressSec);
        }
        break;
      }
      case "egress": {
        // Climb away along the current heading.
        this.egressFor -= dt;
        const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
        aim = pos.clone().addScaledVector(flat, 400).setY(Math.min(Math.max(pos.y + 150, P.attackAltM), Math.max(P.attackAltM, this.patrol.centre.y + 250)));
        if (this.egressFor <= 0) {
          this.mode = "patrol";
          this.target = null;
          this.nextRunIn = rand(P.runIntervalSec);
        }
        break;
      }
    }

    // Never fly into the ground.
    const floor = this.world.terrainHeight(pos.x, pos.z) + P.floorAltM;
    if (pos.y < floor && fwd.y < 0.2) aim = pos.clone().addScaledVector(new THREE.Vector3(fwd.x, 0, fwd.z).normalize(), 100).setY(pos.y + 120);

    const c = mouseAimControls(st.quat, aim.sub(pos));
    i.pitch = c.pitch;
    i.roll = c.roll;
    i.yaw = c.yaw;
    return i;
  }
}
