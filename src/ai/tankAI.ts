import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";
import { ballisticDropAngle } from "../systems/ballistics";
import { emptyTankIntent, type Tank, type TankIntent } from "../systems/tank";
import { angleDiff, yawTo } from "./tactics";
import { concealmentOf, isMounted } from "./squadAI";

const DEG = Math.PI / 180;
const rand = ([a, b]: readonly number[]) => a + Math.random() * (b - a);

/**
 * An AI tank crew (README §9: enemy vehicles). The commander spots the nearest visible enemy,
 * the driver keeps the front armour toward it, and the gunner leads the target, settles his aim
 * and fires AP at armour and HE plus coax at infantry. Without a target the crew drive back to
 * their post (after a respawn at camp they come up from there) and watch their sector.
 * DESIGN-NOTE: crews don't hunt across the map; they advance at most `leashM` from their post
 * toward a target they lost, which keeps the test range readable.
 */
export class TankBrain {
  post = new THREE.Vector3();
  postYaw = 0;
  /** Waypoints to drive through before anything else (out of the camp). */
  private route: THREE.Vector3[] = [];
  /** Way out of the camp, applied again on every respawn. */
  exitRoute: THREE.Vector3[] = [];
  private target: Damageable | null = null;
  private visible = false;
  private lastSeen = new THREE.Vector3();
  private lastSeenAt = -1e9;
  private lastTargetPos = new THREE.Vector3();
  private targetVel = new THREE.Vector3();
  private acquiredAt = 0;
  private readyAt = 0;
  private thinkTimer = Math.random();
  private aimErr = new THREE.Vector2();
  private coaxBurst = 0;
  private coaxPause = 0;
  private stuck = 0;
  private reverseFor = 0;
  private detourSide = 1;
  private intent: TankIntent = emptyTankIntent();
  private tmp = new THREE.Vector3();
  private lastPos = new THREE.Vector3();

  constructor(
    readonly tank: Tank,
    private world: World,
    post: THREE.Vector3Like,
    postYaw: number,
  ) {
    this.setPost(post, postYaw);
  }

  setPost(post: THREE.Vector3Like, yaw: number) {
    this.post.set(post.x, 0, post.z);
    this.postYaw = yaw;
  }

  /** Forget everything (respawned). */
  reset() {
    this.route = this.exitRoute.map((p) => p.clone());
    this.target = null;
    this.visible = false;
    this.lastSeenAt = -1e9;
    this.stuck = this.reverseFor = 0;
    this.lastPos.copy(this.tank.position);
  }

  /** Current target (for tests / debugging). */
  get currentTarget(): Damageable | null {
    return this.target;
  }

  private eye(out: THREE.Vector3) {
    return this.tank.gunPivot(out).add(new THREE.Vector3(0, 0.4, 0));
  }

  private canSee(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const d = this.tmp.copy(to).sub(from);
    const dist = d.length();
    if (dist < 0.5) return true;
    d.divideScalar(dist);
    if (this.world.raycast(from, d, dist - 1, GROUPS.cameraQuery)) return false;
    return !this.world.smokeBlocks(from, to);
  }

  private think() {
    const T = BALANCE.tankAI;
    const t = this.tank;
    const eye = this.eye(new THREE.Vector3());
    const c = new THREE.Vector3();
    let best: Damageable | null = null;
    let bestScore = Infinity;
    const aa = t.def.aa;
    for (const d of this.world.allDamageables()) {
      if (d === t || d.team === t.team || !d.isAlive()) continue;
      if (d.isAircraft) {
        // SPAAG crews watch the sky: aircraft in range come first.
        const plane = d as Damageable & { state?: { onGround: boolean } };
        if (!aa || plane.state?.onGround) continue;
        const dist = d.centre(c).distanceTo(eye);
        if (dist > aa.rangeM || !this.canSee(eye, c)) continue;
        const score = dist * 0.15 * (d === this.target ? 0.7 : 1);
        if (score < bestScore) {
          bestScore = score;
          best = d;
        }
        continue;
      }
      // Soldiers riding in something are the vehicle's problem.
      if (!d.isVehicle && isMounted(d)) continue;
      const range = d.isVehicle ? T.armorRangeM : T.infantryRangeM * concealmentOf(d);
      if (d.aimPoint) d.aimPoint(c);
      else d.centre(c);
      const dist = c.distanceTo(eye);
      if (dist > range) continue;
      if (!this.canSee(eye, c)) continue;
      // Armour first (it is the threat), then whatever is closest; stick with the current target.
      // A tankette's machine guns can't hurt armour: it hunts infantry.
      const score = dist * (d.isVehicle ? (t.def.mg ? 6 : 0.5) : 1) * (d === this.target ? 0.7 : 1);
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    const now = this.world.time;
    if (best) {
      if (best !== this.target) {
        this.target = best;
        this.acquiredAt = now;
        this.readyAt = now + rand(T.reactionSec);
        this.aimErr.set(Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
        best.centre(this.lastTargetPos);
        this.targetVel.set(0, 0, 0);
      }
      this.visible = true;
      const p = best.centre(new THREE.Vector3());
      // Velocity estimate for leading, smoothed between looks (aircraft: read off its flight path).
      const flying = (best as Damageable & { velocity?: THREE.Vector3 }).velocity;
      const v = best.isAircraft && flying ? flying.clone() : p.clone().sub(this.lastTargetPos).multiplyScalar(T.thinkHz);
      this.targetVel.lerp(v, best.isAircraft ? 1 : 0.5);
      this.lastTargetPos.copy(p);
      this.lastSeen.copy(p);
      this.lastSeenAt = now;
    } else {
      this.visible = false;
      if (this.target && (!this.target.isAlive() || now - this.lastSeenAt > T.memorySec)) this.target = null;
    }
  }

  update(dt: number): TankIntent {
    const T = BALANCE.tankAI;
    const t = this.tank;
    const i = this.intent;
    Object.assign(i, emptyTankIntent());
    if (!t.alive || t.abandoned) return i;
    const now = this.world.time;
    // Ground covered since the last update (the tank moved between the two).
    const progress = Math.hypot(t.position.x - this.lastPos.x, t.position.z - this.lastPos.z) / Math.max(1e-4, dt);
    this.lastPos.copy(t.position);

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 1 / T.thinkHz;
      this.think();
    }
    if (this.target && !this.target.isAlive()) {
      this.target = null;
      this.visible = false;
    }

    // ── Driving ──
    let dest: THREE.Vector3 | null = null;
    let faceYaw: number | null = null;
    const toPost = Math.hypot(this.post.x - t.position.x, this.post.z - t.position.z);
    while (this.route.length && Math.hypot(this.route[0].x - t.position.x, this.route[0].z - t.position.z) < T.arriveM) this.route.shift();
    if (this.route.length) {
      // Leaving the camp: stay on the road out whatever is going on.
      dest = this.route[0];
    } else if (this.target?.isAircraft) {
      // Flak: stay at the post and let the turret do the work.
      if (toPost > T.arriveM) dest = this.post;
    } else if (this.target && this.visible) {
      faceYaw = yawTo(t.position, this.lastSeen);
      // Not at the post yet (just out of the camp): keep driving up while fighting.
      if (toPost > T.arriveM * 2) dest = this.post;
    } else if (this.target) {
      // Lost sight: push toward where it was, within the leash.
      const fromPost = Math.hypot(this.lastSeen.x - this.post.x, this.lastSeen.z - this.post.z);
      const k = fromPost > T.leashM ? T.leashM / fromPost : 1;
      dest = this.tmp.set(this.post.x + (this.lastSeen.x - this.post.x) * k, 0, this.post.z + (this.lastSeen.z - this.post.z) * k).clone();
    } else if (toPost > T.arriveM) {
      dest = this.post;
    } else {
      faceYaw = this.postYaw;
    }

    if (this.reverseFor > 0) {
      // Backing off an obstacle, turning as it goes.
      this.reverseFor -= dt;
      i.throttle = -1;
      i.steer = 0.8 * this.detourSide;
    } else if (dest && Math.hypot(dest.x - t.position.x, dest.z - t.position.z) > T.arriveM) {
      const want = yawTo(t.position, dest);
      const diff = angleDiff(want, t.hullYaw);
      i.steer = Math.max(-1, Math.min(1, -diff * 2));
      i.throttle = Math.abs(diff) < 0.6 ? 1 : Math.abs(diff) < 1.4 ? 0.3 : 0;
      // Stuck against something: reverse out. Judged by actual progress over the ground, not
      // the commanded speed (a light vehicle pinned against a wall keeps "speed" near 1 m/s).
      this.stuck = progress < 0.4 && i.throttle > 0 ? this.stuck + dt : 0;
      if (this.stuck > 2) {
        // Blocked (a wall, a tent, soldiers, another tank): back off and go round to one side,
        // alternating sides if it happens again.
        this.stuck = 0;
        this.reverseFor = 1.5;
        this.detourSide = -this.detourSide;
        const fwd = new THREE.Vector3(-Math.sin(t.hullYaw), 0, -Math.cos(t.hullYaw));
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        this.route.unshift(t.position.clone().addScaledVector(right, this.detourSide * 7).addScaledVector(fwd, 4).setY(0));
      }
    } else if (faceYaw !== null) {
      const diff = angleDiff(faceYaw, t.hullYaw);
      if (Math.abs(diff) > T.faceThreatDeg * DEG || (!this.target && Math.abs(diff) > 0.05)) i.steer = Math.max(-1, Math.min(1, -diff * 2));
    }

    // ── Gunnery ──
    if (!this.target) {
      // Watch the sector ahead of the post.
      i.aimYaw = this.postYaw;
      i.aimPitch = 0;
      return i;
    }
    const pivot = t.gunPivot(new THREE.Vector3());
    if (this.target.isAircraft && t.def.aa) return this.aimFlak(i, pivot, now);
    const isArmor = !!this.target.isVehicle;
    const kind = isArmor ? "AP" : t.ammo.HE > 0 || t.loadedAmmo === "HE" ? "HE" : "AP";
    if (t.selectedAmmo !== kind && t.ammo[kind] > 0) i.selectAmmo = kind;
    const shell = t.shell(t.loadedAmmo ?? kind);
    const aim = this.visible ? (this.target.aimPoint ? this.target.aimPoint(new THREE.Vector3()) : this.target.centre(new THREE.Vector3())) : this.lastSeen.clone();
    // HE at infantry: aim at their feet so the burst catches them.
    if (!isArmor && !t.def.mg) aim.y = Math.max(0.1, aim.y - 0.8);
    const dist = Math.max(1, aim.distanceTo(pivot));
    const tof = dist / shell.muzzleVelocity;
    if (this.visible) aim.addScaledVector(this.targetVel, tof);
    const flat = Math.hypot(aim.x - pivot.x, aim.z - pivot.z);
    const settle = Math.min(1, (now - this.acquiredAt) / T.aimSettleSec);
    const err = ((T.aimErrorStartDeg + (T.aimErrorMinDeg - T.aimErrorStartDeg) * settle) * DEG) / Math.max(0.3, this.world.morale(t.team));
    i.aimYaw = yawTo(pivot, aim) + this.aimErr.x * err;
    i.aimPitch = Math.atan2(aim.y - pivot.y, flat) + ballisticDropAngle(flat, shell.muzzleVelocity) + this.aimErr.y * err * 0.6;

    if (!this.visible || now < this.readyAt) return i;
    const gunDir = t.gunDirection(new THREE.Vector3());
    const gunYaw = Math.atan2(-gunDir.x, -gunDir.z);
    const gunPitch = Math.asin(Math.max(-1, Math.min(1, gunDir.y)));
    const off = Math.hypot(angleDiff(gunYaw, i.aimYaw), gunPitch - i.aimPitch);
    if (off < T.fireConeDeg * DEG && t.loadedAmmo && !this.friendlyInLine(pivot, gunDir, dist)) i.fireMain = true;

    // Coax bursts at infantry.
    if (!isArmor && dist < T.coaxRangeM && off < T.coaxConeDeg * DEG) {
      if (this.coaxBurst > 0) {
        this.coaxBurst -= dt;
        i.fireCoax = true;
      } else {
        this.coaxPause -= dt;
        if (this.coaxPause <= 0) {
          this.coaxBurst = rand(T.coaxBurstSec);
          this.coaxPause = rand(T.coaxPauseSec);
        }
      }
    }
    return i;
  }

  /**
   * Flak at an aircraft: lead it by the round's time of flight (iterated, with the drop), keep
   * the gun on and fire while it's in range. The proximity fuze forgives near misses.
   */
  private aimFlak(i: TankIntent, pivot: THREE.Vector3, now: number): TankIntent {
    const t = this.tank;
    const a = t.def.aa!;
    if (t.selectedAmmo !== "HE" && t.ammo.HE > 0) i.selectAmmo = "HE";
    const mv = t.shell("HE").muzzleVelocity;
    const target = this.target!.centre(new THREE.Vector3());
    const aim = target.clone();
    let tof = 0;
    for (let k = 0; k < 3; k++) {
      tof = aim.distanceTo(pivot) / mv;
      aim.copy(target).addScaledVector(this.targetVel, tof);
      aim.y += 0.5 * -BALANCE.physics.gravity * BALANCE.tank.shellGravityMult * tof * tof;
    }
    const settle = Math.min(1, (now - this.acquiredAt) / BALANCE.tankAI.aimSettleSec);
    const err = (BALANCE.tankAI.aaAimErrorDeg * (2 - settle) * DEG) / Math.max(0.3, this.world.morale(t.team));
    const flat = Math.hypot(aim.x - pivot.x, aim.z - pivot.z);
    i.aimYaw = yawTo(pivot, aim) + this.aimErr.x * err;
    i.aimPitch = Math.atan2(aim.y - pivot.y, flat) + this.aimErr.y * err;
    if (!this.visible || now < this.readyAt) return i;
    const gunDir = t.gunDirection(new THREE.Vector3());
    const off = Math.hypot(angleDiff(Math.atan2(-gunDir.x, -gunDir.z), i.aimYaw), Math.asin(Math.max(-1, Math.min(1, gunDir.y))) - i.aimPitch);
    if (off < BALANCE.tankAI.aaFireConeDeg * DEG && tof < a.fuseSec * 1.1) i.fireMain = true;
    return i;
  }

  /** Don't put a shell through our own side. */
  private friendlyInLine(from: THREE.Vector3, dir: THREE.Vector3, dist: number): boolean {
    const hit = this.world.raycast(from.clone().addScaledVector(dir, 2), dir, Math.min(dist, 400), GROUPS.bulletQuery, { owner: this.tank });
    const owner = hit?.hitbox?.owner;
    return !!owner && owner !== this.target && owner.team === this.tank.team;
  }
}
