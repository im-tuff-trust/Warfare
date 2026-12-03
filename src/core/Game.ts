import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BALANCE } from "../config/balance";
import { NATIONS, NATION_IDS } from "../data/nations";
import { buildMap, fetchMap } from "../maps/loader";
import { Effects } from "../render/effects";
import { ViewModel } from "../render/models";
import { Combat } from "../systems/combat";
import { TargetDummy } from "../systems/dummies";
import { Soldier, emptyIntent, type SoldierIntent } from "../systems/infantry";
import { InfantryCameraRig } from "./Camera";
import { Input } from "./Input";
import { useGameStore } from "./store";
import { World } from "./World";

let rapierReady: Promise<void> | null = null;
function initRapier() {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

/**
 * Owns the render loop and the fixed-step simulation (README §12.3).
 * Milestone 2 scope: one player soldier on a proving ground with target dummies.
 */
export class Game {
  private renderer!: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(BALANCE.camera.fovDeg, 1, 0.05, 4000);
  private world!: World;
  private input!: Input;
  private rig = new InfantryCameraRig(this.camera);
  private viewModel = new ViewModel();
  private effects!: Effects;
  private combat!: Combat;
  private player!: Soldier;
  private dummies: TargetDummy[] = [];
  private spawn = { pos: new THREE.Vector3(), yaw: 0 };
  private sun?: THREE.DirectionalLight;
  private running = false;
  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;
  private respawnIn = 0;
  private stats = { kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0 };
  private intent: SoldierIntent = emptyIntent();

  constructor(private container: HTMLElement) {}

  async start() {
    const store = useGameStore.getState();
    await initRapier();

    const quality = store.settings.graphics;
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== "low", powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === "high" ? 2 : quality === "medium" ? 1.5 : 1));
    this.renderer.shadowMap.enabled = quality !== "low";
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.55;
    this.container.appendChild(this.renderer.domElement);
    this.onResize();
    window.addEventListener("resize", this.onResize);

    this.world = new World();
    this.effects = new Effects(this.world.scene);
    this.combat = new Combat(this.world, this.effects);
    this.world.scene.add(this.camera);
    this.camera.add(this.viewModel.root);

    const map = await fetchMap("test_range");
    buildMap(this.world, map, quality);
    this.sun = this.world.scene.getObjectByName("sun") as THREE.DirectionalLight | undefined;

    const sel = store.selection;
    this.spawn.pos.set(...map.spawn.pos);
    this.spawn.yaw = map.spawn.yaw;
    this.player = new Soldier(this.world, this.combat, {
      nation: sel.nation,
      role: sel.role,
      fireMode: sel.fireMode,
      team: 0,
      position: this.spawn.pos,
      yaw: this.spawn.yaw,
      label: "You",
    });
    this.rig.yaw = this.spawn.yaw;
    this.player.onFired = (_s, recoil) => {
      this.rig.addRecoil(recoil);
      this.viewModel.fired(0.5);
      this.stats.shotsFired++;
    };

    // Dummies wear an enemy nation's colours (first nation that isn't the player's).
    const enemy = NATIONS[NATION_IDS.find((n) => n !== sel.nation) ?? "germany"];
    for (const d of map.dummies) this.dummies.push(new TargetDummy(this.world, enemy, d));

    this.combat.onHit((e) => {
      if (e.attackerId !== this.player.id) return;
      if (e.target === this.player) return;
      this.stats.shotsHit++;
      if (e.result.killed) {
        this.stats.kills++;
        if (e.result.headshot) this.stats.headshots++;
        useGameStore.getState().pushFeed(
          `${e.result.headshot ? "HEADSHOT — " : ""}${e.target.label} down · ${e.weapon.name} · ${Math.round(e.distance)} m`,
        );
      }
      useGameStore.getState().pushHitMarker({
        kill: e.result.killed,
        headshot: e.result.headshot,
        zone: e.result.zone,
        distance: e.distance,
      });
    });

    this.input = new Input(this.renderer.domElement);
    this.input.onPointerLockChange = (locked) => {
      const st = useGameStore.getState();
      st.setPointerLocked(locked);
      st.setPaused(!locked);
    };

    if (import.meta.env.DEV) Object.assign(window, { __game: this, __store: useGameStore });

    useGameStore.getState().setScreen("playing");
    useGameStore.getState().setPaused(true);
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  requestPointerLock() {
    this.input?.requestLock();
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.onResize);
    this.input?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.world?.physics.free();
  }

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private frame = (now: number) => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    const store = useGameStore.getState();
    const paused = store.paused;
    this.input.beginFrame();

    // Mouse look runs per rendered frame for responsiveness.
    const { dx, dy } = this.input.consumeMouseDelta();
    if (!paused && this.player.isAlive()) {
      this.rig.look(dx, dy, store.settings.mouseSensitivity, store.settings.invertY, this.player.zoom());
    }
    if (this.input.wasPressed("toggleView")) this.rig.thirdPerson = !this.rig.thirdPerson;

    if (!paused) {
      const step = 1 / BALANCE.physics.fixedStepHz;
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= step && steps < BALANCE.physics.maxSubSteps) {
        this.tick(step);
        this.accumulator -= step;
        steps++;
      }
      if (steps === BALANCE.physics.maxSubSteps) this.accumulator = 0;
    } else {
      this.input.endTick();
    }

    this.render(dt);
  };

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
    i.switchWeapon = inp.wheelSteps();
    i.medkit = inp.wasPressed("medkit");
    i.binoculars = inp.isDown("binoculars");
    i.yaw = this.rig.aimYaw();
    i.pitch = this.rig.aimPitch();
    i.aimOrigin = this.camera.position.clone();
    i.aimDir = this.rig.forward(new THREE.Vector3());
    return i;
  }

  private tick(dt: number) {
    if (this.player.isAlive()) {
      this.player.update(dt, this.buildIntent());
    } else {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) {
        this.player.respawn(this.spawn.pos, this.spawn.yaw);
        this.rig.yaw = this.spawn.yaw;
        this.rig.pitch = 0;
      }
    }
    for (const d of this.dummies) d.update(dt);
    this.combat.update(dt);
    this.world.step(dt);
    this.input.endTick();

    if (!this.player.isAlive() && this.respawnIn <= 0) {
      this.respawnIn = BALANCE.battle.respawnDelaySec;
      useGameStore.getState().pushFeed("You were killed. Respawning…");
    }
  }

  private render(dt: number) {
    const p = this.player;
    this.camera.updateMatrixWorld();
    this.rig.setZoom(p.zoom());
    const eye = p.eye(new THREE.Vector3());
    if (!p.isAlive()) {
      eye.y = p.position.y + 0.4;
    }
    this.rig.update(dt, eye, this.world);

    const firstPerson = !this.rig.thirdPerson;
    p.model.setVisible(!firstPerson || !p.isAlive());
    this.viewModel.root.visible = firstPerson && p.isAlive() && !p.isScoped();
    this.viewModel.setWeaponClass(p.weapon.def.class);
    this.viewModel.update(dt, p.aiming, p.movingAmount(), this.world.time, p.weapon.reloading ? 1 : 0);

    if (this.sun) {
      // Keep the shadow frustum centred on the player.
      const off = new THREE.Vector3(60, 90, 40);
      this.sun.target.position.copy(p.position);
      this.sun.position.copy(p.position).add(off);
    }

    this.effects.update(dt);
    this.renderer.render(this.world.scene, this.camera);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 20;
      useGameStore.getState().setHud({
        ...p.hud(),
        ...this.stats,
        thirdPerson: this.rig.thirdPerson,
        fps: this.fps,
        respawnIn: p.isAlive() ? 0 : Math.max(0, this.respawnIn),
      });
    }
  }
}
