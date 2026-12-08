import type { NationId } from "./nations";

/** "rammer": ramming planes (user request) — an armoured nose that destroys any aircraft it flies into. */
export type PlaneRole = "fighter" | "attacker" | "rammer" | "transport" | "glider" | "bomber";

/** A forward-firing gun type. Damage is per hit on an aircraft component / soldier. */
export interface AirGunDef {
  name: string;
  caliberMm: number;
  rpm: number;
  damage: number;
  /** Against armour (tank tops, armoured cockpits). */
  penetrationMm: number;
  muzzleVelocity: number;
}

export interface GunGroup {
  gun: AirGunDef;
  count: number;
  /** Rounds per gun. */
  ammo: number;
  /** Incendiary rounds (RAF de Wilde): burning tracers, more fires on what they hit. */
  incendiary?: boolean;
}

export interface RocketDef {
  name: string;
  penetrationMm: number;
  damage: number;
  splashRadiusM: number;
  speed: number;
}

/**
 * A defensive gun position manned by an AI crewman (heavy bombers): it tracks and fires at enemy
 * aircraft inside its arc on its own while the player flies.
 */
export interface TurretDef {
  id: "chin" | "top" | "ball" | "tail";
  /** Shown on the HUD. */
  name: string;
  /** The crewman's job. */
  crew: string;
  gun: AirGunDef;
  count: number;
  ammo: number;
  /** Arc, degrees: yaw measured from straight ahead (positive = right), pitch from level. */
  yaw: [number, number];
  pitch: [number, number];
}

/** Expendable ordnance on the hardpoints (built from Hangar items — see planeItems.ts). */
export type PayloadItem = { kind: "bomb"; kg: number; count: number } | { kind: "rocket"; rocket: RocketDef; count: number };

export interface PlaneDef {
  id: string;
  nation: NationId;
  name: string;
  role: PlaneRole;
  topSpeedKmh: number;
  stallKmh: number;
  /** Pitch rate at good speed, degrees per second. */
  pitchRateDeg: number;
  rollRateDeg: number;
  /** Climb rate at full throttle, m/s (sets thrust). */
  climbMps: number;
  massKg: number;
  guns: GunGroup[];
  hardpoints: number;
  fuelMinutes: number;
  /** Armour around the pilot/engine (Il-2 bathtub), mm. */
  armorMm: number;
  /** The player flies fighters and attackers; transports are AI-only in v1 (README §5.1). */
  playable: boolean;
  /** Standard Hangar loadout (item ids from planeItems.ts). */
  defaultItems: string[];
  /** Placeholder model proportions. */
  wingspanM: number;
  lengthM: number;
  twinEngine?: boolean;
  /**
   * Special ramming plane (README §5): an armoured, reinforced nose and wing roots. Wins a
   * collision even when a little slower and shrugs off most of the damage (see BALANCE.ramming).
   */
  rammer?: boolean;
  /** Four engines on the wings (heavy bombers). */
  fourEngine?: boolean;
  /** Internal bomb bay: dropped as a stick while the release is held (no hardpoints used). */
  bombBay?: { kg: number; count: number };
  /** Gun turrets with their own gunners. */
  turrets?: TurretDef[];
  /** Crew aboard, the pilot included. */
  crew?: number;
}

// ── Guns ──────────────────────────────────────────────────────────────────
const g = (name: string, caliberMm: number, rpm: number, damage: number, penetrationMm: number, muzzleVelocity: number): AirGunDef => ({
  name,
  caliberMm,
  rpm,
  damage,
  penetrationMm,
  muzzleVelocity,
});
const MG = {
  mg17: g("MG 17", 7.92, 1100, 7, 9, 800),
  mg131: g("MG 131", 13, 900, 14, 18, 750),
  mg151: g("MG 151/20", 20, 700, 34, 25, 800),
  shkas: g("ShKAS", 7.62, 1650, 6, 8, 825),
  ubs: g("UBS", 12.7, 1000, 15, 20, 860),
  shvak: g("ShVAK", 20, 750, 32, 24, 800),
  vya: g("VYa-23", 23, 550, 45, 35, 905),
  browning303: g(".303 Browning", 7.7, 1150, 7, 8, 745),
  hispano: g("Hispano Mk II", 20, 650, 38, 28, 880),
  mac34: g("MAC 34", 7.5, 1200, 7, 8, 830),
  hs404: g("HS.404", 20, 700, 36, 26, 880),
  m2: g(".50 M2 Browning", 12.7, 800, 16, 22, 870),
  m4: g("M4 37 mm", 37, 150, 85, 45, 610),
};

// ── B-17 defensive turrets (the pilot flies; four gunners fight) ─────────────
const B17_TURRETS: TurretDef[] = [
  { id: "chin", name: "Chin turret", crew: "Bombardier", gun: MG.m2, count: 2, ammo: 365, yaw: [-86, 86], pitch: [-46, 26] },
  { id: "top", name: "Top turret", crew: "Flight engineer", gun: MG.m2, count: 2, ammo: 375, yaw: [-180, 180], pitch: [2, 85] },
  { id: "ball", name: "Ball turret", crew: "Ball turret gunner", gun: MG.m2, count: 2, ammo: 500, yaw: [-180, 180], pitch: [-90, -2] },
  { id: "tail", name: "Tail guns", crew: "Tail gunner", gun: MG.m2, count: 2, ammo: 565, yaw: [150, 210], pitch: [-40, 40] },
];

// ── Rockets ───────────────────────────────────────────────────────────────
export const AIR_ROCKETS = {
  rs82: { name: "RS-82", penetrationMm: 45, damage: 90, splashRadiusM: 4, speed: 350 },
  rp3: { name: "RP-3 60 lb", penetrationMm: 80, damage: 150, splashRadiusM: 5, speed: 330 },
  m8: { name: "M8 4.5 in", penetrationMm: 70, damage: 120, splashRadiusM: 5, speed: 260 },
  wgr: { name: "Pz.Blitz", penetrationMm: 90, damage: 110, splashRadiusM: 3.5, speed: 370 },
  fr: { name: "Air rockets", penetrationMm: 50, damage: 90, splashRadiusM: 4, speed: 300 },
} satisfies Record<string, RocketDef>;

/** Splash radius / damage / direct-hit penetration for a bomb of this mass. */
export function bombStats(kg: number) {
  return {
    name: `${kg} kg bomb`,
    splashRadiusM: 5 + Math.sqrt(kg) * 0.65,
    damage: 120 + kg * 0.5,
    penetrationMm: 40 + kg * 0.2,
  };
}

type PlaneInput = Omit<PlaneDef, "playable" | "armorMm" | "defaultItems"> & Partial<Pick<PlaneDef, "playable" | "armorMm" | "defaultItems">>;
const p = (d: PlaneInput): PlaneDef => ({ playable: d.role !== "transport" && d.role !== "glider", armorMm: 8, defaultItems: [], ...d });

const fighter = { pitchRateDeg: 55, rollRateDeg: 140, climbMps: 18, hardpoints: 2, fuelMinutes: 14, wingspanM: 10, lengthM: 9 } as const;
const attacker = { pitchRateDeg: 40, rollRateDeg: 95, climbMps: 11, hardpoints: 5, fuelMinutes: 16, wingspanM: 13, lengthM: 11 } as const;
/** Assault gliders (README §6: airborne landings): no engine, no fuel, no guns, landing skids. */
const glider = { role: "glider", pitchRateDeg: 26, rollRateDeg: 50, climbMps: 2.2, hardpoints: 0, fuelMinutes: 0, guns: [] as GunGroup[] } as const;
/** Ramming planes: heavy, armoured, short on ammunition — built to fly through the enemy. */
const rammer = { role: "rammer", rammer: true, pitchRateDeg: 50, rollRateDeg: 125, climbMps: 15, hardpoints: 2, fuelMinutes: 12, wingspanM: 10, lengthM: 9, armorMm: 25 } as const;
const transport = { pitchRateDeg: 18, rollRateDeg: 40, climbMps: 5, hardpoints: 0, fuelMinutes: 30, wingspanM: 29, lengthM: 19, guns: [] as GunGroup[] } as const;

export const PLANES: PlaneDef[] = [
  // Germany
  p({ id: "de_bf109g", nation: "germany", name: "Bf 109 G-6", role: "fighter", ...fighter, topSpeedKmh: 630, stallKmh: 165, massKg: 3150, climbMps: 19, guns: [{ gun: MG.mg131, count: 2, ammo: 300 }, { gun: MG.mg151, count: 1, ammo: 150 }], defaultItems: ["bomb_250"], hardpoints: 2 }),
  p({ id: "de_fw190a", nation: "germany", name: "Fw 190 A-8", role: "fighter", ...fighter, topSpeedKmh: 650, stallKmh: 180, massKg: 4400, rollRateDeg: 170, guns: [{ gun: MG.mg131, count: 2, ammo: 475 }, { gun: MG.mg151, count: 4, ammo: 200 }], defaultItems: ["bomb_250"], hardpoints: 3, armorMm: 12 }),
  p({ id: "de_ju87d", nation: "germany", name: "Ju 87 D Stuka", role: "attacker", ...attacker, topSpeedKmh: 410, stallKmh: 120, massKg: 5700, guns: [{ gun: MG.mg17, count: 2, ammo: 1000 }], defaultItems: ["bomb_500", "rack_50"], wingspanM: 14 }),
  p({ id: "de_fw190r8", nation: "germany", name: "Fw 190 A-8/R8 Sturmbock", ...rammer, topSpeedKmh: 620, stallKmh: 185, massKg: 4900, armorMm: 30, guns: [{ gun: MG.mg131, count: 2, ammo: 400 }, { gun: MG.mg151, count: 2, ammo: 140 }], lengthM: 9 }),
  // More aircraft (user request).
  p({ id: "de_ta152h", nation: "germany", name: "Ta 152 H-1", role: "fighter", ...fighter, topSpeedKmh: 720, stallKmh: 170, massKg: 5200, climbMps: 18, rollRateDeg: 120, guns: [{ gun: MG.mg151, count: 3, ammo: 175 }], defaultItems: [], wingspanM: 14.4, lengthM: 10.8 }),
  p({ id: "de_hs129b", nation: "germany", name: "Hs 129 B-2", role: "attacker", ...attacker, topSpeedKmh: 400, stallKmh: 135, massKg: 5100, armorMm: 30, twinEngine: true, guns: [{ gun: MG.mg151, count: 2, ammo: 125 }, { gun: MG.mg17, count: 2, ammo: 500 }], defaultItems: ["pod_at", "rack_50"], hardpoints: 4, wingspanM: 14.2, lengthM: 9.8 }),
  p({ id: "de_ju52", nation: "germany", name: "Ju 52/3m", role: "transport", ...transport, topSpeedKmh: 265, stallKmh: 105, massKg: 10500 }),
  // USSR
  p({ id: "su_yak9", nation: "ussr", name: "Yak-9", role: "fighter", ...fighter, topSpeedKmh: 590, stallKmh: 155, massKg: 3100, rollRateDeg: 150, guns: [{ gun: MG.ubs, count: 1, ammo: 200 }, { gun: MG.shvak, count: 1, ammo: 120 }], defaultItems: ["rockets_2"] }),
  p({ id: "su_la5", nation: "ussr", name: "La-5FN", role: "fighter", ...fighter, topSpeedKmh: 620, stallKmh: 165, massKg: 3300, guns: [{ gun: MG.shvak, count: 2, ammo: 170 }], defaultItems: ["bomb_100", "bomb_100"] }),
  p({ id: "su_il2", nation: "ussr", name: "Il-2 Sturmovik", role: "attacker", ...attacker, topSpeedKmh: 410, stallKmh: 130, massKg: 6100, armorMm: 25, guns: [{ gun: MG.vya, count: 2, ammo: 150 }, { gun: MG.shkas, count: 2, ammo: 750 }], defaultItems: ["rockets_4", "rockets_4", "rack_100"], hardpoints: 6 }),
  // DESIGN-NOTE: the I-16 was the classic "taran" fighter; given a strengthened nose and prop here.
  p({ id: "su_i16", nation: "ussr", name: "I-16 Type 24 (taran)", ...rammer, topSpeedKmh: 490, stallKmh: 125, massKg: 1950, rollRateDeg: 180, pitchRateDeg: 60, climbMps: 17, guns: [{ gun: MG.shkas, count: 4, ammo: 650 }], wingspanM: 9, lengthM: 6.1 }),
  p({ id: "su_yak3", nation: "ussr", name: "Yak-3", role: "fighter", ...fighter, topSpeedKmh: 645, stallKmh: 150, massKg: 2700, rollRateDeg: 165, pitchRateDeg: 64, climbMps: 20, guns: [{ gun: MG.ubs, count: 2, ammo: 250 }, { gun: MG.shvak, count: 1, ammo: 120 }], defaultItems: [], hardpoints: 2, wingspanM: 9.2, lengthM: 8.5 }),
  p({ id: "su_pe2", nation: "ussr", name: "Pe-2", role: "attacker", ...attacker, topSpeedKmh: 540, stallKmh: 150, massKg: 7500, twinEngine: true, guns: [{ gun: MG.ubs, count: 1, ammo: 150 }, { gun: MG.shkas, count: 1, ammo: 450 }], defaultItems: ["bomb_500", "rack_100"], hardpoints: 4, wingspanM: 17.2, lengthM: 12.7 }),
  p({ id: "su_li2", nation: "ussr", name: "Li-2", role: "transport", ...transport, topSpeedKmh: 300, stallKmh: 110, massKg: 11000 }),
  // UK
  p({ id: "uk_spitfire9", nation: "uk", name: "Spitfire Mk IX", role: "fighter", ...fighter, topSpeedKmh: 650, stallKmh: 140, massKg: 3400, pitchRateDeg: 62, guns: [{ gun: MG.hispano, count: 2, ammo: 120, incendiary: true }, { gun: MG.browning303, count: 4, ammo: 350, incendiary: true }], defaultItems: ["bomb_250"] }),
  p({ id: "uk_hurricane2", nation: "uk", name: "Hurricane Mk IIc", role: "fighter", ...fighter, topSpeedKmh: 530, stallKmh: 130, massKg: 3500, guns: [{ gun: MG.hispano, count: 4, ammo: 91 }], defaultItems: ["bomb_250", "bomb_250"], hardpoints: 3 }),
  p({ id: "uk_typhoon", nation: "uk", name: "Hawker Typhoon", role: "attacker", ...attacker, topSpeedKmh: 650, stallKmh: 170, massKg: 5200, rollRateDeg: 110, climbMps: 14, guns: [{ gun: MG.hispano, count: 4, ammo: 140 }], defaultItems: ["rockets_4", "rockets_4"], hardpoints: 4 }),
  p({ id: "uk_hurricane1r", nation: "uk", name: "Hurricane Mk I (reinforced)", ...rammer, topSpeedKmh: 515, stallKmh: 130, massKg: 3300, guns: [{ gun: MG.browning303, count: 8, ammo: 330 }], wingspanM: 12.2, lengthM: 9.6 }),
  p({ id: "uk_tempest5", nation: "uk", name: "Hawker Tempest V", role: "fighter", ...fighter, topSpeedKmh: 700, stallKmh: 170, massKg: 5200, rollRateDeg: 130, guns: [{ gun: MG.hispano, count: 4, ammo: 150, incendiary: true }], defaultItems: ["rockets_2"], hardpoints: 2, wingspanM: 12.5, lengthM: 10.3 }),
  p({ id: "uk_mosquito6", nation: "uk", name: "Mosquito FB.VI", role: "attacker", ...attacker, topSpeedKmh: 610, stallKmh: 160, massKg: 8200, twinEngine: true, rollRateDeg: 100, climbMps: 14, guns: [{ gun: MG.hispano, count: 4, ammo: 150 }, { gun: MG.browning303, count: 4, ammo: 750 }], defaultItems: ["rockets_4", "rockets_4", "bomb_250"], hardpoints: 4, wingspanM: 16.5, lengthM: 12.4 }),
  p({ id: "uk_dakota", nation: "uk", name: "C-47 Dakota", role: "transport", ...transport, topSpeedKmh: 360, stallKmh: 110, massKg: 11800 }),
  // France
  p({ id: "fr_d520", nation: "france", name: "Dewoitine D.520", role: "fighter", ...fighter, topSpeedKmh: 535, stallKmh: 140, massKg: 2780, guns: [{ gun: MG.hs404, count: 1, ammo: 60 }, { gun: MG.mac34, count: 4, ammo: 675 }], defaultItems: ["bomb_50", "bomb_50"] }),
  p({ id: "fr_ms406", nation: "france", name: "Morane-Saulnier MS.406", role: "fighter", ...fighter, topSpeedKmh: 485, stallKmh: 135, massKg: 2700, rollRateDeg: 120, guns: [{ gun: MG.hs404, count: 1, ammo: 60 }, { gun: MG.mac34, count: 2, ammo: 300 }], defaultItems: ["bomb_50", "bomb_50"] }),
  p({ id: "fr_mb152", nation: "france", name: "Bloch MB.152", role: "attacker", ...attacker, topSpeedKmh: 510, stallKmh: 150, massKg: 2800, pitchRateDeg: 48, rollRateDeg: 115, climbMps: 15, guns: [{ gun: MG.hs404, count: 2, ammo: 60 }, { gun: MG.mac34, count: 2, ammo: 500 }], defaultItems: ["rockets_4", "bomb_50", "bomb_50"], hardpoints: 4, wingspanM: 10.5, lengthM: 9 }),
  p({ id: "fr_br693", nation: "france", name: "Breguet 693", role: "attacker", ...attacker, topSpeedKmh: 480, stallKmh: 145, massKg: 4900, twinEngine: true, guns: [{ gun: MG.hs404, count: 1, ammo: 120 }, { gun: MG.mac34, count: 2, ammo: 500 }], defaultItems: ["rack_50", "rack_50"], hardpoints: 5, wingspanM: 15 }),
  // DESIGN-NOTE: no French ramming unit existed; a reinforced VG.33 fills the role.
  p({ id: "fr_vg33r", nation: "france", name: "Arsenal VG.33 (renforcé)", ...rammer, topSpeedKmh: 555, stallKmh: 145, massKg: 2900, guns: [{ gun: MG.hs404, count: 1, ammo: 90 }, { gun: MG.mac34, count: 4, ammo: 500 }], wingspanM: 10.8, lengthM: 8.6 }),
  p({ id: "fr_h75", nation: "france", name: "Curtiss H-75A Hawk", role: "fighter", ...fighter, topSpeedKmh: 485, stallKmh: 130, massKg: 2800, rollRateDeg: 145, guns: [{ gun: MG.mac34, count: 6, ammo: 500 }], defaultItems: ["bomb_50", "bomb_50"], wingspanM: 11.4, lengthM: 8.8 }),
  p({ id: "fr_ln411", nation: "france", name: "Loire-Nieuport LN.411", role: "attacker", ...attacker, topSpeedKmh: 380, stallKmh: 120, massKg: 3000, guns: [{ gun: MG.mac34, count: 2, ammo: 500 }], defaultItems: ["bomb_500"], hardpoints: 4, wingspanM: 14, lengthM: 9.8 }),
  p({ id: "fr_mb220", nation: "france", name: "Bloch MB.220", role: "transport", ...transport, topSpeedKmh: 330, stallKmh: 115, massKg: 9500 }),
  // USA
  p({ id: "us_p51d", nation: "usa", name: "P-51D Mustang", role: "fighter", ...fighter, topSpeedKmh: 700, stallKmh: 160, massKg: 4600, guns: [{ gun: MG.m2, count: 6, ammo: 300 }], defaultItems: ["rockets_2", "bomb_250", "bomb_250"], hardpoints: 3, fuelMinutes: 20 }),
  p({ id: "us_p47d", nation: "usa", name: "P-47D Thunderbolt", role: "attacker", ...attacker, topSpeedKmh: 690, stallKmh: 175, massKg: 6600, rollRateDeg: 120, climbMps: 14, armorMm: 12, guns: [{ gun: MG.m2, count: 8, ammo: 425 }], defaultItems: ["rockets_4", "rockets_2", "bomb_250", "bomb_250"], hardpoints: 5, lengthM: 11 }),
  p({ id: "us_f6f5", nation: "usa", name: "F6F-5 Hellcat", role: "fighter", ...fighter, topSpeedKmh: 610, stallKmh: 135, massKg: 5700, rollRateDeg: 125, pitchRateDeg: 58, climbMps: 15, armorMm: 12, guns: [{ gun: MG.m2, count: 6, ammo: 400 }], defaultItems: ["rockets_2", "bomb_250"], hardpoints: 3, wingspanM: 13, lengthM: 10.2 }),
  p({ id: "us_p38l", nation: "usa", name: "P-38L Lightning", role: "attacker", ...attacker, topSpeedKmh: 665, stallKmh: 165, massKg: 7900, twinEngine: true, rollRateDeg: 90, climbMps: 16, guns: [{ gun: MG.hs404, count: 1, ammo: 150 }, { gun: MG.m2, count: 4, ammo: 500 }], defaultItems: ["bomb_500", "bomb_500"], hardpoints: 4, wingspanM: 16 }),
  p({ id: "us_p39q", nation: "usa", name: "P-39Q Airacobra (ram)", ...rammer, topSpeedKmh: 600, stallKmh: 165, massKg: 3800, guns: [{ gun: MG.m4, count: 1, ammo: 30 }, { gun: MG.m2, count: 2, ammo: 200 }], wingspanM: 10.4, lengthM: 9.2 }),
  p({ id: "us_f4u1d", nation: "usa", name: "F4U-1D Corsair", role: "attacker", ...attacker, topSpeedKmh: 670, stallKmh: 140, massKg: 6000, rollRateDeg: 115, pitchRateDeg: 50, climbMps: 16, armorMm: 12, guns: [{ gun: MG.m2, count: 6, ammo: 375 }], defaultItems: ["rockets_4", "rockets_4", "bomb_500"], hardpoints: 5, wingspanM: 12.5, lengthM: 10.2 }),
  p({ id: "us_p40n", nation: "usa", name: "P-40N Warhawk", role: "fighter", ...fighter, topSpeedKmh: 560, stallKmh: 150, massKg: 3900, rollRateDeg: 135, guns: [{ gun: MG.m2, count: 6, ammo: 235 }], defaultItems: ["bomb_250"], hardpoints: 3, wingspanM: 11.4, lengthM: 10.2 }),
  // DESIGN-NOTE: crew trimmed to five (user request): pilot, bombardier on the chin guns, flight
  // engineer in the top turret, the ball turret gunner and the tail gunner. 50 bombs of 100 kg
  // (250 lb) in the bay, more than the real aircraft's internal load (by request). Built about 1.2x real
  // size (user request: "it should be big") so it towers over the fighters.
  p({ id: "us_b17g", nation: "usa", name: "B-17G Flying Fortress", role: "bomber", topSpeedKmh: 460, stallKmh: 150, pitchRateDeg: 15, rollRateDeg: 32, climbMps: 5, massKg: 25000, guns: [], hardpoints: 0, fuelMinutes: 40, armorMm: 10, wingspanM: 38, lengthM: 27.5, fourEngine: true, bombBay: { kg: 100, count: 50 }, turrets: B17_TURRETS, crew: 5 }),
  p({ id: "us_c47", nation: "usa", name: "C-47 Skytrain", role: "transport", ...transport, topSpeedKmh: 360, stallKmh: 110, massKg: 11800 }),
  // Gliders. DESIGN-NOTE: France had no assault glider in service; the Free French get the Waco.
  p({ id: "us_cg4a", nation: "usa", name: "Waco CG-4A", ...glider, topSpeedKmh: 220, stallKmh: 80, massKg: 3400, wingspanM: 25.5, lengthM: 14.7 }),
  p({ id: "uk_horsa", nation: "uk", name: "Airspeed Horsa", ...glider, topSpeedKmh: 240, stallKmh: 95, massKg: 7000, wingspanM: 26.8, lengthM: 20.4 }),
  p({ id: "de_dfs230", nation: "germany", name: "DFS 230", ...glider, topSpeedKmh: 230, stallKmh: 75, massKg: 2100, wingspanM: 22, lengthM: 11.2 }),
  p({ id: "su_a7", nation: "ussr", name: "Antonov A-7", ...glider, topSpeedKmh: 230, stallKmh: 78, massKg: 1800, wingspanM: 19, lengthM: 10.5 }),
  p({ id: "fr_cg4a", nation: "france", name: "Waco CG-4A", ...glider, topSpeedKmh: 220, stallKmh: 80, massKg: 3400, wingspanM: 25.5, lengthM: 14.7 }),
];

const BY_ID = new Map(PLANES.map((d) => [d.id, d]));

export function findPlane(id: string): PlaneDef | undefined {
  return BY_ID.get(id);
}

export function getPlane(id: string): PlaneDef {
  const d = BY_ID.get(id);
  if (!d) throw new Error(`Unknown plane id: ${id}`);
  return d;
}

export function planesOf(nation: NationId, playableOnly = false): PlaneDef[] {
  return PLANES.filter((d) => d.nation === nation && (!playableOnly || d.playable));
}

/** The plane a nation deploys with until the player picks one in the Hangar: its first fighter. */
export function defaultPlane(nation: NationId): PlaneDef {
  return planesOf(nation, true)[0];
}

export function payloadWeightKg(items: readonly PayloadItem[]): number {
  return items.reduce((w, it) => w + (it.kind === "bomb" ? it.kg * it.count : it.count * 30), 0);
}
