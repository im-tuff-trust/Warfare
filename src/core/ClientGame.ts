import * as THREE from "three";
import { audio } from "../audio/audio";
import { BALANCE } from "../config/balance";
import { HELICOPTERS } from "../data/helicopters";
import { NATIONS } from "../data/nations";
import { getPlane } from "../data/planes";
import type { RoleId } from "../data/roles";
import { getTank, tankDims } from "../data/tanks";
import { buildHeadquarters, campSpawnPoint } from "../maps/camp";
import { Atmosphere } from "../render/weather";
import { Buildings } from "../systems/buildings";
import { buildMap, fetchMap, labelSprite, type MapData } from "../maps/loader";
import { unpack } from "../net/hostBridge";
import { STANCES, WEAPON_CLASSES, r3, vec, type EntitySpec, type HostMsg, type Snapshot, type StartInfo } from "../net/protocol";
import { net } from "../net/session";
import { AircraftMarkers, type MarkedAircraft } from "../render/aircraftMarkers";
import { cullDetail } from "../render/detail";
import { Effects } from "../render/effects";
import { HeliModel } from "../render/heliModel";
import { BoatModel } from "../render/boatModel";
import { updateSea } from "../render/sea";
import { BOATS } from "../data/boats";
import { SoldierModel, ViewModel } from "../render/models";
import { ObjectiveMarkers } from "../render/objectiveMarkers";
import { PlaneModel } from "../render/planeModel";
import { TankModel } from "../render/tankModel";
import { Combat } from "../systems/combat";
import { Soldier, emptyIntent, type SoldierIntent } from "../systems/infantry";
import { Battle } from "../systems/objectives";
import { InfantryCameraRig } from "./Camera";
import { Input } from "./Input";
import { World } from "./World";
import { initRapier } from "./Game";
import { useGameStore, type AfterAction, type MinimapItem } from "./store";
import { ShiftLock } from "./shiftLock";

interface SoldierPuppet {
  kind: "s";
  model: SoldierModel;
  team: number;
  target: THREE.Vector3;
  yaw: number;
  dead: boolean;
  stance: number;
  weapon: number;
}
interface TankPuppet {
  kind: "t";
  model: TankModel;
  team: number;
  target: THREE.Vector3;
  quat: THREE.Quaternion;
}
interface PlanePuppet {
  kind: "p";
  model: PlaneModel;
  team: number;
  target: THREE.Vector3;
  quat: THREE.Quaternion;
  alive: boolean;
  throttle: number;
}
interface HeliPuppet {
  kind: "h";
  model: HeliModel;
  team: number;
  target: THREE.Vector3;
  yaw: number;
  rotor: number;
  alive: boolean;
}
interface BoatPuppet {
  kind: "n";
  model: BoatModel;
  /** Position last frame (speed for the animations). */
  last?: THREE.Vector3;
  team: number;
  target: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  alive: boolean;
}
type Puppet = SoldierPuppet | TankPuppet | PlanePuppet | HeliPuppet | BoatPuppet;

/**
 * A multiplayer client's battle (README §2, team PvP over peer-to-peer). The host simulates the
 * battle; this browser builds the same map, moves its own soldier (instant controls), reports it
 * and its shots, and draws everything else from the host's snapshots: other soldiers, tanks,
 * aircraft, effects, sounds, capture points and tickets.
 */
export class ClientGame {
  private renderer!: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(BALANCE.camera.fovDeg, 1, 0.05, 12000);
  private rig = new InfantryCameraRig(this.camera);
  private viewModel = new ViewModel();
  private world!: World;
  private effects!: Effects;
  private atmosphere: Atmosphere | null = null;
  private buildings: Buildings | null = null;
  private combat!: Combat;
  private input!: Input;
  private map!: MapData;
  private me!: Soldier;
  private intent: SoldierIntent = emptyIntent();
  private specs = new Map<number, EntitySpec>();
  private puppets = new Map<number, Puppet>();
  private battle: Battle | null = null;
  private objectiveMarkers: ObjectiveMarkers | null = null;
  private aircraftMarkers: AircraftMarkers | null = null;
  private sun?: THREE.DirectionalLight;
  private running = false;
  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private sendTicks = 0;
  private hudTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;
  private hp = 100;
  private maxHp = 100;
  private alive = true;
  private respawnIn = 0;
  private damageFlash = 0;
  private startedAt = performance.now();
  private shotsFired = 0;
  private result: { winner: number; reason: string } | null = null;
  private shiftLock = new ShiftLock();
  private unsubNet: (() => void) | null = null;

  constructor(
    private container: HTMLElement,
    private info: StartInfo,
  ) {}

  private get team() {
    return this.info.team;
  }

  async start() {
    this.rig.shiftLock = useGameStore.getState().settings.shiftLock ?? true;
    const store = useGameStore.getState();
    await initRapier();
    const quality = store.settings.graphics;
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== "low", powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === "high" ? 1.5 : quality === "medium" ? 1.25 : 1));
    this.renderer.shadowMap.enabled = quality !== "low";
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.55;
    this.container.appendChild(this.renderer.domElement);
    this.onResize();
    window.addEventListener("resize", this.onResize);

    this.world = new World();
    this.effects = new Effects(this.world.scene);
    this.effects.replayShellPaths = true;
    this.combat = new Combat(this.world, this.effects);
    this.world.scene.add(this.camera);
    this.camera.add(this.viewModel.root);

    this.map = await fetchMap(this.info.map);
    SoldierModel.attachLod(this.world.scene);
    const before = new Set(this.world.scene.children);
    buildMap(this.world, this.map, quality);
    for (const c of this.map.camps ?? []) buildHeadquarters(this.world, c, labelSprite);
    this.world.finishStatics(before);
    this.sun = this.world.scene.getObjectByName("sun") as THREE.DirectionalLight | undefined;
    // The host's weather and hour.
    // DESIGN-NOTE: night flares are this client's own (fired at random over the fighting, as the
    // host's are); they're light only — who can see whom is the host's business.
    this.atmosphere = new Atmosphere(this.world.scene, this.renderer, this.info.weather ?? "clear", this.info.timeOfDay ?? "day");
    // Houses come down when the host says so.
    // DESIGN-NOTE: the rubble heap is laid out here at random, so its stones may sit a little
    // differently from the host's.
    this.buildings = new Buildings(this.world, this.effects);
    if (this.map.objectives?.length) {
      this.battle = new Battle(this.map.objectives);
      this.objectiveMarkers = new ObjectiveMarkers(this.world.scene, this.battle.points, labelSprite, (x, z) => this.world.terrainHeight(x, z));
    }
    this.aircraftMarkers = new AircraftMarkers(this.world.scene);

    // Our soldier: at our camp until the host places us.
    const camp = this.map.camps?.find((c) => c.team === this.team);
    this.spawnMe(camp ? campSpawnPoint(camp, 20, "infantry") : new THREE.Vector3(...this.map.spawn.pos), camp?.yaw ?? 0);

    // Our shots go to the host (which decides hits); we still draw them here at once.
    const fire = this.combat.fire.bind(this.combat);
    this.combat.fire = (shooter, weapon, origin, dir, muzzle, mult) => {
      if (shooter === this.me) net.send({ t: "fire", o: vec(origin), d: [r3(dir.x), r3(dir.y), r3(dir.z)], m: vec(muzzle) });
      return fire(shooter, weapon, origin, dir, muzzle, mult);
    };

    this.input = new Input(this.renderer.domElement);
    this.input.onPointerLockChange = (locked) => {
      const st = useGameStore.getState();
      st.setPointerLocked(locked);
      st.setPaused(!locked);
    };
    net.onHostMsg = (m) => this.onMsg(m);
    // Losing the host ends the battle here.
    this.unsubNet = net.subscribe((s) => {
      if (s.phase === "error" && !this.result) this.onMsg({ t: "end", winner: -1, reason: s.error ?? "Lost the connection to the host" });
    });
    net.send({ t: "ready" });

    if (import.meta.env.DEV) Object.assign(window, { __client: this, __store: useGameStore });
    store.setScreen("playing");
    store.setPaused(true);
    store.pushFeed(`You fight for the ${NATIONS[this.info.nations[this.team]].adjective} side — take the objectives`);
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private spawnMe(pos: THREE.Vector3, yaw: number) {
    this.me?.dispose();
    this.me = new Soldier(this.world, this.combat, {
      nation: this.info.nations[this.team],
      role: this.info.role as RoleId,
      fireMode: this.info.fireMode,
      team: this.team,
      position: pos,
      yaw,
    });
    this.me.onFired = (_s, recoil) => {
      this.rig.addRecoil(recoil);
      this.viewModel.fired(0.5);
      this.shotsFired++;
    };
    this.rig.yaw = yaw;
  }

  // ── Messages from the host ───────────────────────────────────────────

  private onMsg(m: HostMsg) {
    switch (m.t) {
      case "spec":
        for (const sp of m.list) this.specs.set(sp.id, sp);
        break;
      case "snap":
        this.applySnapshot(m);
        break;
      case "fx": {
        const fx = this.effects as unknown as Record<string, (...a: unknown[]) => unknown>;
        for (const [name, args] of m.list) fx[name]?.(...args.map(unpack));
        break;
      }
      case "sfx":
        for (const [kind, p, size] of m.list) audio.play(kind as Parameters<typeof audio.play>[0], new THREE.Vector3(...p), size);
        break;
      case "you": {
        if (m.hp < this.hp - 0.5 && m.alive) this.damageFlash = 1;
        this.hp = m.hp;
        this.maxHp = m.max;
        this.respawnIn = m.respawnIn;
        if (m.teleport) {
          this.spawnMe(new THREE.Vector3(...m.teleport), m.yaw ?? 0);
          this.alive = true;
        } else if (!m.alive && this.alive) {
          this.alive = false;
          // Fall where we stand.
          this.me.applyExplosion(100000);
          useGameStore.getState().pushFeed(Number.isFinite(m.respawnIn) ? "You were killed — redeploying at the camp" : "You were killed — no reinforcements left");
        }
        break;
      }
      case "feed":
        useGameStore.getState().pushFeed(m.text);
        break;
      case "house":
        this.buildings?.collapseAt(m.i, true);
        break;
      case "end":
        this.result = { winner: m.winner, reason: m.reason };
        useGameStore.getState().setBattleResult({ won: m.winner === this.team, reason: m.reason });
        if (document.pointerLockElement) document.exitPointerLock();
        break;
    }
  }

  private applySnapshot(m: Snapshot) {
    const seen = new Set<number>();
    const scene = this.world.scene;
    for (const r of m.s) {
      const id = r[0];
      const sp = this.specs.get(id);
      if (!sp || sp.k !== "s") continue;
      seen.add(id);
      let p = this.puppets.get(id) as SoldierPuppet | undefined;
      if (!p) {
        const model = new SoldierModel(NATIONS[sp.nation], { role: sp.role });
        scene.add(model.root);
        model.root.position.set(r[1], r[2], r[3]);
        p = { kind: "s", model, team: sp.team, target: new THREE.Vector3(r[1], r[2], r[3]), yaw: r[4], dead: false, stance: -1, weapon: -1 };
        this.puppets.set(id, p);
      }
      p.target.set(r[1], r[2], r[3]);
      p.yaw = r[4];
      const flags = r[9];
      const an = p.model.anim;
      an.velX = r[7];
      an.velZ = r[8];
      an.aiming = !!(flags & 2);
      an.grounded = !!(flags & 4);
      an.sprinting = !!(flags & 8);
      an.reloading = !!(flags & 64);
      an.chute = flags & 32 ? "open" : "none";
      p.model.setAimPitch(r[5]);
      if (r[6] !== p.stance) {
        p.stance = r[6];
        p.model.setStance(STANCES[r[6]] ?? "stand");
      }
      if (r[10] !== p.weapon && r[10] >= 0) {
        p.weapon = r[10];
        p.model.setWeaponClass(WEAPON_CLASSES[r[10]], false);
      }
      const dead = !(flags & 1);
      if (dead !== p.dead) {
        p.dead = dead;
        p.model.setDead(dead);
      }
      p.model.setVisible(!(flags & 16));
    }
    for (const r of m.k) {
      const id = r[0];
      const sp = this.specs.get(id);
      if (!sp || sp.k !== "t") continue;
      seen.add(id);
      let p = this.puppets.get(id) as TankPuppet | undefined;
      if (!p) {
        const def = getTank(sp.def);
        const model = new TankModel(def, tankDims(def), NATIONS[sp.nation]);
        scene.add(model.root);
        model.root.position.set(r[1], r[2], r[3]);
        model.root.quaternion.set(r[4], r[5], r[6], r[7]);
        p = { kind: "t", model, team: sp.team, target: new THREE.Vector3(), quat: new THREE.Quaternion() };
        this.puppets.set(id, p);
      }
      p.target.set(r[1], r[2], r[3]);
      p.quat.set(r[4], r[5], r[6], r[7]);
      p.model.pose(r[8], r[9], r[10], r[10] > 0.05);
      p.model.setDestroyed(!r[11], 0);
    }
    for (const r of m.a) {
      const id = r[0];
      const sp = this.specs.get(id);
      if (!sp || sp.k !== "p") continue;
      seen.add(id);
      let p = this.puppets.get(id) as PlanePuppet | undefined;
      if (!p) {
        const model = new PlaneModel(getPlane(sp.def), NATIONS[sp.nation]);
        scene.add(model.root);
        model.root.position.set(r[1], r[2], r[3]);
        model.root.quaternion.set(r[4], r[5], r[6], r[7]);
        p = { kind: "p", model, team: sp.team, target: new THREE.Vector3(), quat: new THREE.Quaternion(), alive: true, throttle: 0 };
        this.puppets.set(id, p);
      }
      p.target.set(r[1], r[2], r[3]);
      p.quat.set(r[4], r[5], r[6], r[7]);
      if (p.alive !== !!r[8]) p.model.setDestroyed(!r[8]);
      p.alive = !!r[8];
      p.throttle = r[9];
    }
    for (const r of m.h) {
      const id = r[0];
      const sp = this.specs.get(id);
      if (!sp || sp.k !== "h") continue;
      const def = HELICOPTERS.find((d) => d.id === sp.def);
      if (!def) continue;
      seen.add(id);
      let p = this.puppets.get(id) as HeliPuppet | undefined;
      if (!p) {
        const model = new HeliModel(def, NATIONS[sp.nation]);
        scene.add(model.root);
        model.root.position.set(r[1], r[2], r[3]);
        p = { kind: "h", model, team: sp.team, target: new THREE.Vector3(), yaw: r[4], rotor: 0, alive: true };
        this.puppets.set(id, p);
      }
      p.target.set(r[1], r[2], r[3]);
      p.yaw = r[4];
      p.alive = !!r[5];
      p.rotor = r[6];
    }
    for (const r of m.n ?? []) {
      const id = r[0];
      const sp = this.specs.get(id);
      if (!sp || sp.k !== "n") continue;
      const def = BOATS.find((d) => d.id === sp.def);
      if (!def) continue;
      seen.add(id);
      let p = this.puppets.get(id) as BoatPuppet | undefined;
      if (!p) {
        const model = new BoatModel(def, NATIONS[sp.nation]);
        scene.add(model.root);
        model.root.position.set(r[1], r[2], r[3]);
        model.root.rotation.y = r[4];
        p = { kind: "n", model, team: sp.team, target: new THREE.Vector3(), yaw: r[4], pitch: 0, roll: 0, alive: true };
        this.puppets.set(id, p);
      }
      p.target.set(r[1], r[2], r[3]);
      p.yaw = r[4];
      p.pitch = r[5];
      p.roll = r[6];
      if (p.alive !== !!r[7]) p.model.setDestroyed(!r[7]);
      p.alive = !!r[7];
      p.model.setRamp(r[8]);
      p.model.aimGun(r[9], r[10]);
      p.model.setPeriscope(!!r[11]);
      // A sub's hull is 2 m+ down once it's submerged: the men on deck have gone below.
      p.model.setCrewVisible(!!r[7] && r[2] > -2);
    }
    for (const [id, p] of this.puppets) {
      if (seen.has(id)) continue;
      scene.remove(p.model.root);
      if (p.kind === "s" || p.kind === "n") p.model.dispose();
      this.puppets.delete(id);
    }
    // Capture points and tickets, from our side's point of view.
    if (m.b && this.battle) {
      const B = this.battle;
      m.b.points.forEach(([owner, control, p0, p1], i) => {
        const pt = B.points[i];
        if (!pt) return;
        pt.owner = owner === -1 ? -1 : owner === this.team ? 0 : 1;
        pt.control = this.team === 0 ? control : -control;
        pt.present = this.team === 0 ? [p0, p1] : [p1, p0];
      });
      B.tickets[0] = m.b.tickets[this.team];
      B.tickets[1] = m.b.tickets[1 - this.team];
      B.timeLeft = m.b.timeLeft;
    }
  }

  // ── Loop ─────────────────────────────────────────────────────────────

  private frame = (now: number) => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.max(0, Math.min(0.1, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
    const st = useGameStore.getState();
    this.input.beginFrame();
    const { dx, dy } = this.input.consumeMouseDelta();
    if (!st.paused && this.alive) this.rig.look(dx, dy, st.settings.mouseSensitivity, st.settings.invertY, this.me.zoom());
    if (!st.paused && this.input.pressedThisFrame("toggleView")) this.rig.thirdPerson = !this.rig.thirdPerson;
    // Shift lock: L, or a clean tap of Shift (core/shiftLock.ts).
    const lock = st.paused ? null : this.shiftLock.input(this.input, this.rig, this.alive);
    if (lock !== null) {
      st.updateSettings({ shiftLock: lock });
      st.pushFeed(lock ? "Shift lock ON — over the shoulder, you face where you look" : "Shift lock OFF — free camera, you face where you run");
    }

    // The battle runs on whether or not this player has the menu open.
    const step = 1 / BALANCE.physics.fixedStepHz;
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= step && steps < BALANCE.physics.maxSubSteps) {
      this.tick(step, st.paused || !this.alive || !!this.result);
      this.accumulator -= step;
      steps++;
    }
    if (steps === BALANCE.physics.maxSubSteps) this.accumulator = 0;
    this.render(dt);
    this.input.endFrame();
  };

  private tick(dt: number, idle: boolean) {
    const me = this.me;
    me.update(dt, idle ? emptyIntent() : this.buildIntent());
    this.input.endTick();
    this.combat.update(dt);
    this.world.step(dt);
    // Our state to the host, 20 times a second.
    if (++this.sendTicks >= 3 && me.isAlive()) {
      this.sendTicks = 0;
      const an = me.model.anim;
      net.send({
        t: "state",
        s: {
          p: vec(me.position),
          yaw: r3(me.yaw),
          pitch: r3(me.pitch),
          stance: me.stance,
          vx: r3(an.velX),
          vz: r3(an.velZ),
          vy: r3(an.vy),
          grounded: an.grounded,
          sprint: me.sprinting,
          aim: me.aiming,
          reload: me.weapon.reloading,
          weapon: me.weaponIndex,
        },
      });
    }
  }

  private buildIntent(): SoldierIntent {
    const i = this.intent;
    const inp = this.input;
    i.moveZ = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    i.moveX = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    i.sprint = inp.isDown("sprint");
    i.jump = inp.wasPressed("jump");
    i.toggleCrouch = inp.wasPressed("crouch");
    i.toggleProne = inp.wasPressed("prone");
    i.aim = inp.mouseDown(2);
    i.trigger = inp.mouseDown(0) || inp.mousePressed(0);
    i.reload = inp.wasPressed("reload");
    const scoped = this.me.isScoped() || inp.isDown("binoculars");
    const wheel = inp.wheelSteps();
    const zoomKeys = (inp.wasPressed("zoomIn") ? -1 : 0) + (inp.wasPressed("zoomOut") ? 1 : 0);
    if (scoped && (wheel || zoomKeys)) this.me.zoomScope(wheel || zoomKeys);
    i.switchWeapon = scoped ? 0 : wheel;
    i.medkit = inp.wasPressed("medkit");
    i.binoculars = inp.isDown("binoculars");
    i.stance = undefined;
    i.yaw = this.rig.aimYaw();
    i.pitch = this.rig.aimPitch();
    i.aimOrigin = this.camera.position.clone();
    i.aimDir = this.rig.forward(new THREE.Vector3());
    this.shiftLock.apply(i, this.rig, this.me.yaw, true);
    return i;
  }

  private render(dt: number) {
    const me = this.me;
    const z = me.zoom();
    this.rig.setZoom(this.rig.thirdPerson && !me.isScoped() ? 1 + (z - 1) * BALANCE.camera.thirdPersonAim.zoomFraction : z);
    const eye = me.eye(new THREE.Vector3());
    if (!me.isAlive()) eye.y = me.position.y + 0.4;
    this.rig.update(dt, eye, this.world, { aiming: me.aiming && me.isAlive(), sprinting: me.sprinting });
    const firstPerson = !this.rig.thirdPerson;
    me.model.setVisible(!firstPerson || !me.isAlive());

    // Puppets ease toward the latest snapshot.
    const k = 1 - Math.exp(-dt * 12);
    for (const p of this.puppets.values()) {
      const root = p.model.root;
      root.position.lerp(p.target, k);
      if (p.kind === "s") {
        let d = p.yaw - root.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        root.rotation.y += d * k;
      } else if (p.kind === "n") {
        let d = p.yaw - root.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        root.rotation.y += d * k;
        p.model.body.rotation.set(p.pitch, 0, p.roll, "YXZ");
        // Speed from how far she moved this frame (flag, screws, wake).
        const moved = p.last ? Math.hypot(root.position.x - p.last.x, root.position.z - p.last.z) : 0;
        (p.last ??= new THREE.Vector3()).copy(root.position);
        root.updateMatrixWorld();
        const v = dt > 0 ? moved / dt : 0;
        p.model.animate(dt, Math.min(1, v / Math.max(1, (p.model.def.maxSpeedKmh * BALANCE.naval.speedMult[p.model.def.kind]) / 3.6)), root.position.y > -2, p.alive);
      } else if (p.kind === "t") root.quaternion.slerp(p.quat, k);
      else if (p.kind === "p") {
        root.quaternion.slerp(p.quat, k);
        p.model.update(dt, p.throttle, p.alive, root.position.y - this.world.terrainHeight(root.position.x, root.position.z) < 8, true, true);
      } else {
        let d = p.yaw - root.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        root.rotation.y += d * k;
        p.model.update(dt, p.rotor, 0, 0);
      }
    }
    SoldierModel.tickAll(dt, this.camera);
    this.viewModel.setNation(me.nation);
    this.viewModel.root.visible = firstPerson && me.isAlive() && !me.isScoped();
    this.viewModel.setWeaponClass(me.weapon.def.class);
    this.viewModel.update(dt, me.aiming, me.movingAmount(), this.world.time, me.weapon.reloading ? 1 : 0);

    if (this.sun) {
      const toSun = (this.sun.userData.toSun as THREE.Vector3 | undefined) ?? new THREE.Vector3(0.5, 0.75, 0.35);
      this.sun.target.position.copy(me.position);
      this.sun.position.copy(me.position).addScaledVector(toSun, 150);
    }
    if (this.battle) this.objectiveMarkers?.update(this.battle.points, this.world.time);
    this.atmosphere?.update(dt, this.camera, () =>
      (this.battle?.points ?? []).filter((o) => o.present[0] > 0 || o.present[1] > 0).map((o) => new THREE.Vector3(o.x, this.world.terrainHeight(o.x, o.z), o.z)),
    );
    updateSea(this.world.time);
    this.aircraftMarkers?.update(this.flying(), this.camera);
    this.effects.update(dt, this.camera);
    cullDetail(this.world.scene, this.camera, this.renderer.domElement.height, this.world.time);
    this.renderer.render(this.world.scene, this.camera);

    const st = useGameStore.getState();
    audio.setVolume(st.paused ? 0 : st.settings.volume);
    audio.setListener(this.camera);
    for (const [id, p] of this.puppets) {
      if (p.kind === "p" && p.alive) audio.engine(id, "plane", p.model.root.position, p.throttle);
      if (p.kind === "h" && p.alive) audio.engine(id, "heli", p.model.root.position, p.rotor);
    }
    audio.endFrame();

    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 1 / 20;
    st.setHud({
      ...me.hud(),
      health: this.hp,
      maxHealth: this.maxHp,
      kills: 0,
      headshots: 0,
      shotsFired: this.shotsFired,
      shotsHit: 0,
      squadKills: 0,
      thirdPerson: this.rig.thirdPerson,
      shiftLock: this.rig.shiftLock,
      fps: this.fps,
      respawnIn: this.alive ? 0 : Math.max(0.01, this.respawnIn),
      damageFlash: this.damageFlash,
      mode: "infantry",
      nearTank: false,
      nearEnemyTank: false,
      para: null,
      nearPlane: false,
      chute: me.chute,
      marks: [],
      heli: null,
    });
    st.setTankHud(null);
    st.setPlaneHud(null);
    st.setSquadHud([]);
    st.setMinimap(this.minimap());
    const B = this.battle;
    st.setBattle(
      B
        ? {
            tickets: [B.tickets[0], B.tickets[1]],
            startTickets: BALANCE.battle.startingTickets,
            timeLeft: B.timeLeft,
            points: B.points.map((p) => ({
              id: p.id,
              name: p.name,
              owner: p.owner,
              control: p.control,
              contested: p.present[0] > 0 && p.present[1] > 0,
              here: (me.position.x - p.x) ** 2 + (me.position.z - p.z) ** 2 <= p.r * p.r,
            })),
          }
        : null,
    );
  }

  private flying(): MarkedAircraft[] {
    const out: MarkedAircraft[] = [];
    for (const [id, p] of this.puppets) {
      if ((p.kind === "p" || p.kind === "h") && p.alive && p.model.root.position.y - this.world.terrainHeight(p.model.root.position.x, p.model.root.position.z) > 5)
        out.push({ key: p, pos: p.model.root.position, team: p.team === this.team ? 0 : 1 });
      void id;
    }
    return out;
  }

  private minimap() {
    const R = BALANCE.spotting.minimapRadiusM;
    const me = this.me.position;
    const yaw = this.rig.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const items: MinimapItem[] = [];
    const add = (x0: number, z0: number, kind: MinimapItem["kind"], extra?: Partial<MinimapItem>) => {
      const dx = x0 - me.x;
      const dz = z0 - me.z;
      let x = (dx * -fz + dz * fx) / R;
      let y = -(dx * fx + dz * fz) / R;
      const len = Math.hypot(x, y);
      if (len > 0.95) {
        if (kind !== "objective") return;
        x *= 0.95 / len;
        y *= 0.95 / len;
      }
      items.push({ x, y, kind, ...extra });
    };
    for (const o of this.battle?.points ?? []) add(o.x, o.z, "objective", { label: o.id, owner: o.owner });
    for (const p of this.puppets.values()) {
      if (p.team !== this.team) continue;
      const pos = p.model.root.position;
      if (p.kind === "s" && !p.dead && p.model.root.visible) add(pos.x, pos.z, "ally");
      else if (p.kind === "t") add(pos.x, pos.z, "tank");
      else if (p.kind === "n" && p.alive) add(pos.x, pos.z, "boat");
    }
    items.push({ x: 0, y: 0, kind: "self" });
    return { offline: false, radiusM: R, items };
  }

  requestPointerLock() {
    this.input?.requestLock();
  }

  afterAction(): AfterAction {
    const B = this.battle;
    return {
      result: this.result ? { won: this.result.winner === this.team, reason: this.result.reason } : null,
      nation: this.info.nations[this.team],
      enemy: this.info.nations[1 - this.team],
      difficulty: this.info.difficulty,
      durationSec: (performance.now() - this.startedAt) / 1000,
      kills: 0,
      headshots: 0,
      shotsFired: this.shotsFired,
      shotsHit: 0,
      squadKills: 0,
      friendlyLosses: 0,
      enemyLosses: 0,
      generals: { ours: "—", theirs: "—" },
      tickets: B ? [Math.ceil(B.tickets[0]), Math.ceil(B.tickets[1])] : [0, 0],
      objectives: (B?.points ?? []).map((p) => ({ name: `${p.id} · ${p.name}`, owner: p.owner })),
      mode: "battle",
      squadLosses: 0,
      aircraftKills: 0,
      vehicleKills: 0,
      buildingsDown: 0,
      patched: 0,
      medals: [],
    };
  }

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    net.onHostMsg = undefined;
    this.unsubNet?.();
    audio.stopAll();
    SoldierModel.detachLod();
    this.aircraftMarkers?.dispose();
    this.atmosphere?.dispose();
    window.removeEventListener("resize", this.onResize);
    this.input?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.world?.physics.free();
  }
}
