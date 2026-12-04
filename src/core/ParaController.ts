import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { PlaneDef } from "../data/planes";
import type { Effects } from "../render/effects";
import type { Combat } from "../systems/combat";
import { mouseAimControls } from "../systems/flight";
import type { Soldier } from "../systems/infantry";
import { Plane, emptyPlaneIntent } from "../systems/plane";
import type { World } from "./World";

/** One transport flight carrying paratroopers to a drop zone (README §6). */
export interface DropRun {
  plane: Plane;
  team: number;
  /** Still aboard, in jump order. */
  riders: Soldier[];
  dz: THREE.Vector3;
  /** Horizontal flight direction. */
  dir: THREE.Vector3;
  /** The player's own flight: they jump with Space; AI flights jump by themselves. */
  isPlayer: boolean;
  jumping: boolean;
  nextJumpIn: number;
  /** Seconds since the plane was lost or left the area (then it is removed). */
  goneFor: number;
}

export interface ParaHud {
  light: "red" | "green";
  /** Distance to the drop zone along the track: negative = not there yet. */
  alongM: number;
  aboard: number;
  jumping: boolean;
}

/**
 * Transport flights for the paratrooper spawn and AI airborne assaults (README §6). The
 * transport is an ordinary Plane flown straight and level over the drop zone; riders sit inside
 * as hidden soldiers until they jump.
 */
export class ParaController {
  readonly runs: DropRun[] = [];
  /** A soldier left the aircraft (they're falling now). */
  onJump?: (run: DropRun, s: Soldier) => void;
  onShotDown?: (p: Plane, attackerId: number, cause: string) => void;
  /** Riders still inside a transport that went down. */
  onRidersLost?: (run: DropRun, riders: Soldier[]) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
  ) {}

  /** Launch a flight from `from` (x, z) toward the drop zone, riders aboard. */
  start(def: PlaneDef, team: number, riders: Soldier[], from: THREE.Vector2Like, dz: THREE.Vector3, isPlayer: boolean): DropRun {
    const P = BALANCE.para;
    const dir = new THREE.Vector3(dz.x - from.x, 0, dz.z - from.y);
    if (dir.lengthSq() < 1) dir.set(0, 0, -1);
    dir.normalize();
    const start = dz.clone().addScaledVector(dir, -P.approachM).setY(P.jumpAltitudeM);
    const yaw = Math.atan2(-dir.x, -dir.z);
    const plane = new Plane(this.world, this.combat, this.effects, def, team, start, yaw, [], true);
    plane.state.throttle = 0.8;
    plane.onDestroyed = (p, by, cause) => this.onShotDown?.(p, by, cause);
    for (const s of riders) s.setVehicle(plane);
    const run: DropRun = { plane, team, riders: [...riders], dz: dz.clone(), dir, isPlayer, jumping: false, nextJumpIn: 0, goneFor: 0 };
    this.runs.push(run);
    return run;
  }

  /** Distance past the drop zone along the flight track (negative before it). */
  along(run: DropRun): number {
    return run.plane.state.pos.clone().sub(run.dz).setY(0).dot(run.dir);
  }

  green(run: DropRun): boolean {
    return Math.abs(this.along(run)) < BALANCE.para.greenLightM;
  }

  /** The run a soldier is riding in. */
  runOf(s: Soldier): DropRun | undefined {
    return this.runs.find((r) => r.riders.includes(s));
  }

  /** Space: go! Refused on the red light. */
  requestJump(run: DropRun): boolean {
    if (run.jumping || !this.green(run) || !run.plane.alive) return false;
    run.jumping = true;
    run.nextJumpIn = 0;
    return true;
  }

  hud(run: DropRun): ParaHud {
    return { light: this.green(run) ? "green" : "red", alongM: this.along(run), aboard: run.riders.length, jumping: run.jumping };
  }

  tick(dt: number) {
    const P = BALANCE.para;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const run = this.runs[i];
      const p = run.plane;
      const st = p.state;
      if (p.alive) {
        // Straight and level along the track at jump altitude.
        const target = run.dz.clone().addScaledVector(run.dir, this.along(run) + 700).setY(P.jumpAltitudeM);
        const c = mouseAimControls(st.quat, target.sub(st.pos));
        const intent = emptyPlaneIntent();
        intent.pitch = c.pitch;
        intent.roll = c.roll;
        intent.yaw = c.yaw;
        intent.throttle = st.throttle < 0.8 ? 1 : 0;
        p.update(dt, intent);
      } else p.update(dt, emptyPlaneIntent());

      if (!p.alive && run.riders.length > 0) {
        // Anyone still inside goes down with it (README §6.1).
        const lost = run.riders.splice(0);
        this.onRidersLost?.(run, lost);
      }
      for (const s of run.riders) s.carryTo(st.pos, run.plane.velocity.lengthSq() > 0 ? Math.atan2(-run.dir.x, -run.dir.z) : 0);

      const along = this.along(run);
      if (p.alive && !run.jumping && run.riders.length > 0) {
        // AI flights go by themselves on the green light; the player's jumpmaster pushes
        // everyone out at the end of it.
        if (!run.isPlayer ? along > -P.greenLightM * 0.6 : along > P.greenLightM) {
          run.jumping = true;
          run.nextJumpIn = 0;
        }
      }
      if (run.jumping && run.riders.length > 0) {
        run.nextJumpIn -= dt;
        if (run.nextJumpIn <= 0) {
          run.nextJumpIn = P.jumpIntervalSec;
          this.jumpOut(run, run.riders.shift()!);
        }
      }

      // Empty, or lost: fly on / burn for a while, then go.
      if (run.riders.length === 0 && (!p.alive || along > 2500)) {
        run.goneFor += dt;
        if (run.goneFor > (p.alive ? 0 : 20)) {
          p.dispose();
          this.runs.splice(i, 1);
        }
      }
    }
  }

  private jumpOut(run: DropRun, s: Soldier) {
    const P = BALANCE.para;
    const p = run.plane;
    const side = new THREE.Vector3(-run.dir.z, 0, run.dir.x);
    const exit = p.state.pos.clone().addScaledVector(run.dir, -p.def.lengthM * 0.3).add(new THREE.Vector3(0, -3, 0));
    s.setVehicle(null, exit, Math.atan2(-run.dir.x, -run.dir.z));
    // Out into the slipstream: most of the plane's speed, plus a random push (the stick scatters).
    const vel = p.velocity.clone().multiplyScalar(0.85);
    vel.addScaledVector(side, (Math.random() - 0.5) * 2 * P.scatterMps);
    vel.addScaledVector(run.dir, (Math.random() - 0.5) * P.scatterMps);
    s.launch(vel, P.staticLineSec);
    this.onJump?.(run, s);
  }

  dispose() {
    for (const r of this.runs) r.plane.dispose();
    this.runs.length = 0;
  }
}
