import type { NationId } from "./nations";

export type PlaneRole = "fighter" | "attacker" | "transport";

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
}

export interface RocketDef {
  name: string;
  penetrationMm: number;
  damage: number;
  splashRadiusM: number;
  speed: number;
}

/** What hangs on the hardpoints. M8's Hangar edits this; until then each plane has a default. */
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
  defaultPayload: PayloadItem[];
  /** Placeholder model proportions. */
  wingspanM: number;
  lengthM: number;
  twinEngine?: boolean;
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
};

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

type PlaneInput = Omit<PlaneDef, "playable" | "armorMm" | "defaultPayload"> & Partial<Pick<PlaneDef, "playable" | "armorMm" | "defaultPayload">>;
const p = (d: PlaneInput): PlaneDef => ({ playable: d.role !== "transport", armorMm: 8, defaultPayload: [], ...d });
const bombs = (kg: number, count: number): PayloadItem => ({ kind: "bomb", kg, count });
const rockets = (rocket: RocketDef, count: number): PayloadItem => ({ kind: "rocket", rocket, count });

const fighter = { pitchRateDeg: 55, rollRateDeg: 140, climbMps: 18, hardpoints: 2, fuelMinutes: 14, wingspanM: 10, lengthM: 9 } as const;
const attacker = { pitchRateDeg: 40, rollRateDeg: 95, climbMps: 11, hardpoints: 5, fuelMinutes: 16, wingspanM: 13, lengthM: 11 } as const;
const transport = { pitchRateDeg: 18, rollRateDeg: 40, climbMps: 5, hardpoints: 0, fuelMinutes: 30, wingspanM: 29, lengthM: 19, guns: [] as GunGroup[] } as const;

export const PLANES: PlaneDef[] = [
  // Germany
  p({ id: "de_bf109g", nation: "germany", name: "Bf 109 G-6", role: "fighter", ...fighter, topSpeedKmh: 630, stallKmh: 165, massKg: 3150, climbMps: 19, guns: [{ gun: MG.mg131, count: 2, ammo: 300 }, { gun: MG.mg151, count: 1, ammo: 150 }], defaultPayload: [bombs(250, 1)], hardpoints: 2 }),
  p({ id: "de_fw190a", nation: "germany", name: "Fw 190 A-8", role: "fighter", ...fighter, topSpeedKmh: 650, stallKmh: 180, massKg: 4400, rollRateDeg: 170, guns: [{ gun: MG.mg131, count: 2, ammo: 475 }, { gun: MG.mg151, count: 4, ammo: 200 }], defaultPayload: [bombs(250, 1)], hardpoints: 3, armorMm: 12 }),
  p({ id: "de_ju87d", nation: "germany", name: "Ju 87 D Stuka", role: "attacker", ...attacker, topSpeedKmh: 410, stallKmh: 120, massKg: 5700, guns: [{ gun: MG.mg17, count: 2, ammo: 1000 }], defaultPayload: [bombs(500, 1), bombs(50, 4)], wingspanM: 14 }),
  p({ id: "de_ju52", nation: "germany", name: "Ju 52/3m", role: "transport", ...transport, topSpeedKmh: 265, stallKmh: 105, massKg: 10500 }),
  // USSR
  p({ id: "su_yak9", nation: "ussr", name: "Yak-9", role: "fighter", ...fighter, topSpeedKmh: 590, stallKmh: 155, massKg: 3100, rollRateDeg: 150, guns: [{ gun: MG.ubs, count: 1, ammo: 200 }, { gun: MG.shvak, count: 1, ammo: 120 }], defaultPayload: [rockets(AIR_ROCKETS.rs82, 2)] }),
  p({ id: "su_la5", nation: "ussr", name: "La-5FN", role: "fighter", ...fighter, topSpeedKmh: 620, stallKmh: 165, massKg: 3300, guns: [{ gun: MG.shvak, count: 2, ammo: 170 }], defaultPayload: [bombs(100, 2)] }),
  p({ id: "su_il2", nation: "ussr", name: "Il-2 Sturmovik", role: "attacker", ...attacker, topSpeedKmh: 410, stallKmh: 130, massKg: 6100, armorMm: 25, guns: [{ gun: MG.vya, count: 2, ammo: 150 }, { gun: MG.shkas, count: 2, ammo: 750 }], defaultPayload: [rockets(AIR_ROCKETS.rs82, 8), bombs(100, 4)], hardpoints: 6 }),
  p({ id: "su_li2", nation: "ussr", name: "Li-2", role: "transport", ...transport, topSpeedKmh: 300, stallKmh: 110, massKg: 11000 }),
  // UK
  p({ id: "uk_spitfire9", nation: "uk", name: "Spitfire Mk IX", role: "fighter", ...fighter, topSpeedKmh: 650, stallKmh: 140, massKg: 3400, pitchRateDeg: 62, guns: [{ gun: MG.hispano, count: 2, ammo: 120 }, { gun: MG.browning303, count: 4, ammo: 350 }], defaultPayload: [bombs(250, 1)] }),
  p({ id: "uk_hurricane2", nation: "uk", name: "Hurricane Mk IIc", role: "fighter", ...fighter, topSpeedKmh: 530, stallKmh: 130, massKg: 3500, guns: [{ gun: MG.hispano, count: 4, ammo: 91 }], defaultPayload: [bombs(250, 2)], hardpoints: 3 }),
  p({ id: "uk_typhoon", nation: "uk", name: "Hawker Typhoon", role: "attacker", ...attacker, topSpeedKmh: 650, stallKmh: 170, massKg: 5200, rollRateDeg: 110, climbMps: 14, guns: [{ gun: MG.hispano, count: 4, ammo: 140 }], defaultPayload: [rockets(AIR_ROCKETS.rp3, 8)], hardpoints: 4 }),
  p({ id: "uk_dakota", nation: "uk", name: "C-47 Dakota", role: "transport", ...transport, topSpeedKmh: 360, stallKmh: 110, massKg: 11800 }),
  // France
  p({ id: "fr_d520", nation: "france", name: "Dewoitine D.520", role: "fighter", ...fighter, topSpeedKmh: 535, stallKmh: 140, massKg: 2780, guns: [{ gun: MG.hs404, count: 1, ammo: 60 }, { gun: MG.mac34, count: 4, ammo: 675 }], defaultPayload: [bombs(50, 2)] }),
  p({ id: "fr_ms406", nation: "france", name: "Morane-Saulnier MS.406", role: "fighter", ...fighter, topSpeedKmh: 485, stallKmh: 135, massKg: 2700, rollRateDeg: 120, guns: [{ gun: MG.hs404, count: 1, ammo: 60 }, { gun: MG.mac34, count: 2, ammo: 300 }], defaultPayload: [bombs(50, 2)] }),
  p({ id: "fr_mb152", nation: "france", name: "Bloch MB.152", role: "attacker", ...attacker, topSpeedKmh: 510, stallKmh: 150, massKg: 2800, pitchRateDeg: 48, rollRateDeg: 115, climbMps: 15, guns: [{ gun: MG.hs404, count: 2, ammo: 60 }, { gun: MG.mac34, count: 2, ammo: 500 }], defaultPayload: [rockets(AIR_ROCKETS.fr, 4), bombs(50, 2)], hardpoints: 4, wingspanM: 10.5, lengthM: 9 }),
  p({ id: "fr_br693", nation: "france", name: "Breguet 693", role: "attacker", ...attacker, topSpeedKmh: 480, stallKmh: 145, massKg: 4900, twinEngine: true, guns: [{ gun: MG.hs404, count: 1, ammo: 120 }, { gun: MG.mac34, count: 2, ammo: 500 }], defaultPayload: [bombs(50, 8)], hardpoints: 5, wingspanM: 15 }),
  p({ id: "fr_mb220", nation: "france", name: "Bloch MB.220", role: "transport", ...transport, topSpeedKmh: 330, stallKmh: 115, massKg: 9500 }),
  // USA
  p({ id: "us_p51d", nation: "usa", name: "P-51D Mustang", role: "fighter", ...fighter, topSpeedKmh: 700, stallKmh: 160, massKg: 4600, guns: [{ gun: MG.m2, count: 6, ammo: 300 }], defaultPayload: [rockets(AIR_ROCKETS.m8, 2), bombs(250, 2)], hardpoints: 3, fuelMinutes: 20 }),
  p({ id: "us_p47d", nation: "usa", name: "P-47D Thunderbolt", role: "attacker", ...attacker, topSpeedKmh: 690, stallKmh: 175, massKg: 6600, rollRateDeg: 120, climbMps: 14, armorMm: 12, guns: [{ gun: MG.m2, count: 8, ammo: 425 }], defaultPayload: [rockets(AIR_ROCKETS.m8, 6), bombs(250, 2)], hardpoints: 5, lengthM: 11 }),
  p({ id: "us_p38l", nation: "usa", name: "P-38L Lightning", role: "attacker", ...attacker, topSpeedKmh: 665, stallKmh: 165, massKg: 7900, twinEngine: true, rollRateDeg: 90, climbMps: 16, guns: [{ gun: MG.hs404, count: 1, ammo: 150 }, { gun: MG.m2, count: 4, ammo: 500 }], defaultPayload: [bombs(500, 2)], hardpoints: 4, wingspanM: 16 }),
  p({ id: "us_c47", nation: "usa", name: "C-47 Skytrain", role: "transport", ...transport, topSpeedKmh: 360, stallKmh: 110, massKg: 11800 }),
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

/** DESIGN-NOTE: until the Hangar (M8) lets the player choose, deploy in the nation's first fighter. */
export function defaultPlane(nation: NationId): PlaneDef {
  return planesOf(nation, true)[0];
}

export function payloadWeightKg(items: readonly PayloadItem[]): number {
  return items.reduce((w, it) => w + (it.kind === "bomb" ? it.kg * it.count : it.count * 30), 0);
}
