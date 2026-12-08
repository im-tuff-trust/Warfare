import type { NationId } from "./nations";

/**
 * Radio voices per nation (user request): the browser's speech voice for each side's language,
 * and how it's pitched. The general's orders are read in his nation's accent; intercepted enemy
 * traffic in theirs.
 */
export interface RadioVoice {
  /** BCP-47 language to look for among the browser's voices (by prefix, then exact). */
  lang: string;
  pitch: number;
  rate: number;
}

export const RADIO_VOICES: Record<NationId, RadioVoice> = {
  usa: { lang: "en-US", pitch: 0.65, rate: 1.15 },
  uk: { lang: "en-GB", pitch: 0.7, rate: 1.08 },
  france: { lang: "fr-FR", pitch: 0.7, rate: 1.1 },
  germany: { lang: "de-DE", pitch: 0.6, rate: 1.1 },
  ussr: { lang: "ru-RU", pitch: 0.6, rate: 1.05 },
};

export type ChatterKind = "contact" | "armour" | "artillery" | "retreat" | "reinforce" | "air" | "wounded";

/** A line of enemy radio traffic: as said, and what it means. */
export interface ChatterLine {
  said: string;
  means: string;
}

/**
 * What the enemy says on the radio, by situation. Plain soldiers' talk; no slogans.
 * DESIGN-NOTE: English-speaking enemies (the UK and USA when they're the enemy) talk in English.
 */
export const CHATTER: Record<NationId, Record<ChatterKind, ChatterLine[]>> = {
  germany: {
    contact: [
      { said: "Feindkontakt! Feuer frei!", means: "Enemy contact! Open fire!" },
      { said: "Achtung, Infanterie vor uns!", means: "Watch out, infantry ahead!" },
      { said: "Haltet die Stellung!", means: "Hold the position!" },
    ],
    armour: [{ said: "Panzer von links! Panzerschreck nach vorn!", means: "Tanks on the left! Bazooka team forward!" }],
    artillery: [{ said: "Artillerie! In Deckung!", means: "Artillery! Take cover!" }],
    retreat: [{ said: "Zurück! Zurück zur zweiten Linie!", means: "Fall back! Back to the second line!" }],
    reinforce: [{ said: "Wir brauchen Verstärkung, sofort!", means: "We need reinforcements, now!" }],
    air: [{ said: "Flieger! Alle in Deckung!", means: "Aircraft! Everyone take cover!" }],
    wounded: [{ said: "Sanitäter! Wir haben Verwundete!", means: "Medic! We have wounded!" }],
  },
  ussr: {
    contact: [
      { said: "Противник впереди! Огонь!", means: "Enemy ahead! Fire!" },
      { said: "Держать позицию!", means: "Hold the position!" },
    ],
    armour: [{ said: "Танки слева! Гранаты к бою!", means: "Tanks on the left! Grenades ready!" }],
    artillery: [{ said: "Артобстрел! В укрытие!", means: "Shelling! Take cover!" }],
    retreat: [{ said: "Отходим! Ко второй линии!", means: "Falling back! To the second line!" }],
    reinforce: [{ said: "Нужно подкрепление, срочно!", means: "We need reinforcements, urgently!" }],
    air: [{ said: "Воздух! Самолёты!", means: "Air raid! Aircraft!" }],
    wounded: [{ said: "Санитар! Есть раненые!", means: "Medic! We have wounded!" }],
  },
  france: {
    contact: [
      { said: "Contact ennemi ! Feu à volonté !", means: "Enemy contact! Fire at will!" },
      { said: "Tenez la position !", means: "Hold the position!" },
    ],
    armour: [{ said: "Chars sur la gauche !", means: "Tanks on the left!" }],
    artillery: [{ said: "Artillerie ! À couvert !", means: "Artillery! Take cover!" }],
    retreat: [{ said: "Repli ! Sur la deuxième ligne !", means: "Fall back! To the second line!" }],
    reinforce: [{ said: "Il nous faut des renforts, vite !", means: "We need reinforcements, quickly!" }],
    air: [{ said: "Avions ! Tout le monde à couvert !", means: "Aircraft! Everyone take cover!" }],
    wounded: [{ said: "Infirmier ! On a des blessés !", means: "Medic! We have wounded!" }],
  },
  uk: {
    contact: [
      { said: "Enemy in front, rapid fire!", means: "" },
      { said: "Hold your ground, lads!", means: "" },
    ],
    armour: [{ said: "Tanks, left flank! Get the PIAT up!", means: "" }],
    artillery: [{ said: "Incoming! Get your heads down!", means: "" }],
    retreat: [{ said: "Fall back to the second line!", means: "" }],
    reinforce: [{ said: "We need more men up here, sharpish!", means: "" }],
    air: [{ said: "Aircraft! Take cover!", means: "" }],
    wounded: [{ said: "Stretcher bearers! Wounded here!", means: "" }],
  },
  usa: {
    contact: [
      { said: "Contact front! Open up!", means: "" },
      { said: "Hold this line, nobody moves!", means: "" },
    ],
    armour: [{ said: "Tanks on the left! Bazooka up!", means: "" }],
    artillery: [{ said: "Incoming! Hit the dirt!", means: "" }],
    retreat: [{ said: "Pull back! Fall back to the second line!", means: "" }],
    reinforce: [{ said: "We need reinforcements up here now!", means: "" }],
    air: [{ said: "Aircraft! Take cover!", means: "" }],
    wounded: [{ said: "Medic! We got wounded!", means: "" }],
  },
};
