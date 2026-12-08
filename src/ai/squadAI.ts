import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";
import type { Stance } from "../core/store";
import { emptyIntent, type Soldier, type SoldierIntent } from "../systems/infantry";
import {
  angleDiff,
  findCover,
  wedgeSlotPosition,
  worldToLocalMove,
  yawTo,
  type CoverBox,
  type CoverSpot,
  type OrderType,
  type Vec2,
} from "./tactics";

export interface Order {
  type: OrderType;
  /** Hold / Rush destination, or Fire area target. */
  point?: THREE.Vector3;
  /** Fire order on a specific enemy. */
  target?: Damageable;
  issuedAt: number;
}

/** Everything a squad brain may look at. Built once per tick by the Squad. */
export interface SquadContext {
  world: World;
  leader: Soldier;
  cover: readonly CoverBox[];
  /** Cover spots already claimed by other members. */
  claimedCover: Map<Soldier, CoverSpot>;
  callout: (s: Soldier, text: string) => void;
}

const DEG = Math.PI / 180;
const rand = ([a, b]: readonly number[]) => a + Math.random() * (b - a);

/**
 * Utility-style state machine driving one AI squad member (README §9: friendly squad member).
 * Runs perception at BALANCE.ai.thinkHz and steering/aiming every tick.
 */
/** Detection-range multiplier for a target (camouflaged, prone, still soldiers are harder to see). */
export function concealmentOf(d: Damageable): number {
  const f = (d as Damageable & { concealment?: () => number }).concealment;
  return f ? f.call(d) : 1;
}

export class SoldierBrain {
  order: Order = { type: "follow", issuedAt: 0 };
  /** Wedge slot index for Follow. */
  slot = 0;
  private target: Damageable | null = null;
  private targetPoint = new THREE.Vector3();
  private targetVisible = false;
  /** A squadmate is between us and the target: hold fire. */
  private friendlyInLine = false;
  private targetAcquiredAt = 0;
  private thinkTimer = Math.random() / BALANCE.ai.thinkHz;
  private cover: CoverSpot | null = null;
  private selfCoverUntil = 0;
  private holdPoint = new THREE.Vector3();
  private fireTimer = 0;
  private triggerHeld = 0;
  private aimError = new THREE.Vector2();
  private stuckTimer = 0;
  private lastPos = new THREE.Vector3();
  private detourUntil = 0;
  private detourSign = 1;
  private yaw = 0;
  private pitch = 0;
  private arrived = false;
  private intent: SoldierIntent = emptyIntent();
  /** A grenade throw decided at the last think (velocity), thrown this tick. */
  private pendingThrow: THREE.Vector3 | null = null;
  private nextGrenadeAt = 5 + Math.random() * 10;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(readonly soldier: Soldier) {
    this.yaw = soldier.yaw;
    this.holdPoint.copy(soldier.position);
  }

  setOrder(order: Order, ctx: SquadContext) {
    this.order = order;
    this.arrived = false;
    this.cover = null;
    ctx.claimedCover.delete(this.soldier);
    this.selfCoverUntil = 0;
    if (order.type === "hold") this.holdPoint.copy(order.point ?? this.soldier.position);
    if (order.type === "takeCover") this.seekCover(ctx);
    if (order.type === "fire" && order.target) this.target = order.target;
  }

  /** Re-sync aim after the player hands this soldier back to AI. */
  resumeFrom(yaw: number, pitch: number) {
    this.yaw = yaw;
    this.pitch = pitch;
    this.lastPos.copy(this.soldier.position);
  }

  /** This side's morale (from the chain of command): low morale, poor aim. */
  private morale = 1;

  update(dt: number, ctx: SquadContext): SoldierIntent {
    this.morale = ctx.world.morale(this.soldier.team);
    const s = this.soldier;
    const i = this.intent;
    Object.assign(i, emptyIntent());
    const now = ctx.world.time;

    // ── Perception (throttled) ──
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 1 / BALANCE.ai.thinkHz;
      this.think(ctx);
    }

    // ── Movement goal by order ──
    let dest: THREE.Vector3 | null = null;
    let sprint = false;
    let stance: Stance = "stand";
    const engaging = this.target !== null && this.targetVisible;
    const inSelfCover = now < this.selfCoverUntil && this.cover !== null;

    switch (this.order.type) {
      case "follow": {
        const p = wedgeSlotPosition({ x: ctx.leader.position.x, z: ctx.leader.position.z }, ctx.leader.yaw, this.slot);
        dest = this.tmp.set(p.x, s.position.y, p.z);
        const dist = Math.hypot(p.x - s.position.x, p.z - s.position.z);
        sprint = dist > BALANCE.ai.followSprintDistM && !engaging;
        if (dist < 2.5 && engaging) dest = null; // in formation: stop and shoot
        stance = ctx.leader.stance === "prone" ? "prone" : ctx.leader.stance === "crouch" || engaging ? "crouch" : "stand";
        break;
      }
      case "hold": {
        dest = this.holdPoint;
        stance = engaging ? "crouch" : "stand";
        break;
      }
      case "takeCover": {
        if (!this.cover) this.seekCover(ctx);
        if (this.cover) {
          dest = this.tmp.set(this.cover.x, s.position.y, this.cover.z);
          const d = Math.hypot(this.cover.x - s.position.x, this.cover.z - s.position.z);
          sprint = d > 3;
          stance = d < 1.5 ? (this.cover.height < 1.1 ? "prone" : "crouch") : "stand";
        } else {
          stance = "prone";
        }
        break;
      }
      case "fire": {
        dest = null;
        stance = "crouch";
        break;
      }
      case "rush": {
        dest = this.order.point ?? null;
        // Rush: sprint flat out unless there's someone to shoot, then run-and-gun.
        sprint = !engaging;
        stance = "stand";
        if (dest && Math.hypot(dest.x - s.position.x, dest.z - s.position.z) < BALANCE.ai.arriveRadiusM * 2) {
          // Arrived: hold here.
          this.order = { type: "hold", point: dest.clone(), issuedAt: now };
          this.holdPoint.copy(dest);
        }
        break;
      }
    }

    // Heavy suppression: dive into cover on our own (except while rushing).
    if (inSelfCover && this.order.type !== "rush" && this.order.type !== "takeCover" && this.cover) {
      dest = this.tmp.set(this.cover.x, s.position.y, this.cover.z);
      const d = Math.hypot(this.cover.x - s.position.x, this.cover.z - s.position.z);
      sprint = d > 3;
      stance = d < 1.5 ? (this.cover.height < 1.1 ? "prone" : "crouch") : "stand";
    }

    // ── Steering ──
    let moveDir: Vec2 | null = null;
    if (dest) {
      const dx = dest.x - s.position.x;
      const dz = dest.z - s.position.z;
      const dist = Math.hypot(dx, dz);
      const arrive = this.arrived ? BALANCE.ai.arriveRadiusM * 1.8 : BALANCE.ai.arriveRadiusM;
      this.arrived = dist < arrive;
      if (!this.arrived) moveDir = this.steer(ctx, { x: dx / dist, z: dz / dist }, Math.min(dist, 2.5), now, dt);
    }
    if (moveDir && stance === "prone") stance = "crouch";
    if (sprint) stance = "stand";

    // ── Facing & aiming ──
    let wantYaw = this.yaw;
    let wantPitch = 0;
    const eye = s.eye(this.tmp2);
    const aimAt = this.aimPoint(now);
    if (aimAt && !(sprint && moveDir)) {
      wantYaw = yawTo({ x: eye.x, z: eye.z }, { x: aimAt.x, z: aimAt.z });
      const horiz = Math.hypot(aimAt.x - eye.x, aimAt.z - eye.z);
      wantPitch = Math.atan2(aimAt.y - eye.y, horiz);
      wantYaw += this.aimError.x * DEG;
      wantPitch += this.aimError.y * DEG;
    } else if (moveDir) {
      wantYaw = yawTo({ x: 0, z: 0 }, moveDir);
    } else if (s.lastThreatTime > now - 6) {
      wantYaw = yawTo({ x: s.position.x, z: s.position.z }, { x: s.lastThreat.x, z: s.lastThreat.z });
    } else if (this.order.type === "follow") {
      wantYaw = ctx.leader.yaw;
    }
    const maxTurn = BALANCE.ai.turnRateRadPerSec * dt;
    const dy = angleDiff(wantYaw, this.yaw);
    this.yaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
    this.pitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - this.pitch));

    i.yaw = this.yaw;
    i.pitch = this.pitch;
    if (moveDir) {
      const m = worldToLocalMove(moveDir, this.yaw);
      i.moveX = m.moveX;
      i.moveZ = m.moveZ;
    }
    i.sprint = sprint && !!moveDir;
    i.stance = stance;

    // ── Trigger discipline ──
    const aligned = Math.abs(dy) < 4 * DEG;
    const canShoot = aimAt !== null && aligned && !i.sprint && !this.friendlyInLine && now - this.targetAcquiredAt > rand(BALANCE.ai.reactionSec) * 0.5;
    i.aim = aimAt !== null && !moveDir;
    i.trigger = canShoot && this.pullTrigger(dt);

    if (this.pendingThrow) {
      i.grenade = "frag";
      i.throwDir = this.pendingThrow;
      this.pendingThrow = null;
    }

    // Reload when idle and the magazine is low.
    const w = s.weapon;
    if (!engaging && !w.reloading && w.mag < w.def.magazine * 0.5 && w.reserve > 0) {
      i.reload = true;
      if (Math.random() < 0.3) ctx.callout(s, s.nation.callouts.reloading);
    }
    return i;
  }

  /**
   * Lob a frag at an enemy soldier 10–30 m off now and then (not when our own men are near
   * where it will land). Low arc, aimed a little short for the roll.
   */
  private considerGrenade(ctx: SquadContext) {
    const G = BALANCE.grenades;
    const s = this.soldier;
    const t = this.target;
    const now = ctx.world.time;
    if (!t || !this.targetVisible || s.grenades.frag <= 0 || now < this.nextGrenadeAt || t.isVehicle || t.isAircraft) return;
    if (Math.random() >= G.aiChancePerThink) return;
    const at = t.centre(this.tmp2).clone();
    const eye = s.eye(new THREE.Vector3());
    const dx = at.x - eye.x;
    const dz = at.z - eye.z;
    const dist = Math.hypot(dx, dz);
    if (dist < G.aiMinRangeM || dist > G.aiMaxRangeM) return;
    for (const d of ctx.world.allDamageables()) {
      if (d.team !== s.team || d === s || !d.isAlive()) continue;
      if (d.centre(this.tmp).distanceTo(at) < G.aiFriendlyClearM) return;
    }
    this.nextGrenadeAt = now + G.aiCooldownSec * (0.7 + Math.random() * 0.6);
    const d = dist * 0.85;
    const h = at.y - 0.8 - eye.y;
    const v = G.throwSpeed * (s.stance === "prone" ? G.proneSpeedMult : 1);
    const g = -BALANCE.physics.gravity;
    const disc = v ** 4 - g * (g * d * d + 2 * h * v * v);
    const angle = disc < 0 ? Math.PI / 4 : Math.atan((v * v - Math.sqrt(disc)) / (g * d));
    const k = Math.cos(angle) / dist;
    this.pendingThrow = new THREE.Vector3(dx * k, Math.sin(angle), dz * k).multiplyScalar(v);
    ctx.callout(s, "Grenade!");
  }

  /** Where we're aiming this tick, or null. */
  private aimPoint(now: number): THREE.Vector3 | null {
    if (this.target && this.targetVisible) return this.targetPoint;
    if (this.order.type === "fire" && this.order.point && !this.order.target && now - this.order.issuedAt < BALANCE.ai.areaFireSec) {
      return this.order.point;
    }
    return null;
  }

  private pullTrigger(dt: number): boolean {
    const def = this.soldier.weapon.def;
    this.fireTimer -= dt;
    if (def.fireMode === "auto") {
      if (this.triggerHeld > 0) {
        this.triggerHeld -= dt;
        if (this.triggerHeld <= 0) this.fireTimer = rand(BALANCE.ai.burstPauseSec);
        return true;
      }
      if (this.fireTimer <= 0) {
        this.triggerHeld = rand(BALANCE.ai.burstSec);
        this.newAimError();
        return true;
      }
      return false;
    }
    if (this.fireTimer <= 0) {
      this.fireTimer = 60 / def.rpm + rand(BALANCE.ai.semiExtraDelaySec) + (this.soldier.role.ai?.shotDelaySec ?? 0);
      this.newAimError();
      return true;
    }
    return false;
  }

  private newAimError() {
    const A = BALANCE.ai;
    // Error shrinks the longer we've tracked the target; suppression makes it worse.
    const tracked = Math.min(1, Math.max(0, this.trackedFor / A.aimSettleSec));
    const err = (A.aimErrorStartDeg + (A.aimErrorMinDeg - A.aimErrorStartDeg) * tracked) * (1 + this.soldier.suppression * 2) * (this.soldier.role.ai?.aimMult ?? 1) / Math.max(0.3, this.morale);
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * err;
    this.aimError.set(Math.cos(a) * r, Math.sin(a) * r);
  }

  private trackedFor = 0;

  private think(ctx: SquadContext) {
    const s = this.soldier;
    const now = ctx.world.time;
    const prevTarget = this.target;

    // Forced target from a Fire order.
    if (this.order.type === "fire" && this.order.target) {
      if (this.order.target.isAlive()) this.target = this.order.target;
      else this.order = { type: "fire", issuedAt: now }; // target dead → fire at will
    }

    if (!(this.order.type === "fire" && this.order.target)) {
      this.target = this.pickTarget(ctx);
    }
    // Marksmen lie down to shoot.
    if ((this.target || this.order.type === "hold") && s.role.ai?.prone && s.stance !== "prone") s.forceStance("prone");
    if (this.target) {
      const p = this.visiblePoint(ctx, this.target);
      this.targetVisible = p !== null;
      if (p) this.targetPoint.copy(p);
    } else {
      this.targetVisible = false;
    }
    this.friendlyInLine = false;
    const aimAt = this.aimPoint(now);
    if (aimAt) {
      const eye = s.eye(new THREE.Vector3());
      const dir = aimAt.clone().sub(eye);
      const dist = dir.length();
      const hit = ctx.world.raycast(eye, dir.divideScalar(dist), dist, GROUPS.bulletQuery, { owner: s });
      this.friendlyInLine = !!hit?.hitbox && hit.hitbox.owner.team === s.team;
    }
    this.considerGrenade(ctx);
    if (this.target !== prevTarget) {
      this.targetAcquiredAt = now;
      this.trackedFor = 0;
    } else if (this.targetVisible) {
      this.trackedFor += 1 / BALANCE.ai.thinkHz;
    }

    // Suppressed → find cover by ourselves for a while.
    if (
      s.suppression > BALANCE.ai.suppressionCoverThreshold &&
      now >= this.selfCoverUntil &&
      this.order.type !== "rush" &&
      this.order.type !== "takeCover"
    ) {
      this.seekCover(ctx);
      if (this.cover) {
        this.selfCoverUntil = now + BALANCE.ai.selfCoverSec;
        ctx.callout(s, s.nation.callouts.takeCover);
      }
    }
    if (this.order.type !== "takeCover" && now >= this.selfCoverUntil && this.cover) {
      this.cover = null;
      ctx.claimedCover.delete(s);
    }
  }

  private pickTarget(ctx: SquadContext): Damageable | null {
    const s = this.soldier;
    const range = s.role.ai?.engageRangeM ?? BALANCE.ai.spotRangeM * s.role.spotRangeMult;
    const engageRange = this.order.type === "fire" || s.role.ai ? range : Math.min(range, s.weapon.def.effectiveRangeM * BALANCE.ai.engageRangeMult);
    let best: Damageable | null = null;
    let bestD = Infinity;
    const c = new THREE.Vector3();
    // Rain, fog and darkness shorten the range men pick each other out at (flares light it up).
    const seeM = engageRange * ctx.world.visibilityAt(s.position);
    for (const d of ctx.world.allDamageables()) {
      // The wounded lying helpless aren't worth a round while others are fighting.
      if (d.team === s.team || !d.isAlive() || d.isVehicle || isMounted(d) || ((d as { downed?: number }).downed ?? 0) > 0) continue;
      const dist = d.centre(c).distanceTo(s.position);
      if (dist > Math.min(engageRange * concealmentOf(d), seeM * (d.isVehicle ? 1.5 : 1)) || dist >= bestD) continue;
      // Keep current target if still visible (prevents flicking).
      if (!this.visiblePoint(ctx, d)) continue;
      best = d;
      bestD = dist;
    }
    if (this.target && this.target.isAlive() && !((this.target as { downed?: number }).downed ?? 0) && best !== this.target) {
      const cur = this.target.centre(c).distanceTo(s.position);
      if (cur < engageRange && cur < bestD * 1.3 && this.visiblePoint(ctx, this.target)) return this.target;
    }
    return best;
  }

  /** A visible point on the target (centre, then head height), or null. */
  private visiblePoint(ctx: SquadContext, d: Damageable): THREE.Vector3 | null {
    const eye = this.soldier.eye(new THREE.Vector3());
    const c = d.centre(new THREE.Vector3());
    for (const lift of [0, 0.45]) {
      const p = c.clone();
      p.y += lift;
      const dir = p.clone().sub(eye);
      const dist = dir.length();
      dir.divideScalar(dist);
      const hit = ctx.world.raycast(eye, dir, dist - 0.3, GROUPS.cameraQuery);
      if (!hit) return p;
    }
    return null;
  }

  private seekCover(ctx: SquadContext) {
    const s = this.soldier;
    const threat = this.threatDirection(ctx);
    const occupied = [...ctx.claimedCover.entries()].filter(([k]) => k !== s).map(([, v]) => v);
    const spot = findCover({ x: s.position.x, z: s.position.z }, threat, ctx.cover, BALANCE.ai.coverSearchRadiusM, occupied);
    this.cover = spot;
    if (spot) ctx.claimedCover.set(s, spot);
    else ctx.claimedCover.delete(s);
  }

  /** Direction toward the known threat, or the leader's facing if none is known. */
  private threatDirection(ctx: SquadContext): Vec2 {
    const s = this.soldier;
    if (this.target) {
      const c = this.target.centre(new THREE.Vector3());
      return { x: c.x - s.position.x, z: c.z - s.position.z };
    }
    if (s.lastThreatTime > ctx.world.time - 15) {
      return { x: s.lastThreat.x - s.position.x, z: s.lastThreat.z - s.position.z };
    }
    if (ctx.leader.lastThreatTime > ctx.world.time - 15) {
      return { x: ctx.leader.lastThreat.x - s.position.x, z: ctx.leader.lastThreat.z - s.position.z };
    }
    return { x: -Math.sin(ctx.leader.yaw), z: -Math.cos(ctx.leader.yaw) };
  }

  /**
   * Simple local steering (no navmesh until M10): probe ahead at knee height and turn away from
   * obstacles; take a sideways detour if stuck.
   */
  private steer(ctx: SquadContext, dir: Vec2, probe: number, now: number, dt: number): Vec2 {
    const s = this.soldier;
    // Stuck detection.
    const moved = Math.hypot(s.position.x - this.lastPos.x, s.position.z - this.lastPos.z);
    this.lastPos.copy(s.position);
    if (moved < 0.4 * dt) this.stuckTimer += dt;
    else this.stuckTimer = Math.max(0, this.stuckTimer - dt);
    if (this.stuckTimer > 0.8) {
      this.stuckTimer = 0;
      this.detourUntil = now + 1.0;
      this.detourSign = Math.random() < 0.5 ? -1 : 1;
    }
    if (now < this.detourUntil) {
      const a = this.detourSign * (Math.PI / 2);
      return rotate(dir, a * 0.8);
    }
    const origin = new THREE.Vector3(s.position.x, s.position.y + 0.5, s.position.z);
    for (const a of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
      const d = rotate(dir, a);
      const hit = ctx.world.raycast(origin, new THREE.Vector3(d.x, 0, d.z), probe, GROUPS.cameraQuery);
      if (!hit) return d;
    }
    return dir;
  }
}

function rotate(v: Vec2, a: number): Vec2 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.z * s, z: v.x * s + v.z * c };
}

/** Soldiers riding inside a vehicle aren't valid small-arms targets. */
export function isMounted(d: Damageable): boolean {
  return "vehicle" in d && (d as { vehicle: unknown }).vehicle !== null;
}
