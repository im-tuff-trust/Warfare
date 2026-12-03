export type NationId = "germany" | "ussr" | "uk" | "france" | "usa";

export const NATION_IDS: readonly NationId[] = ["germany", "ussr", "uk", "france", "usa"];

/** Infantry weapon slots every nation must fill. Values are weapon ids in weapons.ts. */
export interface NationWeaponSet {
  semiRifle: string;
  /** Optional lighter semi-auto used by the Light role. Falls back to semiRifle. */
  carbine?: string;
  smg: string;
  /** Optional assault rifle preferred by the Regular role in automatic mode. */
  assaultRifle?: string;
  lmg: string;
  antiTank: string;
  pistol: string;
}

export interface NationDef {
  id: NationId;
  name: string;
  adjective: string;
  /** Placeholder uniform colour (hex). */
  uniformColor: number;
  /** Placeholder helmet/gear colour (hex). */
  gearColor: number;
  /** Vehicle base colour (hex). */
  vehicleColor: number;
  /** Menu theme accent colour (CSS). */
  themeColor: string;
  /** Military marking only. Never political/party symbols (see README §7). */
  marking: "balkenkreuz" | "red_star" | "roundel" | "tricolour_roundel" | "white_star";
  weapons: NationWeaponSet;
  callouts: {
    takeCover: string;
    hold: string;
    fire: string;
    follow: string;
    rush: string;
    reloading: string;
    manDown: string;
  };
}

export const NATIONS: Record<NationId, NationDef> = {
  germany: {
    id: "germany",
    name: "Germany",
    adjective: "German",
    uniformColor: 0x5d6260,
    gearColor: 0x474c48,
    vehicleColor: 0xc8a75a,
    themeColor: "#9aa3a0",
    marking: "balkenkreuz",
    weapons: {
      semiRifle: "de_g43",
      smg: "de_mp40",
      assaultRifle: "de_stg44",
      lmg: "de_mg42",
      antiTank: "de_panzerschreck",
      pistol: "de_p38",
    },
    callouts: {
      takeCover: "In Deckung!",
      hold: "Stellung halten!",
      fire: "Feuer frei!",
      follow: "Mir nach!",
      rush: "Sturm!",
      reloading: "Nachladen!",
      manDown: "Mann verwundet!",
    },
  },
  ussr: {
    id: "ussr",
    name: "USSR",
    adjective: "Soviet",
    uniformColor: 0x7a6a45,
    gearColor: 0x56603f,
    vehicleColor: 0x4b5a32,
    themeColor: "#c0392b",
    marking: "red_star",
    weapons: {
      semiRifle: "su_svt40",
      smg: "su_ppsh41",
      lmg: "su_dp28",
      antiTank: "su_ptrd",
      pistol: "su_tt33",
    },
    callouts: {
      takeCover: "V ukrytie!",
      hold: "Derzhat' poziciyu!",
      fire: "Ogon'!",
      follow: "Za mnoy!",
      rush: "Ura! Vperyod!",
      reloading: "Perezaryazhayu!",
      manDown: "Ranen!",
    },
  },
  uk: {
    id: "uk",
    name: "United Kingdom",
    adjective: "British",
    uniformColor: 0x8a7a52,
    gearColor: 0x5e5a3c,
    vehicleColor: 0x5a5a3a,
    themeColor: "#c9a227",
    marking: "roundel",
    weapons: {
      semiRifle: "uk_lee_enfield",
      smg: "uk_sten",
      lmg: "uk_bren",
      antiTank: "uk_piat",
      pistol: "uk_enfield2",
    },
    callouts: {
      takeCover: "Take cover, lads!",
      hold: "Hold this position!",
      fire: "Open fire!",
      follow: "On me!",
      rush: "Go, go, go!",
      reloading: "Reloading!",
      manDown: "Man down!",
    },
  },
  france: {
    id: "france",
    name: "France",
    adjective: "French",
    uniformColor: 0xa08a4a,
    gearColor: 0x6b6a4a,
    vehicleColor: 0x6d6a45,
    themeColor: "#2f5fb3",
    marking: "tricolour_roundel",
    weapons: {
      semiRifle: "fr_rsc1917",
      smg: "fr_mas38",
      lmg: "fr_fm2429",
      antiTank: "fr_vb",
      pistol: "fr_mas1935",
    },
    callouts: {
      takeCover: "À couvert !",
      hold: "Tenez la position !",
      fire: "Feu !",
      follow: "Suivez-moi !",
      rush: "En avant !",
      reloading: "Je recharge !",
      manDown: "Homme à terre !",
    },
  },
  usa: {
    id: "usa",
    name: "USA",
    adjective: "American",
    uniformColor: 0x5c5a3a,
    gearColor: 0x4a4d33,
    vehicleColor: 0x4b5320,
    themeColor: "#3c8d3c",
    marking: "white_star",
    weapons: {
      semiRifle: "us_m1_garand",
      carbine: "us_m1_carbine",
      smg: "us_thompson",
      lmg: "us_bar",
      antiTank: "us_bazooka",
      pistol: "us_m1911",
    },
    callouts: {
      takeCover: "Get to cover!",
      hold: "Hold here!",
      fire: "Light 'em up!",
      follow: "On me, move!",
      rush: "Charge!",
      reloading: "Reloading!",
      manDown: "Man down!",
    },
  },
};
