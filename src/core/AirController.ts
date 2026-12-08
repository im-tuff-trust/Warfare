import { PlaneBrain } from "../ai/planeAI";
import * as THREE from "three";
import { dressAirfield } from "../render/airfield";
import { Bailouts } from "../render/bailouts";
import { HeavyFlak } from "../systems/heavyFlak";
import { BomberRaids } from "../ai/bomberRaid";
import { BALANCE } from "../config/balance";
import type { NationId } from "../data/nations";
import { planesOf, type PlaneDef } from "../data/planes";
import type { Effects } from "../render/effects";
import type { Combat } from "../systems/combat";
import { attitude, forwardOf, mouseAimControls } from "../systems/flight";
import type { Soldier } from "../systems/infantry";
import { Plane, emptyPlaneIntent, type PlaneHudState, type PlaneIntent } from "../systems/plane";
import type { Input } from "./Input";
import type { PlaneCustom } from "../data/planePaint";
import { SupplyDump } from "../systems/supplyDump";
import type { World } from "./World";

export interface AirstripData {
  runway: { x: number; z: number; length: number; width: number; yaw: number };
  pad: { x: number; z: number; radius: number };
  planeSpawn: { pos: [number, number, number]; yaw: number };
  pilotSpawn: { pos: [number, number, number]; yaw: number };
}

/** A side's airbase: AI planes start and take off here; its supply dumps keep them flying. */
export interface AirbaseData {
  team: number;
  runway: { x: number; z: number; length: number; width: number; yaw: number };
  /** Service apron (drawn for the enemy base; the friendly one is the player's airstrip pad). */
  pad?: { x: number; z: number; radius: number };
  /** Take-off start point and heading (planes line up behind it). */
  start: [number, number];
  heading: number;
  dumps: { x: number; z: number; kind: "fuel" | "ammo" }[];
}

export interface TargetOrbit {
  centre: [number, number, number];
  radius: number;
}

interface PlaneSlot {
  plane: Plane;
  spawn: { pos: THREE.Vector3; yaw: number };
  airborne: boolean;
  orbit?: TargetOrbit;
  respawnIn: number;
  /** AI pilot (enemy planes). */
  brain?: PlaneBrain;
  /** Airbase-launched AI: waiting on the runway, rolling for take-off, or flying the mission. */
  phase?: "wait" | "roll" | "air";
  launchIn?: number;
  base?: AirbaseData;
  /** Parked on the enemy pad, nobody aboard (there to be commandeered); or taken by the player. */
  parked?: boolean;
  captured?: boolean;
}

export interface PlaneHud extends PlaneHudState {
  /** Crew station the player is on (a turret's name), null at the controls. */
  station: string | null;
  /** Bombers: the stations he can move between (key 1 is the pilot). */
  stations: string[];
  /** Normalised screen positions of the aim point and where the guns point. */
  aimScreen: { x: number; y: number } | null;
  noseScreen: { x: number; y: number } | null;
  /** Gyro gunsight: where to aim to hit the nearest enemy plane ahead. */
  leadScreen: { x: number; y: number } | null;
  /** Bearing to the home airstrip relative to the camera heading, degrees (0 = ahead). */
  homeBearingDeg: number;
  homeDistM: number;
  service: number;
  onPad: boolean;
  bail: number;
  freeLook: boolean;
  scheme: "mouse" | "direct";
}

/**
 * Aircraft play (README §5): the player's plane at the airstrip, enemy target planes, the
 * chase camera with mouse-aim, the service pad, and bail-out.
 */
export class AirController {
  readonly slots: PlaneSlot[] = [];
  /** Aim direction (mouse-aim) — where the plane is asked to fly. */
  private aimYaw = 0;
  private aimPitch = 0;
  /** Camera direction while free-looking (C). */
  private lookYaw = 0;
  private lookPitch = 0;
  private freeLook = false;
  /** Direct scheme: virtual stick from mouse movement. */
  private stick = { x: 0, y: 0 };
  private intent: PlaneIntent = emptyPlaneIntent();
  private bailHeld = 0;
  private serviceT = 0;
  private camPos = new THREE.Vector3();
  private camInit = false;
  private input!: Input;
  setInput(i: Input) {
    this.input = i;
  }
  onShotDown?: (p: Plane, attackerId: number, cause: string) => void;
  /** A supply dump went up: its team and how many of that team's dumps are left. */
  onDumpDestroyed?: (d: SupplyDump, left: number, total: number, attackerId: number) => void;
  readonly bases: AirbaseData[] = [];
  readonly dumps: SupplyDump[] = [];
  onEvent?: (p: Plane, text: string) => void;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    private camera: THREE.PerspectiveCamera,
    readonly airstrip: AirstripData | undefined,
  ) {
    if (airstrip) this.drawAirstrip(airstrip);
    this.flak = new HeavyFlak(world, effects);
    this.bailouts = new Bailouts(world.scene);
  }

  /** Heavy flak round the bases, crews bailing out of stricken bombers, and the bomber raids. */
  readonly flak: HeavyFlak;
  readonly bailouts: Bailouts;
  raids: BomberRaids | null = null;
  /** Raid news for the feed ("bombers inbound"). */
  onRaidNews?: (text: string, ours: boolean) => void;
  private bailedOut = new WeakSet<Plane>();

  /** A multi-crew aircraft is going down: its crew (all but the player) jump. */
  bailCrew(p: Plane) {
    if (this.bailedOut.has(p) || (p.def.crew ?? 1) < 2) return;
    this.bailedOut.add(p);
    const n = (p.def.crew ?? 1) - (p.occupant ? 1 : 0);
    this.bailouts.bail(p.nation, n, p.state.pos.clone(), p.velocity.clone(), p.team);
  }

  /** Start the bomber raids (both sides), once the nations are known. */
  startRaids(friendly: NationId, enemy: NationId) {
    this.raids = new BomberRaids(
      this.world,
      this.combat,
      this.effects,
      [friendly, enemy],
      (team) =>
        this.dumps
          .filter((d) => d.team !== team && d.isAlive())
          .map((d) => d.centre(new THREE.Vector3()))
          .sort(() => Math.random() - 0.5),
      (team) => {
        const b = this.bases.find((x) => x.team === team);
        return b ? new THREE.Vector3(b.runway.x, 0, b.runway.z) : new THREE.Vector3(0, 0, team === 0 ? 2000 : -2000);
      },
      {
        onShotDown: (p, by, cause) => {
          this.bailCrew(p);
          this.onShotDown?.(p, by, cause);
        },
        onBail: (p) => this.bailCrew(p),
        onRaid: (team, def) =>
          this.onRaidNews?.(team === 0 ? `Our ${def.name}s are going in on the enemy supply dumps — escort fighters with them` : `Enemy ${def.name}s inbound for our supply dumps!`, team === 0),
      },
    );
  }

  /** The player's plane at the airstrip pad. */
  addPlayerPlane(def: PlaneDef, items: readonly string[], paint: PlaneCustom | null = null) {
    const a = this.airstrip;
    if (!a) return;
    const pos = new THREE.Vector3(...a.planeSpawn.pos);
    this.add(new Plane(this.world, this.combat, this.effects, def, 0, pos, a.planeSpawn.yaw, items, false, paint), { pos, yaw: a.planeSpawn.yaw }, false);
  }

  /** Whether the player's plane is stopped on the service pad (the Hangar can refit it). */
  playerOnPad(): boolean {
    const p = this.playerPlaneSlot()?.plane;
    return !!p && p.alive && this.onPad(p);
  }

  /**
   * Hangar refit on the pad (README §5.3 "optionally change loadout"): swap in a new airframe
   * or loadout where the old one stands, fully serviced, with the pilot still aboard.
   */
  refitPlayerPlane(def: PlaneDef, items: readonly string[], paint: PlaneCustom | null = null): Plane | null {
    const slot = this.playerPlaneSlot();
    if (!slot || !this.playerOnPad()) return null;
    const old = slot.plane;
    const same = old.baseDef.id === def.id && old.items.join(",") === items.join(",") && old.paint === paint;
    if (same) return old;
    const pilot = old.occupant;
    old.occupant = null;
    const pos = old.state.pos.clone();
    const yaw = attitude(old.state.quat).heading;
    old.dispose();
    const plane = new Plane(this.world, this.combat, this.effects, def, 0, pos, yaw, items, false, paint);
    plane.onDestroyed = (p, by, cause) => this.onShotDown?.(p, by, cause);
    plane.onEvent = (p, t) => this.onEvent?.(p, t);
    slot.plane = plane;
    if (pilot) plane.mount(pilot);
    this.serviceT = 0;
    return plane;
  }

  /** Enemy target planes circling over the range. */
  addTargets(nation: NationId, orbits: readonly TargetOrbit[]) {
    const roster = planesOf(nation, true).filter((d) => !d.rammer && d.role !== "bomber");
    const rammer = planesOf(nation, true).find((d) => d.rammer);
    const list = orbits.map((o, i) => ({ o, def: roster[i % roster.length] }));
    if (rammer && orbits.length) for (let k = 0; k < BALANCE.ramming.enemyRammers; k++) list.push({ o: orbits[k % orbits.length], def: rammer });
    list.forEach(({ o, def }, i) => {
      // They fight now (M10): the roster's default loadout and an AI pilot. With an airbase they
      // take off from it (and replacements too, while its supplies last); without one they start
      // in the air and replacements fly in from behind the enemy lines.
      if (this.launchFromBase(1, def, o, i)) return;
      const pos = new THREE.Vector3(o.centre[0] + o.radius, o.centre[1], o.centre[2]);
      const plane = new Plane(this.world, this.combat, this.effects, def, 1, pos, 0, def.defaultItems, true);
      const back = new THREE.Vector3(o.centre[0], o.centre[1], o.centre[2] - BALANCE.planeAI.respawnBackM);
      this.add(plane, { pos: back, yaw: Math.PI }, true, o);
      const slot = this.slots[this.slots.length - 1];
      plane.aiPilot = true;
      slot.brain = new PlaneBrain(plane, this.world, { centre: new THREE.Vector3(...o.centre), radius: o.radius });
    });
  }

  /**
   * Friendly AI planes (the player's side): they patrol over the front, intercept enemy aircraft
   * and make ground-attack runs on the enemy, and a replacement flies in from behind the friendly
   * lines when one is lost.
   */
  addFriendlies(nation: NationId, orbits: readonly TargetOrbit[]) {
    const roster = planesOf(nation, true).filter((d) => !d.rammer && d.role !== "bomber");
    const rammer = planesOf(nation, true).find((d) => d.rammer);
    const n = BALANCE.planeAI.friendlyCount;
    const rams = rammer ? BALANCE.ramming.friendlyRammers : 0;
    for (let i = 0; i < n + rams && orbits.length > 0; i++) {
      const o = orbits[i % orbits.length];
      // Skip the plane the player usually flies first so the sky has some variety.
      const def = i >= n && rammer ? rammer : roster[(i + 1) % roster.length];
      if (this.launchFromBase(0, def, o, i)) continue;
      const pos = new THREE.Vector3(o.centre[0] - o.radius, o.centre[1], o.centre[2] + i * 80);
      const plane = new Plane(this.world, this.combat, this.effects, def, 0, pos, Math.PI, def.defaultItems, true);
      const back = new THREE.Vector3(o.centre[0], o.centre[1], o.centre[2] + BALANCE.planeAI.respawnBackM);
      this.add(plane, { pos: back, yaw: 0 }, true, o);
      const slot = this.slots[this.slots.length - 1];
      plane.aiPilot = true;
      slot.brain = new PlaneBrain(plane, this.world, { centre: new THREE.Vector3(...o.centre), radius: o.radius });
    }
  }

  /** Set up the airbases: runways for the enemy, and every side's supply dumps. */
  addBases(bases: readonly AirbaseData[]) {
    for (const b of bases) {
      this.bases.push(b);
      if (b.team !== 0 && b.pad) this.drawRunway(b.runway, b.pad, b.team);
      // Heavy flak: a battery off the runway and one among the dumps.
      this.flak.addBattery(b.team, new THREE.Vector3(b.runway.x - b.runway.width / 2 - 170, 0, b.runway.z));
      if (b.dumps.length) {
        const cx = b.dumps.reduce((a, d) => a + d.x, 0) / b.dumps.length;
        const cz = b.dumps.reduce((a, d) => a + d.z, 0) / b.dumps.length;
        this.flak.addBattery(b.team, new THREE.Vector3(cx + 60, 0, cz + 60), 3);
      }
      for (const d of b.dumps) {
        const dump = new SupplyDump(this.world, this.effects, b.team, new THREE.Vector3(d.x, 0, d.z), d.kind);
        dump.onDestroyed = (dd, by) => {
          const mine = this.dumps.filter((x) => x.team === dd.team);
          this.onDumpDestroyed?.(dd, mine.filter((x) => x.isAlive()).length, mine.length, by);
        };
        this.dumps.push(dump);
      }
    }
  }

  /** Fraction of a side's supply dumps still standing (1 with no dumps at all). */
  supplies(team: number): number {
    const mine = this.dumps.filter((d) => d.team === team);
    return mine.length === 0 ? 1 : mine.filter((d) => d.isAlive()).length / mine.length;
  }

  /** Line an AI plane up on its side's runway; false if the side has no airbase. */
  private launchFromBase(team: number, def: PlaneDef, o: TargetOrbit, k: number): boolean {
    const base = this.bases.find((b) => b.team === team);
    if (!base) return false;
    const fwd = new THREE.Vector3(-Math.sin(base.heading), 0, -Math.cos(base.heading));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const pos = new THREE.Vector3(base.start[0], 0, base.start[1]).addScaledVector(fwd, -k * 28).addScaledVector(right, (k % 2 === 0 ? -1 : 1) * 7);
    const plane = new Plane(this.world, this.combat, this.effects, def, team, pos, base.heading, def.defaultItems, false);
    this.add(plane, { pos: new THREE.Vector3(base.start[0], 0, base.start[1]), yaw: base.heading }, false, o);
    const slot = this.slots[this.slots.length - 1];
    plane.aiPilot = true;
    slot.brain = new PlaneBrain(plane, this.world, { centre: new THREE.Vector3(...o.centre), radius: o.radius });
    slot.base = base;
    slot.phase = "wait";
    slot.launchIn = 2 + k * BALANCE.airbase.launchGapSec;
    return true;
  }

  /** Take-off run: full throttle down the runway, rotate at speed, climb out, gear up. */
  private takeoffIntent(slot: PlaneSlot, dt: number): PlaneIntent {
    const p = slot.plane;
    const st = p.state;
    const i = emptyPlaneIntent();
    if (slot.phase === "wait") {
      slot.launchIn = (slot.launchIn ?? 0) - dt;
      if (slot.launchIn <= 0) slot.phase = "roll";
      return i;
    }
    i.throttle = 1;
    const rotate = p.def.stallKmh / 3.6 * 1.25;
    const alt = st.pos.y - this.world.terrainHeight(st.pos.x, st.pos.z);
    // Hold the runway heading; ease the nose up once fast enough and keep a steady climb.
    const base = slot.base!;
    const ahead = new THREE.Vector3(-Math.sin(base.heading), 0, -Math.cos(base.heading));
    const climb = st.speed > rotate ? 0.22 : 0;
    const aim = ahead.clone().setY(climb).normalize();
    const c = mouseAimControls(st.quat, aim);
    i.pitch = st.speed > rotate ? c.pitch : 0;
    i.roll = st.onGround ? 0 : c.roll;
    i.yaw = c.yaw;
    if (!st.onGround && alt > 25 && st.gearDown) i.toggleGear = true;
    if (alt > BALANCE.airbase.takeoffAltM) slot.phase = "air";
    return i;
  }

  private add(plane: Plane, spawn: { pos: THREE.Vector3; yaw: number }, airborne: boolean, orbit?: TargetOrbit) {
    plane.onDestroyed = (p, by, cause) => {
      if (!p.state.onGround) this.bailCrew(p);
      this.onShotDown?.(p, by, cause);
    };
    plane.onEvent = (p, t) => this.onEvent?.(p, t);
    this.slots.push({ plane, spawn, airborne, orbit, respawnIn: 0 });
  }

  playerPlaneSlot(): PlaneSlot | undefined {
    return this.slots.find((s) => s.plane.team === 0 && !s.brain && !s.captured);
  }

  nearPlane(s: Soldier): Plane | null {
    // Your own side's AI-flown planes are theirs; an enemy one can be taken from them.
    return this.slots.find((x) => x.plane.canEnter(s) && (x.plane.team !== s.team || !x.brain))?.plane ?? null;
  }

  /**
   * Crew station in a bomber (user request: man the ball guns): null at the controls, or the id of
   * the turret the player is on. Off the controls the bomber flies on by itself, holding the
   * heading and height it had when he left the seat.
   */
  station: string | null = null;
  /**
   * View zoom (user request): the mouse wheel or +/− pulls the chase camera in or pushes it out
   * (a distance multiplier), and on a gun magnifies the sight.
   */
  camZoom = 1;
  gunZoom = 1;
  private auto = { heading: 0, alt: 0 };
  /** Keeping station in a bomber formation while the player mans a gun (bomber escort). */
  formation: ((p: Plane) => { aim: THREE.Vector3; throttle: number } | null) | null = null;

  /** Move to a crew station (null: back to the pilot's seat). */
  setStation(p: Plane, id: string | null) {
    if (id !== null && id !== "sight" && !p.turrets.some((t) => t.def.id === id)) return;
    if (id === "sight" && !p.def.bombBay) return;
    if (this.station) p.model.setGunnerVisible(this.station === "sight" ? "chin" : this.station, true);
    this.station = id;
    this.camInit = false;
    if (id === null) {
      p.manned = null;
      const { heading, pitch } = attitude(p.state.quat);
      this.aimYaw = this.lookYaw = heading;
      this.aimPitch = this.lookPitch = pitch;
      return;
    }
    const { heading } = attitude(p.state.quat);
    if (!p.manned) this.auto = { heading, alt: p.state.pos.y };
    if (id === "sight") {
      // The bombardier's seat: his chin guns go quiet while he's on the sight.
      p.model.setGunnerVisible("chin", false);
      p.manned = { id: "sight", dir: new THREE.Vector3(0, -1, 0), fire: false };
      return;
    }
    p.model.setGunnerVisible(id, false);
    const t = p.turrets.find((x) => x.def.id === id)!;
    const d = p.turretDir(t, new THREE.Vector3());
    this.aimYaw = Math.atan2(-d.x, -d.z);
    this.aimPitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    p.manned = { id, dir: d, fire: false };
  }

  /** The stations in order: pilot, then each turret. */
  stations(p: Plane): (string | null)[] {
    return [null, ...p.turrets.map((t) => t.def.id), ...(p.def.bombBay ? ["sight"] : [])];
  }

  /** Whether entering this plane would be commandeering it from the enemy. */
  isEnemyPlane(s: Soldier, p: Plane): boolean {
    return p.team !== s.team;
  }

  enter(s: Soldier, p: Plane) {
    if (p.team !== s.team) {
      // Commandeered: off the enemy's books for good (no AI, no respawn as theirs).
      const slot = this.slots.find((x) => x.plane === p);
      if (slot) {
        slot.brain = undefined;
        slot.phase = undefined;
        slot.parked = false;
        slot.captured = true;
      }
      p.commandeer(s);
    }
    this.station = null;
    p.manned = null;
    p.mount(s);
    const { heading, pitch } = attitude(p.state.quat);
    this.aimYaw = this.lookYaw = heading;
    this.aimPitch = this.lookPitch = pitch;
    this.bailHeld = 0;
    this.camInit = false;
  }

  /** Per-frame mouse movement. */
  look(dx: number, dy: number, sensitivity: number, invertY: boolean, scheme: "mouse" | "direct") {
    const k = 0.0022 * sensitivity;
    const sy = invertY ? -1 : 1;
    this.freeLook = this.input.isDown("crouch") && !this.station;
    if (this.station) {
      // On a gun the mouse aims it, whatever the flight scheme.
      this.aimYaw -= dx * k;
      this.aimPitch = Math.max(-1.55, Math.min(1.55, this.aimPitch - dy * k * sy));
      return;
    }
    if (this.freeLook) {
      this.lookYaw -= dx * k;
      this.lookPitch = Math.max(-1.4, Math.min(1.4, this.lookPitch - dy * k * sy));
      return;
    }
    if (scheme === "direct") {
      this.stick.x = Math.max(-1, Math.min(1, this.stick.x + dx * 0.02));
      this.stick.y = Math.max(-1, Math.min(1, this.stick.y - dy * 0.02 * sy));
      return;
    }
    this.aimYaw -= dx * k;
    this.aimPitch = Math.max(-1.45, Math.min(1.45, this.aimPitch - dy * k * sy));
    this.lookYaw = this.aimYaw;
    this.lookPitch = this.aimPitch;
  }

  private aimDir(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.aimYaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), -Math.cos(this.aimYaw) * Math.cos(this.aimPitch));
  }

  private buildIntent(p: Plane, scheme: "mouse" | "direct"): PlaneIntent {
    const inp = this.input;
    const i = this.intent;
    if (this.station === "sight" && p.manned) {
      // Bombsight: the bombardier steers the autopilot left/right (A/D) onto the target and holds
      // Space to let the stick go.
      const steer = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
      this.auto.heading -= steer * BALANCE.bomber.sightSteerDegPerSec * (Math.PI / 180) * (1 / 60);
      const a = this.auto;
      const target = new THREE.Vector3(-Math.sin(a.heading), 0, -Math.cos(a.heading)).multiplyScalar(BALANCE.bomber.autopilotLeadM).add(p.state.pos);
      target.y = a.alt;
      const c = mouseAimControls(p.state.quat, target.sub(p.state.pos));
      Object.assign(i, emptyPlaneIntent(), { pitch: c.pitch, roll: c.roll, yaw: c.yaw, dropBomb: inp.isDown("jump") });
      return i;
    }
    if (this.station && p.manned) {
      // Autopilot: hold the heading and height (or station in the formation), throttle as set;
      // the trigger works the turret.
      const a = this.auto;
      const f = this.formation?.(p);
      const target = f ? f.aim.clone() : new THREE.Vector3(-Math.sin(a.heading), 0, -Math.cos(a.heading)).multiplyScalar(BALANCE.bomber.autopilotLeadM).add(p.state.pos);
      if (!f) target.y = a.alt;
      else {
        a.heading = attitude(p.state.quat).heading;
        a.alt = p.state.pos.y;
      }
      const c = mouseAimControls(p.state.quat, target.sub(p.state.pos));
      Object.assign(i, emptyPlaneIntent(), { pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: f?.throttle ?? 0 });
      p.manned.dir.copy(this.aimDir());
      p.manned.fire = inp.mouseDown(0) || inp.mousePressed(0);
      return i;
    }
    const yawKeys = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    if (scheme === "mouse") {
      const c = mouseAimControls(p.state.quat, this.aimDir());
      i.pitch = c.pitch;
      i.roll = c.roll;
      i.yaw = yawKeys !== 0 ? yawKeys : c.yaw;
    } else {
      i.pitch = this.stick.y;
      i.roll = this.stick.x;
      i.yaw = yawKeys;
    }
    i.throttle = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    i.fireGuns = inp.mouseDown(0) || inp.mousePressed(0);
    i.fireRockets = inp.mouseDown(2);
    // A bomb bay drops a stick while the key is held; hardpoints drop one bomb per press.
    i.dropBomb = p.def.bombBay ? inp.isDown("jump") : inp.wasPressed("jump");
    i.dropMarker = inp.wasPressed("hatch");
    i.toggleGear = inp.wasPressed("grenade");
    i.toggleFlaps = inp.wasPressed("repair");
    return i;
  }

  /**
   * Fixed-step update. Returns the soldier that bailed out this tick (if any) so the Game can
   * hand control back to infantry.
   */
  /** The player is out of the seat (walking around inside): no stick, no throttle changes. */
  hold = false;

  tick(dt: number, player: Soldier, scheme: "mouse" | "direct"): Soldier | null {
    let bailed: Soldier | null = null;
    const mine = player.vehicle instanceof Plane && player.vehicle.occupant === player ? player.vehicle : null;
    if (this.station && (!mine || !mine.alive)) {
      for (const s of this.slots) {
        if (s.plane.manned) s.plane.manned = null;
        s.plane.model.setGunnerVisible(this.station, true);
      }
      this.station = null;
    }
    if (mine) {
      const steps = this.input.wheelSteps() + (this.input.wasPressed("zoomIn") ? -1 : 0) + (this.input.wasPressed("zoomOut") ? 1 : 0);
      if (steps !== 0) {
        const Z = BALANCE.air.zoom;
        if (this.station) this.gunZoom = THREE.MathUtils.clamp(this.gunZoom * Z.step ** -steps, 1, Z.gunMax);
        else this.camZoom = THREE.MathUtils.clamp(this.camZoom * Z.step ** steps, Z.chaseMin, Z.chaseMax);
      }
      // Walking around inside (Game.walk): hands off the controls, she flies on as trimmed.
      mine.update(dt, this.hold ? emptyPlaneIntent() : this.buildIntent(mine, scheme));
      if (scheme === "direct") {
        this.stick.x *= 1 - Math.min(1, dt * 3);
        this.stick.y *= 1 - Math.min(1, dt * 3);
      }
      this.bailHeld = this.input.isDown("binoculars") && mine.occupant ? this.bailHeld + dt : 0;
      if (this.bailHeld >= BALANCE.air.bailHoldSec) {
        this.bailHeld = 0;
        bailed = mine.dismount();
      }
      this.updateService(dt, mine);
    } else this.bailHeld = 0;

    for (const slot of this.slots) {
      const p = slot.plane;
      const grounded = slot.phase === "wait" || slot.phase === "roll";
      if (p !== mine) {
        const intent = !p.alive ? emptyPlaneIntent() : grounded ? this.takeoffIntent(slot, dt) : slot.brain ? slot.brain.update(dt) : slot.orbit ? this.orbitIntent(p, slot.orbit) : emptyPlaneIntent();
        p.update(dt, intent);
      }
      if (slot.captured && !p.alive) continue;
      const ai = (p.team === 1 || !!slot.brain) && !slot.captured;
      if (!p.alive || (ai && !slot.parked && !grounded && !p.occupant && p.state.onGround)) {
        // No supplies left at its airbase: no replacement.
        const supply = slot.base ? this.supplies(slot.base.team) : 1;
        if (supply <= 0) continue;
        if (slot.respawnIn <= 0) slot.respawnIn = BALANCE.air.targetPlaneRespawnSec * (1 + (1 - supply) * BALANCE.airbase.respawnLostMult);
        slot.respawnIn -= dt;
        if (slot.respawnIn <= 0 && ai) {
          slot.respawnIn = 0;
          p.reset(slot.spawn.pos, slot.spawn.yaw, slot.airborne);
          slot.brain?.reset();
          if (slot.brain) slot.plane.aiPilot = true;
          if (slot.base) {
            slot.phase = "wait";
            slot.launchIn = 1;
          }
        }
      }
    }
    for (const d of this.dumps) d.update(dt);
    this.flak.update(dt);
    this.bailouts.update(dt);
    this.raids?.update(dt);
    return bailed;
  }

  /** Target planes fly a lazy circle, leading the point on the circle ahead of them. */
  private orbitIntent(p: Plane, o: TargetOrbit): PlaneIntent {
    const i = emptyPlaneIntent();
    if (p.lost) return i;
    const [cx, cy, cz] = o.centre;
    const pos = p.state.pos;
    const a = Math.atan2(pos.z - cz, pos.x - cx) + 0.45;
    const target = new THREE.Vector3(cx + Math.cos(a) * o.radius, cy, cz + Math.sin(a) * o.radius);
    const c = mouseAimControls(p.state.quat, target.sub(pos));
    i.pitch = c.pitch;
    i.roll = c.roll;
    i.yaw = c.yaw;
    i.throttle = p.state.throttle < 0.75 ? 1 : 0;
    return i;
  }

  /** Stopped on the pad: repair, rearm and refuel (README §5.3). */
  private updateService(dt: number, p: Plane) {
    const a = this.airstrip;
    if (!a || !p.alive) return;
    const onPad = this.onPad(p);
    if (onPad) {
      this.serviceT += dt;
      if (this.serviceT >= BALANCE.air.repairSec) {
        this.serviceT = 0;
        p.service();
        this.onEvent?.(p, "Repaired, rearmed and refuelled");
      }
    } else this.serviceT = 0;
  }

  private onPad(p: Plane): boolean {
    const a = this.airstrip;
    if (!a || !p.state.onGround || p.state.speed > 1.5) return false;
    return Math.hypot(p.state.pos.x - a.pad.x, p.state.pos.z - a.pad.z) < a.pad.radius;
  }

  /** Chase camera behind the aim (mouse) or the nose (direct), free-look with C. */
  updateCamera(dt: number, p: Plane, scheme: "mouse" | "direct") {
    const A = BALANCE.air;
    const st = p.state;
    if (this.station === "sight") {
      // Looking down through the bombsight from the nose at where the bombs would land.
      const eye = p.model.root.localToWorld(new THREE.Vector3(0, -2.2, -p.def.lengthM * 0.3));
      const hit = p.predictImpact(new THREE.Vector3());
      const fwd = forwardOf(st.quat);
      this.camera.position.copy(eye);
      this.camera.up.copy(fwd);
      this.camera.lookAt(hit);
      this.camera.fov += (BALANCE.camera.fovDeg / (this.gunZoom * 1.6) - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
      this.camPos.copy(eye);
      return;
    }
    if (this.station) {
      // At the gun: the eye just behind the guns, looking where they point, rolling with the plane.
      const t = p.turrets.find((x) => x.def.id === this.station);
      if (t) {
        const mount = p.model.root.localToWorld(p.model.turretMount(t.def.id, new THREE.Vector3()));
        const gun = p.turretDir(t, new THREE.Vector3());
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(st.quat);
        // In the ball the eye is at its window; elsewhere just behind and above the breeches.
        const ball = t.def.id === "ball";
        this.camera.position.copy(mount).addScaledVector(gun, ball ? 0.75 : -0.45).addScaledVector(up, ball ? 0.05 : 0.38);
        this.camera.up.copy(up);
        this.camera.lookAt(this.camera.position.clone().addScaledVector(this.aimDir(), 100));
        this.camera.fov += (BALANCE.camera.fovDeg / this.gunZoom - this.camera.fov) * Math.min(1, dt * 8);
        this.camera.updateProjectionMatrix();
        this.camPos.copy(this.camera.position);
        return;
      }
    }
    let dir: THREE.Vector3;
    if (this.freeLook || scheme === "mouse") {
      const yaw = this.freeLook ? this.lookYaw : this.aimYaw;
      const pitch = this.freeLook ? this.lookPitch : this.aimPitch;
      dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    } else {
      dir = forwardOf(st.quat);
      this.aimYaw = Math.atan2(-dir.x, -dir.z);
      this.aimPitch = Math.asin(dir.y);
    }
    if (!this.freeLook) {
      this.lookYaw = this.aimYaw;
      this.lookPitch = this.aimPitch;
    }
    // Big aircraft: the chase camera stands off in proportion.
    const big = Math.max(1, p.def.wingspanM / 14) * this.camZoom;
    const want = st.pos.clone().addScaledVector(dir, -A.camDist * big).add(new THREE.Vector3(0, A.camHeight * big, 0));
    if (want.y < 0.8) want.y = 0.8;
    if (!this.camInit) {
      this.camPos.copy(want);
      this.camInit = true;
    } else this.camPos.lerp(want, Math.min(1, dt * 12));
    this.camera.position.copy(this.camPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(st.pos.clone().addScaledVector(dir, 60));
    const fov = BALANCE.camera.fovDeg + Math.min(10, st.speed / 25);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3);
    this.camera.updateProjectionMatrix();
  }

  private project(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  /** Lead for the nearest enemy plane within the sight's cone and range. */
  private leadPoint(p: Plane): { x: number; y: number } | null {
    const fwd = forwardOf(p.state.quat);
    const muzzle = (p.def.guns[0]?.gun.muzzleVelocity ?? 800) + p.state.speed;
    let best: Plane | null = null;
    let bestD: number = BALANCE.air.gunRangeM;
    for (const s of this.slots) {
      const t = s.plane;
      if (t === p || t.team === p.team || !t.alive) continue;
      const to = t.state.pos.clone().sub(p.state.pos);
      const d = to.length();
      if (d < bestD && to.normalize().dot(fwd) > Math.cos((35 * Math.PI) / 180)) {
        best = t;
        bestD = d;
      }
    }
    if (!best) return null;
    // Two passes: time of flight to the predicted point.
    const aim = best.state.pos.clone();
    for (let i = 0; i < 2; i++) aim.copy(best.state.pos).addScaledVector(best.velocity, aim.distanceTo(p.state.pos) / muzzle);
    return this.project(aim);
  }

  hud(p: Plane, scheme: "mouse" | "direct"): PlaneHud {
    const st = p.state;
    const a = this.airstrip;
    const aim = st.pos.clone().addScaledVector(this.aimDir(), 500);
    const nose = st.pos.clone().addScaledVector(forwardOf(st.quat), BALANCE.air.gunConvergenceM);
    let bearing = 0;
    let dist = 0;
    if (a) {
      const camFwd = new THREE.Vector3();
      this.camera.getWorldDirection(camFwd);
      const camYaw = Math.atan2(-camFwd.x, -camFwd.z);
      const toHome = Math.atan2(-(a.pad.x - st.pos.x), -(a.pad.z - st.pos.z));
      bearing = ((((toHome - camYaw) * 180) / Math.PI + 540) % 360) - 180;
      dist = Math.hypot(a.pad.x - st.pos.x, a.pad.z - st.pos.z);
    }
    return {
      ...p.hud(),
      aimScreen: scheme === "mouse" && !this.station ? this.project(aim) : null,
      noseScreen: this.station ? null : this.project(nose),
      station: this.station === "sight" ? "Bombsight" : this.station ? (p.turrets.find((t) => t.def.id === this.station)?.def.name ?? null) : null,
      stations: p.turrets.length ? ["Pilot", ...p.turrets.map((t) => t.def.name), ...(p.def.bombBay ? ["Bombsight"] : [])] : [],
      leadScreen: p.spec.gunsight ? this.leadPoint(p) : null,
      homeBearingDeg: -bearing,
      homeDistM: dist,
      service: this.serviceT / BALANCE.air.repairSec,
      onPad: this.onPad(p),
      bail: this.bailHeld / BALANCE.air.bailHoldSec,
      freeLook: this.freeLook,
      scheme,
    };
  }

  /** Redeploy: the player's plane is replaced at the pad. */
  resetPlayerPlane() {
    const s = this.playerPlaneSlot();
    if (s) s.plane.reset(s.spawn.pos, s.spawn.yaw, false);
  }

  /** Runway, pad, hangars and a windsock (no colliders on the flat surfaces). */
  private drawAirstrip(a: AirstripData) {
    this.drawRunway(a.runway, a.pad);
  }

  /** Runways drawn so far, with their side (for dressAirfields). */
  private fields: { r: AirbaseData["runway"]; pad: { x: number; z: number; radius: number }; team: number }[] = [];

  /**
   * Make each runway a working airfield (taxiways, revetments, parked aircraft of that side's
   * nation, hangars, tower, vehicles, crews): see render/airfield.ts.
   */
  dressAirfields(friendly: NationId, enemy: NationId) {
    this.fields.forEach((f, i) => dressAirfield(this.world, f.r, f.pad, f.team === 0 ? friendly : enemy, i + 1));
    // Real enemy aircraft parked on their service pad: get there and you can fly one away.
    for (const b of this.bases) {
      if (b.team === 0 || !b.pad) continue;
      const roster = planesOf(enemy, true).filter((d) => !d.rammer);
      for (let k = 0; k < Math.min(BALANCE.airbase.parkedEnemy, roster.length); k++) {
        const def = roster[k % roster.length];
        const a = (k / BALANCE.airbase.parkedEnemy) * Math.PI * 2;
        const pos = new THREE.Vector3(b.pad.x + Math.cos(a) * b.pad.radius * 0.55, 0, b.pad.z + Math.sin(a) * b.pad.radius * 0.55);
        const plane = new Plane(this.world, this.combat, this.effects, def, b.team, pos, a + Math.PI / 2, def.defaultItems, false);
        this.add(plane, { pos, yaw: a + Math.PI / 2 }, false);
        this.slots[this.slots.length - 1].parked = true;
      }
    }
  }

  private drawRunway(r: AirbaseData["runway"], pad0: { x: number; z: number; radius: number }, team = 0) {
    this.fields.push({ r, pad: pad0, team });
    const scene = this.world.scene;
    const a = { pad: pad0 };
    const runway = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.length), new THREE.MeshStandardMaterial({ color: 0x5f5d55, roughness: 1 }));
    runway.rotation.x = -Math.PI / 2;
    runway.rotation.z = r.yaw;
    runway.position.set(r.x, 0.03, r.z);
    runway.receiveShadow = true;
    scene.add(runway);
    // Centre line dashes.
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xe8e4d4 });
    for (let z = -r.length / 2 + 20; z < r.length / 2 - 20; z += 40) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(1, 16), dashMat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(r.x, 0.05, r.z + z);
      scene.add(d);
    }
    const pad = new THREE.Mesh(new THREE.CircleGeometry(a.pad.radius, 40), new THREE.MeshStandardMaterial({ color: 0x6d6a5e, roughness: 1 }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(a.pad.x, 0.04, a.pad.z);
    scene.add(pad);
    const ring = new THREE.Mesh(new THREE.RingGeometry(a.pad.radius - 1, a.pad.radius, 48), new THREE.MeshBasicMaterial({ color: 0xd8c25a }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(a.pad.x, 0.06, a.pad.z);
    scene.add(ring);
    // (Hangars, parked aircraft and the rest: dressAirfields.)
    const hangarMat = new THREE.MeshStandardMaterial({ color: 0x7a7565, roughness: 0.9 });
    // Windsock.
    this.world.addStaticBox({ x: a.pad.x + 45, y: 4, z: a.pad.z - 30 }, { x: 0.3, y: 8, z: 0.3 }, hangarMat);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3, 8, 1, true).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe46a2a, side: THREE.DoubleSide }));
    sock.position.set(a.pad.x + 46.5, 7.6, a.pad.z - 30);
    scene.add(sock);
  }
}
