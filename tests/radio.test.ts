import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { NATION_IDS } from "../src/data/nations";
import { CHATTER, RADIO_VOICES } from "../src/data/radioVoices";
import { voiceFor } from "../src/audio/voice";
import { EnemyRadio } from "../src/systems/chatter";

describe("radio voices", () => {
  it("every nation has a voice and chatter for every situation", () => {
    for (const n of NATION_IDS) {
      expect(RADIO_VOICES[n].lang).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
      for (const lines of Object.values(CHATTER[n])) expect(lines.length).toBeGreaterThan(0);
    }
  });

  it("picks the exact accent, then the same language, else none", () => {
    const list = [{ lang: "en-US" }, { lang: "de-AT" }, { lang: "en-GB" }];
    expect(voiceFor("en-GB", list)).toBe(2);
    expect(voiceFor("de-DE", list)).toBe(1);
    expect(voiceFor("ru-RU", list)).toBe(-1);
  });

  it("non-English enemy traffic comes with a translation", () => {
    for (const n of ["germany", "ussr", "france"] as const) for (const lines of Object.values(CHATTER[n])) for (const l of lines) expect(l.means.length).toBeGreaterThan(3);
  });
});

describe("enemy radio chatter", () => {
  it("answers events at once, otherwise a routine line now and then, never two close together", () => {
    const r = new EnemyRadio("germany");
    let first = null;
    for (let t = 0; t < BALANCE.chatter.minGapSec + 1 && !first; t++) first = r.update(1, ["artillery"]);
    expect(first?.kind).toBe("artillery");
    expect(r.update(1, ["retreat"])).toBeNull();
    let routine = null;
    for (let t = 0; t < BALANCE.chatter.everySec * 2 && !routine; t++) routine = r.update(1, []);
    expect(routine?.kind).toBe("contact");
  });
});
