import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { GROUPS, type Damageable, type World } from "../core/World";
import { heliOf } from "../data/helicopters";
import type { NationId } from "../data/nations";
import type { Effects } from "../render/effects";
import type { Combat } from "./combat";
import { emptyHeliIntent, Helicopter, HELI_SEATS, type HeliIntent, type HeliSeat } from "./helicopter";
import type { Soldier } from "./infantry";

type RescuePhase = "inbound" | "waiting" | "outbound" | "leaving";

/**
 * Helicopter operations: the player's helicopter (deploy option: crew of three, optionally a
 * squad of paratroopers in the back that can be dropped) and the rescue call (an AI-flown
 * helicopter that lands by you, picks you and your men up and flies you back to camp).
 */
export class HeliOps {
  /** The player's own helicopter (deploy option). */
  heli: Helicopter | null = null;
  rescue: { heli: Helicopter; phase: RescuePhase; waitLeft: number; pickup: THREE.Vector3; home: THREE.Vector3; leaveIn: number } | null = null;
  private rescueReadyAt = 0;
  private dropQueue: { s: Soldier; at: number }[] = [];
  private aiScan = 0;
  private aiTarget: Damageable | null = null;
  feed: (text: string) => void = () => {};
  /** Where an AI pilot should take the fight with no target in sight (set by the Game). */
  goal?: (team: number) => THREE.Vector3 | null;
  /** A passenger just got out (dropped, hopped out or unloaded). */
  onDropped?: (s: Soldier, h: Helicopter) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    /** Friendly helipad (next to the camp). */
    private pad: { pos: THREE.Vector3; yaw: number },
  ) {}

  /** All helicopters in play. */
  all(): Helicopter[] {
    return [this.heli, this.rescue?.heli].filter((h): h is Helicopter => !!h);
  }

  /** The helicopter this soldier is aboard, if any. */
  heliOf(s: Soldier): Helicopter | null {
    return this.all().find((h) => h.seatOf(s) !== null) ?? null;
  }

  /** Deploy: crew in seats (members 0–2), the rest in the back. */
  deploy(nation: NationId, team: number, members: Soldier[], id?: string) {
    const def = heliOf(nation, id);
    if (this.heli && this.heli.def !== def) {
      for (const s of this.heli.aboard()) this.heli.unboard(s);
      this.heli.dispose();
      this.heli = null;
    }
    if (!this.heli) {
      this.heli = new Helicopter(this.world, this.combat, this.effects, def, team, this.pad.pos, this.pad.yaw);
      this.heli.onEvent = (_h, t) => this.feed(t);
    } else this.heli.reset(this.pad.pos, this.pad.yaw);
    for (const s of this.heli.aboard()) this.heli.unboard(s);
    members.forEach((m, i) => this.heli!.board(m, i < 3 ? HELI_SEATS[i] : "passenger"));
    this.dropQueue.length = 0;
  }

  /** G: drop the passengers (parachutes when high, hop out when low). */
  dropPassengers(now: number) {
    const h = this.heli;
    if (!h || !h.alive || h.passengers.length === 0) return;
    const agl = h.agl();
    const H = BALANCE.heli;
    if (agl < H.paraMinAltM && agl > H.hopMaxAltM) {
      this.feed(`Too high to hop out, too low for parachutes — get below ${H.hopMaxAltM} m or above ${H.paraMinAltM} m`);
      return;
    }
    h.passengers.forEach((s, i) => this.dropQueue.push({ s, at: now + i * H.dropIntervalSec }));
    this.feed(agl >= H.paraMinAltM ? "Go, go, go! Paratroopers jumping" : "Out! Squad hopping out");
  }

  private updateDrops(now: number) {
    const h = this.heli;
    for (let i = this.dropQueue.length - 1; i >= 0; i--) {
      const d = this.dropQueue[i];
      if (d.at > now) continue;
      this.dropQueue.splice(i, 1);
      if (!h || !d.s.isAlive() || h.seatOf(d.s) !== "passenger") continue;
      h.unboard(d.s);
      const door = h.seatPoint("door", new THREE.Vector3());
      const right = new THREE.Vector3(Math.cos(h.yaw), 0, -Math.sin(h.yaw));
      if (h.agl() >= BALANCE.heli.paraMinAltM) {
        d.s.setVehicle(null, door.clone().addScaledVector(right, 1.2), h.yaw);
        d.s.launch(h.vel.clone().addScaledVector(right, 2.5), 1.2);
      } else {
        const p = h.pos.clone().addScaledVector(right, 2.5 + (i % 3)).add(new THREE.Vector3(0, 0.3, (i % 2) * 1.5));
        d.s.setVehicle(null, p, h.yaw);
      }
      this.onDropped?.(d.s, h);
    }
  }

  /** E while landed: get out. E next to a landed helicopter: get in (first free seat, else the back). */
  toggleBoard(s: Soldier): boolean {
    const h = this.heliOf(s);
    if (h) {
      if (!h.landed) return false;
      h.unboard(s);
      const right = new THREE.Vector3(Math.cos(h.yaw), 0, -Math.sin(h.yaw));
      s.setVehicle(null, h.pos.clone().addScaledVector(right, 2.6).setY(h.pos.y + 0.3), h.yaw);
      this.feed(`Out of the ${h.def.name}`);
      return true;
    }
    const near = this.all().find((x) => x.alive && x.team === s.team && x.landed && x.pos.distanceTo(s.position) < BALANCE.heli.boardRadiusM);
    if (!near || near === this.rescue?.heli) return false;
    const seat = HELI_SEATS.find((k) => !near.seats[k]) ?? "passenger";
    near.board(s, seat);
    this.feed(`Aboard the ${near.def.name} — ${seat === "passenger" ? "in the back" : `${seat} seat`}`);
    return true;
  }

  /** Call a rescue helicopter to where the soldier is. */
  callRescue(s: Soldier, now: number, nation: NationId) {
    if (this.rescue) return this.feed("A rescue helicopter is already on its way");
    if (now < this.rescueReadyAt) return this.feed(`No helicopter available — ${Math.ceil(this.rescueReadyAt - now)} s`);
    if (s.vehicle) return this.feed("Get out of the vehicle first");
    const pickup = this.landingSpot(s.position);
    const start = this.pad.pos.clone().add(new THREE.Vector3(0, BALANCE.heli.rescueAltM, 0));
    const heli = new Helicopter(this.world, this.combat, this.effects, heliOf(nation), s.team, start, this.pad.yaw);
    heli.onEvent = (_h, t) => this.feed(t);
    heli.rotor = 1;
    heli.auto = { to: pickup, alt: BALANCE.heli.rescueAltM, land: true };
    this.rescue = { heli, phase: "inbound", waitLeft: BALANCE.heli.rescueWaitSec, pickup, home: this.pad.pos.clone(), leaveIn: 25 };
    this.rescueReadyAt = now + BALANCE.heli.rescueCooldownSec;
    const eta = Math.round(start.distanceTo(pickup) / (heli.def.maxSpeedKmh / 3.6) + 15);
    this.feed(`Rescue helicopter inbound — about ${eta} s. Pop smoke and wait in the open`);
  }

  /** Flat, dry spot near `p` with no trees close by. */
  private landingSpot(p: THREE.Vector3): THREE.Vector3 {
    for (let r = 0; r <= 60; r += 10)
      for (let k = 0; k < (r === 0 ? 1 : 8); k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = p.x + Math.cos(a) * r;
        const z = p.z + Math.sin(a) * r;
        if (this.world.waterDepth(x, z) > 0) continue;
        const h = this.world.terrainHeight(x, z);
        const slope = Math.abs(this.world.terrainHeight(x + 4, z) - h) + Math.abs(this.world.terrainHeight(x, z + 4) - h);
        if (slope > 1.2) continue;
        const clear = this.world.hazards.trees.every((t) => Math.abs(t.x - x) > 9 || Math.abs(t.z - z) > 9 || Math.hypot(t.x - x, t.z - z) > 9);
        if (clear) return new THREE.Vector3(x, h, z);
      }
    return p.clone();
  }

  private updateRescue(dt: number, player: Soldier, squad: readonly Soldier[]) {
    const r = this.rescue;
    if (!r) return;
    const h = r.heli;
    if (!h.alive) {
      if (r.phase !== "leaving") this.feed("The rescue helicopter is down!");
      r.phase = "leaving";
    }
    const nearPick = Math.hypot(h.pos.x - r.pickup.x, h.pos.z - r.pickup.z) < 14;
    switch (r.phase) {
      case "inbound":
        if (nearPick && h.agl() < 0.4) {
          r.phase = "waiting";
          this.feed(`Rescue helicopter down — get aboard (within ${BALANCE.heli.boardRadiusM} m)`);
        }
        break;
      case "waiting": {
        r.waitLeft -= dt;
        if (player.isAlive() && !player.vehicle && player.position.distanceTo(h.pos) < BALANCE.heli.boardRadiusM + 2) {
          h.board(player, "passenger");
          // Your men nearby pile in too.
          for (const m of squad) if (m !== player && m.isAlive() && !m.vehicle && m.position.distanceTo(h.pos) < 30) h.board(m, "passenger");
          h.auto = { to: r.home, alt: BALANCE.heli.rescueAltM, land: true };
          r.phase = "outbound";
          this.feed(`Aboard with ${h.passengers.length - 1} men — heading back to camp`);
        } else if (r.waitLeft <= 0) {
          h.auto = { to: r.home.clone().add(new THREE.Vector3(0, 0, 400)), alt: BALANCE.heli.rescueAltM, land: false };
          r.phase = "leaving";
          this.feed("The rescue helicopter couldn't wait any longer");
        }
        break;
      }
      case "outbound":
        if (Math.hypot(h.pos.x - r.home.x, h.pos.z - r.home.z) < 14 && h.agl() < 0.4) {
          const right = new THREE.Vector3(Math.cos(h.yaw), 0, -Math.sin(h.yaw));
          [...h.passengers].forEach((s, i) => {
            h.unboard(s);
            s.setVehicle(null, h.pos.clone().addScaledVector(right, 3 + (i % 3) * 1.2).add(new THREE.Vector3(0, 0.3, Math.floor(i / 3) * 1.5)), h.yaw);
          });
          this.feed("Back at camp");
          h.auto = { to: r.home.clone().add(new THREE.Vector3(0, 0, 600)), alt: BALANCE.heli.rescueAltM, land: false };
          r.phase = "leaving";
        }
        break;
      case "leaving":
        r.leaveIn -= dt;
        if (r.leaveIn <= 0) {
          for (const s of h.aboard()) {
            h.unboard(s);
            s.setVehicle(null, h.pos.clone().setY(this.world.terrainHeight(h.pos.x, h.pos.z) + 0.3), h.yaw);
          }
          h.dispose();
          this.rescue = null;
        }
        break;
    }
    h.update(dt, null);
  }

  /**
   * AI pilot (user request: it flies by itself while the player is in another seat or controls
   * someone else). With a target: a gunship orbit at door-gun range, right side (the door) toward
   * it. Without: on to the nearest objective the side doesn't hold. Badly hurt: home to the pad.
   */
  // DESIGN-NOTE: the AI pilot only takes off once someone else is aboard to fight or ride; an
  // empty-crewed heli sitting on the pad stays put.
  private aiPilot(h: Helicopter, ground: number): HeliIntent {
    const H = BALANCE.heli;
    const i = emptyHeliIntent();
    const steer = (to: THREE.Vector3, yawOffset = 0) => {
      const want = Math.atan2(-(to.x - h.pos.x), -(to.z - h.pos.z)) + yawOffset;
      let d = want - h.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      i.yaw = THREE.MathUtils.clamp(d * 2, -1, 1);
      return d;
    };
    const holdAlt = (alt: number) => {
      i.climb = THREE.MathUtils.clamp((ground + alt - h.pos.y) * 0.25, -1, 1);
    };
    const hurt = h.health.airframe / h.def.health < H.aiRetreatHealth || h.health.rotor / H.rotorHealth < H.aiRetreatHealth;
    if (hurt) {
      const home = this.pad.pos;
      const dist = Math.hypot(home.x - h.pos.x, home.z - h.pos.z);
      const d = steer(home);
      i.forward = dist > 30 ? (Math.abs(d) < 0.6 ? 1 : 0.2) : THREE.MathUtils.clamp(dist / 30, 0, 0.6);
      if (dist < 14) i.climb = h.agl() > 0.3 ? -0.5 : 0;
      else holdAlt(H.aiCruiseAltM);
      return i;
    }
    const t = this.aiTarget?.isAlive() ? this.aiTarget : null;
    if (t) {
      // Orbit: fly tangentially (counter-clockwise keeps the right-hand door facing in), easing
      // in or out toward the orbit radius.
      const c = t.centre(new THREE.Vector3());
      const dx = c.x - h.pos.x;
      const dz = c.z - h.pos.z;
      const dist = Math.hypot(dx, dz);
      const radial = THREE.MathUtils.clamp((dist - H.aiOrbitRadiusM) / H.aiOrbitRadiusM, -0.6, 0.6);
      const ux = dx / Math.max(1, dist);
      const uz = dz / Math.max(1, dist);
      // Tangent with the target on the right: rotate the inward direction 90° to the left.
      const aim = new THREE.Vector3(h.pos.x + (uz + ux * radial) * 50, 0, h.pos.z + (-ux + uz * radial) * 50);
      const d = steer(aim);
      i.forward = Math.abs(d) < 0.8 ? H.aiOrbitThrottle : 0.25;
      holdAlt(H.aiOrbitAltM);
      return i;
    }
    const goal = this.goal?.(h.team);
    if (goal) {
      const dist = Math.hypot(goal.x - h.pos.x, goal.z - h.pos.z);
      const d = steer(goal);
      // Over the objective with nothing to shoot: circle it slowly.
      i.forward = dist > H.aiOrbitRadiusM ? (Math.abs(d) < 0.6 ? 1 : 0.2) : 0.4;
      if (dist <= H.aiOrbitRadiusM) i.yaw = 0.35;
    } else i.forward = 0;
    holdAlt(H.aiCruiseAltM);
    return i;
  }

  /** AI in the gun seats: the door gunner and co-pilot engage what they can see. */
  private aiGunners(h: Helicopter, player: Soldier | null, dt: number, intent: HeliIntent) {
    this.scanTargets(h, dt);
    const t = this.aiTarget;
    if (!t || !t.isAlive()) return;
    const c = t.centre(new THREE.Vector3());
    const gunner = h.seats.gunner;
    if (gunner && gunner !== player && gunner.isAlive()) {
      intent.doorDir = c.clone().sub(h.seatPoint("door", new THREE.Vector3())).normalize();
      const local = intent.doorDir.clone().applyQuaternion(h.quat().invert());
      intent.fireDoor = local.x > 0.15;
    }
    const cop = h.seats.copilot;
    if (cop && cop !== player && cop.isAlive()) {
      const fwd = h.forward(new THREE.Vector3());
      intent.fireNose = fwd.angleTo(c.clone().sub(h.pos)) < 0.12;
    }
  }

  private scanTargets(h: Helicopter, dt: number) {
    this.aiScan -= dt;
    if (this.aiScan <= 0) {
      this.aiScan = 0.6;
      this.aiTarget = null;
      let best = 450;
      const eye = h.seatPoint("door", new THREE.Vector3());
      for (const d of this.world.allDamageables()) {
        if (d.team === h.team || !d.isAlive() || d.isAircraft) continue;
        const c = d.centre(new THREE.Vector3());
        const dist = c.distanceTo(eye);
        if (dist > best) continue;
        const dir = c.clone().sub(eye).normalize();
        if (this.world.raycast(eye, dir, dist - 1, GROUPS.cameraQuery)) continue;
        best = dist;
        this.aiTarget = d;
      }
    }
  }

  /**
   * Per tick. `playerIntent` is what the player does in their seat (pilot: flying; co-pilot / gunner:
   * their gun); everyone else in the crew is AI.
   */
  tick(dt: number, now: number, player: Soldier, squad: readonly Soldier[], playerIntent: HeliIntent | null) {
    const h = this.heli;
    if (h) {
      const seat = h.seatOf(player);
      let intent: HeliIntent | null = seat === "pilot" ? playerIntent : null;
      if (!intent) {
        const aiFlies = !!h.seats.pilot?.isAlive() && h.seats.pilot !== player && (h.aboard().length > 1 || h.agl() > 1);
        if (aiFlies) {
          // AI pilot flies the mission (targets are scanned first so the orbit has one).
          this.scanTargets(h, 0);
          intent = this.aiPilot(h, this.world.terrainHeight(h.pos.x, h.pos.z));
        } else {
          // Nobody flying: hold a hover (or stay put on the ground).
          intent = emptyHeliIntent();
          intent.climb = h.agl() < 0.3 ? 0 : -h.vel.y * 0.3;
        }
        if (seat === "copilot" || seat === "gunner") {
          intent.fireNose = seat === "copilot" && !!playerIntent?.fireNose;
          intent.fireDoor = seat === "gunner" && !!playerIntent?.fireDoor;
          intent.doorDir = playerIntent?.doorDir ?? null;
        }
      }
      this.aiGunners(h, player, dt, intent);
      if (!h.seats.pilot?.isAlive() && !h.lost && h.agl() > 1) intent = { ...intent, climb: -0.6, forward: 0, strafe: 0 };
      h.update(dt, intent);
      this.updateDrops(now);
    }
    this.updateRescue(dt, player, squad);
  }

  /** HUD state for the player's seat. */
  hud(player: Soldier) {
    const h = this.heliOf(player);
    if (!h) return null;
    const seat = h.seatOf(player)!;
    return { ...h.hud(seat), rescue: h === this.rescue?.heli };
  }

  clear() {
    this.dropQueue.length = 0;
    if (this.rescue) {
      this.rescue.heli.dispose();
      this.rescue = null;
    }
  }
}

export type { HeliSeat };
