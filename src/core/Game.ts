import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { audio } from "../audio/audio";
import { BALANCE } from "../config/balance";
import type { Action } from "../config/controls";
import { NATIONS, NATION_IDS } from "../data/nations";
import { ORDER_LABELS, ORDER_TYPES, wheelSector, type CoverBox, type OrderType } from "../ai/tactics";
import { buildMap, fetchMap, labelSprite, skyEnvironment } from "../maps/loader";
import { Grass } from "../render/grass";
import { climateOf } from "../data/climates";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { Command, type CommandEvent } from "../systems/command";
import { Battle, type BattleEvent, type ObjectiveState } from "../systems/objectives";
import { ObjectiveMarkers } from "../render/objectiveMarkers";
import { AircraftMarkers, type MarkedAircraft } from "../render/aircraftMarkers";
import { HostBridge } from "../net/hostBridge";
import { net } from "../net/session";
import { buildHeadquarters, campExitRoute, campSpawnPoint, type CampData, type HeadquartersLayout } from "../maps/camp";
import { SniperTeam } from "../systems/sniperTeam";
import { HeliOps } from "../systems/heliOps";
import { emptyHeliIntent, type HeliIntent } from "../systems/helicopter";
import { TankBrain } from "../ai/tankAI";
import { Effects } from "../render/effects";
import { SquadMarkers } from "../render/markers";
import { Glints, type GlintSource } from "../render/glint";
import { SoldierModel, ViewModel } from "../render/models";
import { cullDetail } from "../render/detail";
import { Combat } from "../systems/combat";
import { TargetDummy } from "../systems/dummies";
import { Hostiles } from "../systems/hostiles";
import { emptyIntent, Soldier, type SoldierIntent } from "../systems/infantry";
import type { Helicopter } from "../systems/helicopter";
import { healFraction } from "../systems/damage";
import { Squad } from "../systems/squad";
import { Spotting, type Spotter } from "../systems/spotting";
import { Plane, emptyPlaneIntent } from "../systems/plane";
import { GeneralOrders } from "../systems/generalOrders";
import { FireSupport, SUPPORT_NAMES } from "../systems/support";
import { Atmosphere } from "../render/weather";
import { ShiftLock } from "./shiftLock";
import { Buildings } from "../systems/buildings";
import { EnemyRadio } from "../systems/chatter";
import type { ChatterKind } from "../data/radioVoices";
import { AirfieldDefense, EscortMission, type GameMode } from "../systems/missions";
import { applyBattle, currentStage, loadCampaign, newCampaign, saveCampaign, ticketFraction, type CampaignState } from "../systems/campaign";
import { CAMPAIGN } from "../data/campaign";
import { awardMedals } from "../data/medals";
import { attitude } from "../systems/flight";
import { AirController } from "./AirController";
import { ParaController, type DropRun } from "./ParaController";
import { checkDropZone, compassDirection } from "../systems/dropZone";
import { planesOf, type PlaneDef } from "../data/planes";
import type { NationId } from "../data/nations";
import type { MapData, VehicleSpawn } from "../maps/loader";
import { aiFireModes, type RoleId } from "../data/roles";
import { Tank, emptyTankIntent, type TankIntent } from "../systems/tank";
import { battleTanksOf, CREW_NAMES, getTank, spaagOf, tanketteOf, type CrewRole, type ShellKind } from "../data/tanks";
import { ballisticDropAngle } from "../systems/ballistics";
import { yawTo } from "../ai/tactics";
import { InfantryCameraRig, TankCameraRig, VISION_SLOTS } from "./Camera";
import { Input } from "./Input";
import { DEFAULT_DROP_ZONE, garageChoice, hangarChoice, useGameStore, type AfterAction, type BattleHud, type Difficulty, type HudState, type MinimapItem, type MinimapState, type SquadMemberHud, type WheelState } from "./store";
import { GROUPS, World, type Damageable } from "./World";
import { collisionLoser, sweptContacts, type Flier } from "../systems/midair";
import { Navy } from "../systems/navy";
import { emptyBoatIntent, type Boat, type BoatIntent } from "../systems/boat";
import { InteriorWalk } from "../systems/interiorWalk";
import { boatInterior, heliInterior, planeInterior, tankInterior, type Interior } from "../render/interiors";
import { BeachAssault } from "../systems/beachAssault";
import { updateSea } from "../render/sea";

let rapierReady: Promise<void> | null = null;
export function initRapier() {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

const ORDER_HOTKEYS: [Action, OrderType][] = [
  ["orderTakeCover", "takeCover"],
  ["orderHold", "hold"],
  ["orderFire", "fire"],
  ["orderFollow", "follow"],
  ["orderRush", "rush"],
];
const ORDER_KEY_LABEL: Record<OrderType, string> = { takeCover: "F1", hold: "F2", fire: "F3", follow: "F4", rush: "F5" };
const SOLDIER_KEYS: Action[] = ["soldier1", "soldier2", "soldier3", "soldier4", "soldier5", "soldier6"];
const ORDER_RANGE_M = 400;
/** Aiming at a squadmate closer than this targets an order at them alone. */
const SINGLE_ORDER_RANGE_M = 30;
const CALLOUT_COOLDOWN_SEC = 1.5;
const AMMO_KEYS: [Action, ShellKind][] = [
  ["soldier1", "AP"],
  ["soldier2", "HE"],
  ["soldier3", "APCR"],
];


interface TankSlot {
  tank: Tank;
  spawn: { pos: THREE.Vector3; yaw: number };
  respawnIn: number;
  /** AI crew (enemy tanks and friendly AI tanks); none for the player's own tank. */
  brain?: TankBrain;
}

interface OpenWheel {
  kind: "order" | "squad";
  dx: number;
  dy: number;
  selected: number;
  /** Order wheel: aimed squad member at the time Q was pressed. */
  only?: Soldier;
}

/**
 * Owns the render loop and the fixed-step simulation (README §12.3).
 * Milestone 4 scope: the player's squad and tank on a proving ground with infantry and tank targets.
 */
export class Game {
  private renderer!: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(BALANCE.camera.fovDeg, 1, 0.05, 12000);
  private air!: AirController;
  /** Radio calls to HQ for artillery, smoke and air strikes. */
  private support!: FireSupport;
  /** The town's houses, which explosions can bring down. */
  private buildings!: Buildings;
  private para!: ParaController;
  private mapData!: MapData;
  private enemyNation: NationId = "germany";
  /** Seconds until the next enemy airborne assault. */
  private enemyDropIn = 0;
  private world!: World;
  private input!: Input;
  private rig = new InfantryCameraRig(this.camera);
  private tankRig = new TankCameraRig(this.camera);
  private tanks: TankSlot[] = [];
  private tankIntent: TankIntent = emptyTankIntent();
  private bailHeld = 0;
  private spotting!: Spotting;
  /** Helicopters: the player's (deploy option) and the rescue call. */
  private heliOps!: HeliOps;
  /** Tank crews still to climb out (one at a time). */
  private crewExits: { at: number; tank: Tank; spawn: () => void }[] = [];
  /** Sniper team (deploy option): marks, spotter callouts. */
  private sniper!: SniperTeam;

  /** Crewmen who left a tank, and which seat they came from (for re-crewing). */
  private crewOrigin = new Map<Soldier, { tank: Tank; role: CrewRole }>();
  /** Screen position of where the gun is pointing (commander view), for the HUD. */
  private gunScreen: { x: number; y: number } | null = null;
  private viewModel = new ViewModel();
  private effects!: Effects;
  private combat!: Combat;
  private markers!: SquadMarkers;
  /** Scope / binocular sun glints (created once the map has its sun). */
  private glints: Glints | null = null;
  /** Helicopter: riflemen loaded at camp (an ally group), and soldiers flown out for help. */
  private heliTroops = {};
  private medevac = new Set<Soldier>();
  /** Chain of command: generals, morale, end of reinforcements, who wins. */
  private command = new Command();
  private hqs: { team: number; hq: HeadquartersLayout }[] = [];
  private commandCheck = 0;
  /** Capture points and tickets (README §2). */
  private battle!: Battle;
  private objectiveMarkers: ObjectiveMarkers | null = null;
  private aircraftMarkers: AircraftMarkers | null = null;
  /** Multiplayer host: remote players' avatars and the stream to their browsers. */
  private mp: HostBridge | null = null;
  private battleTimer = 0;
  private directorTimer = 3;
  private ticketDeaths: [number, number] = [0, 0];
  private lostVehicles = new WeakSet<object>();
  private difficulty: Difficulty = "normal";
  private startedAt = 0;
  private navy: Navy | null = null;
  /** The player's boat engines this tick (−1 astern … 1 ahead), from W/S held. */
  /** The player's sub when the camera is under water with her. */
  private underwaterSub: Boat | null = null;
  /** Walking around inside the player's vehicle (I) — and which vehicle that is. */
  private walk = new InteriorWalk();
  private walkIn: object | null = null;
  private boatThrottle = 0;
  /** Where the player last laid the boat's guns (hull-relative), and the sight's range readout. */
  private boatGunLocal: THREE.Vector3 | null = null;
  private boatSightRange: number | null = null;
  /** Medium/high graphics: grass tufts around the camera. */
  private grass: Grass | null = null;
  /** High graphics: the post-processing chain (null: plain rendering). */
  private composer: EffectComposer | null = null;
  /** Normandy: the attackers come ashore in landing craft. */
  private assault: BeachAssault | null = null;
  /** …and their AI tanks once the first craft have beached. */
  /** Beach assault: the first tank off a landing craft has been announced. */
  private armourAshore = false;
  private heliPadPos = new THREE.Vector3();
  private squad!: Squad;
  private dummies: TargetDummy[] = [];
  /** Enemy infantry: squads from their camp, tank crews forced out of their tanks, AI paratroopers. */
  private hostiles!: Hostiles;
  /** Friendly AI infantry squads (not the player's squad). */
  private allies!: Hostiles;
  private spawn = { pos: new THREE.Vector3(), yaw: 0 };
  private sun?: THREE.DirectionalLight;
  private atmosphere: Atmosphere | null = null;
  private running = false;
  private rafId = 0;
  /** Hosting: keeps the battle running when the browser stops animation frames (hidden tab). */
  private hiddenTimer = 0;
  private lastTime = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;
  /** Pixel ratio the graphics setting asks for, and the dynamic-resolution scale on top of it. */
  private basePixelRatio = 1;
  private renderScale = 1;
  private slowSpells = 0;
  private fastSpells = 0;
  private respawnIn = 0;
  /** True between a squad wipe and the redeploy. */
  private redeploying = false;
  private stats = { kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0, squadKills: 0, squadLosses: 0, aircraftKills: 0, vehicleKills: 0, buildingsDown: 0, patched: 0, timesWounded: 0, killedGeneral: false, rescued: 0 };
  private intent: SoldierIntent = emptyIntent();
  private wheel: OpenWheel | null = null;
  private lastHealth = 0;
  private damageFlash = 0;
  private lastCallout = new Map<Soldier, number>();
  /** Glider landing in progress (README §6): the player flies, the rest of the squad ride. */
  private glider: { plane: Plane; riders: Soldier[]; landedFor: number; unloaded: boolean } | null = null;
  /** Body facing while the camera is unlocked (third person, shift lock off). */
  private shiftLock = new ShiftLock();

  constructor(private container: HTMLElement) {}

  private get player(): Soldier {
    return this.squad.player;
  }

  /** The tank the controlled soldier is commanding, if any. */
  private get playerTank(): Tank | null {
    const v = this.player.vehicle;
    return v instanceof Tank ? v : null;
  }

  /** The plane the controlled soldier is flying, if any (not a transport they ride in). */
  private get playerPlane(): Plane | null {
    const v = this.player.vehicle;
    return v instanceof Plane && v.occupant === this.player ? v : null;
  }

  /** The transport flight the controlled soldier is riding to the drop zone, if any. */
  private get playerRun(): DropRun | undefined {
    return this.player.vehicle instanceof Plane && !this.playerPlane ? this.para.runOf(this.player) : undefined;
  }

  async start() {
    this.rig.shiftLock = useGameStore.getState().settings.shiftLock ?? true;
    const store = useGameStore.getState();
    await initRapier();

    const quality = store.settings.graphics;
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== "low", powerPreference: "high-performance" });
    this.basePixelRatio = Math.min(window.devicePixelRatio, quality === "high" ? 1.5 : quality === "medium" ? 1.25 : 1);
    this.renderer.setPixelRatio(this.basePixelRatio);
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
    this.markers = new SquadMarkers(this.world.scene);
    this.spotting = new Spotting(this.world, 0);
    this.world.scene.add(this.camera);
    this.camera.add(this.viewModel.root);

    this.applyMode();
    const map = await fetchMap(useGameStore.getState().selection.map);
    SoldierModel.attachLod(this.world.scene);
    this.mapData = map;
    const sceneBefore = new Set(this.world.scene.children);
    const coverPoints = buildMap(this.world, map, quality);
    if (quality !== "low") {
      this.world.scene.environment = skyEnvironment(this.renderer, map.climate);
      this.world.scene.environmentIntensity = BALANCE.render.envIntensity;
    }
    if (quality === "high") this.setupPost();
    if (quality !== "low" && climateOf(map.climate).grass) this.grass = new Grass(this.world, map, quality);
    // Each side's headquarters: the general's tent beside its camp.
    this.hqs = (map.camps ?? []).map((c) => {
      const hq = buildHeadquarters(this.world, c, labelSprite);
      coverPoints.push(...hq.cover);
      return { team: c.team, hq };
    });
    // Everything static is placed: bake colliders into trimeshes and merge loose scenery meshes.
    this.world.finishStatics(sceneBefore);
    const cover: CoverBox[] = coverPoints.map((c) => ({
      x: c.position.x,
      z: c.position.z,
      halfX: c.halfX,
      halfZ: c.halfZ,
      height: c.height,
    }));
    this.sun = this.world.scene.getObjectByName("sun") as THREE.DirectionalLight | undefined;
    // Weather and the hour: relight the map, rain, night flares; men see less far.
    this.atmosphere = new Atmosphere(this.world.scene, this.renderer, store.selection.weather ?? "clear", store.selection.timeOfDay ?? "day");
    this.world.visibilityAt = (p) => this.atmosphere!.visibilityAt(p);

    const sel = useGameStore.getState().selection;
    this.spawn.pos.set(...map.spawn.pos);
    // Beach assault (Normandy): the defending nation holds the coast; if that's the player's,
    // an infantry squad starts behind the bunkers.
    const assault = map.sea ? map.assault : undefined;
    const assaultDefender: 0 | 1 = sel.nation === assault?.defender ? 0 : 1;
    if (assault && assaultDefender === 0 && sel.deployAs === "infantry") {
      this.spawn.pos.set(...assault.defendSpawn.pos);
      this.spawn.yaw = assault.defendSpawn.yaw;
    }
    this.spawn.yaw = map.spawn.yaw;
    // Defend the airfield: the squad starts among the planes.
    const field = this.airfieldCentre(map);
    if (this.mode === "airfield" && field) {
      this.spawn.pos.set(field.x + 25, 0.3, field.z + 40);
      this.spawn.yaw = Math.PI;
    }
    // Aircraft: the pilot starts on foot at the airstrip, next to the plane (README §5.3).
    const flying = sel.deployAs === "plane" && !!map.airstrip;
    if (flying) {
      this.spawn.pos.set(...map.airstrip!.pilotSpawn.pos);
      this.spawn.yaw = map.airstrip!.pilotSpawn.yaw;
    }
    // Sniper team: start at the chosen nest (on a hill), just the sniper and maybe a spotter.
    const sniping = sel.deployAs === "sniper";
    if (sniping) {
      const nests = map.sniperNests ?? [];
      const n = nests[Math.min(sel.sniperNest, nests.length - 1)];
      if (n) {
        let top = 0;
        for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) top = Math.max(top, this.world.terrainHeight(n.x + dx, n.z + dz));
        this.spawn.pos.set(n.x, top + 0.6, n.z);
        this.spawn.yaw = n.yaw;
      }
    }
    // Deploying as a tank: just the commander, who starts in the hatch (the crew are part of the tank).
    // Helicopter: pilot, co-pilot, door gunner (+ paratroopers in the back), on the camp helipad.
    const heliDeploy = sel.deployAs === "heli";
    const homeCamp = map.camps?.find((c) => c.team === 0);
    const pad = { pos: new THREE.Vector3((homeCamp?.x ?? 0) + 45, 0, (homeCamp?.z ?? 0) + 15), yaw: homeCamp?.yaw ?? 0 };
    if (heliDeploy) {
      this.spawn.pos.copy(pad.pos).setY(0.3);
      this.spawn.yaw = pad.yaw;
    }
    const loadouts = heliDeploy
      ? [
          { role: "pilot" as const, fireMode: "semi" as const },
          { role: "pilot" as const, fireMode: "semi" as const },
          { role: "heavy" as const, fireMode: "auto" as const },
          ...(sel.heliParas ? sel.squad.slice(0, 4) : []),
        ]
      : sniping
      ? [{ role: "sniper" as const, fireMode: "semi" as const }, ...(sel.sniperTeam === 2 ? [{ role: "spotter" as const, fireMode: "auto" as const }] : [])]
      : sel.deployAs === "tank"
        ? [{ role: "crew" as const, fireMode: "semi" as const }]
        : flying
          ? [{ role: "pilot" as const, fireMode: "semi" as const }]
          : this.campaign
            ? sel.squad.slice(0, this.campaign.squad)
            : sel.squad;
    this.squad = new Squad(this.world, this.combat, sel.nation, loadouts, this.spawn, cover);
    this.hostiles = new Hostiles(this.world, cover);
    this.squad.onCallout = (s, text) => this.callout(s, text);
    for (const m of this.squad.members) this.hookSoldier(m);
    // Camouflage put on in the deploy menu (sniper team).
    if (sniping) for (const m of this.squad.members) m.setCamo(sel.camo);
    this.heliOps = new HeliOps(this.world, this.combat, this.effects, pad);
    this.heliOps.feed = (t) => useGameStore.getState().pushFeed(t);
    // AI pilots with nothing to shoot fly to the nearest objective their side doesn't hold.
    this.heliOps.goal = (team) => {
      const from = this.heliOps.heli?.pos ?? this.player.position;
      let best: THREE.Vector3 | null = null;
      let bestD = Infinity;
      for (const p of this.battle?.points ?? []) {
        if (p.owner === team && p.control === (team === 0 ? 1 : -1)) continue;
        const d = Math.hypot(p.x - from.x, p.z - from.z);
        if (d < bestD) {
          bestD = d;
          best = new THREE.Vector3(p.x, 0, p.z);
        }
      }
      return best;
    };
    this.heliOps.onDropped = (s, h) => this.onHeliDropped(s, h);
    this.heliPadPos = pad.pos.clone();
    if (heliDeploy) this.heliOps.deploy(sel.nation, 0, this.squad.members, sel.heli);
    this.sniper = new SniperTeam(this.world);
    this.sniper.onCallout = (s, text) => this.callout(s, text);
    this.rig.yaw = this.spawn.yaw;
    this.lastHealth = this.player.health.health;

    // The enemy: the nation picked in the menu, or the first one that isn't the player's.
    const enemy = NATIONS[sel.enemy !== "auto" && sel.enemy !== sel.nation ? sel.enemy : (NATION_IDS.find((n) => n !== sel.nation) ?? "germany")];
    this.enemyNation = enemy.id;

    // The sea (maps that have one): both sides' boats; deploying with the navy puts you aboard.
    if (map.sea) {
      // Beach assault: the attackers' warships start out by the landing craft as their escort;
      // the defenders' come in from far down the coast.
      let stations: [[number, number] | null, [number, number] | null] = [null, null];
      if (assault) {
        const lx = Math.min(...assault.lanes.map((l) => l.start[0]));
        const lz = assault.lanes.reduce((a, l) => a + l.start[1], 0) / assault.lanes.length;
        const att: [number, number] = [lx - 120, lz];
        const def: [number, number] = [lx - 200, lz + (assaultDefender === 1 ? -1 : 1) * BALANCE.naval.assaultDefenderFleetM];
        stations = assaultDefender === 1 ? [att, def] : [def, att];
      }
      this.navy = new Navy(this.world, this.combat, this.effects, map.sea, [sel.nation, this.enemyNation], stations);
      this.navy.feed = (t) => useGameStore.getState().pushFeed(t);
      this.navy.onSunk = (b, attackerId) => this.onBoatSunk(b, attackerId);
      if (sel.deployAs === "navy") this.navy.deployPlayer(sel.boat, 0, this.player, this.squad.members, sel.boatModel);
      if (assault) {
        this.assault = new BeachAssault(this.navy, assault, assaultDefender === 0 ? 1 : 0);
        // Ashore: AI soldiers make for their posts.
        this.navy.onDisembark = (s) => (s.team === 0 ? this.allies : this.hostiles)?.sendBack(s);
        if (this.assault.attacker === 0 && sel.deployAs === "infantry") this.assault.embarkGroup(this.squad.members);
        useGameStore
          .getState()
          .pushFeed(
            this.assault.attacker === 0
              ? "D-Day: the landing craft are going in — hit the beach, get through the wire and take the bunkers"
              : "The landings have begun — hold the beach from the bunkers",
          );
      }
    } else if (sel.deployAs === "navy") useGameStore.getState().pushFeed("This map has no sea — you deploy on foot");
    const enemyCamp = this.campOf(1);
    const campRoute = enemyCamp ? [campSpawnPoint(enemyCamp, 0, "infantry"), ...(enemyCamp.route ?? []).map(([x, z]) => new THREE.Vector3(x, 0, z))] : null;
    for (const d of map.dummies) {
      const dummy = new TargetDummy(this.world, enemy, d, this.combat);
      if (d.hostile) dummy.campRoute = campRoute;
      this.dummies.push(dummy);
    }
    this.allies = new Hostiles(this.world, cover);
    // Morale from the chain of command; the enemy's skill from the difficulty.
    const D = BALANCE.difficulty[sel.difficulty];
    this.difficulty = sel.difficulty;
    this.world.morale = (t) => this.command.morale(t) * (t === 1 ? D.enemySkill : 1);
    this.hostiles.respawnMult = D.enemyRespawnMult;
    this.allies.canRespawn = this.hostiles.canRespawn = (t) => this.command.canReinforce(t);
    this.spawnNpcs();
    this.spawnHeadquarters();
    this.command.onEvent = (e) => this.onCommandEvent(e);
    this.battle = new Battle(map.objectives ?? []);
    // Campaign: the side's dead thin out its reinforcements.
    if (this.campaign) this.battle.tickets[0] = Math.round(this.battle.tickets[0] * ticketFraction(this.campaign));
    this.battle.onEvent = (e) => this.onBattleEvent(e);
    if (this.battle.points.length) this.objectiveMarkers = new ObjectiveMarkers(this.world.scene, this.battle.points, labelSprite, (x, z) => this.world.terrainHeight(x, z));

    // Vehicles: the player's tank and a friendly AI tank in the camp's vehicle park, and enemy
    // armour in theirs; AI crews drive up to their posts.
    let assaultArmour = 0;
    const spawnVehicle = (v: VehicleSpawn) => {
      // The player's tank and its modules come from the Garage.
      const mine = garageChoice(store.garage, sel.nation);
      const playersOwn = v.team === 0 && !v.ai;
      const side = v.team === 0 ? sel.nation : enemy.id;
      const spaag = v.aa ? spaagOf(side) : v.tankette ? tanketteOf(side) : undefined;
      if ((v.aa || v.tankette) && !spaag) return;
      const def = playersOwn ? mine.tank : spaag ?? (() => {
        const list = battleTanksOf(side);
        return list[(v.index ?? 0) % list.length];
      })();
      let pos = new THREE.Vector3(...v.pos);
      let yaw = v.yaw;
      let postAt: [number, number] | undefined = v.post;
      let postYaw = v.postYaw ?? v.yaw;
      // Beach assault: the landing side's armour comes ashore at the lanes (put on the sand by
      // the landing ships) and pushes up to the beach exits; its AA guns stay at home.
      const A = this.assault;
      if (A && v.team === A.attacker && !v.aa) {
        const k = assaultArmour++;
        const lane = A.data.lanes[k % A.data.lanes.length];
        // In the lane cleared through the hedgehogs, up the sand from where the craft beach.
        const across = (Math.floor(k / A.data.lanes.length) - 0.5) * 10;
        pos = new THREE.Vector3(lane.beach[0] + 22, 0, lane.beach[1] + across);
        yaw = -Math.PI / 2; // facing inland (+x)
        const exit = A.exit(k);
        postAt = [exit.x + 70, exit.z + across];
        postYaw = -Math.PI / 2;
      }
      const tank = new Tank(this.world, this.combat, this.effects, getTank(def.id), v.team, pos, yaw, playersOwn ? mine.modules : [], playersOwn ? (store.paints[def.id] ?? null) : null);
      tank.onFired = (t) => {
        if (t === this.playerTank) this.tankRig.kick(t.def.aa ? 0.06 : 0.5 + t.def.mainGun.caliberMm / 200);
      };
      tank.onDamageEvent = (t, text) => {
        if (t === this.playerTank) useGameStore.getState().pushFeed(`${t.def.name}: ${text}`);
      };
      tank.onKnockedOut = (t, attackerId, cause) => {
        const store = useGameStore.getState();
        if (t.team === 0) {
          store.pushFeed(`${t.def.name} knocked out${cause === "ammo" ? " — ammo rack detonation" : ""}`);
          return;
        }
        const mine = attackerId === this.player.id || attackerId === this.playerTank?.id;
        const byMember = this.squad.members.some((m) => m.id === attackerId || m.vehicle?.id === attackerId);
        if (!mine && !byMember) return;
        this.stats.squadKills++;
        if (mine) this.stats.kills++;
        const how = { ammo: "ammo rack detonation", crew: "crew knocked out", fire: "burned out", wreck: "wrecked" }[cause];
        store.pushFeed(`${t.def.name} knocked out — ${how}`);
      };
      const post = postAt ? new THREE.Vector3(postAt[0], 0, postAt[1]) : pos;
      const brain = playersOwn ? undefined : new TankBrain(tank, this.world, post, postYaw);
      const camp = this.campOf(v.team);
      // Starting in the camp's vehicle park: drive out along the camp street first.
      if (brain && camp && Math.hypot(pos.x - camp.x, pos.z - camp.z) < 60) {
        brain.exitRoute = campExitRoute(camp, pos);
        brain.reset();
      }
      this.tanks.push({ tank, spawn: { pos, yaw }, respawnIn: 0, brain });
      // Beach assault: the landing side's armour comes in from the sea, each tank in a landing
      // craft of its own that sails with the first wave (the player's too), and drives off
      // the ramp in its lane. `spawn` stays the spot on the sand, for respawns.
      if (A && v.team === A.attacker && !v.aa) {
        tank.onLanded = (t) => {
          brain?.reset();
          if (this.armourAshore) return;
          this.armourAshore = true;
          useGameStore.getState().pushFeed(t.team === 0 ? "Our tanks are coming ashore" : "Enemy tanks are coming ashore!");
        };
        A.embarkTank(tank, side);
      }
    };
    for (const v of map.vehicles ?? []) {
      spawnVehicle(v);
    }

    if (sel.deployAs === "tank") this.deployInTank();

    // Aircraft: the player's plane on the airstrip pad, enemy target planes over the range.
    this.air = new AirController(this.world, this.combat, this.effects, this.camera, map.airstrip);
    if (map.airstrip) {
      const st = useGameStore.getState();
      let choice = hangarChoice(st.hangar, sel.nation);
      // Bomber escort: you fly a fighter, or ride in the formation if you picked a heavy bomber.
      this.joinFormation = this.mode === "escort" && choice.plane.role === "bomber";
      if (this.mode === "escort" && choice.plane.role !== "fighter" && !this.joinFormation) {
        const f = planesOf(sel.nation).find((d) => d.role === "fighter");
        if (f) choice = { ...choice, plane: f, items: f.defaultItems };
      }
      this.air.addPlayerPlane(choice.plane, choice.items, st.planePaints[choice.plane.id] ?? null);
    }
    this.air.addBases(map.airbases ?? []);
    this.air.onDumpDestroyed = (d, left, total, by) => {
      const st = useGameStore.getState();
      const ours = d.team === 0;
      if (left > 0) st.pushFeed(`${ours ? "Our" : "Enemy"} ${d.kind === "fuel" ? "fuel" : "ammunition"} dump destroyed — ${left}/${total} left${ours ? "" : ", their planes come back slower"}`);
      else st.pushFeed(ours ? "Our airbase supplies are gone: no more friendly planes" : "Enemy airbase supplies destroyed: their air force is grounded!");
      if (!ours && (by === this.player.id || by === this.playerPlane?.id)) this.stats.kills++;
    };
    this.air.dressAirfields(sel.nation, enemy.id);
    this.air.startRaids(sel.nation, enemy.id);
    this.air.onRaidNews = (text) => useGameStore.getState().pushFeed(text);
    if (this.mode === "escort" && this.air.raids) this.air.raids.auto[0] = false;
    // Our aircrew down behind the lines: a helicopter can fetch them.
    this.air.bailouts.onLanded = (pos, team) => {
      if (team !== 0 || this.world.time - this.lastCrewNews < 15) return;
      this.lastCrewNews = this.world.time;
      useGameStore.getState().pushFeed(`Friendly aircrew down ${Math.round(pos.distanceTo(this.player.position))} m to the ${compassDirection(this.player.position.x, this.player.position.z, pos.x, pos.z)} — land a helicopter beside them to pick them up`);
    };
    if (this.mode === "airfield") this.airfield = new AirfieldDefense();
    if (this.mode === "escort") this.escort = new EscortMission();
    this.buildings = new Buildings(this.world, this.effects);
    this.combat.onExplosion = (by, at, r, dmg) => this.buildings.explosion(at, r, dmg, by);
    this.buildings.onCollapse = (h, by) => {
      this.mp?.houseDown(this.world.houses.indexOf(h));
      if (by && (by === this.player || by.id === this.playerTank?.id || by.id === this.air.playerPlaneSlot()?.plane.id)) {
        this.stats.buildingsDown++;
        useGameStore.getState().pushFeed("You brought a building down");
      }
      else if (this.player.position.distanceTo(new THREE.Vector3(h.spec.x, 0, h.spec.z)) < 300) useGameStore.getState().pushFeed("A building collapses nearby");
    };
    this.support = new FireSupport(this.world, this.combat, this.effects, (team, at) => !!this.air.raids?.launch(team, at));
    this.air.addTargets(enemy.id, map.targetPlanes ?? []);
    this.air.addFriendlies(sel.nation, map.friendlyPlanes ?? (map.targetPlanes ?? []).map((o) => ({ centre: [o.centre[0], o.centre[1] - 40, o.centre[2] + 300] as [number, number, number], radius: o.radius })));
    this.air.onEvent = (pl, text) => {
      if (pl === this.playerPlane) useGameStore.getState().pushFeed(`${pl.def.name}: ${text}`);
    };
    // Paratroopers (README §6): the player's transport flight and enemy airborne assaults.
    this.para = new ParaController(this.world, this.combat, this.effects);
    this.para.onShotDown = (pl, by, cause) => this.air.onShotDown?.(pl, by, cause);
    this.para.onJump = (run, s) => this.onParaJump(run, s);
    this.para.onRidersLost = (run, riders) => {
      for (const s of riders) {
        s.setVehicle(null, run.plane.state.pos.clone().setY(Math.max(1, run.plane.state.pos.y)), 0);
        s.applyHit("head", 1e6);
        if (run.team !== 0) s.dispose();
      }
      if (run.team === 0) useGameStore.getState().pushFeed(`Transport shot down — ${riders.length} men lost with it`);
    };
    this.enemyDropIn = BALANCE.para.enemyFirstSec;
    if (sel.deployAs === "para") this.boardTransport();
    if (sel.deployAs === "glider") this.boardGlider();

    this.air.onShotDown = (pl, attackerId, cause) => {
      const st = useGameStore.getState();
      if (pl.team === 0) {
        st.pushFeed(`${pl === this.playerPlane ? "" : "Friendly "}${pl.def.name} ${cause === "crashed" ? "crashed" : cause === "rammed" ? "rammed out of the sky" : "shot down"}`);
        return;
      }
      const mine = attackerId === this.player.id || attackerId === this.playerPlane?.id || attackerId === this.playerTank?.id;
      if (!mine) return;
      this.stats.kills++;
      this.stats.squadKills++;
      this.stats.aircraftKills++;
      st.pushFeed(`${pl.def.name} ${cause === "rammed" ? "rammed — it's going down" : "shot down"}`);
    };

    // Our rounds chipping a tank: what they hurt.
    this.combat.onSmallArmsChip = (attackerId, target, what, sniper) => {
      if (attackerId !== this.player.id) return;
      const out = what.includes("knocked out") || what.includes("wounded") || !target.isAlive();
      // Machine-gun chips would flood the panel: ordinary guns report only a broken track.
      if (!sniper && !out) return;
      useGameStore.getState().pushShotResult(!target.isAlive() ? "TARGET DESTROYED" : out ? "SNIPER HIT" : "ARMOUR CHIPPED", out ? "penetrated" : "blocked", what, out ? [what] : []);
    };

    this.combat.onArmorHit((e) => {
      const mine = this.playerTank && e.attackerId === this.playerTank.id;
      const store = useGameStore.getState();
      if (mine || e.attackerId === this.player.id) {
        const r = e.result;
        if (r.killed) this.stats.vehicleKills++;
        this.chatterEvents.push("armour");
        const ko = r.knockedOut ?? [];
        const text = r.killed
          ? "TARGET DESTROYED"
          : r.outcome === "penetrated"
            ? ko.length > 0
              ? "CRITICAL HIT"
              : "PENETRATION"
            : r.outcome === "ricochet"
              ? "RICOCHET"
              : ko.length > 0
                ? "TRACK HIT"
                : "NO PENETRATION";
        store.pushShotResult(
          text,
          r.killed || ko.length > 0 ? "penetrated" : r.outcome,
          `${Math.round(r.penetrationMm)} mm vs ${Math.round(r.effectiveArmorMm)} mm (${r.armorMm} mm ${r.facing} @ ${Math.round(r.angleDeg)}°) · ${Math.round(e.distance)} m`,
          ko,
        );
      }
      // Being hit in our own tank.
      if (this.playerTank && e.target === this.playerTank) {
        this.tankRig.kick(0.6);
        if (e.result.outcome === "penetrated") this.damageFlash = 1;
      }
    });

    this.combat.onHit((e) => {
      const byMember = this.squad.members.some((m) => m.id === e.attackerId || m.vehicle?.id === e.attackerId);
      if (!byMember || this.squad.isMember(e.target)) return;
      if (e.result.killed) this.stats.squadKills++;
      if (e.attackerId !== this.player.id && e.attackerId !== this.playerTank?.id) return;
      this.stats.shotsHit++;
      if (e.result.killed) {
        this.stats.kills++;
        if (e.target === this.command.sides[1].commander) this.stats.killedGeneral = true;
        if (e.result.headshot) this.stats.headshots++;
        useGameStore.getState().pushFeed(
          `${e.result.headshot ? "HEADSHOT — " : ""}${e.target.label} down · ${e.weaponName} · ${Math.round(e.distance)} m`,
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
    this.air.setInput(this.input);
    this.input.onPointerLockChange = (locked) => {
      const st = useGameStore.getState();
      st.setPointerLocked(locked);
      st.setPaused(!locked);
      if (!locked) this.closeWheel(false);
    };

    if (net.isHost) {
      this.mp = new HostBridge({
        world: this.world,
        combat: this.combat,
        effects: this.effects,
        battle: this.battle,
        nations: [sel.nation, this.enemyNation],
        soldiers: () => [...this.squad.members, ...this.allies.all(), ...this.hostiles.all()],
        tanks: () => this.tanks.map((t) => t.tank),
        planes: () => [...this.air.slots.map((s) => s.plane), ...this.para.runs.map((r) => r.plane)],
        helis: () => this.heliOps.all(),
        boats: () => this.navy?.boats ?? [],
        campSpawn: (team, i) => {
          const camp = this.campOf(team);
          return camp ? { pos: campSpawnPoint(camp, i, "infantry"), yaw: camp.yaw } : { pos: new THREE.Vector3(...map.spawn.pos), yaw: map.spawn.yaw };
        },
        canReinforce: (t) => this.command.canReinforce(t),
      });
      // DESIGN-NOTE: a hidden tab gets no animation frames, which would freeze the battle for
      // every client; a timer steps it instead (browsers may still slow timers in hidden tabs).
      this.hiddenTimer = window.setInterval(() => {
        if (performance.now() - this.lastTime > 150) this.frame(performance.now());
      }, 50);
    }

    if (import.meta.env.DEV) Object.assign(window, { __game: this, __store: useGameStore });

    useGameStore.getState().setScreen("playing");
    useGameStore.getState().setPaused(true);
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  /** A boat went down: news for the feed, credit if it was ours that sank it. */
  private onBoatSunk(b: Boat, attackerId: number) {
    const st = useGameStore.getState();
    const mine = this.navy?.boatOf(this.player);
    if (b.team === 0) {
      st.pushFeed(b === mine || b.aboard().includes(this.player) ? `The ${b.def.name} is sinking — abandon ship!` : `Friendly ${b.def.name} sunk`);
      return;
    }
    const byUs = attackerId === this.player.id || (!!mine && attackerId === mine.id);
    if (byUs) {
      this.stats.kills++;
      this.stats.squadKills++;
    }
    st.pushFeed(`${byUs ? "We sank" : "Enemy"} ${byUs ? "the " : ""}${b.def.name}${byUs ? "!" : " sunk"}`);
  }

  /** The vehicle the player is in (the key the interior belongs to), if any. */
  private vehicleNow(): object | null {
    const p = this.player;
    return this.playerPlane ?? this.playerRun?.plane ?? this.playerTank ?? this.navy?.boatOf(p) ?? this.heliOps.heliOf(p) ?? null;
  }

  /** Build (once per vehicle) and return the player's vehicle's interior and what it hangs on. */
  private vehicleInterior(): { interior: Interior; parent: THREE.Object3D } | null {
    const p = this.player;
    const nation = p.nation.id;
    const cached = (holder: THREE.Object3D, make: () => Interior): Interior => (holder.userData.interior ??= make()) as Interior;
    const plane = this.playerPlane ?? this.playerRun?.plane ?? null;
    if (plane) return { parent: plane.model.root, interior: cached(plane.model.root, () => planeInterior(plane.def, plane.model.pilotHead, nation)) };
    const tank = this.playerTank;
    if (tank) return { parent: tank.model.root, interior: cached(tank.model.root, () => tankInterior(tank.dims, tank.model.hullY, nation, tank.def.casemateTraverseDeg !== undefined)) };
    const b = this.navy?.boatOf(p);
    if (b) return { parent: b.model.body, interior: cached(b.model.body, () => boatInterior(b.def, nation)) };
    const h = this.heliOps.heliOf(p);
    if (h) return { parent: h.model.body, interior: cached(h.model.body, () => heliInterior(h.def, nation)) };
    return null;
  }

  /** I: walk around inside your vehicle, or go back to your seat. */
  private toggleInterior() {
    const feed = useGameStore.getState().pushFeed;
    if (this.walk.active) {
      this.walk.exit();
      this.walkIn = null;
      feed("Back in your seat");
      return;
    }
    const v = this.player.isAlive() ? this.vehicleInterior() : null;
    if (!v) {
      feed("Get into a vehicle first — then I walks around inside it");
      return;
    }
    this.walk.enter(v.interior, v.parent);
    this.walkIn = this.vehicleNow();
    feed(`Inside: ${v.interior.name} — WASD walk, Shift hurry, C crouch, mouse look; I back to your seat (the controls are idle meanwhile)`);
  }

  /**
   * A submerged submarine's own view (user request): murky water all round, the boat herself and
   * the hulls overhead — the rest of the world (lights aside) is hidden for this one frame.
   */
  private renderUnderwater(sub: Boat) {
    const scene = this.world.scene;
    const fog = scene.fog;
    const bg = scene.background;
    const hidden: THREE.Object3D[] = [];
    // Under water you see your own boat and the hulls of the others overhead (user request), the
    // bright surface above them, and nothing else.
    const keep = new Set<THREE.Object3D>(this.navy?.boats.map((b) => b.model.root) ?? [sub.model.root]);
    for (const o of scene.children) {
      if (keep.has(o) || (o as THREE.Light).isLight || !o.visible) continue;
      o.visible = false;
      hidden.push(o);
    }
    const depth = Math.min(1, sub.keel / 45);
    const water = new THREE.Color(0x1d4a52).lerp(new THREE.Color(0x07161b), depth);
    scene.fog = new THREE.Fog(water, 4, 150 - depth * 60);
    scene.background = water;
    this.waterCeiling ??= new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x5aa6ad, fog: true }),
    );
    // The surface seen from below: a lighter sheet the hulls stand out against (fogged with distance).
    const ceiling = this.waterCeiling;
    ceiling.scale.setScalar(2000);
    ceiling.position.set(this.camera.position.x, -0.05, this.camera.position.z);
    (ceiling.material as THREE.MeshBasicMaterial).color.set(0x5aa6ad).lerp(water, 0.35 + depth * 0.4);
    scene.add(ceiling);
    this.renderer.render(scene, this.camera);
    scene.remove(ceiling);
    scene.fog = fog;
    scene.background = bg;
    for (const o of hidden) o.visible = true;
  }

  /** The sea surface seen from under water (renderUnderwater). */
  private waterCeiling: THREE.Mesh | null = null;

  /** Every aircraft in the air that can collide: fighters, bombers, transports, helicopters. */
  private airborne(): ({ kind: "plane"; craft: Plane } | { kind: "heli"; craft: Helicopter })[] {
    const out: ({ kind: "plane"; craft: Plane } | { kind: "heli"; craft: Helicopter })[] = [];
    const planes = new Set([...this.air.slots.map((s) => s.plane), ...this.para.runs.map((r) => r.plane)]);
    for (const p of planes) if (p.alive && !p.lost && !p.state.onGround) out.push({ kind: "plane", craft: p });
    for (const h of this.heliOps.all()) if (h.alive && !h.lost && !h.landed) out.push({ kind: "heli", craft: h });
    return out;
  }

  /**
   * Mid-air collisions (user request: crash into another plane and one goes down). Any two
   * aircraft, friend or foe; the slower one loses a wing (or its rotor) and falls, the other flies
   * on damaged. Swept over the tick so fast closers can't pass through each other.
   */
  // DESIGN-NOTE: friendly aircraft collide too (they used to pass through each other) — the AI
  // keeps its spacing, so in practice it's mostly the player who has to watch where they fly.
  private collideAircraft(before: readonly (readonly [ReturnType<Game["airborne"]>[number], THREE.Vector3])[], dt: number) {
    const R = BALANCE.ramming;
    const list = before.filter(([a]) => a.craft.alive && !a.craft.lost);
    if (list.length < 2) return;
    const fliers: Flier[] = list.map(([a, b]) =>
      a.kind === "plane"
        ? { before: b, pos: a.craft.state.pos, reach: a.craft.def.wingspanM * R.reachMult + 0.5, rammer: !!a.craft.def.rammer }
        : { before: b, pos: a.craft.pos, reach: a.craft.def.rotorR * R.heliReachMult + 0.5, rammer: false },
    );
    const down = new Set<number>();
    for (const [i, j] of sweptContacts(fliers)) {
      if (down.has(i) || down.has(j)) continue;
      const speed = (k: number) => fliers[k].pos.distanceTo(fliers[k].before) / Math.max(1e-6, dt);
      const lose = collisionLoser(speed(i), speed(j), fliers[i].rammer, fliers[j].rammer, R.rammerSpeedEdge, R.tieKmh / 3.6) === 0 ? i : j;
      const win = lose === i ? j : i;
      down.add(lose);
      const L = list[lose][0];
      const W = list[win][0];
      // Rammed by a ramming plane: destroyed on the spot (user request), not just sent down.
      const rammed = W.kind === "plane" && !!W.craft.def.rammer && !(L.kind === "plane" && L.craft.def.rammer);
      L.craft.rammedBy(W.craft.id, W.craft.def.name);
      if (rammed) {
        if (L.kind === "plane") L.craft.destroy(W.craft.id, "rammed");
        else L.craft.applyComponentHit("airframe", 1e6, W.craft.id);
      }
      if (W.kind === "plane") {
        const dmg = BALANCE.air.componentHealth * R.winnerDamage * (W.craft.def.rammer ? R.rammerDamageMult : 1);
        W.craft.applyComponentHit("engine", dmg, L.craft.id, 0);
        if (W.craft.alive) W.craft.applyComponentHit(Math.random() < 0.5 ? "wingL" : "wingR", dmg, L.craft.id, 0);
        if (W.craft.alive) W.craft.onEvent?.(W.craft, `Hit the ${L.craft.def.name}${W.craft.def.rammer ? " — armoured nose held" : " — airframe damaged"}`);
      } else W.craft.applyComponentHit("airframe", W.craft.def.health * R.heliWinnerDamage, L.craft.id);
    }
  }

  requestPointerLock() {
    this.input?.requestLock();
  }

  /** Whether the Hangar can refit the player's plane right now (stopped on the pad). */
  canRefit(): boolean {
    return this.air.playerOnPad();
  }

  /** Swap the player's plane for the Hangar's current choice (on the pad only). */
  applyHangarRefit(silent = false) {
    const st = useGameStore.getState();
    const { plane, items } = hangarChoice(st.hangar, st.selection.nation);
    const before = this.air.playerPlaneSlot()?.plane;
    const p = this.air.refitPlayerPlane(plane, items, st.planePaints[plane.id] ?? null);
    if (p && p !== before && !silent) st.pushFeed(`Refitted: ${p.def.name}`);
  }

  private *glintSources(): Iterable<GlintSource> {
    for (const d of this.world.allDamageables()) if (d instanceof Soldier) yield d;
  }

  dispose() {
    audio.stopAll();
    SoldierModel.detachLod();
    this.atmosphere?.dispose();
    useGameStore.getState().setMission(null);
    useGameStore.getState().setPhotoMode(false);
    useGameStore.getState().setSupport(null);
    this.glints?.dispose();
    this.aircraftMarkers?.dispose();
    this.mp?.dispose();
    this.navy?.dispose();
    this.grass?.dispose();
    this.composer?.dispose();
    this.world.scene.environment?.dispose();
    this.navy = null;
    this.mp = null;
    this.running = false;
    cancelAnimationFrame(this.rafId);
    clearInterval(this.hiddenTimer);
    window.removeEventListener("resize", this.onResize);
    this.input?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.world?.physics.free();
    useGameStore.getState().setWheel(null);
  }

  /**
   * High graphics: render through a post-processing chain — ground-truth ambient occlusion
   * (contact shadows under tanks, in hedgerows and doorways), a light bloom on fire, flashes and
   * the sun's glare, then tone mapping and SMAA edge smoothing.
   */
  private setupPost() {
    const R = BALANCE.render;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.world.scene, this.camera));
    const ao = new GTAOPass(this.world.scene, this.camera, w, h);
    ao.blendIntensity = R.aoIntensity;
    ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1, samples: 12 });
    composer.addPass(ao);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), R.bloomStrength, R.bloomRadius, R.bloomThreshold));
    composer.addPass(new OutputPass());
    composer.addPass(new SMAAPass());
    this.composer = composer;
    this.onResize();
  }

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private callout(s: Soldier, text: string) {
    const now = this.world.time;
    if ((this.lastCallout.get(s) ?? -Infinity) > now - CALLOUT_COOLDOWN_SEC) return;
    this.lastCallout.set(s, now);
    useGameStore.getState().pushCallout(`${s.slot} · ${s.role.name}`, text);
    s.model.shout(1.4);
  }

  /**
   * Dynamic resolution: when frames run long, render fewer pixels; when there's headroom again,
   * step back up. Checked every half second on the average frame time.
   */
  // DESIGN-NOTE: this also lowers resolution when the CPU, not the GPU, is the bottleneck; that
  // costs some sharpness but never frame rate, and the scale recovers as soon as frames are quick.
  private adaptResolution(frameMs: number) {
    const R = BALANCE.render;
    if (useGameStore.getState().paused) return;
    this.slowSpells = frameMs > R.targetFrameMs * 1.15 ? this.slowSpells + 1 : 0;
    this.fastSpells = frameMs < R.targetFrameMs * 0.92 ? this.fastSpells + 1 : 0;
    let next = this.renderScale;
    if (this.slowSpells >= 2) next = Math.max(R.minRenderScale, next - 0.1);
    else if (this.fastSpells >= 6) next = Math.min(1, next + 0.05);
    if (next === this.renderScale) return;
    this.slowSpells = this.fastSpells = 0;
    this.renderScale = next;
    this.renderer.setPixelRatio(this.basePixelRatio * next);
    this.onResize();
  }

  private frame = (now: number) => {
    if (!this.running) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.frame);
    // Never negative: the first frame's timestamp can predate the end of a long load.
    const dt = Math.max(0, Math.min(0.1, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.adaptResolution((this.fpsTime / this.fpsFrames) * 1000);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    const store = useGameStore.getState();
    const paused = store.paused;
    this.input.beginFrame();

    // Mouse look runs per rendered frame for responsiveness. While a radial wheel is open the
    // mouse moves the wheel selection instead of the camera.
    const { dx, dy } = this.input.consumeMouseDelta();
    // Photo mode: the battle stands still while you fly the camera round it.
    if (!paused && this.input.pressedThisFrame("photo")) this.togglePhoto();
    if (this.photo) {
      if (!paused) this.photoFrame(dt, dx, dy);
      this.drawPhoto();
      this.input.endTick();
      this.input.endFrame();
      return;
    }
    if (!paused) {
      if (this.wheel) this.moveWheel(dx, dy);
      else if (this.walk.active) this.walk.look(dx, dy, store.settings.mouseSensitivity, store.settings.invertY);
      else if (this.playerPlane) {
        this.air.look(dx, dy, store.settings.mouseSensitivity, store.settings.invertY, store.settings.flightControls);
      } else if (this.playerTank) {
        this.tankRig.look(dx, dy, store.settings.mouseSensitivity, store.settings.invertY);
      } else if (this.player.isAlive()) {
        this.rig.look(dx, dy, store.settings.mouseSensitivity, store.settings.invertY, this.player.zoom());
      }
      this.handleCommandInput();
    }

    // Hosting: the battle goes on for everyone else while the host's menu is open.
    if (!paused || this.mp) {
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
    this.input.endFrame();
  };

  // ── Photo mode ─────────────────────────────────────────────────────────

  private photo: { pos: THREE.Vector3; yaw: number; pitch: number; roll: number; fov: number; fovBefore: number } | null = null;

  private togglePhoto() {
    const st = useGameStore.getState();
    if (this.photo) {
      this.camera.fov = this.photo.fovBefore;
      this.camera.rotation.z = 0;
      this.camera.updateProjectionMatrix();
      this.photo = null;
      st.setPhotoMode(false);
      return;
    }
    const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, "YXZ");
    this.photo = { pos: this.camera.getWorldPosition(new THREE.Vector3()), yaw: e.y, pitch: e.x, roll: 0, fov: this.camera.fov, fovBefore: this.camera.fov };
    st.setPhotoMode(true);
  }

  /** WASD fly (Shift faster), Space / C up and down, mouse look, wheel or +/- zoom, Q/E roll. */
  private photoFrame(dt: number, dx: number, dy: number) {
    const P = BALANCE.photo;
    const ph = this.photo!;
    const inp = this.input;
    const sens = useGameStore.getState().settings.mouseSensitivity;
    ph.yaw -= dx * 0.0022 * sens * (ph.fov / 70);
    ph.pitch = THREE.MathUtils.clamp(ph.pitch - dy * 0.0022 * sens * (ph.fov / 70), -1.5, 1.5);
    const zoom = inp.wheelSteps() + (inp.isDown("zoomIn") ? -dt * 6 : 0) + (inp.isDown("zoomOut") ? dt * 6 : 0);
    ph.fov = THREE.MathUtils.clamp(ph.fov * Math.pow(1.08, zoom), P.minFov, P.maxFov);
    if (inp.isDown("orderWheel")) ph.roll += dt * 0.6;
    if (inp.isDown("interact")) ph.roll -= dt * 0.6;
    const speed = P.speedMps * (inp.isDown("sprint") ? P.fastMult : 1);
    const fwd = new THREE.Vector3(-Math.sin(ph.yaw) * Math.cos(ph.pitch), Math.sin(ph.pitch), -Math.cos(ph.yaw) * Math.cos(ph.pitch));
    const right = new THREE.Vector3(Math.cos(ph.yaw), 0, -Math.sin(ph.yaw));
    const mz = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    const mx = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    const my = (inp.isDown("jump") ? 1 : 0) - (inp.isDown("crouch") ? 1 : 0);
    ph.pos.addScaledVector(fwd, mz * speed * dt).addScaledVector(right, mx * speed * dt);
    ph.pos.y += my * speed * dt;
    // Never under the ground, nor too far from the player.
    ph.pos.y = Math.max(ph.pos.y, this.world.terrainHeight(ph.pos.x, ph.pos.z) + 0.3);
    const home = this.player.position;
    const off = ph.pos.clone().sub(home);
    if (off.length() > P.maxRangeM) ph.pos.copy(home).addScaledVector(off.normalize(), P.maxRangeM);
    if (inp.pressedThisFrame("photoShot")) this.savePhoto = true;
  }

  private savePhoto = false;
  private drawPhoto() {
    const ph = this.photo!;
    this.camera.position.copy(ph.pos);
    this.camera.rotation.set(ph.pitch, ph.yaw, ph.roll, "YXZ");
    if (this.camera.fov !== ph.fov) {
      this.camera.fov = ph.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    if (this.composer) this.composer.render(0);
    else this.renderer.render(this.world.scene, this.camera);
    if (this.savePhoto) {
      this.savePhoto = false;
      // Straight after drawing, while the frame is still in the buffer.
      const url = this.renderer.domElement.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `combined-arms-44-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.png`;
      a.click();
      useGameStore.getState().pushFeed("Photo saved");
    }
  }

  // ── Squad command input (frame-level) ──────────────────────────────────

  private handleCommandInput() {
    const inp = this.input;
    const tank = this.playerTank;
    // I: get out of your seat and walk around inside the vehicle (again: back to the seat).
    if (inp.pressedThisFrame("interior")) this.toggleInterior();
    if (this.walk.active) {
      if (inp.pressedThisFrame("crouch")) this.walk.crouch = !this.walk.crouch;
      if (!this.playerRun) return;
    }
    // Riding to the drop zone: Space jumps on the green light; nothing else to do in there.
    const run = this.playerRun;
    if (run) {
      if (inp.pressedThisFrame("jump") && !this.para.requestJump(run) && !run.jumping) {
        useGameStore.getState().pushFeed("Red light — wait for the green light over the drop zone");
      }
      return;
    }
    const plane = this.playerPlane;
    if (plane) {
      // Stopped on the service pad: H opens the Hangar to change plane or loadout.
      if (inp.pressedThisFrame("medkit") && this.air.playerOnPad()) {
        useGameStore.getState().setHangarOpen(true);
        document.exitPointerLock();
      }
      // Bomber crew stations: 1 pilot, 2–5 the turrets, 6 the bombsight; V steps to the next one.
      const bomber = plane;
      if (bomber.turrets.length) {
        const list = this.air.stations(bomber);
        let next: number | null = null;
        SOLDIER_KEYS.forEach((key, i) => {
          if (inp.pressedThisFrame(key) && i < list.length) next = i;
        });
        if (inp.pressedThisFrame("toggleView")) next = (list.indexOf(this.air.station) + 1) % list.length;
        if (next !== null && list[next] !== this.air.station) {
          this.air.setStation(bomber, list[next]);
          const t = bomber.turrets.find((x) => x.def.id === list[next!]);
          useGameStore.getState().pushFeed(
            list[next!] === "sight"
              ? "Bombsight: A/D steer onto the target, hold Space as it meets the cross, wheel zooms. 1 back to the controls"
              : t
                ? `${t.def.name}: mouse aims, LMB fires — the bomber holds course. 1 back to the controls`
                : "Back at the controls",
          );
        }
      }
      return;
    }
    if (!tank && inp.pressedThisFrame("toggleView")) this.rig.thirdPerson = !this.rig.thirdPerson;
    // Shift lock: L, or a clean tap of Shift (see core/shiftLock.ts); holding Shift sprints.
    const lock = this.shiftLock.input(inp, this.rig, !tank && !this.player.vehicle);
    if (lock !== null) {
      useGameStore.getState().updateSettings({ shiftLock: lock });
      useGameStore.getState().pushFeed(lock ? "Shift lock ON — over the shoulder, you face where you look" : "Shift lock OFF — free camera, you face where you run");
    }
    // Boats: E aboard / ashore, G drops the landing craft's ramp; 1–6 still switch soldiers.
    const myBoat = this.navy?.boatOf(this.player) ?? null;
    if (this.navy && !tank && inp.pressedThisFrame("interact") && this.player.isAlive() && (myBoat || !this.player.vehicle) && this.navy.toggleBoard(this.player)) {
      this.boatThrottle = 0;
      return;
    }
    if (myBoat) {
      if (inp.pressedThisFrame("grenade") && myBoat.def.kind === "landing") this.navy!.unload(myBoat, this.world.time);
      SOLDIER_KEYS.forEach((key, i) => {
        if (inp.pressedThisFrame(key)) this.switchTo(i);
      });
      return;
    }
    // Helicopters: E in/out (landed), G drops the paratroopers, Y calls a rescue helicopter.
    const myHeli = this.heliOps.heliOf(this.player);
    if (!tank && inp.pressedThisFrame("interact") && this.player.isAlive() && this.heliOps.toggleBoard(this.player)) return;
    if (myHeli && inp.pressedThisFrame("grenade")) this.heliOps.dropPassengers(this.world.time);
    if (myHeli && inp.pressedThisFrame("reload")) this.heliLoad(myHeli);
    if (inp.pressedThisFrame("rescue") && this.player.isAlive()) this.heliOps.callRescue(this.player, this.world.time, this.player.nation.id);
    if (myHeli) {
      // 1–6 switch seats (pilot, co-pilot, door gunner, then the men in the back).
      SOLDIER_KEYS.forEach((key, i) => {
        if (inp.pressedThisFrame(key)) this.switchTo(i);
      });
      return;
    }
    // Enter a friendly tank or plane (works for a lone pilot too).
    if (!tank && inp.pressedThisFrame("interact") && this.player.isAlive()) {
      const t = this.tanks.map((s) => s.tank).find((t) => t.canEnter(this.player));
      const pl = this.air.nearPlane(this.player);
      const enemy = this.tanks.map((s) => s.tank).find((t) => t.canForceHatch(this.player));
      if (t) this.enterTank(t);
      else if (enemy) this.forceHatch(enemy);
      else if (pl) {
        this.closeWheel(false);
        const stolen = this.air.isEnemyPlane(this.player, pl);
        this.air.enter(this.player, pl);
        useGameStore.getState().pushFeed(`${stolen ? "Commandeered! " : ""}Flying the ${pl.def.name} — W throttle up, pull up past ${pl.def.stallKmh + 20} km/h`);
        return;
      } else {
        const body = this.nearBody();
        const got = body && this.player.takeWeaponFrom(body);
        if (got) useGameStore.getState().pushFeed(`Picked up a ${got} from ${body.label}`);
      }
    }
    if (this.squad.aliveCount() === 0) return;

    if (tank) {
      this.handleTankViewInput(tank);
    } else {
      // Direct soldier switching: 1–6 (in a tank, 1–3 select ammo instead).
      SOLDIER_KEYS.forEach((key, i) => {
        if (inp.pressedThisFrame(key)) this.switchTo(i);
      });
    }

    // Order hotkeys F1–F5 (aim at a squad member to order only them).
    for (const [action, type] of ORDER_HOTKEYS) {
      if (inp.pressedThisFrame(action)) this.issueOrder(type, this.aimedMember());
    }

    // Radial wheels: hold Q (orders) / hold Tab (squad).
    if (!this.wheel && inp.pressedThisFrame("orderWheel")) this.openWheel("order", this.aimedMember());
    if (!this.wheel && inp.pressedThisFrame("squadWheel")) this.openWheel("squad");
    if (this.wheel?.kind === "order" && inp.releasedThisFrame("orderWheel")) this.closeWheel(true);
    if (this.wheel?.kind === "squad" && inp.releasedThisFrame("squadWheel")) this.closeWheel(true);
  }

  /** A fallen soldier close enough to take his weapon, carrying something other than ours. */
  private nearBody(): Soldier | null {
    const p = this.player;
    if (!p.isAlive() || p.vehicle) return null;
    const R = BALANCE.soldierLife.pickupM;
    let best: Soldier | null = null;
    let bestD: number = R;
    const mine = p.weapons[p.weaponIndex]?.def.id;
    for (const s of [...this.hostiles.all(), ...this.allies.all(), ...this.squad.members]) {
      if (s.isAlive() || s === p || s.vehicle) continue;
      const w = s.weapons[s.weaponIndex];
      if (!w || w.def.id === mine) continue;
      const d = s.position.distanceTo(p.position);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  private bodyWeaponName(): string | null {
    const b = this.nearBody();
    return b ? (b.weapons[b.weaponIndex]?.def.name ?? null) : null;
  }

  /** Put the commander straight into the player's tank (tank deployment). */
  private deployInTank() {
    const slot = this.tanks.find((s) => s.tank.team === 0 && !s.brain);
    if (!slot) return;
    this.player.setVehicle(null, slot.tank.position, slot.tank.hullYaw);
    this.enterTank(slot.tank);
  }

  /** Recoil / stats hooks for a squad member (new crew members get them too). */
  /**
   * The player forces an enemy tank's hatch: the crew climb out armed and fight (the first one
   * carries the tank's MG).
   * DESIGN-NOTE: the emptied tank can't be captured; it respawns as a fresh target once its
   * crew are down.
   */
  private forceHatch(t: Tank) {
    const mg = t.dismountableMg();
    const crew = t.forceHatch();
    const right = new THREE.Vector3(Math.cos(t.hullYaw), 0, -Math.sin(t.hullYaw));
    const back = new THREE.Vector3(Math.sin(t.hullYaw), 0, Math.cos(t.hullYaw));
    const B = BALANCE.tank;
    crew.forEach((c, i) => this.queueExit(t, B.forcedHatchDelaySec + i * B.crewExitIntervalSec, () => {
      // Out on both sides and behind the hull, facing the intruder.
      const side = i % 2 === 0 ? 1 : -1;
      const pos = t.position
        .clone()
        .addScaledVector(right, side * (t.dims.hull[0] / 2 + 1.3))
        .addScaledVector(back, (Math.floor(i / 2) - 0.5) * 1.8);
      pos.y = 0;
      const s = new Soldier(this.world, this.combat, {
        nation: t.def.nation,
        role: "crew",
        fireMode: "semi",
        team: t.team,
        position: pos,
        yaw: Math.atan2(-(this.player.position.x - pos.x), -(this.player.position.z - pos.z)),
        label: `${t.nation.adjective} ${CREW_NAMES[c.role].toLowerCase()}`,
      });
      s.setHealthFraction(c.health);
      if (i === 0 && mg) s.addCarriedWeapon(mg.def, mg.rounds);
      this.hostiles.add(s, t);
    }));
    useGameStore.getState().pushFeed(crew.length ? `Hatch forced — the crew are scrambling for their weapons…` : `Hatch forced — the ${t.def.name} is empty`);
  }

  /** Crew climbing out of a hatch one after another: each runs `spawn` at its time. */
  private queueExit(t: Tank, delaySec: number, spawn: () => void) {
    this.crewExits.push({ at: this.world.time + delaySec, tank: t, spawn });
  }

  private updateCrewExits() {
    for (let i = this.crewExits.length - 1; i >= 0; i--) {
      const e = this.crewExits[i];
      if (e.at > this.world.time) continue;
      this.crewExits.splice(i, 1);
      e.spawn();
    }
  }

  private campOf(team: 0 | 1): CampData | undefined {
    return this.mapData.camps?.find((c) => c.team === team);
  }

  /**
   * AI infantry squads (README §10): everyone starts at their side's camp and moves up to their
   * post; anyone killed comes back at the camp after a while and moves up again.
   */
  private spawnNpcs() {
    const roles: RoleId[] = ["regular", "light", "heavy", "regular", "recon"];
    const count: Record<0 | 1, number> = { 0: 0, 1: 0 };
    const modeFor = [aiFireModes(), aiFireModes()];
    const playerNation = useGameStore.getState().selection.nation;
    const A = this.assault;
    for (const g0 of this.mapData.npcs ?? []) {
      // Beach assault: the map's sides decide the teams (the player may be the defender).
      const g = { ...g0, team: (g0.side && A ? (g0.side === "defend" ? A.defender : A.attacker) : g0.team) as 0 | 1 };
      if (g0.side && !A && g0.side === "attack") continue;
      const landing = !!A && g.team === A.attacker;
      const camp = this.campOf(g.team);
      const nation = g.team === 0 ? playerNation : this.enemyNation;
      const side = g.team === 0 ? "Friendly" : NATIONS[this.enemyNation].adjective;
      const into = g.team === 0 ? this.allies : this.hostiles;
      for (let k = 0; k < g.count; k++) {
        const i = count[g.team]++;
        // Side by side across the way they face (a pair in a bunker stands at its slit, not in its wall).
        const off = (k - (g.count - 1) / 2) * 3;
        const gy = g.yaw ?? 0;
        const post = new THREE.Vector3(g.x + Math.cos(gy) * off, 0, g.z - Math.sin(gy) * off);
        const role: RoleId = g.role ?? roles[i % roles.length];
        const sniper = role === "sniper";
        const mode = modeFor[g.team](role);
        const make0 = (at: THREE.Vector3) =>
          new Soldier(this.world, this.combat, {
            nation,
            role,
            fireMode: mode,
            team: g.team,
            position: at,
            yaw: camp?.yaw ?? g.yaw,
            label: `${side} ${sniper ? "sniper" : role === "heavy" ? (mode === "auto" ? "machine gunner" : "anti-tank soldier") : role === "recon" ? "marksman" : role === "light" ? "assault trooper" : "rifleman"}`,
          });
        // The landing force (start and every reinforcement) goes into a landing craft offshore.
        const make = (at: THREE.Vector3) => {
          const s = make0(landing ? new THREE.Vector3(A.data.lanes[0].start[0], 0.5, A.data.lanes[0].start[1]) : at);
          if (landing) A.embark(s);
          return s;
        };
        // Snipers start in their hide on the hill, already camouflaged; the rest march from camp.
        post.y = this.world.terrainHeight(post.x, post.z);
        // Snipers start in their hide; the Atlantic Wall's garrison is already at its posts.
        const start = sniper ? post.clone().setY(post.y + 0.6) : A && g0.side === "defend" ? post.clone().setY(post.y + 0.1) : camp ? campSpawnPoint(camp, i, "infantry") : post;
        const respawn = camp || landing
          ? { make: () => make(camp ? campSpawnPoint(camp, i, "infantry") : post), post, delaySec: BALANCE.battle.garrisonRespawnSec }
          : undefined;
        const first = make(start);
        if (sniper) {
          first.setCamo({ face: 1, leaves: 1, net: 1 });
          first.forceStance("prone");
        }
        into.add(first, null, post, (camp || landing) && !sniper ? "rush" : "hold", respawn);
      }
    }
  }

  /**
   * R in a landed helicopter: at the friendly camp, fresh riflemen climb into the free places in
   * the back; anywhere else, friendly soldiers close by are picked up (wounded first) to be
   * flown out. Set down at camp and drop them (G) to have them patched up and sent back.
   */
  private heliLoad(h: Helicopter) {
    const st = useGameStore.getState();
    const H = BALANCE.heli;
    if (!h.landed) return st.pushFeed("Land first to take people aboard");
    const free = h.def.passengers - h.passengers.length;
    if (free <= 0) return st.pushFeed("No room in the back");
    if (this.nearFriendlyCamp(h.pos)) {
      const nation = st.selection.nation;
      const roles: RoleId[] = ["regular", "heavy", "light", "regular", "recon"];
      const right = new THREE.Vector3(Math.cos(h.yaw), 0, -Math.sin(h.yaw));
      const modeOf = aiFireModes();
      for (let k = 0; k < free; k++) {
        const role = roles[k % roles.length];
        const s = new Soldier(this.world, this.combat, {
          nation,
          role,
          fireMode: modeOf(role),
          team: 0,
          position: h.pos.clone().addScaledVector(right, 3),
          yaw: h.yaw,
          label: `Friendly ${role === "heavy" ? "machine gunner" : "rifleman"} (air-landed)`,
        });
        this.allies.add(s, this.heliTroops, h.pos, "hold");
        h.board(s, "passenger");
      }
      st.pushFeed(`${free} riflemen aboard — G to put them down where you need them`);
      return;
    }
    const near = [...this.allies.all(), ...this.squad.members]
      .filter((s) => s !== this.player && s.isAlive() && !s.vehicle && s.team === 0 && s.position.distanceTo(h.pos) < H.pickupRadiusM)
      .sort((a, b) => a.health.health / a.health.maxHealth - b.health.health / b.health.maxHealth)
      .slice(0, free);
    if (near.length === 0) return st.pushFeed(`Nobody within ${H.pickupRadiusM} m to pick up`);
    for (const s of near) {
      h.board(s, "passenger");
      this.medevac.add(s);
    }
    const hurt = near.filter((s) => s.health.health < s.health.maxHealth).length;
    st.pushFeed(`Picked up ${near.length} men${hurt ? ` (${hurt} wounded)` : ""} — fly them to camp and drop them (G) to patch them up`);
  }

  /** A passenger out of the helicopter: troops hold where they landed; medevac cases get help at camp. */
  private onHeliDropped(s: Soldier, h: Helicopter) {
    const atCamp = this.nearFriendlyCamp(h.pos);
    if (this.medevac.has(s)) {
      if (!atCamp) return;
      this.medevac.delete(s);
      healFraction(s.health, 1);
      s.health.legSlowSec = 0;
      s.health.armSwaySec = 0;
      // Allies go back up to their post; the player's own men just rejoin the squad.
      this.allies.sendBack(s);
      useGameStore.getState().pushFeed(`${s.label} patched up at camp`);
      return;
    }
    if (this.allies.has(s)) this.allies.repost(s, s.position, "hold");
  }

  private nearFriendlyCamp(p: THREE.Vector3): boolean {
    const camp = this.campOf(0);
    const R = BALANCE.heli.campLoadRadiusM;
    return (!!camp && Math.hypot(p.x - camp.x, p.z - camp.z) < R) || p.distanceTo(this.heliPadPos) < R * 0.6;
  }

  /** Generals in their tents with a guard: two MG nests and riflemen (README §10). */
  private spawnHeadquarters() {
    const playerNation = useGameStore.getState().selection.nation;
    for (const { team, hq } of this.hqs) {
      const nation = team === 0 ? playerNation : this.enemyNation;
      const side = team === 0 ? "Friendly" : NATIONS[this.enemyNation].adjective;
      const into = team === 0 ? this.allies : this.hostiles;
      const make = (role: RoleId, at: THREE.Vector3, label: string, fireMode: "semi" | "auto" = "semi", yaw = 0) =>
        new Soldier(this.world, this.combat, { nation, role, fireMode, team, position: at.clone().setY(0.1), yaw, label });
      const general = make("regular", hq.generalPost, `${side} general`);
      into.add(general, hq, hq.generalPost, "hold");
      this.command.setGeneral(team, general);
      hq.mgNests.forEach((p) => {
        const mg = make("heavy", p, `${side} HQ machine gunner`, "auto");
        mg.forceStance("crouch");
        into.add(mg, hq, p, "hold");
      });
      hq.guardPosts.slice(0, BALANCE.command.guardRiflemen).forEach((p, i) => into.add(make(i % 2 ? "regular" : "recon", p, `${side} HQ guard`), hq, p, "hold"));
      // The staff: officers at the map table, a radioman at his set, a runner carrying messages.
      hq.staffPosts.forEach((p) => {
        const o = make("regular", p, `${side} staff officer`, "semi", Math.atan2(-(hq.table.x - p.x), -(hq.table.z - p.z)));
        into.add(o, hq, p, "hold");
      });
      const radioman = make("regular", hq.radioPost, `${side} radioman`);
      radioman.forceStance("crouch");
      into.add(radioman, hq, hq.radioPost, "hold");
      const runner = make("light", hq.runnerPost, `${side} runner`);
      into.add(runner, hq, hq.runnerPost, "hold");
      this.hqLife.push({ team, hq, runner, general, t: BALANCE.hqLife.runnerFirstSec * (0.5 + Math.random()), out: false });
    }
  }

  /** People moving round each HQ: the runner's errands to the front, the general at his map. */
  /** AI friends running to a wounded man: wounded → medic. */
  private medics = new Map<Soldier, Soldier>();
  private patchingHud: string | null = null;
  /**
   * The wounded (see Soldier.downed): a friend who stays beside one patches him up. The nearest AI
   * friend of the same garrison runs over to help; squad mates call out "Medic!".
   */
  private updateWounded(dt: number) {
    const W = BALANCE.wounded;
    const groups: { list: Soldier[]; group: Hostiles | null }[] = [
      { list: this.squad.members, group: null },
      { list: this.allies.all(), group: this.allies },
      { list: this.hostiles.all(), group: this.hostiles },
    ];
    const everyone = groups.flatMap((g) => g.list);
    this.patchingHud = null;
    for (const { list, group } of groups) {
      for (const w of list) {
        if (w.downed <= 0 || !w.isAlive()) {
          const m = this.medics.get(w);
          if (m) {
            this.medics.delete(w);
            if (m.isAlive()) (m.team === 0 ? this.allies : this.hostiles).sendBack(m);
          }
          continue;
        }
        w.onMedicCall ??= (x) => {
          if (x.team !== 0 || x.position.distanceTo(this.player.position) > 90) return;
          if (this.squad.isMember(x)) this.callout(x, "Medic! I'm hit — help me!");
        };
        // Anyone of his side beside him (not down himself) works on him.
        const friend = [...everyone, this.player].find((f) => f !== w && f.team === w.team && f.isAlive() && f.downed <= 0 && !f.vehicle && f.position.distanceTo(w.position) < W.patchM);
        if (friend) {
          w.patching += dt;
          if (friend === this.player) this.patchingHud = `Patching up ${w.label}… ${Math.max(0, W.patchSec - w.patching).toFixed(1)} s`;
          if (w.patching >= W.patchSec) {
            w.revive();
            if (friend === this.player) this.stats.patched++;
            friend.model.gesture("pointDown", 0.8);
            if (w.team === 0 && (friend === this.player || this.squad.isMember(w))) useGameStore.getState().pushFeed(`${w.label} is patched up and back in the fight`);
          }
        } else w.patching = Math.max(0, w.patching - dt * 0.5);
        // Send the nearest garrison friend over.
        if (group && !this.medics.has(w)) {
          let best: Soldier | null = null;
          let bestD: number = W.medicRangeM;
          for (const f of list) {
            if (f === w || !f.isAlive() || f.downed > 0 || f.vehicle || [...this.medics.values()].includes(f)) continue;
            const d = f.position.distanceTo(w.position);
            if (d < bestD) {
              bestD = d;
              best = f;
            }
          }
          if (best && group.repost(best, w.position.clone().setY(0), "rush")) this.medics.set(w, best);
        }
      }
    }
  }

  private saluteCool = 0;
  private hqLife: { team: number; hq: HeadquartersLayout; runner: Soldier; general: Soldier; t: number; out: boolean }[] = [];
  private updateHqLife(dt: number) {
    const H = BALANCE.hqLife;
    this.saluteCool -= dt;
    for (const l of this.hqLife) {
      // Report to the general and he returns the salute.
      if (l.team === 0 && this.saluteCool <= 0 && l.general.isAlive() && !this.player.vehicle && this.player.position.distanceTo(l.general.position) < 5) {
        this.saluteCool = 30;
        l.general.model.gesture("salute", 2);
      }
      const group = l.team === 0 ? this.allies : this.hostiles;
      if (l.general.isAlive() && !l.general.aiming && !l.general.model.gesturing() && Math.random() < dt / H.pointEverySec) {
        l.general.model.gesture("pointDown", 2.2);
        l.general.model.shout(1.6);
      }
      if (!l.runner.isAlive()) continue;
      l.t -= dt;
      if (l.t > 0) continue;
      if (!l.out) {
        // Off to the nearest point we hold (or are fighting for) with a message.
        const pts = this.battle.points.filter((p) => p.owner === l.team || p.present[l.team] > 0);
        const near = pts.sort((a, b) => Math.hypot(a.x - l.hq.tent.x, a.z - l.hq.tent.z) - Math.hypot(b.x - l.hq.tent.x, b.z - l.hq.tent.z))[0];
        if (!near) {
          l.t = H.runnerEverySec;
          continue;
        }
        group.repost(l.runner, new THREE.Vector3(near.x, 0, near.z), "rush");
        l.out = true;
        l.t = H.runnerAwaySec;
      } else {
        group.repost(l.runner, l.hq.runnerPost, "rush");
        l.out = false;
        l.t = H.runnerEverySec;
      }
    }
  }

  /** Listener on the camera, engines for every running vehicle nearby (README §11). */
  private updateAudio() {
    const st = useGameStore.getState();
    audio.setVolume(st.paused ? 0 : st.settings.volume);
    audio.setListener(this.camera);
    for (const s of this.tanks) {
      const t = s.tank;
      if (!t.alive || (t.abandoned && !t.occupant)) continue;
      audio.engine(t.id, "tank", t.position, Math.abs(t.speed) / Math.max(1, t.def.topSpeedKmh / 3.6));
    }
    for (const s of this.air.slots) {
      const p = s.plane;
      if (!p.alive || !p.state.engineOn || (p.state.onGround && p.state.speed < 1 && !p.occupant && s.phase !== "roll")) continue;
      audio.engine(p.id, "plane", p.state.pos, p.state.throttle);
    }
    for (const h of this.heliOps.all()) if (h.alive) audio.engine(h.id, "heli", h.pos, h.rotor);
    audio.endFrame();
  }

  /** The After-Action Report (README §10), for when the battle ends or the player leaves. */
  // ── Capture points & tickets (README §2) ───────────────────────────────

  /** How strong a side is on a point: its fighting men inside, crewed tanks counting extra. */
  private pointStrength(p: ObjectiveState, team: 0 | 1): number {
    const r2 = p.r * p.r;
    const inside = (v: THREE.Vector3) => (v.x - p.x) ** 2 + (v.z - p.z) ** 2 <= r2;
    let n = 0;
    for (const s of this.fightingMen(team)) if (!s.vehicle && inside(s.position)) n++;
    for (const { tank, brain } of this.tanks)
      if (tank.team === team && tank.alive && !tank.abandoned && (!!brain || tank === this.playerTank) && inside(tank.position)) n += BALANCE.objectives.tankStrength;
    return n;
  }

  private updateObjectives(dt: number) {
    const B = this.battle;
    if (!B.points.length || this.command.result) return;
    this.battleTimer -= dt;
    if (this.battleTimer <= 0) {
      const step = 0.25;
      this.battleTimer = step;
      B.update(step, (p, t) => this.pointStrength(p, t));
      if (B.result && !this.command.result) {
        this.command.end(B.result.winner, B.result.reason);
        useGameStore.getState().setBattleResult({ won: B.result.winner === 0, reason: B.result.reason });
        this.mp?.end(B.result.winner, B.result.reason);
      }
    }
    this.directorTimer -= dt;
    if (this.directorTimer <= 0) {
      this.directorTimer = BALANCE.objectives.directorSec;
      this.directObjectives(0);
      this.directObjectives(1);
    }
  }

  /** Everything airborne and alive, except what the player is flying or riding in. */
  private flyingAircraft(): MarkedAircraft[] {
    const out: MarkedAircraft[] = [];
    const mine = this.playerPlane;
    const myHeli = this.heliOps.heliOf(this.player);
    for (const { plane } of this.air.slots) if (plane.alive && !plane.state.onGround && plane !== mine) out.push({ key: plane, pos: plane.state.pos, team: plane.team });
    for (const run of this.para.runs) if (run.plane.alive && run !== this.playerRun) out.push({ key: run.plane, pos: run.plane.state.pos, team: run.team });
    for (const h of this.heliOps.all()) if (h.alive && !h.landed && h !== myHeli) out.push({ key: h, pos: h.pos, team: h.team });
    return out;
  }

  /** Deaths, tanks and planes lost since the last check cost tickets (README §2). */
  private chargeTickets() {
    const C = BALANCE.battle;
    for (const t of [0, 1] as const) {
      const d = this.command.sides[t].deaths;
      this.battle.spend(t, (d - this.ticketDeaths[t]) * C.ticketCostSoldier);
      this.ticketDeaths[t] = d;
    }
    const vehicle = (obj: object, team: number, alive: boolean, cost: number) => {
      if (alive) this.lostVehicles.delete(obj);
      else if (!this.lostVehicles.has(obj)) {
        this.lostVehicles.add(obj);
        if (team === 0 || team === 1) this.battle.spend(team, cost);
      }
    };
    for (const { tank } of this.tanks) vehicle(tank, tank.team, tank.alive, C.ticketCostTank);
    for (const { plane } of this.air.slots) vehicle(plane, plane.team, plane.alive, C.ticketCostPlane);
  }

  /**
   * The AI director: part of each side's garrison infantry goes for the points it doesn't hold
   * (nearest its camp first) and to any of its own points under attack; the rest keep their posts.
   */
  private directObjectives(team: 0 | 1) {
    const O = BALANCE.objectives;
    const camp = this.campOf(team);
    const from = camp ? new THREE.Vector3(camp.x, 0, camp.z) : new THREE.Vector3();
    const pts = this.battle.points;
    const dist = (p: ObjectiveState) => Math.hypot(p.x - from.x, p.z - from.z);
    const threatened = pts.filter((p) => p.owner === team && p.present[1 - team] > 0);
    const wanted = pts.filter((p) => p.owner !== team).sort((a, b) => dist(a) - dist(b)).slice(0, 2);
    const goals = [...threatened, ...wanted];
    const group = team === 0 ? this.allies : this.hostiles;
    // The Atlantic Wall's garrison stays in its bunkers and trenches.
    const A = this.assault;
    const onTheWall = (h: THREE.Vector3) => !!A && team === A.defender && A.data.exits.some(([x, z]) => Math.hypot(h.x - x, h.z - z) < 160);
    const men = group.garrison().filter((g) => g.soldier.role.id !== "sniper" && !onTheWall(g.home));
    const attackers = goals.length ? Math.ceil(men.length * O.attackFraction) : 0;
    men.forEach((g, i) => {
      let target: THREE.Vector3;
      if (i < attackers) {
        const p = goals[i % goals.length];
        // Already heading for this point: leave them be.
        if (Math.hypot(g.post.x - p.x, g.post.z - p.z) < p.r) return;
        const a = i * 2.4;
        const d = p.r * (0.25 + ((i * 0.37) % 0.4));
        target = new THREE.Vector3(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d);
      } else target = g.home;
      if (target.distanceToSquared(g.post) < 4) return;
      target.y = this.world.terrainHeight(target.x, target.z);
      group.assign(g.soldier, target);
    });
  }

  private onBattleEvent(e: BattleEvent) {
    this.mp?.battleEvent(e);
    const st = useGameStore.getState();
    if (e.kind === "captured") st.pushFeed(`${e.team === 0 ? "We captured" : "The enemy captured"} ${e.point.id} · ${e.point.name}`);
    if ((e.kind === "captured" && e.team === 0) || (e.kind === "neutralised" && e.from === 1)) this.chatterEvents.push("retreat");
    else if (e.kind === "neutralised") st.pushFeed(`${e.point.id} · ${e.point.name} ${e.from === 0 ? "lost — the enemy is taking it" : "neutralised"}`);
    else if (e.kind === "tickets-low") st.pushFeed(e.team === 0 ? "Our reinforcements are running low!" : "The enemy is running short of reinforcements");
  }

  private battleHud(): BattleHud | null {
    const B = this.battle;
    if (!B.points.length) return null;
    const pp = this.player.position;
    return {
      tickets: [Math.ceil(B.tickets[0]), Math.ceil(B.tickets[1])],
      startTickets: BALANCE.battle.startingTickets,
      timeLeft: B.timeLeft,
      points: B.points.map((p) => ({
        id: p.id,
        name: p.name,
        owner: p.owner,
        control: p.control,
        contested: p.present[0] > 0 && p.present[1] > 0,
        here: (pp.x - p.x) ** 2 + (pp.z - p.z) ** 2 <= p.r * p.r,
      })),
    };
  }

  afterAction(): AfterAction {
    const s = this.stats;
    const gen = (t: number) => {
      const c = this.command.sides[t];
      return c.stage === 0 ? "alive" : c.stage === 1 ? "killed — successor in command" : c.surrendered ? "killed — surrendered" : "killed — no one left in command";
    };
    return {
      result: this.command.result ? { won: this.command.result.winner === 0, reason: this.command.result.reason } : null,
      nation: useGameStore.getState().selection.nation,
      enemy: this.enemyNation,
      difficulty: this.difficulty,
      durationSec: this.world.time - this.startedAt,
      kills: s.kills,
      headshots: s.headshots,
      shotsFired: s.shotsFired,
      shotsHit: s.shotsHit,
      squadKills: s.squadKills,
      friendlyLosses: this.command.sides[0].deaths,
      enemyLosses: this.command.sides[1].deaths,
      generals: { ours: gen(0), theirs: gen(1) },
      tickets: [Math.ceil(this.battle.tickets[0]), Math.ceil(this.battle.tickets[1])],
      objectives: this.battle.points.map((p) => ({ name: `${p.id} · ${p.name}`, owner: p.owner })),
      ...this.missionReport(),
    };
  }

  /** Mode, the extra stats, the medals and (campaign) what the battle did to the campaign. */
  private missionReport() {
    const s = this.stats;
    const res = this.command.result;
    const won = !!res && res.winner === 0;
    let campaignLine: string | undefined;
    let campaignDone = false;
    if (this.campaign && res && !this.campaignApplied) {
      this.campaignApplied = true;
      const before = this.campaign;
      campaignDone = won && before.stage === CAMPAIGN.length - 1;
      const medals = awardMedals({ ...s, won, mode: this.mode, campaignDone });
      const after = applyBattle(before, { won, kills: s.kills, squadLosses: s.squadLosses, friendlyLosses: this.command.sides[0].deaths, medals });
      saveCampaign(after);
      this.campaign = after;
      campaignLine = after.done
        ? `Campaign complete — ${after.kills} kills, ${after.losses} men lost along the way`
        : won
          ? `On to battle ${after.stage + 1}: ${currentStage(after).name} — your squad goes in ${after.squad} strong`
          : `Regroup and try again — your squad goes back in ${after.squad} strong`;
    }
    const medals = awardMedals({ ...s, won, mode: this.mode, campaignDone });
    return {
      mode: this.mode,
      squadLosses: s.squadLosses,
      aircraftKills: s.aircraftKills,
      vehicleKills: s.vehicleKills,
      buildingsDown: s.buildingsDown,
      patched: s.patched,
      rescued: s.rescued,
      medals,
      campaign: campaignLine,
    };
  }

  /** Everyone still fighting for a side (for the chain of command). */
  private fightingMen(team: number): Soldier[] {
    const list = [...(team === 0 ? [...this.allies.all(), ...this.squad.members] : this.hostiles.all()), ...(this.mp?.avatars(team) ?? [])];
    return list.filter((s) => s.isAlive() && s.team === team);
  }

  /**
   * J picks the kind of fire support, K calls it on the point under the crosshair (README: fire
   * support). Not from an aircraft's cockpit: the pilot has his own guns.
   */
  private radio(dt: number) {
    const st = useGameStore.getState();
    const inp = this.input;
    const flying = !!this.air.playerPlaneSlot()?.plane.occupant && this.air.playerPlaneSlot()!.plane.occupant === this.player;
    if (!st.paused && !flying && !this.redeploying) {
      if (inp.wasPressed("radioSelect")) this.support.cycle();
      if (inp.wasPressed("radio")) this.callSupport();
    }
    // The enemy shells points of ours that their men are fighting for.
    const enemyGen = this.command.sides[1].commander;
    this.support.update(
      dt,
      enemyGen
        ? {
            shooter: enemyGen,
            hq: enemyGen.isAlive(),
            targets: this.battle.points.filter((p) => p.owner === 0 && p.present[1] > 0).map((p) => new THREE.Vector3(p.x, 0, p.z)),
          }
        : undefined,
    );
    const S = this.support;
    st.setSupport({ selected: SUPPORT_NAMES[S.selected], left: S.left[S.selected], all: { ...S.left } });
  }

  private callSupport() {
    const st = useGameStore.getState();
    const origin = this.camera.position.clone();
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const hit = this.world.raycast(origin, dir, BALANCE.support.maxRangeM + 200, undefined, { owner: this.player, others: this.squad.members });
    let at: THREE.Vector3;
    if (hit) at = hit.point;
    else if (dir.y < -0.01) at = origin.clone().addScaledVector(dir, -origin.y / dir.y);
    else {
      st.pushFeed("Radio: no target — look at the ground where you want it");
      return;
    }
    const gen = this.command.sides[0].commander;
    const friends = [this.player, ...this.squad.members, ...this.allies.all()].filter((s) => s.isAlive()).map((s) => s.position);
    const kind = this.support.selected;
    const r = this.support.call(this.player, this.player.position, at, friends, !!gen && gen.isAlive(), kind);
    this.orders ??= new GeneralOrders(st.selection.nation);
    const grid = `${Math.round(at.x)}, ${Math.round(-at.z)}`;
    if (r.ok) {
      const what = kind === "artillery" ? "Fire mission" : kind === "smoke" ? "Smoke mission" : "Bombers are on their way";
      st.setGeneralOrder(this.orders.say(`${what} at grid ${grid} — ${kind === "airstrike" ? "keep your heads down" : `shot, ${Math.round(r.eta)} seconds`}!`));
      st.pushFeed(`Radio: ${SUPPORT_NAMES[kind]} called at ${grid} (${this.support.left[kind]} left)`);
      window.setTimeout(() => this.chatterEvents.push(kind === "airstrike" ? "air" : "artillery"), BALANCE.support.delaySec * 1000);
    } else {
      const why = { "none-left": `No more ${SUPPORT_NAMES[kind].toLowerCase()} available`, "no-hq": "HQ isn't answering — the general is dead", "too-far": "Out of range — too far from your position", "danger-close": "Negative — danger close, our men are there", unavailable: "Nothing available to send" }[r.reason];
      if (r.reason !== "no-hq") st.setGeneralOrder(this.orders.say(why + "!"));
      st.pushFeed(`Radio: ${why}`);
    }
  }

  /** Enemy radio traffic we pick up (systems/chatter.ts), and what prompted it since last time. */
  private enemyRadio: EnemyRadio | null = null;
  private chatterEvents: ChatterKind[] = [];
  private lastEnemyDowned = 0;
  private updateChatter() {
    const st = useGameStore.getState();
    this.enemyRadio ??= new EnemyRadio(this.enemyNation);
    const downed = this.hostiles.all().filter((s) => s.downed > 0).length;
    if (downed > this.lastEnemyDowned) this.chatterEvents.push("wounded");
    this.lastEnemyDowned = downed;
    if (this.battle.tickets[1] < BALANCE.battle.startingTickets * 0.3) this.chatterEvents.push("reinforce");
    const order: ChatterKind[] = ["artillery", "retreat", "armour", "air", "wounded", "reinforce", "contact"];
    const ev = [...new Set(this.chatterEvents)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    this.chatterEvents = [];
    // Only once the fighting has started, and not from a dead HQ's men in silence.
    if (this.world.time - this.startedAt < 20) return;
    const line = this.enemyRadio.update(1, ev);
    if (line) st.setChatter({ id: line.id, nation: this.enemyNation, said: line.said, means: line.means });
  }

  /** The general's radio: see systems/generalOrders.ts. */
  private orders: GeneralOrders | null = null;
  private shoutOrders() {
    const st = useGameStore.getState();
    this.orders ??= new GeneralOrders(st.selection.nation);
    const B = this.battle;
    let armour = 0;
    let air = 0;
    for (const d of this.spotting.spotted()) {
      if (d.isAircraft) air++;
      else if (d.isVehicle) armour++;
    }
    const start = BALANCE.battle.startingTickets;
    const o = this.orders.update(1, {
      points: B.points.map((p) => ({ name: p.name, owner: p.owner, contested: p.present[0] > 0 && p.present[1] > 0 })),
      tickets: [B.tickets[0] / start, B.tickets[1] / start],
      enemyArmour: armour,
      enemyAir: air,
      ourGeneralAlive: this.command.sides[0].stage === 0,
      enemyGeneralAlive: this.command.sides[1].stage === 0,
    });
    this.updateChatter();
    if (o) {
      st.setGeneralOrder(o);
      this.command.sides[0].commander?.model.shout(3);
    }
  }

  private onCommandEvent(e: CommandEvent) {
    const st = useGameStore.getState();
    const ours = e.team === 0;
    const who = ours ? "Our" : "The enemy";
    if (e.kind === "general-killed") {
      st.pushFeed(`${who} general has been killed! Morale drops — no more ${ours ? "reinforcements for us" : "enemy reinforcements"}`);
      if (e.successor) {
        st.pushFeed(`${ours ? "Our" : "Their"} ${e.successor === this.player ? "command passes to you" : "senior officer takes command"}`);
      }
    } else if (e.kind === "successor-killed") st.pushFeed(`${who} second-in-command is dead — ${e.fightOn ? "they fight on to the last man" : "losses are too heavy"}`);
    else if (e.kind === "surrender") st.pushFeed(`${who} side surrenders!`);
  }

  /** The nation's transport (AI-flown, README §5.1). */
  private transportOf(nation: NationId): PlaneDef {
    return planesOf(nation).find((p) => p.role === "transport") ?? planesOf(nation)[0];
  }

  /**
   * Paratrooper spawn (README §6.1): the squad boards a transport that flies in from the
   * airstrip side to the chosen drop zone.
   */
  private boardTransport() {
    const st = useGameStore.getState();
    const P = BALANCE.para;
    let [x, z] = st.selection.dropZone;
    const check = checkDropZone(this.mapData, x, z, P.edgeMarginM);
    if (!check.ok) {
      st.pushFeed(`Drop zone refused (${check.reason}) — using the default`);
      [x, z] = this.mapData.defaultDropZone ?? DEFAULT_DROP_ZONE;
    }
    const dz = new THREE.Vector3(x, 0, z);
    const pad = this.mapData.airstrip?.pad;
    const from = pad ? { x: pad.x, y: pad.z } : { x, y: z + 3000 };
    const riders = [this.player, ...this.squad.members.filter((m) => m !== this.player && m.isAlive())];
    const def = this.transportOf(st.selection.nation);
    this.para.start(def, 0, riders, from, dz, true);
    this.rig.thirdPerson = true;
    this.rig.yaw = Math.atan2(-(x - from.x), -(z - from.y));
    this.rig.pitch = -0.15;
    st.pushFeed(`Aboard the ${def.name} — wait for the green light, then Space to jump`);
  }

  /** The chosen drop / landing zone, or the default if the map refuses it. */
  private chosenZone(): THREE.Vector3 {
    const st = useGameStore.getState();
    let [x, z] = st.selection.dropZone;
    const check = checkDropZone(this.mapData, x, z, BALANCE.para.edgeMarginM);
    if (!check.ok) {
      st.pushFeed(`Zone refused (${check.reason}) — using the default`);
      [x, z] = this.mapData.defaultDropZone ?? DEFAULT_DROP_ZONE;
    }
    return new THREE.Vector3(x, 0, z);
  }

  /**
   * Glider landing (README §6): the glider has just cast off from its tug short of the landing
   * zone, on the line from the airstrip. The player flies it down (no engine: trade height for
   * distance, flaps to slow); the squad ride in the back and pile out once it stops.
   * DESIGN-NOTE: the tow itself is skipped; the flight starts at release.
   */
  private boardGlider() {
    const st = useGameStore.getState();
    const G = BALANCE.glider;
    const lz = this.chosenZone();
    const pad = this.mapData.airstrip?.pad;
    const from = new THREE.Vector3(pad?.x ?? lz.x, 0, pad?.z ?? lz.z + 3000);
    const dir = lz.clone().sub(from).setY(0).normalize();
    const start = lz.clone().addScaledVector(dir, -G.releaseDistM).setY(G.releaseAltM);
    const yaw = Math.atan2(-dir.x, -dir.z);
    const nation = st.selection.nation;
    const def = planesOf(nation).find((p) => p.role === "glider") ?? this.transportOf(nation);
    const plane = new Plane(this.world, this.combat, this.effects, def, 0, start, yaw, [], true);
    plane.state.speed = (def.topSpeedKmh / 3.6) * 0.62;
    plane.onDestroyed = (pl, by, cause) => {
      this.air.onShotDown?.(pl, by, cause);
      this.gliderLost();
    };
    plane.onEvent = (pl, text) => {
      if (pl === this.playerPlane) useGameStore.getState().pushFeed(`${pl.def.name}: ${text}`);
    };
    const riders = this.squad.members.filter((m) => m !== this.player && m.isAlive());
    this.player.setVehicle(null, start, yaw);
    this.air.enter(this.player, plane);
    for (const s of riders) s.setVehicle(plane);
    this.glider = { plane, riders, landedFor: 0, unloaded: false };
    st.pushFeed(`Cast off! ${def.name} — glide to the landing zone ${Math.round(G.releaseDistM / 100) / 10} km ahead · F flaps · land slow and level`);
  }

  private updateGlider(dt: number) {
    const g = this.glider;
    if (!g || g.unloaded) return;
    const pl = g.plane;
    // The pilot was killed or swapped out: nobody is flying it any more.
    if (pl.alive && pl !== this.playerPlane) pl.update(dt, emptyPlaneIntent());
    if (!pl.alive) return;
    const heading = attitude(pl.state.quat).heading;
    for (const s of g.riders) if (s.isAlive() && s.vehicle === pl) s.carryTo(pl.state.pos, heading);
    if (!pl.state.onGround || pl.state.speed > 1.5) {
      g.landedFor = 0;
      return;
    }
    g.landedFor += dt;
    if (g.landedFor < BALANCE.glider.unloadSec) return;
    // Everyone out, either side of the fuselage.
    g.unloaded = true;
    const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));
    const back = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    const base = pl.state.pos.clone().setY(0);
    const pilot = pl.occupant;
    if (pilot) {
      pl.dismount();
      pilot.setVehicle(null, base.clone().addScaledVector(right, 2.6), heading);
      if (pilot === this.player) {
        this.rig.yaw = heading;
        this.rig.pitch = 0;
        this.rig.thirdPerson = true;
      }
    }
    g.riders.forEach((s, i) => {
      if (!s.isAlive() || s.vehicle !== pl) return;
      const side = i % 2 === 0 ? -1 : 1;
      s.setVehicle(null, base.clone().addScaledVector(right, side * 2.6).addScaledVector(back, 1.5 + Math.floor(i / 2) * 1.4), heading);
    });
    useGameStore.getState().pushFeed("Glider down — everybody out! The squad forms on you");
  }

  /** Shot down or crashed: those aboard take their chances. */
  private gliderLost() {
    const g = this.glider;
    if (!g) return;
    const pl = g.plane;
    const low = pl.state.pos.y < 6;
    const at = pl.state.pos.clone().setY(Math.max(0, pl.state.pos.y - 1));
    const [lo, hi] = BALANCE.glider.crashDamage;
    let survivors = 0;
    for (const s of g.riders) {
      if (s.vehicle !== pl) continue;
      s.setVehicle(null, at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6)), 0);
      if (!s.isAlive()) continue;
      if (low) s.applyExplosion(lo + Math.random() * (hi - lo));
      else s.applyHit("head", 1e6);
      if (s.isAlive()) survivors++;
    }
    g.unloaded = true;
    useGameStore.getState().pushFeed(low ? `Crash landing — ${survivors} of the squad crawl out of the wreck` : "Glider shot down with the squad aboard");
  }

  private clearGlider() {
    if (!this.glider) return;
    this.glider.plane.dispose();
    this.glider = null;
  }

  private onParaJump(run: DropRun, s: Soldier) {
    if (run.team !== 0) {
      // Enemy paratroopers push on toward the friendly start line once down.
      this.hostiles.add(s, run, this.paraGoal(run), "rush");
      return;
    }
    if (s === this.player) {
      this.rig.yaw = s.yaw;
      this.rig.pitch = -0.4;
      useGameStore.getState().pushFeed("GO! — steer with WASD; the squad follows you out");
    }
  }

  // ── Game modes (systems/missions.ts, systems/campaign.ts) ─────────────────

  private mode: GameMode = "battle";
  private campaign: CampaignState | null = null;
  private airfield: AirfieldDefense | null = null;
  private escort: EscortMission | null = null;
  /** Transports the airfield mission sent, and the paratroopers they carried. */
  private missionRuns = new Set<object>();
  private missionParas: Soldier[] = [];
  /** Squad members killed at least once this battle. */
  private deadSquad = new Set<Soldier>();
  private wasDowned = false;
  private campaignApplied = false;

  /**
   * Before the map loads: the mode decides some of the choices. Campaign battles use the stage's
   * map, weather and hour (you still choose how you deploy); the airfield is defended on foot;
   * escorts fly.
   * (Changes the selection for this battle only: it isn't saved.)
   */
  private applyMode() {
    const st = useGameStore.getState();
    const sel = st.selection;
    this.mode = sel.mode ?? "battle";
    let patch: Partial<typeof sel> = {};
    if (this.mode === "campaign") {
      let c = loadCampaign();
      if (!c || c.nation !== sel.nation || c.done) c = newCampaign(sel.nation);
      saveCampaign(c);
      this.campaign = c;
      const stage = currentStage(c);
      // How you go in is yours to pick, as in any battle (user report: a submarine picked for
      // Normandy came out as a landing craft, because the campaign forced infantry).
      patch = { map: stage.map, weather: stage.weather, timeOfDay: stage.timeOfDay };
    } else if (this.mode === "airfield") patch = { deployAs: "infantry" };
    else if (this.mode === "escort") patch = { deployAs: "plane" };
    useGameStore.setState({ selection: { ...sel, ...patch } });
  }

  /** The middle of our airbase (its supply dumps), where the airfield is defended. */
  private airfieldCentre(map: MapData): THREE.Vector3 | null {
    const b = map.airbases?.find((x) => x.team === 0);
    if (b?.dumps.length) {
      const c = new THREE.Vector3();
      for (const d of b.dumps) c.add(new THREE.Vector3(d.x, 0, d.z));
      return c.multiplyScalar(1 / b.dumps.length);
    }
    if (map.airstrip) return new THREE.Vector3(map.airstrip.pad.x, 0, map.airstrip.pad.z);
    return null;
  }

  /** Where enemy paratroopers head once down: the airfield in that mission, else our start line. */
  private paraGoal(run: object): THREE.Vector3 {
    if (this.missionRuns.has(run)) return this.airfieldCentre(this.mapData) ?? new THREE.Vector3(...this.mapData.spawn.pos);
    return new THREE.Vector3(...this.mapData.spawn.pos);
  }

  private lastCrewNews = -1e9;
  private updateMission(dt: number) {
    const st = useGameStore.getState();
    // Helicopter rescue: set down near downed friendly airmen and they climb in.
    const heli = this.heliOps.heliOf(this.player);
    if (heli && heli.agl() < 2.5 && heli.vel.length() < 3) {
      const n = this.air.bailouts.pickUp(heli.pos, BALANCE.bailout.rescueRadiusM, 0);
      if (n) {
        this.stats.rescued += n;
        st.pushFeed(`${n} airm${n === 1 ? "a" : "e"}n picked up — ${this.stats.rescued} rescued so far`);
      }
    }
    // Your squad's dead (for the campaign and the medals).
    for (const m of this.squad.members) {
      // Each man counts once, however often he's replaced and falls again: a campaign slot is
      // lost per man, not per death.
      if (!m.isAlive()) this.deadSquad.add(m);
      this.stats.squadLosses = this.deadSquad.size;
    }
    const down = this.player.downed > 0;
    if (down && !this.wasDowned) this.stats.timesWounded++;
    this.wasDowned = down;
    if (this.command.result) return;

    let outcome: { won: boolean; reason: string } | null = null;
    if (this.airfield) {
      const A = BALANCE.missions.airfield;
      const centre = this.airfieldCentre(this.mapData)!;
      const near = (s: Soldier) => s.isAlive() && s.downed <= 0 && Math.hypot(s.position.x - centre.x, s.position.z - centre.z) < A.holdRadiusM;
      this.missionParas = this.missionParas.filter((s) => s.isAlive());
      const send = this.airfield.update(dt, {
        enemiesAtField: this.hostiles.all().filter(near).length,
        friendsAtField: [...this.squad.members, ...this.allies.all()].filter(near).length,
        paratroopersLeft: this.missionParas.length + [...this.missionRuns].filter((r) => this.para.runs.includes(r as DropRun)).length,
      });
      for (let i = 0; i < send; i++) this.dropOnAirfield(centre, i, send);
      if (send) st.pushFeed(`Wave ${this.airfield.wave}/${this.airfield.waves}: enemy paratroopers coming in over the airfield!`);
      const next = this.airfield.nextIn();
      const danger = this.airfield.danger();
      st.setMission(`DEFEND THE AIRFIELD · wave ${this.airfield.wave}/${this.airfield.waves}${next !== null ? ` · next in ${Math.ceil(next)} s` : " · last wave in"} · enemy paratroopers left ${this.missionParas.length}${danger > 0 ? ` · OVERRUN ${Math.round(danger * 100)}%` : ""}`);
      outcome = this.airfield.result;
    } else if (this.escort) {
      const R = this.air.raids;
      const status = R?.status(0) ?? null;
      const act = this.escort.update(dt, status);
      if (act.launch && R) {
        if (R.launch(0)) {
          if (this.joinFormation) this.boardFormation();
          else st.pushFeed("Our bombers are forming up — join them and keep the fighters off!");
        }
      }
      if (act.intercept && R) {
        const n = R.intercept(0, act.intercept);
        if (n) st.pushFeed(`${n} enemy fighters closing on the bombers!`);
      }
      const lead = R?.leader(0);
      const me = this.air.playerPlaneSlot()?.plane;
      const dist = lead && me ? Math.round(lead.state.pos.distanceTo(me.state.pos)) : null;
      st.setMission(
        !this.escort.launched
          ? `BOMBER ESCORT · ${this.joinFormation ? "your crew joins the formation" : "take off — the bombers set off"} in ${Math.max(0, Math.ceil(BALANCE.missions.escort.raidAtSec - (this.world.time - this.startedAt)))} s`
          : status
            ? `BOMBER ESCORT · bombers ${status.alive}/${status.total} · ${status.dropped ? "bombs away — cover them home" : "inbound"}${dist !== null ? ` · ${dist} m from you` : ""}`
            : "BOMBER ESCORT",
      );
      outcome = this.escort.result;
    } else st.setMission(this.campaign ? `CAMPAIGN · battle ${this.campaign.stage + 1}/${CAMPAIGN.length}: ${currentStage(this.campaign).name}` : null);
    if (outcome) {
      this.command.end(outcome.won ? 0 : 1, outcome.reason);
      st.setBattleResult(outcome);
      this.mp?.end(outcome.won ? 0 : 1, outcome.reason);
    }
  }

  /** Bomber escort in your own heavy bomber: you fly in the formation as one of its gunners. */
  private joinFormation = false;
  private boardFormation() {
    const R = this.air.raids;
    const lead = R?.leader(0);
    const plane = this.air.playerPlaneSlot()?.plane;
    if (!R || !lead || !plane) return;
    const slot = R.size(0);
    const { heading } = attitude(lead.state.quat);
    const steer = R.formationSteer(0, slot, lead.state.pos, 0.8);
    const pos = steer ? steer.aim.clone().addScaledVector(new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading)), -220) : lead.state.pos.clone().add(new THREE.Vector3(60, 0, 60));
    plane.reset(pos, heading, true);
    plane.state.throttle = 0.8;
    this.air.enter(this.player, plane);
    this.air.setStation(plane, plane.turrets.some((t) => t.def.id === "top") ? "top" : (plane.turrets[0]?.def.id ?? null));
    this.air.formation = (p) => (p === plane ? (R.formationSteer(0, slot, p.state.pos, p.state.throttle) ?? null) : null);
    useGameStore.getState().pushFeed("You're aboard, in the formation — on the top turret. 1–6 / V change station; the bombsight drops your stick");
  }

  /** One enemy transport's stick of paratroopers over the airfield (k of n in this wave). */
  private dropOnAirfield(centre: THREE.Vector3, k: number, n: number) {
    const A = BALANCE.missions.airfield;
    const a = (k / Math.max(1, n)) * Math.PI * 2 + Math.random() * 1.2;
    const r = A.dropMinM + Math.random() * (A.dropMaxM - A.dropMinM);
    const dz = new THREE.Vector3(centre.x + Math.cos(a) * r, 0, centre.z + Math.sin(a) * r);
    // In from the enemy's side of the map.
    const from = { x: dz.x + (Math.random() - 0.5) * 400, y: dz.z - 2200 };
    const roles: RoleId[] = ["regular", "light", "heavy", "regular", "recon", "light"];
    const modeOf = aiFireModes();
    const riders: Soldier[] = [];
    for (let i = 0; i < BALANCE.para.enemySquadSize; i++) {
      riders.push(
        new Soldier(this.world, this.combat, {
          nation: this.enemyNation,
          role: roles[i % roles.length],
          fireMode: modeOf(roles[i % roles.length]),
          team: 1,
          position: { x: from.x, y: 200, z: from.y },
          label: `${NATIONS[this.enemyNation].adjective} paratrooper`,
        }),
      );
    }
    const run = this.para.start(this.transportOf(this.enemyNation), 1, riders, from, dz, false);
    this.missionRuns.add(run);
    this.missionParas.push(...riders);
  }

  /** AI airborne assaults (README §6.2): an enemy transport drops a squad behind the lines. */
  private updateEnemyDrops(dt: number) {
    const drops = this.mapData.enemyDrops;
    if (!drops?.length) return;
    this.enemyDropIn -= dt;
    if (this.enemyDropIn > 0) return;
    const [lo, hi] = BALANCE.para.enemyIntervalSec;
    this.enemyDropIn = lo + Math.random() * (hi - lo);
    const d = drops[Math.floor(Math.random() * drops.length)];
    const roles: RoleId[] = ["regular", "light", "heavy", "regular", "recon", "light"];
    const modeOf = aiFireModes();
    const riders: Soldier[] = [];
    for (let i = 0; i < BALANCE.para.enemySquadSize; i++) {
      const s = new Soldier(this.world, this.combat, {
        nation: this.enemyNation,
        role: roles[i % roles.length],
        fireMode: modeOf(roles[i % roles.length]),
        team: 1,
        position: { x: d.from[0], y: 200, z: d.from[1] },
        label: `${NATIONS[this.enemyNation].adjective} paratrooper`,
      });
      riders.push(s);
    }
    const dz = new THREE.Vector3(d.dz[0], 0, d.dz[1]);
    this.para.start(this.transportOf(this.enemyNation), 1, riders, { x: d.from[0], y: d.from[1] }, dz, false);
    const p = this.player.position;
    useGameStore.getState().pushFeed(`Enemy paratroopers sighted to the ${compassDirection(p.x, p.z, d.from[0], d.from[1])}!`);
  }

  private hookSoldier(m: Soldier) {
    m.onFired = (s, recoil) => {
      if (s !== this.player) return;
      this.rig.addRecoil(recoil);
      this.viewModel.fired(0.5);
      this.stats.shotsFired++;
    };
  }

  private enterTank(t: Tank) {
    const wasAbandoned = t.abandoned;
    t.mount(this.player);
    if (wasAbandoned) {
      // Crew who bailed from this tank and are still close climb back in (README §4.5).
      let back = 0;
      for (const [s, info] of [...this.crewOrigin]) {
        if (info.tank !== t || !s.isAlive() || s === this.player) continue;
        if (s.position.distanceTo(t.position) > BALANCE.tankDamage.recrewRangeM) continue;
        if (!t.reseat(info.role, s.health.health / s.health.maxHealth)) continue;
        if (!this.squad.removeMember(s)) continue;
        this.crewOrigin.delete(s);
        s.dispose();
        back++;
      }
      useGameStore.getState().pushFeed(back > 0 ? `${back} crewmen climbed back in` : "Empty tank — no crew to man the other stations");
    }
    this.crewOrigin.delete(this.player);
    this.closeWheel(false);
    this.tankRig.view = "commander";
    this.tankRig.zoomRange = t.spec.gunnerZoom;
    this.tankRig.gunnerZoom = Math.min(this.tankRig.gunnerZoom, t.spec.gunnerZoom[1]);
    this.tankRig.yaw = t.hullYaw + t.turretYaw;
    this.tankRig.pitch = -0.08;
    this.bailHeld = 0;
    useGameStore.getState().pushFeed(`Commanding ${t.def.name} — X: hatch · Shift: gunner sight · hold B: bail out`);
  }

  /**
   * Bail out (README §4.5): the player and surviving crew leave as infantry. The crew join the
   * squad with semi-auto rifles; the player carries out the tank's MG.
   * DESIGN-NOTE: the player always takes the MG (README's default); picking another crewman is
   * left for a later UI pass.
   */
  private bailOut(t: Tank) {
    t.model.gun.visible = true;
    const mg = t.dismountableMg();
    const { soldier, crew } = t.bailOut();
    if (!soldier) return;
    this.rig.yaw = t.hullYaw;
    this.rig.pitch = 0;
    if (mg) soldier.addCarriedWeapon(mg.def, mg.rounds);
    const right = new THREE.Vector3(Math.cos(t.hullYaw), 0, -Math.sin(t.hullYaw));
    const back = new THREE.Vector3(Math.sin(t.hullYaw), 0, Math.cos(t.hullYaw));
    crew.forEach((c, i) => this.queueExit(t, (i + 1) * BALANCE.tank.crewExitIntervalSec, () => {
      const side = i % 2 === 0 ? 1 : -1;
      const pos = t.position
        .clone()
        .addScaledVector(right, side * (t.dims.hull[0] / 2 + 1.2))
        .addScaledVector(back, (Math.floor(i / 2) - 0.5) * 1.6);
      const s = new Soldier(this.world, this.combat, {
        nation: t.def.nation,
        role: "crew",
        fireMode: "semi",
        team: 0,
        position: pos,
        yaw: t.hullYaw,
        label: CREW_NAMES[c.role],
      });
      s.setHealthFraction(c.health);
      this.hookSoldier(s);
      this.squad.addMember(s);
      this.crewOrigin.set(s, { tank: t, role: c.role });
      useGameStore.getState().pushFeed(`${CREW_NAMES[c.role]} is out`);
    }));
    useGameStore
      .getState()
      .pushFeed(`Bailed out of the ${t.def.name}${crew.length ? ` with ${crew.length} crew` : ""}${mg ? ` · carrying the ${mg.def.name} (${mg.rounds} rds)` : ""}`);
  }

  /**
   * The player's commander died inside the tank: the next crewman takes over (README §4.4).
   * Returns true if someone did.
   */
  private promoteCrew(t: Tank): boolean {
    const dead = t.occupant;
    if (!dead || dead.isAlive() || !t.canPromote()) return false;
    const p = t.promoteCrew();
    if (!p) return false;
    t.dismount();
    const s = new Soldier(this.world, this.combat, {
      nation: t.def.nation,
      role: "crew",
      fireMode: "semi",
      team: 0,
      position: t.position,
      yaw: t.hullYaw,
      label: CREW_NAMES[p.role],
    });
    s.setHealthFraction(p.health);
    this.hookSoldier(s);
    const index = this.squad.addMember(s);
    this.crewOrigin.set(s, { tank: t, role: p.role });
    this.squad.switchTo(index);
    t.mount(s, true);
    this.tankRig.view = "inside";
    this.lastHealth = s.health.health;
    return true;
  }

  /** Gunner sight / vision slots / zoom (frame-level). */
  private handleTankViewInput(tank: Tank) {
    const inp = this.input;
    const rig = this.tankRig;
    const wantGunner = inp.isDown("sprint");
    rig.zoomMult = tank.mods.zoomMult;
    if (inp.pressedThisFrame("toggleView")) {
      rig.outside = !rig.outside;
      if (rig.outside && rig.view === "inside") {
        // Start the outside camera looking where the vision slot was.
        rig.yaw = tank.hullYaw + tank.turretYaw + VISION_SLOTS[rig.slot].yaw + rig.slotYaw;
        rig.pitch = -0.08;
      }
    }
    const next = wantGunner ? "gunner" : tank.hatchOpen ? "commander" : rig.outside ? "outside" : "inside";
    if (next !== rig.view) {
      if (next === "gunner") {
        // Sight starts where the gun is pointing.
        const d = tank.gunDirection(new THREE.Vector3());
        rig.yaw = Math.atan2(-d.x, -d.z);
        rig.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
      }
      if (next === "inside") {
        rig.slot = 0;
        rig.slotYaw = 0;
        rig.slotPitch = 0;
      }
      rig.view = next;
    }
    if (rig.view === "inside" && inp.mouseDown(2)) {
      if (inp.pressedThisFrame("moveLeft")) rig.cycleSlot(-1);
      if (inp.pressedThisFrame("moveRight")) rig.cycleSlot(1);
    }
  }

  private wheelState(): WheelState | null {
    const w = this.wheel;
    if (!w) return null;
    if (w.kind === "order") {
      return {
        kind: "order",
        title: w.only ? `Order ${w.only.slot} · ${w.only.role.name}` : "Squad order",
        options: ORDER_TYPES.map((t) => ({ label: ORDER_LABELS[t], sub: ORDER_KEY_LABEL[t] })),
        selected: w.selected,
      };
    }
    return {
      kind: "squad",
      title: "Switch soldier",
      options: this.squad.members.map((m, i) => ({
        label: `${m.slot} · ${m.role.name}`,
        sub: m.isAlive() ? `${m.weapon.def.name} · ${Math.ceil(m.health.health)} HP` : "KIA",
        disabled: !m.isAlive() || i === this.squad.controlled,
      })),
      selected: w.selected,
    };
  }

  private openWheel(kind: OpenWheel["kind"], only?: Soldier) {
    this.wheel = { kind, dx: 0, dy: 0, selected: -1, only };
    useGameStore.getState().setWheel(this.wheelState());
  }

  private moveWheel(dx: number, dy: number) {
    const w = this.wheel!;
    w.dx += dx;
    w.dy += dy;
    const len = Math.hypot(w.dx, w.dy);
    if (len > 120) {
      w.dx = (w.dx / len) * 120;
      w.dy = (w.dy / len) * 120;
    }
    const count = w.kind === "order" ? ORDER_TYPES.length : this.squad.members.length;
    const sel = wheelSector(w.dx, w.dy, count);
    if (sel !== w.selected) {
      w.selected = sel;
      useGameStore.getState().setWheel(this.wheelState());
    }
  }

  private closeWheel(apply: boolean) {
    const w = this.wheel;
    this.wheel = null;
    useGameStore.getState().setWheel(null);
    if (!w || !apply || w.selected < 0) return;
    if (w.kind === "order") this.issueOrder(ORDER_TYPES[w.selected], w.only);
    else this.switchTo(w.selected);
  }

  private switchTo(index: number) {
    const prev = this.player;
    if (!this.squad.switchTo(index)) return;
    prev.aiming = false;
    const p = this.player;
    this.rig.yaw = p.yaw;
    this.rig.pitch = p.pitch;
    this.rig.recoilPitch = this.rig.recoilYaw = 0;
    this.lastHealth = p.health.health;
    useGameStore.getState().pushFeed(`Now controlling ${p.slot} · ${p.role.name} (${p.weapon.def.name})`);
  }

  /** Camera ray hit, ignoring the controlled soldier. */
  private aimRay() {
    const origin = this.camera.position.clone();
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const others = this.playerTank ? [this.playerTank] : [];
    return { origin, dir, hit: this.world.raycast(origin, dir, ORDER_RANGE_M, GROUPS.bulletQuery, { owner: this.player, others }) };
  }

  private aimedMember(): Soldier | undefined {
    const owner = this.aimRay().hit?.hitbox?.owner;
    if (!this.squad.isMember(owner) || !owner.isAlive() || owner === this.player) return undefined;
    return owner.position.distanceTo(this.player.position) <= SINGLE_ORDER_RANGE_M ? owner : undefined;
  }

  private issueOrder(type: OrderType, only?: Soldier) {
    const { origin, dir, hit } = this.aimRay();
    let point: THREE.Vector3 | undefined;
    let target: Damageable | undefined;
    const owner = hit?.hitbox?.owner;
    if (owner && owner.team !== this.player.team) {
      target = owner;
      point = owner.centre(new THREE.Vector3());
    } else if (hit) {
      point = hit.point.clone();
    } else if (dir.y < -0.01) {
      // Aiming at open ground beyond geometry: intersect the y = 0 plane.
      const t = -origin.y / dir.y;
      if (t < ORDER_RANGE_M) point = origin.clone().addScaledVector(dir, t);
    }
    if (type === "rush" && !point) {
      point = this.player.position.clone().add(new THREE.Vector3(dir.x, 0, dir.z).normalize().multiplyScalar(30));
    }
    // Movement orders target the ground under the aim point.
    if (point && (type === "hold" || type === "rush")) point.y = 0;
    if (type === "takeCover" || type === "follow") {
      point = undefined;
      target = undefined;
    }
    if (type === "hold" && !point) point = undefined;
    if (type !== "fire") target = undefined;

    const fb = this.squad.issue(type, point, target, only);
    if (fb.members.length === 0) return;
    this.markers.order(type, target ? undefined : point, target);
    // The leader signals it: wave them on, point at the target, hand up to halt.
    if (this.player.isAlive() && !this.player.vehicle) {
      if (type === "rush" || type === "follow") this.player.model.gesture("wave", 1.6);
      else if (type === "fire") this.player.model.gesture("point", 1.4);
      else if (type === "hold") this.player.model.gesture("halt", 1.2);
      this.player.model.shout(1.2);
    }
    const who = only ? `${only.slot} · ${only.role.name}` : "Squad";
    useGameStore.getState().pushFeed(`${who}: ${ORDER_LABELS[type]}${target ? ` → ${target.label}` : ""}`);
  }

  // ── Simulation ─────────────────────────────────────────────────────────


  /**
   * At the helm: hold W to go ahead, S to go astern (let go and she slows to a stop), A/D steer, C dive /
   * Space surface (submarines), LMB the gun at what you look at, R torpedo, G depth charge.
   */
  private buildBoatIntent(): BoatIntent {
    const i = emptyBoatIntent();
    const b = this.navy?.boatOf(this.player);
    const inp = this.input;
    if (!b || useGameStore.getState().paused) {
      i.throttle = this.boatThrottle;
      return i;
    }
    // User request: plain WASD like driving — W ahead, S astern, nothing held: engines stop.
    this.boatThrottle = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    i.throttle = this.boatThrottle;
    i.rudder = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    i.dive = (inp.isDown("jump") ? 1 : 0) - (inp.isDown("crouch") ? 1 : 0);
    // Hold Shift: the gun sight — the guns lay on the crosshair (what the sight ray meets, or
    // 600 m out; aim high for range). Let go and they stay laid on that bearing.
    if (this.gunSighting(b)) {
      const dir = this.camera.getWorldDirection(new THREE.Vector3());
      const hit = this.world.raycast(this.camera.position, dir, 3000, GROUPS.bulletQuery, { owner: b });
      const aim = hit ? hit.point : this.camera.position.clone().addScaledVector(dir, 600);
      this.boatSightRange = hit ? Math.round(hit.distance / 10) * 10 : null;
      // Kept relative to the hull, so the guns turn with the ship once laid.
      const world = aim.sub(b.pos.clone().setY(b.def.freeboardM + 1.2)).normalize();
      this.boatGunLocal = world.applyAxisAngle(new THREE.Vector3(0, 1, 0), -b.yaw);
    }
    if (this.boatGunLocal) i.gunDir = this.boatGunLocal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw);
    i.fireGun = inp.mouseDown(0);
    i.torpedo = inp.pressedThisFrame("reload");
    i.depthCharge = (b.def.kind === "patrol" || b.def.kind === "destroyer") && inp.pressedThisFrame("grenade");
    i.chargeDepth = 18;
    return i;
  }

  private boatHud(p: Soldier) {
    const h = this.navy?.hud(p);
    if (!h) return null;
    const b = this.navy!.boatOf(p)!;
    return { ...h, sight: this.gunSighting(b), sightRangeM: this.gunSighting(b) ? this.boatSightRange : null, gunLaid: !!this.boatGunLocal };
  }

  /** Holding Shift at the helm of a boat with a gun (surfaced): looking through the gun sight. */
  private gunSighting(b: Boat): boolean {
    return b.captain === this.player && !!b.def.gun && !b.submerged && this.input.isDown("sprint") && !useGameStore.getState().paused;
  }

  /** Helicopter seat controls: pilot flies (W/S A/D, Space/C up/down, turns toward where you look); gunners fire LMB. */
  private buildHeliIntent(): HeliIntent {
    const i = emptyHeliIntent();
    const h = this.heliOps.heliOf(this.player);
    const inp = this.input;
    if (!h || useGameStore.getState().paused) return i;
    const seat = h.seatOf(this.player);
    const lmb = inp.mouseDown(0);
    if (seat === "pilot") {
      i.forward = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
      i.strafe = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
      i.climb = (inp.isDown("jump") ? 1 : 0) - (inp.isDown("crouch") ? 1 : 0);
      let d = this.rig.yaw - h.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      i.yaw = THREE.MathUtils.clamp(d * 2.5, -1, 1);
    } else if (seat === "copilot") i.fireNose = lmb;
    else if (seat === "gunner") {
      i.fireDoor = lmb;
      i.doorDir = this.camera.getWorldDirection(new THREE.Vector3());
    }
    return i;
  }

  private buildIntent(): SoldierIntent {
    const i = this.intent;
    const inp = this.input;
    const wheelOpen = this.wheel !== null;
    i.moveZ = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    i.moveX = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    i.sprint = inp.isDown("sprint");
    i.jump = inp.wasPressed("jump");
    i.toggleCrouch = inp.wasPressed("crouch");
    i.toggleProne = inp.wasPressed("prone");
    // C twice in quick succession: lie down (the first tap crouched; from a crouch this goes prone).
    if (i.toggleCrouch && inp.doubleTapped("crouch", BALANCE.sniper.doubleTapSec)) {
      i.toggleCrouch = this.player.stance === "stand";
      i.toggleProne = this.player.stance !== "prone";
    }
    i.aim = inp.mouseDown(2) && !wheelOpen;
    i.trigger = (inp.mouseDown(0) || inp.mousePressed(0)) && !wheelOpen;
    i.reload = inp.wasPressed("reload");
    // Scoped (or behind binoculars): the wheel and + / - turn the magnification instead.
    const zoomKeys = (inp.wasPressed("zoomIn") ? -1 : 0) + (inp.wasPressed("zoomOut") ? 1 : 0);
    const scoped = this.player.isScoped() || inp.isDown("binoculars");
    const wheel = wheelOpen ? 0 : inp.wheelSteps();
    if (scoped && (wheel || zoomKeys)) this.player.zoomScope(wheel || zoomKeys);
    i.switchWeapon = scoped ? 0 : wheel;
    i.medkit = inp.wasPressed("medkit");
    i.binoculars = inp.isDown("binoculars");
    // G: a frag grenade (an anti-tank grenade if that's all you carry); T: smoke.
    const gr = this.player.grenades;
    i.grenade = inp.wasPressed("grenade") ? (gr.frag > 0 ? "frag" : gr.at > 0 ? "at" : null) : inp.wasPressed("smoke") ? "smoke" : null;
    i.throwDir = undefined;
    i.stance = undefined;
    i.yaw = this.rig.aimYaw();
    i.pitch = this.rig.aimPitch();
    i.aimOrigin = this.camera.position.clone();
    i.aimDir = this.rig.forward(new THREE.Vector3());
    // Shift lock off: the soldier turns to run where you steer and the camera orbits freely;
    // aiming or shooting turns him back to face where you look.
    this.shiftLock.apply(i, this.rig, this.player.yaw, this.player.chute === "none");
    return i;
  }

  private buildTankIntent(tank: Tank): TankIntent {
    const i = this.tankIntent;
    const inp = this.input;
    const rig = this.tankRig;
    const wheelOpen = this.wheel !== null;
    const slotCycling = rig.view === "inside" && inp.mouseDown(2);
    i.throttle = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
    i.steer = slotCycling ? 0 : (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
    i.fireMain = (inp.mouseDown(0) || inp.mousePressed(0)) && !wheelOpen;
    // With a pintle MG, RMB in Commander View fires it where you look; Space always fires the coax.
    const rmb = inp.mouseDown(2) && rig.view !== "inside" && !wheelOpen;
    const pintleReady = !!tank.pintle && (rig.view === "commander" || rig.view === "outside");
    i.firePintle = rmb && pintleReady;
    i.pintleDir = pintleReady ? rig.forward(new THREE.Vector3()) : null;
    i.fireCoax = ((rmb && !pintleReady) || inp.isDown("jump")) && !wheelOpen;
    i.fireRockets = inp.isDown("reload") && !wheelOpen;
    i.smoke = inp.wasPressed("grenade");
    i.toggleHatch = inp.wasPressed("hatch");
    i.repair = inp.isDown("repair");
    i.selectAmmo = null;
    for (const [key, kind] of AMMO_KEYS) if (inp.wasPressed(key)) i.selectAmmo = kind;
    const steps = (wheelOpen ? 0 : inp.wheelSteps()) || (inp.wasPressed("zoomIn") ? -1 : 0) + (inp.wasPressed("zoomOut") ? 1 : 0);
    if (steps !== 0 && rig.view === "gunner") rig.zoomStep(steps);

    i.aimYaw = null;
    i.aimPitch = null;
    const pivot = tank.gunPivot(new THREE.Vector3());
    const v = tank.currentShell().muzzleVelocity;
    if (rig.view === "commander" || rig.view === "outside") {
      // Turret follows the free-look camera; elevation compensates for drop (arcade convenience).
      const origin = this.camera.position.clone();
      const dir = rig.forward(new THREE.Vector3());
      const hit = this.world.raycast(origin, dir, 2500, GROUPS.bulletQuery, { owner: tank, others: [this.player] });
      const target = hit ? hit.point : origin.addScaledVector(dir, 2500);
      const dist = Math.hypot(target.x - pivot.x, target.z - pivot.z);
      i.aimYaw = yawTo({ x: pivot.x, z: pivot.z }, { x: target.x, z: target.z });
      i.aimPitch = Math.atan2(target.y - pivot.y, dist) + ballisticDropAngle(dist, v);
    } else if (rig.view === "gunner") {
      // Gunner aims manually using the range scale.
      i.aimYaw = rig.yaw;
      i.aimPitch = rig.pitch;
    }
    return i;
  }

  private tick(dt: number) {
    if (this.walk.active) {
      // Out of the vehicle (dismounted, bailed, sunk, killed): back to normal.
      if (!this.player.isAlive() || this.vehicleNow() !== this.walkIn) {
        this.walk.exit();
        this.walkIn = null;
      } else if (!useGameStore.getState().paused) {
        const inp = this.input;
        const mx = (inp.isDown("moveRight") ? 1 : 0) - (inp.isDown("moveLeft") ? 1 : 0);
        const mz = (inp.isDown("moveForward") ? 1 : 0) - (inp.isDown("moveBack") ? 1 : 0);
        this.walk.move(dt, mx, mz, inp.isDown("sprint"));
      }
    }
    const airBefore = this.airborne().map((a) => [a, a.kind === "plane" ? a.craft.state.pos.clone() : a.craft.pos.clone()] as const);
    const ptank = this.playerTank;
    if (!this.redeploying) {
      if (ptank) {
        ptank.update(dt, this.walk.active ? emptyTankIntent() : this.buildTankIntent(ptank));
        // Hold B to bail out.
        this.bailHeld = this.input.isDown("binoculars") && ptank.alive ? this.bailHeld + dt : 0;
        if (this.bailHeld >= BALANCE.tank.bailHoldSec) {
          this.bailHeld = 0;
          this.bailOut(ptank);
        }
      } else if (this.player.isAlive() && !this.player.vehicle) {
        this.player.update(dt, this.buildIntent());
      }
      this.squad.updateAI(dt);
      this.heliOps.tick(dt, this.world.time, this.player, this.squad.members, this.heliOps.heliOf(this.player) ? (this.walk.active ? emptyHeliIntent() : this.buildHeliIntent()) : null);
      this.assault?.tick(dt);
      this.navy?.tick(dt, this.world.time, this.player, this.navy.boatOf(this.player)?.captain === this.player ? (this.walk.active ? emptyBoatIntent() : this.buildBoatIntent()) : null);
      const camp = this.campOf(0);
      if (camp && this.command.canReinforce(0)) {
        const back = this.squad.reinforce(dt, (i) => campSpawnPoint(camp, i, "infantry"), camp.yaw, BALANCE.battle.memberRespawnSec);
        for (const m of back) {
          const bySea = this.assault?.attacker === 0 && (useGameStore.getState().selection.deployAs === "infantry" || useGameStore.getState().selection.deployAs === "tank");
          if (bySea && this.assault) {
            this.assault.embark(m);
            useGameStore.getState().pushFeed(`${m.slot} · ${m.role.name} is coming in with the next landing craft`);
          } else useGameStore.getState().pushFeed(`${m.slot} · ${m.role.name} is back at the camp and moving up`);
        }
      }
    } else {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) {
        this.redeploying = false;
        for (const s of this.tanks) if (s.tank.occupant) s.tank.dismount();
        // Crew who joined from a tank go; the squad comes back as it was picked.
        this.crewExits.length = 0;
        for (const s of this.squad.trimToBase()) s.dispose();
        this.crewOrigin.clear();
        // The player's own tank is replaced at the depot when the squad redeploys.
        for (const s of this.tanks)
          if (s.tank.team === 0 && !s.brain) {
            s.tank.reset(s.spawn.pos, s.spawn.yaw);
            if (this.assault?.attacker === 0 && !s.tank.def.aa) this.assault.embarkTank(s.tank, s.tank.nation.id, 2);
          }
        // Off any boat they were on.
        if (this.navy)
          for (const m of this.squad.members) {
            const b = this.navy.boatOf(m);
            if (b) b.unboard(m);
          }
        this.squad.respawn(this.spawn);
        if (useGameStore.getState().selection.deployAs === "tank") this.deployInTank();
        if (useGameStore.getState().selection.deployAs === "plane") {
          this.air.resetPlayerPlane();
          this.applyHangarRefit(true);
        }
        if (useGameStore.getState().selection.deployAs === "para") this.boardTransport();
        this.clearGlider();
        if (useGameStore.getState().selection.deployAs === "glider") this.boardGlider();
        this.heliOps.clear();
        if (useGameStore.getState().selection.deployAs === "heli") this.heliOps.deploy(useGameStore.getState().selection.nation, 0, this.squad.members, useGameStore.getState().selection.heli);
        if (this.assault?.attacker === 0 && useGameStore.getState().selection.deployAs === "infantry") this.assault.embarkGroup(this.squad.members);
        if (useGameStore.getState().selection.deployAs === "navy" && this.navy) {
          this.boatThrottle = 0;
          this.boatGunLocal = null;
          this.navy.deployPlayer(useGameStore.getState().selection.boat, 0, this.player, this.squad.members, useGameStore.getState().selection.boatModel);
        }
        this.rig.yaw = this.spawn.yaw;
        this.rig.pitch = 0;
        this.lastHealth = this.player.health.health;
        useGameStore.getState().pushFeed("Squad redeployed");
      }
    }
    this.radio(dt);
    this.air.hold = this.walk.active;
    const bailed = this.air.tick(dt, this.player, useGameStore.getState().settings.flightControls);
    if (bailed) {
      this.rig.yaw = bailed.yaw;
      this.rig.pitch = -0.3;
      this.rig.thirdPerson = true;
      useGameStore.getState().pushFeed(bailed.chute === "freefall" ? "Bailed out — Space to open the parachute" : "Left the plane");
    }
    for (const d of this.dummies) d.update(dt);
    this.para.tick(dt);
    this.collideAircraft(airBefore, dt);
    this.updateGlider(dt);
    Soldier.tickFalling(dt);
    this.updateEnemyDrops(dt);
    this.updateMission(dt);
    this.hostiles.focus = this.allies.focus = this.player.position;
    this.hostiles.update(dt);
    this.allies.update(dt);
    this.mp?.tick(dt);
    this.spotting.update(dt, this.spotters());
    this.updateCrewExits();
    if (useGameStore.getState().selection.deployAs === "sniper") {
      const spotter = this.squad.members.find((m) => m.role.id === "spotter" && m !== this.player) ?? null;
      this.sniper.update(dt, this.player, spotter, this.rig.yaw);
    }
    const idle = emptyTankIntent();
    for (const slot of this.tanks) {
      const t = slot.tank;
      if (t !== this.playerTank) t.update(dt, slot.brain && !t.occupant ? slot.brain.update(dt) : idle);
      // A commander killed in the hatch: a crewman moves up, or the tank is left empty.
      if (t.occupant && !t.occupant.isAlive() && !(t === ptank && this.promoteCrew(t))) t.dismount();
      // Knocked out, or an enemy tank emptied by a forced hatch whose crew are all down.
      const emptied = !!slot.brain && t.alive && t.abandoned && !t.occupant && this.hostiles.aliveFrom(t) === 0 && !this.crewExits.some((e) => e.tank === t);
      if (!t.alive || emptied) {
        if (slot.respawnIn <= 0) slot.respawnIn = (slot.brain ? BALANCE.tank.enemyRespawnSec : BALANCE.tank.targetRespawnSec) * (t.team === 1 ? BALANCE.difficulty[this.difficulty].enemyRespawnMult : 1);
        slot.respawnIn -= dt;
        if (slot.respawnIn <= 0 && slot.brain && this.command.canReinforce(t.team)) {
          slot.respawnIn = 0;
          this.hostiles.clear(t);
          // A fresh crew comes out of their camp's vehicle park and drives back up (README §10).
          t.reset(slot.spawn.pos, slot.spawn.yaw);
          slot.brain.reset();
          // Beach assault: the landing side's replacements come in by sea too.
          if (this.assault?.attacker === t.team && !t.def.aa) this.assault.embarkTank(t, t.nation.id);
          if (t.team === 0) useGameStore.getState().pushFeed(`A new ${t.def.name} is moving up from the camp`);
        }
      } else if (slot.brain) slot.respawnIn = 0;
    }
    this.combat.update(dt);
    this.world.step(dt);
    this.input.endTick();
    // Commander killed inside: a crewman takes over before the squad picks someone else.
    const vehicle = this.player.vehicle;
    if (vehicle instanceof Tank && !this.player.isAlive() && !this.redeploying) this.promoteCrew(vehicle);

    if (!this.redeploying) {
      const prev = this.player;
      const r = this.squad.handleDeaths();
      if (r.switched) {
        this.rig.yaw = this.player.yaw;
        this.rig.pitch = this.player.pitch;
        this.lastHealth = this.player.health.health;
        useGameStore.getState().pushFeed(`${prev.slot} · ${prev.role.name} is down — now controlling ${this.player.slot} · ${this.player.role.name}`);
      }
      if (r.wiped) {
        this.redeploying = true;
        const more = this.command.canReinforce(0);
        // With the general dead there is no redeploy: the battle goes on without the squad.
        this.respawnIn = more ? BALANCE.battle.respawnDelaySec : Infinity;
        this.closeWheel(false);
        useGameStore.getState().pushFeed(more ? "Squad wiped out. Redeploying…" : "Squad wiped out — no reinforcements left");
      }
    }

    // Chain of command and the end of the battle, about once a second.
    this.commandCheck -= dt;
    if (this.commandCheck <= 0 && !this.command.result) {
      this.commandCheck = 1;
      this.command.update(
        (t) => this.fightingMen(t),
        (t) => this.tanks.filter((s) => s.tank.team === t && s.tank.alive && !s.tank.abandoned && (!!s.brain || s.tank === this.playerTank)).length,
      );
      const res = this.command.result as Command["result"];
      if (res) {
        useGameStore.getState().setBattleResult({ won: res.winner === 0, reason: res.reason });
        this.mp?.end(res.winner === 0 ? 0 : 1, res.reason);
      }
      else this.chargeTickets();
      this.shoutOrders();
    }
    this.updateHqLife(dt);
    this.updateWounded(dt);
    this.updateObjectives(dt);

    // Damage feedback for the controlled soldier.
    const hp = this.player.health.health;
    if (hp < this.lastHealth - 0.5) this.damageFlash = 1;
    this.lastHealth = hp;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
  }

  // ── Rendering & HUD ────────────────────────────────────────────────────

  private render(dt: number) {
    const p = this.player;
    const tank = this.playerTank;
    const plane = this.playerPlane;
    const scheme = useGameStore.getState().settings.flightControls;
    this.camera.updateMatrixWorld();
    if (this.walk.active) {
      // Walking around inside: your own eyes, moving with the vehicle.
      this.underwaterSub = null;
      this.rig.setZoom(1);
      this.walk.placeCamera(this.camera);
      this.gunScreen = null;
    } else if (plane) {
      this.air.updateCamera(dt, plane, scheme);
      this.camera.updateMatrixWorld();
      this.gunScreen = null;
    } else if (this.navy?.boatOf(p)) {
      this.underwaterSub = null;
      // Boat: chase camera around the hull (mouse orbits); B: the binoculars / periscope view.
      const b = this.navy.boatOf(p)!;
      const dir = new THREE.Vector3(-Math.sin(this.rig.yaw) * Math.cos(this.rig.pitch), Math.sin(this.rig.pitch), -Math.cos(this.rig.yaw) * Math.cos(this.rig.pitch));
      const scope = this.input.isDown("binoculars");
      if (!scope && this.gunSighting(b)) {
        // Gun sight: just above the main gun, zoomed, looking where the mouse points.
        const at = b.model.gunMount.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, b.def.kind === "destroyer" ? 3.2 : 1.9, 0));
        this.camera.position.copy(at);
        this.camera.lookAt(at.clone().add(dir));
        this.rig.setZoom(b.def.kind === "destroyer" ? 3 : 2);
      } else if (scope) {
        // Periscope (submerged) or the bridge, looking where the mouse points.
        const eyeY = b.isSub && b.submerged ? 1.6 : b.def.freeboardM + (b.isSub ? 5 : 2.6);
        const at = new THREE.Vector3(b.pos.x, eyeY, b.pos.z).addScaledVector(b.forward(new THREE.Vector3()), b.isSub ? -b.def.lengthM * 0.04 : -b.def.lengthM * 0.08);
        this.camera.position.copy(at);
        this.camera.lookAt(at.clone().add(dir));
        this.rig.setZoom(b.isSub && b.submerged ? 4 : 3);
      } else if (b.isSub && b.submerged) {
        // Under water: the camera follows the sub down; only she can be seen (see render()).
        this.underwaterSub = b;
        const hullY = -(b.keel - b.def.draftM) + b.def.freeboardM - 1;
        const c = new THREE.Vector3(b.pos.x, hullY, b.pos.z);
        const back = 10 + b.def.lengthM * 0.55;
        const pos = c.clone().addScaledVector(dir, -back).add(new THREE.Vector3(0, 2 + b.def.lengthM * 0.05, 0));
        const floor = -this.world.waterDepth(pos.x, pos.z) + 1;
        pos.y = THREE.MathUtils.clamp(pos.y, floor, -0.8);
        this.camera.position.copy(pos);
        this.camera.lookAt(c.clone().addScaledVector(dir, 20));
        this.rig.setZoom(1);
      } else {
        const c = new THREE.Vector3(b.pos.x, b.def.freeboardM + 2, b.pos.z);
        const back = 12 + b.def.lengthM * 0.7;
        const pos = c.clone().addScaledVector(dir, -back).add(new THREE.Vector3(0, 3 + b.def.lengthM * 0.08, 0));
        pos.y = Math.max(pos.y, 1.2);
        this.camera.position.copy(pos);
        this.camera.lookAt(c.clone().addScaledVector(dir, 30));
        this.rig.setZoom(1);
      }
      this.camera.updateMatrixWorld();
      this.gunScreen = null;
    } else if (this.heliOps.heliOf(p)) {
      // Helicopter: chase camera (pilot, co-pilot, passengers), door view for the gunner.
      const h = this.heliOps.heliOf(p)!;
      const seat = h.seatOf(p);
      const dir = new THREE.Vector3(-Math.sin(this.rig.yaw) * Math.cos(this.rig.pitch), Math.sin(this.rig.pitch), -Math.cos(this.rig.yaw) * Math.cos(this.rig.pitch));
      if (seat === "gunner") {
        const at = h.seatPoint("door", new THREE.Vector3()).add(new THREE.Vector3(0, 0.35, 0));
        this.camera.position.copy(at).addScaledVector(dir, -0.6);
        this.camera.lookAt(at.clone().addScaledVector(dir, 10));
      } else {
        const c = h.centre(new THREE.Vector3());
        const back = 15 + h.def.lengthM * 0.4;
        const pos = c.clone().addScaledVector(dir, -back).add(new THREE.Vector3(0, 3.5, 0));
        pos.y = Math.max(pos.y, this.world.terrainHeight(pos.x, pos.z) + 1);
        this.camera.position.copy(pos);
        this.camera.lookAt(c.clone().addScaledVector(dir, 20).add(new THREE.Vector3(0, 1.5, 0)));
      }
      this.rig.setZoom(1);
      this.camera.updateMatrixWorld();
      this.gunScreen = null;
    } else if (tank) {
      const cupola = tank.model.cupola.getWorldPosition(new THREE.Vector3());
      this.tankRig.update(dt, {
        cupola,
        gunPivot: tank.gunPivot(new THREE.Vector3()),
        gunDir: tank.gunDirection(new THREE.Vector3()),
        turretWorldYaw: tank.hullYaw + tank.turretYaw,
      });
      // The gun barrel would fill the gunner sight; hide it while sighting.
      tank.model.gun.visible = this.tankRig.view !== "gunner";
      this.camera.updateMatrixWorld();
      this.gunScreen = this.projectGunAim(tank);
    } else {
      // Third person: aiming only zooms a little (the camera moves in over the shoulder instead).
      const z = p.zoom();
      this.rig.setZoom(this.rig.thirdPerson && !p.isScoped() ? 1 + (z - 1) * BALANCE.camera.thirdPersonAim.zoomFraction : z);
      const eye = p.eye(new THREE.Vector3());
      if (!p.isAlive()) eye.y = p.position.y + 0.4;
      const riding = !!this.playerRun;
      if (riding) this.rig.thirdPerson = true;
      const pull = riding ? 26 : p.chute === "open" ? 6 : p.chute === "freefall" ? 3 : 0;
      this.rig.extraBack += (pull - this.rig.extraBack) * Math.min(1, dt * 3);
      this.rig.update(dt, eye, this.world, { aiming: p.aiming && p.isAlive(), sprinting: p.sprinting });
      this.gunScreen = null;
    }

    const firstPerson = !tank && !plane && !this.rig.thirdPerson && !this.heliOps.heliOf(p) && !this.navy?.boatOf(p);
    updateSea(this.world.time);
    for (const m of this.squad.members) if (!m.vehicle) m.model.setVisible(m !== p || !firstPerson || !p.isAlive());
    SoldierModel.tickAll(dt, this.camera);
    this.atmosphere?.update(dt, this.camera, () => this.battle.points.filter((o) => o.present[0] > 0 || o.present[1] > 0).map((o) => new THREE.Vector3(o.x, this.world.terrainHeight(o.x, o.z), o.z)));
    this.viewModel.setNation(p.nation);
    this.viewModel.root.visible = firstPerson && p.isAlive() && !p.isScoped();
    this.viewModel.setWeaponClass(p.weapon.def.class);
    this.viewModel.update(dt, p.aiming, p.movingAmount(), this.world.time, p.weapon.reloading ? 1 : 0);

    const commander = this.squad.commander >= 0 ? this.squad.members[this.squad.commander] : null;
    this.markers.syncTags(this.squad.members, p, commander);
    this.markers.update(dt);
    this.glints ??= new Glints(this.world.scene);
    this.glints.update(dt, this.camera, this.glintSources(), this.player);

    if (this.sun) {
      // Keep the shadow frustum centred on the player.
      this.sun.target.position.copy(p.position);
      const toSun = (this.sun.userData.toSun as THREE.Vector3 | undefined) ?? new THREE.Vector3(0.5, 0.75, 0.35);
      this.sun.position.copy(p.position).addScaledVector(toSun, 150);
    }

    this.effects.update(dt, this.camera);
    this.objectiveMarkers?.update(this.battle.points, this.world.time);
    this.aircraftMarkers ??= new AircraftMarkers(this.world.scene);
    this.aircraftMarkers.update(this.flyingAircraft(), this.camera);
    cullDetail(this.world.scene, this.camera, this.renderer.domElement.height, this.world.time);
    this.grass?.update(this.camera.position, this.world.time);
    const sub = this.navy?.boatOf(p) === this.underwaterSub ? this.underwaterSub : null;
    // Below decks the sea would show through the floor: it's out of sight while you're inside.
    const sea = this.walk.interior?.closed ? this.world.scene.getObjectByName("sea") : undefined;
    if (sea) sea.visible = false;
    this.walk.hideExterior();
    if (sub?.submerged && !this.input.isDown("binoculars")) this.renderUnderwater(sub);
    else if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.world.scene, this.camera);
    if (sea) sea.visible = true;
    this.walk.showExterior();
    this.updateAudio();

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 20;
      const store = useGameStore.getState();
      store.setHud({
        ...p.hud(),
        ...this.stats,
        thirdPerson: this.rig.thirdPerson,
        shiftLock: this.rig.shiftLock,
        fps: this.fps,
        respawnIn: this.redeploying ? Math.max(0.01, this.respawnIn) : 0,
        damageFlash: this.damageFlash,
        mode: plane ? "plane" : tank ? "tank" : "infantry",
        nearTank: !tank && !plane && this.tanks.some((s) => s.tank.canEnter(p)),
        nearEnemyTank: !tank && !plane && this.tanks.some((s) => s.tank.canForceHatch(p)),
        para: this.playerRun ? this.para.hud(this.playerRun) : null,
        nearPlane: !tank && !plane && !!this.air.nearPlane(p),
        nearEnemyPlane: !tank && !plane && !!this.air.nearPlane(p) && this.air.isEnemyPlane(p, this.air.nearPlane(p)!),
        nearWeapon: !tank && !plane ? this.bodyWeaponName() : null,
        patching: this.patchingHud,
        downed: p.downed > 0 ? Math.ceil(p.downed) : 0,
        chute: p.chute,
      });
      store.setTankHud(
        tank
          ? {
              ...tank.hud(),
              view: this.tankRig.view,
              slotName: VISION_SLOTS[this.tankRig.slot].name,
              zoom: this.tankRig.gunnerZoom,
              fovDeg: this.camera.fov,
              gunScreen: this.gunScreen,
              bail: this.bailHeld / BALANCE.tank.bailHoldSec,
              rangeM: this.rangeAlongGun(tank),
            }
          : null,
      );
      store.setPlaneHud(plane ? this.air.hud(plane, scheme) : null);
      store.setSquadHud(this.squadHud());
      store.setMinimap(this.minimap());
      store.setBattle(this.battleHud());
      store.setHud({ marks: this.screenMarks(), heli: this.heliOps.hud(p), boat: this.boatHud(p), interior: this.walk.interior?.name ?? null });
    }
  }

  /** Where the gun currently points, projected to normalised screen coords (commander view). */
  private projectGunAim(tank: Tank): { x: number; y: number } | null {
    if (this.tankRig.view !== "commander" && this.tankRig.view !== "outside") return null;
    const pivot = tank.gunPivot(new THREE.Vector3());
    const dir = tank.gunDirection(new THREE.Vector3());
    const hit = this.world.raycast(pivot, dir, 2500, GROUPS.bulletQuery, { owner: tank, others: [this.player] });
    const p = hit ? hit.point : pivot.addScaledVector(dir, 2500);
    const v = p.project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  /** Distance to whatever the gun is pointing at (shown in the gunner sight). */
  private rangeAlongGun(tank: Tank): number | null {
    const pivot = tank.gunPivot(new THREE.Vector3());
    const dir = tank.gunDirection(new THREE.Vector3());
    const hit = this.world.raycast(pivot, dir, 2500, GROUPS.bulletQuery, { owner: tank, others: [this.player] });
    return hit ? hit.distance : null;
  }

  /** Everyone who can spot for the team: squad members on foot and the player's tank commander. */
  /** Sniper-team marks projected to the screen (those in front of the camera). */
  private screenMarks(): HudState["marks"] {
    const out: HudState["marks"] = [];
    const v = new THREE.Vector3();
    for (const m of this.sniper.marks) {
      m.target.centre(v);
      v.y += m.target.isVehicle ? 2 : 1.1;
      const dist = Math.round(v.distanceTo(this.camera.position));
      v.project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      out.push({ x: (v.x + 1) / 2, y: (1 - v.y) / 2, dist, by: m.by, tank: !!m.target.isVehicle });
    }
    return out;
  }

  private spotters(): Spotter[] {
    const S = BALANCE.spotting;
    const out: Spotter[] = [];
    for (const m of this.squad.members) {
      if (!m.isAlive() || m.vehicle) continue;
      out.push({ eye: m.eye(new THREE.Vector3()), rangeMult: m.role.spotRangeMult });
    }
    const pl = this.playerPlane;
    if (pl && pl.alive) out.push({ eye: pl.state.pos.clone(), rangeMult: 3 });
    for (const { tank } of this.tanks) {
      if (tank.team !== 0 || !tank.alive || !tank.occupant) continue;
      // Buttoned up, the commander sees far less (README §4.3).
      const mult = (tank.commanderExposed() ? S.tankExposedRangeMult : BALANCE.tankDamage.buttonedSpotMult) * tank.spec.spotRangeMult;
      out.push({ eye: tank.model.cupola.getWorldPosition(new THREE.Vector3()), rangeMult: mult });
    }
    return out;
  }

  private minimap(): MinimapState {
    const tank = this.playerTank;
    const R = Math.round(BALANCE.spotting.minimapRadiusM * (tank ? tank.spec.minimapRangeMult : this.playerPlane ? 5 : 1));
    if (tank && !tank.mods.minimap) return { offline: true, radiusM: R, items: [] };
    const p = this.player;
    const camDir = this.camera.getWorldDirection(new THREE.Vector3());
    const yaw = this.playerPlane ? Math.atan2(-camDir.x, -camDir.z) : tank ? this.tankRig.yaw : this.rig.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const items: MinimapItem[] = [];
    const add = (pos: THREE.Vector3Like, kind: MinimapItem["kind"], extra?: Partial<MinimapItem>) => {
      const dx = pos.x - p.position.x;
      const dz = pos.z - p.position.z;
      // Right = (cos yaw, -sin yaw); screen up = forward.
      let x = (dx * -fz + dz * fx) / R;
      let y = -(dx * fx + dz * fz) / R;
      const len = Math.hypot(x, y);
      if (len > 0.95) {
        if (kind === "squad" || kind === "tank" || kind === "objective") {
          x *= 0.95 / len;
          y *= 0.95 / len;
        } else return;
      }
      items.push({ x, y, kind, ...extra });
    };
    // Capture points first, so units draw over them; off-map points pinned to the rim.
    for (const o of this.battle.points) add({ x: o.x, y: 0, z: o.z }, "objective", { label: o.id, owner: o.owner });
    for (const { tank: t } of this.tanks) if (t.team === 0 && t.alive && t !== tank) add(t.position, "tank");
    for (const m of this.squad.members) if (m.isAlive() && m !== p && !m.vehicle) add(m.position, "squad");
    // Boats: ours, and enemy boats on the surface (ships at sea are hard to miss; a dived submarine is invisible).
    for (const b of this.navy?.boats ?? []) {
      if (!b.alive || b.aboard().includes(p)) continue;
      if (b.team === 0) add(b.pos, "boat");
      else if (!b.submerged) add(b.pos, "enemyBoat");
    }
    for (const a of this.allies.all()) if (a.isAlive()) add(a.position, "ally");
    const c = new THREE.Vector3();
    for (const m of this.sniper.marks) add(m.target.centre(c), m.target.isVehicle ? "enemyTank" : "enemy");
    for (const d of this.spotting.spotted()) add(d.centre(c), d.isAircraft ? "enemyPlane" : d.isVehicle ? "enemyTank" : "enemy");
    items.push({ x: 0, y: 0, kind: "self" });
    return { offline: false, radiusM: R, items };
  }

  private squadHud(): SquadMemberHud[] {
    return this.squad.members.map((m, i) => ({
      slot: m.slot,
      role: m.role.id === "crew" ? m.label : m.role.name,
      weapon: m.weapon.def.name,
      fireMode: m.weapon.def.fireMode,
      health: m.health.health,
      maxHealth: m.health.maxHealth,
      alive: m.isAlive(),
      order: this.squad.orderOf(i) ? ORDER_LABELS[this.squad.orderOf(i)!] : null,
      controlled: i === this.squad.controlled,
      commander: i === this.squad.commander,
      suppressed: m.suppression > 0.4,
    }));
  }
}
