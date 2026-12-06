import type { NationId } from "./nations";

export type TankClass = "light" | "medium" | "heavy" | "td";
export type CrewRole = "commander" | "gunner" | "loader" | "driver" | "radio";

/**
 * A crew seat. `position` is in normalised hull space (each axis -0.5..0.5 of the hull box,
 * -Z = front, +Y = up); the tank scales it to the real hull size. `hitboxSize` is in metres.
 */
export interface CrewSeat {
  role: CrewRole;
  position: [number, number, number];
  hitboxSize: [number, number, number];
  /** Turret seats rotate with the turret. */
  inTurret: boolean;
}

/** Internal modules a shell can wreck (README §4.4). */
export type ComponentId = "engine" | "trackL" | "trackR" | "ammoRack" | "fuel" | "turretRing" | "breech";

/**
 * A component's hit volume: one or more spheres. Positions use the same normalised hull space as
 * crew seats; `radius` is in metres. Turret components rotate with the turret.
 * DESIGN-NOTE: tracks run the whole hull length, so they are a row of spheres.
 */
export interface ComponentSlot {
  id: ComponentId;
  spheres: { position: [number, number, number]; radius: number }[];
  inTurret: boolean;
}

export const COMPONENT_NAMES: Record<ComponentId, string> = {
  engine: "Engine",
  trackL: "Left track",
  trackR: "Right track",
  ammoRack: "Ammo rack",
  fuel: "Fuel tank",
  turretRing: "Turret ring",
  breech: "Breech",
};

export const CREW_NAMES: Record<CrewRole, string> = {
  commander: "Commander",
  gunner: "Gunner",
  loader: "Loader",
  driver: "Driver",
  radio: "Radio operator",
};

const track = (x: number): ComponentSlot["spheres"] =>
  [-0.4, -0.2, 0, 0.2, 0.4].map((z) => ({ position: [x, -0.25, z] as [number, number, number], radius: 0.42 }));

/**
 * Default internal layout: rear engine and fuel, sponson ammo rack, turret ring under the turret,
 * breech inside the turret. DESIGN-NOTE: one layout for every tank (scaled by hull size) until
 * individual vehicles need their own; a tank can override it with `components`.
 */
export const DEFAULT_COMPONENTS: ComponentSlot[] = [
  { id: "engine", spheres: [{ position: [0, 0.05, 0.36], radius: 0.75 }], inTurret: false },
  { id: "fuel", spheres: [{ position: [0.3, 0.0, 0.18], radius: 0.42 }], inTurret: false },
  { id: "ammoRack", spheres: [{ position: [-0.32, 0.05, 0.02], radius: 0.4 }, { position: [0.32, 0.05, -0.02], radius: 0.32 }], inTurret: false },
  // Turret components: x/z are relative to the turret axis in hull units, y in hull units.
  { id: "turretRing", spheres: [{ position: [0, 0.5, 0], radius: 0.55 }], inTurret: true },
  { id: "breech", spheres: [{ position: [0, 0.82, -0.08], radius: 0.38 }], inTurret: true },
  { id: "trackL", spheres: track(-0.5), inTurret: false },
  { id: "trackR", spheres: track(0.5), inTurret: false },
];

export interface ArmorFacings {
  front: number;
  side: number;
  rear: number;
}

export interface MainGunDef {
  name: string;
  caliberMm: number;
  /** AP penetration at 100 m, mm. */
  penetrationMm: number;
  reloadSec: number;
  ammo: number;
  muzzleVelocity: number;
}

/**
 * Self-propelled anti-aircraft mount (README §9: AA). The main gun becomes a quick-firing
 * autocannon in a clip-fed mount: `mainGun.reloadSec` is the time between rounds, and HE is flak
 * with a proximity and a time fuze that bursts near aircraft.
 */
export interface AaMount {
  barrels: number;
  /** Barrel spacing, metres. */
  spacingM: number;
  /** Rounds per clip across the mount; then a clip change. */
  clip: number;
  clipReloadSec: number;
  /** Flak burst: damage and radius, proximity fuze reach, time fuze (seconds of flight). */
  flakDamage: number;
  burstRadiusM: number;
  proximityM: number;
  fuseSec: number;
  /** AI engagement range, metres. */
  rangeM: number;
  elevateDegPerSec: number;
}

/**
 * Machine-gun tankette (README §4): no cannon. The main trigger fires `count` machine guns in
 * turn from one belt-fed mount; good against infantry and soft targets, useless against armour.
 */
export interface MgMount {
  name: string;
  count: number;
  /** Per gun. */
  rpm: number;
  caliberMm: number;
  /** Rounds per belt / magazine across the mount, spare belts, change time. */
  belt: number;
  spareBelts: number;
  reloadSec: number;
}

export interface TankDef {
  id: string;
  nation: NationId;
  name: string;
  class: TankClass;
  /**
   * Armour in mm. DESIGN-NOTE: the placeholder hull is an axis-aligned box, so sloped plates are
   * entered as their line-of-sight thickness (e.g. T-34 45 mm @ 60° → ~90 mm) rather than modelling
   * slope geometry. Real angling of the whole tank still changes the impact angle.
   */
  armor: {
    hull: ArmorFacings;
    turret: ArmorFacings;
  };
  mainGun: MainGunDef;
  topSpeedKmh: number;
  turretTraverseDegPerSec: number;
  /** Gun depression / elevation limits, degrees. */
  elevationDeg: [number, number];
  /** Casemate tank destroyers: gun traverse limit either side of the hull axis. */
  casemateTraverseDeg?: number;
  crew: CrewSeat[];
  moduleSlots: number;
  massTonnes: number;
  /** Has a radio (and radio operator): enables the minimap while buttoned up. */
  hasRadio: boolean;
  /** Open-topped turret (e.g. M10): crew exposed even when "buttoned up". */
  openTop?: boolean;
  /** Self-propelled anti-aircraft gun (SPAAG). */
  aa?: AaMount;
  /** Machine-gun tankette: no cannon. */
  mg?: MgMount;
  /** Internal layout override (defaults to DEFAULT_COMPONENTS). */
  components?: ComponentSlot[];
}

const SEAT = {
  commander: { role: "commander", position: [0, 0.75, 0.15], hitboxSize: [0.5, 0.8, 0.5], inTurret: true },
  gunner: { role: "gunner", position: [-0.2, 0.45, -0.05], hitboxSize: [0.5, 0.8, 0.5], inTurret: true },
  loader: { role: "loader", position: [0.2, 0.45, 0.05], hitboxSize: [0.5, 0.8, 0.5], inTurret: true },
  driver: { role: "driver", position: [-0.22, 0.05, -0.32], hitboxSize: [0.5, 0.7, 0.6], inTurret: false },
  radio: { role: "radio", position: [0.22, 0.05, -0.32], hitboxSize: [0.5, 0.7, 0.6], inTurret: false },
} as const satisfies Record<CrewRole, CrewSeat>;

function crew(...roles: CrewRole[]): CrewSeat[] {
  return roles.map((r) => {
    const s = SEAT[r];
    return { ...s, position: [...s.position] as [number, number, number], hitboxSize: [...s.hitboxSize] as [number, number, number] };
  });
}

/** Casemate vehicles: everyone sits in the hull. */
function casemateCrew(...roles: CrewRole[]): CrewSeat[] {
  return crew(...roles).map((s) => ({ ...s, inTurret: false, position: [s.position[0], Math.min(s.position[1], 0.35), s.position[2]] }));
}

const FULL = crew("commander", "gunner", "loader", "driver", "radio");
const SLOTS: Record<TankClass, number> = { light: 3, medium: 4, heavy: 5, td: 4 };

type TankInput = Omit<TankDef, "moduleSlots" | "elevationDeg" | "crew"> & Partial<Pick<TankDef, "elevationDeg" | "crew">>;
const t = (d: TankInput): TankDef => ({
  elevationDeg: [-8, 20],
  crew: FULL,
  moduleSlots: SLOTS[d.class],
  ...d,
});

const gun = (name: string, caliberMm: number, penetrationMm: number, reloadSec: number, ammo: number, muzzleVelocity: number): MainGunDef => ({
  name,
  caliberMm,
  penetrationMm,
  reloadSec,
  ammo,
  muzzleVelocity,
});

const arm = (front: number, side: number, rear: number): ArmorFacings => ({ front, side, rear });

const aa = (m: Omit<AaMount, "spacingM" | "elevateDegPerSec" | "rangeM"> & Partial<AaMount>): AaMount => ({ spacingM: 0.32, elevateDegPerSec: 45, rangeM: 1400, ...m });
const MGS = {
  mg13: { name: "Twin MG 13", count: 2, rpm: 650, caliberMm: 7.92, belt: 50, spareBelts: 36, reloadSec: 3.5 },
  dt: { name: "DT", count: 1, rpm: 600, caliberMm: 7.62, belt: 63, spareBelts: 32, reloadSec: 3.5 },
  vickers: { name: "Vickers .303", count: 1, rpm: 450, caliberMm: 7.7, belt: 250, spareBelts: 4, reloadSec: 6 },
  reibel: { name: "MAC 31 Reibel", count: 1, rpm: 750, caliberMm: 7.5, belt: 150, spareBelts: 12, reloadSec: 4 },
  m1919: { name: "Twin M1919", count: 2, rpm: 500, caliberMm: 7.62, belt: 250, spareBelts: 8, reloadSec: 6 },
} satisfies Record<string, MgMount>;
/** Tankettes: two crew, paper armour, a machine-gun mount and no cannon (`mainGun` is the MG, no shells). */
const mgGun = (m: MgMount, mv: number): MainGunDef => gun(m.name, m.caliberMm, 8, 0, 0, mv);
const TANKETTE = { class: "light" as const, hasRadio: false, crew: crew("commander", "driver"), elevationDeg: [-10, 25] as [number, number] };
/** SPAAGs: open mounts, steep elevation, fast traverse. */
const SPAAG = { elevationDeg: [-6, 85] as [number, number], openTop: true, hasRadio: true };

export const TANKS: TankDef[] = [
  // ── Germany ──────────────────────────────────────────────
  t({ id: "de_pz3j", nation: "germany", name: "Panzer III Ausf. J", class: "medium", armor: { hull: arm(50, 30, 50), turret: arm(57, 30, 30) }, mainGun: gun("5 cm KwK 39", 50, 70, 3.6, 84, 835), topSpeedKmh: 40, turretTraverseDegPerSec: 20, massTonnes: 21.5, hasRadio: true }),
  t({ id: "de_pz4h", nation: "germany", name: "Panzer IV Ausf. H", class: "medium", armor: { hull: arm(80, 30, 20), turret: arm(50, 30, 30) }, mainGun: gun("7.5 cm KwK 40 L/48", 75, 110, 5.5, 87, 790), topSpeedKmh: 38, turretTraverseDegPerSec: 14, massTonnes: 25, hasRadio: true }),
  t({ id: "de_panther_g", nation: "germany", name: "Panther Ausf. G", class: "medium", armor: { hull: arm(140, 50, 40), turret: arm(110, 45, 45) }, mainGun: gun("7.5 cm KwK 42 L/70", 75, 160, 6.5, 81, 935), topSpeedKmh: 46, turretTraverseDegPerSec: 18, massTonnes: 45, hasRadio: true }),
  t({ id: "de_tiger1", nation: "germany", name: "Tiger I", class: "heavy", armor: { hull: arm(100, 80, 80), turret: arm(100, 80, 80) }, mainGun: gun("8.8 cm KwK 36", 88, 150, 8.0, 92, 773), topSpeedKmh: 38, turretTraverseDegPerSec: 12, massTonnes: 57, hasRadio: true }),
  t({ id: "de_stug3g", nation: "germany", name: "StuG III Ausf. G", class: "td", armor: { hull: arm(80, 30, 50), turret: arm(80, 30, 30) }, mainGun: gun("7.5 cm StuK 40 L/48", 75, 110, 5.0, 54, 790), topSpeedKmh: 40, turretTraverseDegPerSec: 8, casemateTraverseDeg: 10, massTonnes: 24, hasRadio: true, crew: casemateCrew("commander", "gunner", "loader", "driver") }),

  // More armour (user request: more tanks).
  t({ id: "de_pz2f", nation: "germany", name: "Panzer II Ausf. F", class: "light", armor: { hull: arm(35, 15, 15), turret: arm(30, 15, 15) }, mainGun: gun("2 cm KwK 30", 20, 23, 0.6, 180, 780), topSpeedKmh: 40, turretTraverseDegPerSec: 30, massTonnes: 9.5, hasRadio: true, crew: crew("commander", "driver", "radio") }),
  t({ id: "de_tiger2", nation: "germany", name: "Tiger II", class: "heavy", armor: { hull: arm(150, 80, 80), turret: arm(180, 80, 80) }, mainGun: gun("8.8 cm KwK 43 L/71", 88, 200, 9.0, 80, 1000), topSpeedKmh: 35, turretTraverseDegPerSec: 10, massTonnes: 68, hasRadio: true }),
  t({ id: "de_jagdpz4", nation: "germany", name: "Jagdpanzer IV/70", class: "td", armor: { hull: arm(80, 40, 30), turret: arm(80, 40, 30) }, mainGun: gun("7.5 cm PaK 42 L/70", 75, 160, 6.5, 55, 935), topSpeedKmh: 35, turretTraverseDegPerSec: 8, casemateTraverseDeg: 10, massTonnes: 26, hasRadio: true, crew: casemateCrew("commander", "gunner", "loader", "driver") }),
  t({ id: "de_pz1a", nation: "germany", name: "Panzer I Ausf. A", ...TANKETTE, armor: { hull: arm(13, 13, 13), turret: arm(13, 13, 13) }, mainGun: mgGun(MGS.mg13, 765), mg: MGS.mg13, topSpeedKmh: 37, turretTraverseDegPerSec: 35, massTonnes: 5.4 }),
  t({ id: "de_wirbelwind", nation: "germany", name: "Flakpanzer IV Wirbelwind", class: "medium", ...SPAAG, armor: { hull: arm(80, 30, 20), turret: arm(16, 16, 16) }, mainGun: gun("2 cm Flakvierling 38", 20, 20, 0.04, 3200, 900), aa: aa({ barrels: 4, clip: 80, clipReloadSec: 4.5, flakDamage: 34, burstRadiusM: 4, proximityM: 4, fuseSec: 2.6 }), topSpeedKmh: 38, turretTraverseDegPerSec: 60, massTonnes: 22, crew: crew("commander", "gunner", "loader", "driver", "radio") }),

  // ── USSR ─────────────────────────────────────────────────
  t({ id: "su_t34_76", nation: "ussr", name: "T-34/76", class: "medium", armor: { hull: arm(90, 45, 40), turret: arm(52, 52, 52) }, mainGun: gun("76 mm F-34", 76, 75, 5.5, 77, 662), topSpeedKmh: 53, turretTraverseDegPerSec: 25, massTonnes: 30, hasRadio: true, crew: crew("commander", "loader", "driver", "radio") }),
  t({ id: "su_t34_85", nation: "ussr", name: "T-34-85", class: "medium", armor: { hull: arm(90, 45, 40), turret: arm(90, 75, 52) }, mainGun: gun("85 mm ZiS-S-53", 85, 125, 7.0, 56, 792), topSpeedKmh: 54, turretTraverseDegPerSec: 22, massTonnes: 32, hasRadio: true }),
  t({ id: "su_kv1", nation: "ussr", name: "KV-1", class: "heavy", armor: { hull: arm(75, 75, 60), turret: arm(95, 75, 75) }, mainGun: gun("76 mm ZiS-5", 76, 80, 6.0, 111, 662), topSpeedKmh: 35, turretTraverseDegPerSec: 13, massTonnes: 45, hasRadio: true }),
  t({ id: "su_is2", nation: "ussr", name: "IS-2", class: "heavy", armor: { hull: arm(150, 90, 60), turret: arm(100, 90, 90) }, mainGun: gun("122 mm D-25T", 122, 175, 18, 28, 781), topSpeedKmh: 37, turretTraverseDegPerSec: 13, massTonnes: 46, hasRadio: true, crew: crew("commander", "gunner", "loader", "driver") }),
  t({ id: "su_su100", nation: "ussr", name: "SU-100", class: "td", armor: { hull: arm(110, 45, 45), turret: arm(110, 45, 45) }, mainGun: gun("100 mm D-10S", 100, 185, 9.0, 33, 895), topSpeedKmh: 50, turretTraverseDegPerSec: 8, casemateTraverseDeg: 8, massTonnes: 31.6, hasRadio: true, crew: casemateCrew("commander", "gunner", "loader", "driver") }),

  t({ id: "su_t70", nation: "ussr", name: "T-70", class: "light", armor: { hull: arm(45, 15, 25), turret: arm(35, 35, 35) }, mainGun: gun("45 mm 20-K", 45, 50, 3.5, 90, 760), topSpeedKmh: 45, turretTraverseDegPerSec: 25, massTonnes: 9.2, hasRadio: false, crew: crew("commander", "driver") }),
  t({ id: "su_isu152", nation: "ussr", name: "ISU-152", class: "td", armor: { hull: arm(90, 90, 60), turret: arm(90, 75, 60) }, mainGun: gun("152 mm ML-20S", 152, 125, 14, 21, 600), topSpeedKmh: 35, turretTraverseDegPerSec: 6, casemateTraverseDeg: 8, massTonnes: 46, hasRadio: true, crew: casemateCrew("commander", "gunner", "loader", "driver", "radio") }),
  t({ id: "su_t27", nation: "ussr", name: "T-27", ...TANKETTE, armor: { hull: arm(10, 6, 6), turret: arm(10, 6, 6) }, mainGun: mgGun(MGS.dt, 840), mg: MGS.dt, topSpeedKmh: 42, turretTraverseDegPerSec: 30, casemateTraverseDeg: 15, massTonnes: 2.7 }),
  t({ id: "su_zsu37", nation: "ussr", name: "ZSU-37", class: "light", ...SPAAG, armor: { hull: arm(45, 15, 15), turret: arm(15, 10, 10) }, mainGun: gun("37 mm 61-K", 37, 45, 0.37, 320, 880), aa: aa({ barrels: 1, clip: 5, clipReloadSec: 2.5, flakDamage: 75, burstRadiusM: 6, proximityM: 6, fuseSec: 4, rangeM: 1800 }), topSpeedKmh: 45, turretTraverseDegPerSec: 40, massTonnes: 11.5, crew: crew("commander", "gunner", "loader", "driver") }),

  // ── United Kingdom ───────────────────────────────────────
  t({ id: "uk_cromwell", nation: "uk", name: "Cromwell", class: "medium", armor: { hull: arm(64, 32, 32), turret: arm(76, 63, 57) }, mainGun: gun("QF 75 mm", 75, 90, 5.0, 64, 620), topSpeedKmh: 64, turretTraverseDegPerSec: 24, massTonnes: 28, hasRadio: true }),
  t({ id: "uk_firefly", nation: "uk", name: "Sherman Firefly", class: "medium", armor: { hull: arm(90, 38, 38), turret: arm(76, 51, 51) }, mainGun: gun("QF 17-pounder", 76, 170, 7.5, 77, 884), topSpeedKmh: 40, turretTraverseDegPerSec: 18, massTonnes: 34, hasRadio: true, crew: crew("commander", "gunner", "loader", "driver") }),
  t({ id: "uk_matilda2", nation: "uk", name: "Matilda II", class: "medium", armor: { hull: arm(78, 65, 55), turret: arm(75, 75, 75) }, mainGun: gun("QF 2-pounder", 40, 58, 3.0, 93, 792), topSpeedKmh: 24, turretTraverseDegPerSec: 18, massTonnes: 27, hasRadio: true, crew: crew("commander", "gunner", "loader", "driver") }),
  t({ id: "uk_churchill7", nation: "uk", name: "Churchill Mk VII", class: "heavy", armor: { hull: arm(152, 95, 50), turret: arm(152, 95, 95) }, mainGun: gun("QF 75 mm", 75, 90, 5.5, 84, 620), topSpeedKmh: 20, turretTraverseDegPerSec: 14, massTonnes: 41, hasRadio: true }),

  t({ id: "uk_comet", nation: "uk", name: "Comet I", class: "medium", armor: { hull: arm(76, 43, 32), turret: arm(102, 64, 57) }, mainGun: gun("77 mm HV", 77, 150, 6.0, 61, 785), topSpeedKmh: 50, turretTraverseDegPerSec: 20, massTonnes: 33, hasRadio: true }),
  t({ id: "uk_achilles", nation: "uk", name: "Achilles (17-pdr M10)", class: "td", armor: { hull: arm(60, 25, 25), turret: arm(57, 25, 25) }, mainGun: gun("QF 17-pounder", 76, 170, 7.0, 50, 884), topSpeedKmh: 48, turretTraverseDegPerSec: 7, massTonnes: 30, hasRadio: true, openTop: true, crew: crew("commander", "gunner", "loader", "driver", "radio") }),
  t({ id: "uk_carden_loyd", nation: "uk", name: "Carden-Loyd Mk VI", ...TANKETTE, armor: { hull: arm(9, 6, 6), turret: arm(9, 6, 6) }, mainGun: mgGun(MGS.vickers, 745), mg: MGS.vickers, topSpeedKmh: 40, turretTraverseDegPerSec: 30, casemateTraverseDeg: 20, openTop: true, massTonnes: 1.5 }),
  t({ id: "uk_crusader_aa", nation: "uk", name: "Crusader AA Mk II", class: "medium", ...SPAAG, armor: { hull: arm(40, 28, 28), turret: arm(20, 14, 14) }, mainGun: gun("Twin 20 mm Oerlikon", 20, 20, 0.07, 1200, 830), aa: aa({ barrels: 2, clip: 60, clipReloadSec: 4, flakDamage: 32, burstRadiusM: 4, proximityM: 4, fuseSec: 2.6 }), topSpeedKmh: 43, turretTraverseDegPerSec: 55, massTonnes: 19, crew: crew("commander", "gunner", "driver") }),

  // ── France ───────────────────────────────────────────────
  t({ id: "fr_r35", nation: "france", name: "Renault R35", class: "light", armor: { hull: arm(40, 40, 40), turret: arm(45, 40, 40) }, mainGun: gun("37 mm SA 18", 37, 25, 3.0, 100, 388), topSpeedKmh: 20, turretTraverseDegPerSec: 20, massTonnes: 10.6, hasRadio: false, crew: crew("commander", "driver") }),
  t({ id: "fr_h39", nation: "france", name: "Hotchkiss H39", class: "light", armor: { hull: arm(40, 40, 40), turret: arm(45, 40, 40) }, mainGun: gun("37 mm SA 38", 37, 45, 3.0, 100, 705), topSpeedKmh: 36, turretTraverseDegPerSec: 20, massTonnes: 12, hasRadio: false, crew: crew("commander", "driver") }),
  t({ id: "fr_s35", nation: "france", name: "Somua S35", class: "medium", armor: { hull: arm(47, 40, 40), turret: arm(56, 46, 46) }, mainGun: gun("47 mm SA 35", 47, 60, 3.5, 118, 671), topSpeedKmh: 40, turretTraverseDegPerSec: 22, massTonnes: 19.5, hasRadio: true, crew: crew("commander", "driver", "radio") }),
  t({ id: "fr_b1bis", nation: "france", name: "Char B1 bis", class: "heavy", armor: { hull: arm(60, 55, 55), turret: arm(56, 46, 46) }, mainGun: gun("47 mm SA 35", 47, 60, 3.5, 50, 671), topSpeedKmh: 28, turretTraverseDegPerSec: 15, massTonnes: 31, hasRadio: true, crew: crew("commander", "loader", "driver", "radio") }),

  t({ id: "fr_fcm36", nation: "france", name: "FCM 36", class: "light", armor: { hull: arm(40, 40, 40), turret: arm(40, 40, 40) }, mainGun: gun("37 mm SA18", 37, 25, 3.0, 102, 388), topSpeedKmh: 24, turretTraverseDegPerSec: 18, massTonnes: 12.4, hasRadio: false, crew: crew("commander", "driver") }),
  t({ id: "fr_d2", nation: "france", name: "Char D2", class: "medium", armor: { hull: arm(40, 40, 40), turret: arm(56, 46, 46) }, mainGun: gun("47 mm SA35", 47, 60, 4.0, 108, 660), topSpeedKmh: 23, turretTraverseDegPerSec: 15, massTonnes: 19.8, hasRadio: true, crew: crew("commander", "loader", "driver") }),
  t({ id: "fr_amr33", nation: "france", name: "AMR 33", ...TANKETTE, armor: { hull: arm(13, 13, 13), turret: arm(13, 13, 13) }, mainGun: mgGun(MGS.reibel, 820), mg: MGS.reibel, topSpeedKmh: 60, turretTraverseDegPerSec: 35, massTonnes: 5 }),
  // DESIGN-NOTE: France fielded no SPAAG in 1940; a twin 25 mm Hotchkiss mount on an S35 hull fills the role.
  t({ id: "fr_s35_dca", nation: "france", name: "Somua S35 DCA", class: "medium", ...SPAAG, armor: { hull: arm(47, 40, 40), turret: arm(15, 10, 10) }, mainGun: gun("Twin 25 mm Hotchkiss", 25, 30, 0.12, 900, 900), aa: aa({ barrels: 2, clip: 30, clipReloadSec: 3.5, flakDamage: 42, burstRadiusM: 4.5, proximityM: 4.5, fuseSec: 3 }), topSpeedKmh: 40, turretTraverseDegPerSec: 45, massTonnes: 19.5, crew: crew("commander", "gunner", "loader", "driver") }),

  // ── USA ──────────────────────────────────────────────────
  t({ id: "us_m24", nation: "usa", name: "M24 Chaffee", class: "light", armor: { hull: arm(50, 25, 19), turret: arm(38, 25, 25) }, mainGun: gun("75 mm M6", 75, 90, 4.5, 48, 619), topSpeedKmh: 56, turretTraverseDegPerSec: 30, massTonnes: 18.4, hasRadio: true }),
  t({ id: "us_m4a3", nation: "usa", name: "M4A3 Sherman", class: "medium", armor: { hull: arm(90, 38, 38), turret: arm(76, 51, 51) }, mainGun: gun("75 mm M3", 75, 90, 5.0, 104, 619), topSpeedKmh: 42, turretTraverseDegPerSec: 24, massTonnes: 31, hasRadio: true }),
  t({ id: "us_m4a3e8", nation: "usa", name: "M4A3E8 Sherman", class: "medium", armor: { hull: arm(100, 38, 38), turret: arm(89, 63, 63) }, mainGun: gun("76 mm M1", 76, 125, 5.5, 71, 792), topSpeedKmh: 48, turretTraverseDegPerSec: 24, massTonnes: 33, hasRadio: true }),
  t({ id: "us_m26", nation: "usa", name: "M26 Pershing", class: "heavy", armor: { hull: arm(170, 76, 51), turret: arm(102, 76, 76) }, mainGun: gun("90 mm M3", 90, 160, 7.5, 70, 853), topSpeedKmh: 40, turretTraverseDegPerSec: 18, massTonnes: 41.9, hasRadio: true }),
  t({ id: "us_m10", nation: "usa", name: "M10 Wolverine", class: "td", armor: { hull: arm(60, 25, 25), turret: arm(57, 25, 25) }, mainGun: gun("3-inch M7", 76, 125, 6.0, 54, 792), topSpeedKmh: 51, turretTraverseDegPerSec: 10, massTonnes: 29.6, hasRadio: true, openTop: true }),
  t({ id: "us_m5a1", nation: "usa", name: "M5A1 Stuart", class: "light", armor: { hull: arm(64, 28, 25), turret: arm(51, 32, 32) }, mainGun: gun("37 mm M6", 37, 53, 2.5, 123, 884), topSpeedKmh: 58, turretTraverseDegPerSec: 30, massTonnes: 15.4, hasRadio: true, crew: crew("commander", "gunner", "driver", "radio") }),
  t({ id: "us_m18", nation: "usa", name: "M18 Hellcat", class: "td", armor: { hull: arm(13, 13, 13), turret: arm(25, 13, 13) }, mainGun: gun("76 mm M1A1", 76, 116, 5.0, 45, 792), topSpeedKmh: 80, turretTraverseDegPerSec: 25, massTonnes: 17.7, hasRadio: true, openTop: true, crew: crew("commander", "gunner", "loader", "driver", "radio") }),
  t({ id: "us_ctls", nation: "usa", name: "Marmon-Herrington CTLS-4", ...TANKETTE, armor: { hull: arm(12, 10, 10), turret: arm(12, 10, 10) }, mainGun: mgGun(MGS.m1919, 850), mg: MGS.m1919, topSpeedKmh: 48, turretTraverseDegPerSec: 35, massTonnes: 4 }),
  t({ id: "us_m19", nation: "usa", name: "M19 GMC", class: "light", ...SPAAG, armor: { hull: arm(25, 13, 13), turret: arm(13, 13, 13) }, mainGun: gun("Twin 40 mm Bofors M2", 40, 50, 0.25, 352, 870), aa: aa({ barrels: 2, clip: 8, clipReloadSec: 2.2, flakDamage: 85, burstRadiusM: 6.5, proximityM: 6.5, fuseSec: 4, rangeM: 1900 }), topSpeedKmh: 56, turretTraverseDegPerSec: 40, massTonnes: 17.5, crew: crew("commander", "gunner", "loader", "driver") }),
];

const BY_ID = new Map(TANKS.map((d) => [d.id, d]));

export function findTank(id: string): TankDef | undefined {
  return BY_ID.get(id);
}

export function getTank(id: string): TankDef {
  const d = BY_ID.get(id);
  if (!d) throw new Error(`Unknown tank id: ${id}`);
  return d;
}

export function tanksOf(nation: NationId): TankDef[] {
  return TANKS.filter((d) => d.nation === nation);
}

/** Battle tanks only (no SPAAGs): the AI's armour roster. */
export function battleTanksOf(nation: NationId): TankDef[] {
  return tanksOf(nation).filter((d) => !d.aa && !d.mg);
}

/** The nation's machine-gun tankette. */
export function tanketteOf(nation: NationId): TankDef | undefined {
  return tanksOf(nation).find((d) => d.mg);
}

/** The nation's self-propelled anti-aircraft gun. */
export function spaagOf(nation: NationId): TankDef | undefined {
  return tanksOf(nation).find((d) => d.aa);
}

/**
 * The tank the player starts next to. DESIGN-NOTE: until the Garage (M6) lets the player choose,
 * use the nation's first turreted medium tank.
 */
export function defaultTank(nation: NationId): TankDef {
  const list = battleTanksOf(nation);
  return list.find((t) => t.class === "medium" && t.casemateTraverseDeg === undefined) ?? list[0];
}

/** Placeholder geometry derived from mass so every tank gets plausible proportions. */
export interface TankDims {
  hull: [number, number, number]; // width, height, length (m)
  turret: [number, number, number];
  /** Turret centre offset along Z (negative = forward). */
  turretZ: number;
  gunLength: number;
  trackWidth: number;
}

export function tankDims(def: TankDef): TankDims {
  const s = Math.cbrt(def.massTonnes / 30);
  // DESIGN-NOTE: hulls and turrets raised (user request: "higher ceilings"); a 30 t tank now
  // stands about 2.9 m to the turret roof, near the real M4's 2.74 m plus cupola.
  const hull: [number, number, number] = [3.0 * s, 1.42 * s, 6.0 * s];
  const casemate = def.casemateTraverseDeg !== undefined;
  const turret: [number, number, number] = casemate ? [2.4 * s, 0.9 * s, 2.6 * s] : [2.0 * s, 1.0 * s, 2.4 * s];
  return {
    hull,
    turret,
    turretZ: casemate ? -0.6 * s : -0.2 * s,
    gunLength: 1.6 + def.mainGun.penetrationMm / 45,
    trackWidth: 0.55 * s,
  };
}

/** Shell types the main gun can load. */
export type ShellKind = "AP" | "HE" | "APCR";

export interface ShellStats {
  kind: ShellKind;
  penetrationMm: number;
  muzzleVelocity: number;
  /** Damage dealt to crew/components the shell passes through, or to infantry on a direct hit. */
  damage: number;
  /** HE splash radius, metres (0 for AP). */
  splashRadiusM: number;
}

/** Derive per-ammo stats from the gun. Tunables live in balance.ts. */
export function shellStats(g: MainGunDef, kind: ShellKind, k: { heSplashPerMm: number; hePenFraction: number; apcrPenMult: number; apcrVelMult: number }): ShellStats {
  const base = 25 + g.caliberMm * 0.55;
  switch (kind) {
    case "AP":
      return { kind, penetrationMm: g.penetrationMm, muzzleVelocity: g.muzzleVelocity, damage: base, splashRadiusM: 0 };
    case "HE":
      return {
        kind,
        penetrationMm: g.caliberMm * k.hePenFraction,
        muzzleVelocity: g.muzzleVelocity * 0.85,
        damage: base * 1.4,
        splashRadiusM: g.caliberMm * k.heSplashPerMm,
      };
    case "APCR":
      return { kind, penetrationMm: g.penetrationMm * k.apcrPenMult, muzzleVelocity: g.muzzleVelocity * k.apcrVelMult, damage: base * 0.8, splashRadiusM: 0 };
  }
}
