import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { CAMPAIGN } from "../src/data/campaign";
import { awardMedals, MEDALS, type MedalStats } from "../src/data/medals";
import { applyBattle, currentStage, newCampaign, ticketFraction } from "../src/systems/campaign";
import { AirfieldDefense, EscortMission } from "../src/systems/missions";

const A = BALANCE.missions.airfield;
const E = BALANCE.missions.escort;

describe("defend the airfield", () => {
  const quiet = { enemiesAtField: 0, friendsAtField: 6, paratroopersLeft: 0 };

  it("sends every wave, more transports as it goes, then wins once the paratroopers are gone", () => {
    const m = new AirfieldDefense();
    const sent: number[] = [];
    for (let t = 0; t < A.firstSec + A.intervalSec * A.waves && !m.result; t += 1) {
      const n = m.update(1, { ...quiet, paratroopersLeft: 5 });
      if (n) sent.push(n);
    }
    expect(sent.length).toBe(A.waves);
    expect(sent[sent.length - 1]).toBeGreaterThan(sent[0]);
    expect(m.result).toBeNull();
    m.update(1, quiet);
    expect(m.result?.won).toBe(true);
  });

  it("is lost when the enemy outnumbers the defenders at the field for long enough", () => {
    const m = new AirfieldDefense();
    for (let t = 0; t < A.overrunSec + 1 && !m.result; t++) m.update(1, { enemiesAtField: A.overrunCount + 2, friendsAtField: 2, paratroopersLeft: 10 });
    expect(m.result?.won).toBe(false);
  });

  it("a few enemies that don't outnumber the defenders don't overrun it", () => {
    const m = new AirfieldDefense();
    for (let t = 0; t < 60; t++) m.update(1, { enemiesAtField: A.overrunCount, friendsAtField: A.overrunCount + 1, paratroopersLeft: 10 });
    expect(m.result).toBeNull();
  });
});

describe("bomber escort", () => {
  it("launches the bombers, sends fighters after them, and wins when the bombs are away", () => {
    const m = new EscortMission();
    let launched = false;
    let interceptors = 0;
    for (let t = 0; t < E.raidAtSec + 1; t++) launched ||= m.update(1, null).launch;
    expect(launched).toBe(true);
    for (let t = 0; t < E.firstInterceptSec + E.interceptEverySec * E.interceptWaves; t++) interceptors += m.update(1, { alive: 3, total: 3, dropped: false, home: false }).intercept;
    expect(interceptors).toBeGreaterThanOrEqual(E.interceptors * E.interceptWaves);
    m.update(1, { alive: 2, total: 3, dropped: true, home: true });
    expect(m.result?.won).toBe(true);
  });

  it("fails when every bomber is shot down", () => {
    const m = new EscortMission();
    for (let t = 0; t < E.raidAtSec + 1; t++) m.update(1, null);
    m.update(1, { alive: 0, total: 3, dropped: false, home: false });
    expect(m.result?.won).toBe(false);
  });
});

describe("the campaign", () => {
  it("goes Normandy, France, the Ardennes; a win moves on, a defeat repeats", () => {
    expect(CAMPAIGN.map((s) => s.map)).toEqual(["normandy", "france", "ardennes"]);
    let c = newCampaign("usa");
    c = applyBattle(c, { won: false, kills: 3, squadLosses: 1, friendlyLosses: 20 });
    expect(currentStage(c).map).toBe("normandy");
    c = applyBattle(c, { won: true, kills: 5, squadLosses: 0, friendlyLosses: 10 });
    expect(currentStage(c).map).toBe("france");
    c = applyBattle(c, { won: true, kills: 5, squadLosses: 0, friendlyLosses: 10 });
    c = applyBattle(c, { won: true, kills: 5, squadLosses: 0, friendlyLosses: 10, medals: ["campaign"] });
    expect(c.done).toBe(true);
    expect(c.kills).toBe(18);
    expect(c.medals).toContain("campaign");
  });

  it("carries losses over: fewer men in the squad, thinner reinforcements, a replacement per win", () => {
    const C = BALANCE.campaign;
    let c = newCampaign("uk");
    c = applyBattle(c, { won: false, kills: 0, squadLosses: 3, friendlyLosses: 50 });
    expect(c.squad).toBe(C.squadMax - 3);
    expect(ticketFraction(c)).toBeLessThan(1);
    c = applyBattle(c, { won: true, kills: 0, squadLosses: 0, friendlyLosses: 0 });
    expect(c.squad).toBe(C.squadMax - 3 + C.replacementsPerWin);
    c = applyBattle(c, { won: false, kills: 0, squadLosses: 99, friendlyLosses: 9999 });
    expect(c.squad).toBe(C.squadMin);
    expect(ticketFraction(c)).toBe(C.minTicketFraction);
  });
});

describe("medals", () => {
  const base: MedalStats = { won: false, mode: "battle", kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0, aircraftKills: 0, vehicleKills: 0, buildingsDown: 0, patched: 0, timesWounded: 0, killedGeneral: false, squadLosses: 1, campaignDone: false };

  it("a quiet defeat earns nothing", () => {
    expect(awardMedals(base)).toEqual([]);
  });

  it("each is earned by its own deed", () => {
    expect(awardMedals({ ...base, won: true, kills: 20 })).toContain("valour");
    expect(awardMedals({ ...base, headshots: 6, shotsFired: 10, shotsHit: 5 })).toContain("marksman");
    expect(awardMedals({ ...base, aircraftKills: 5 })).toContain("ace");
    expect(awardMedals({ ...base, won: true, mode: "airfield" })).toContain("airfield");
    expect(awardMedals({ ...base, won: true, squadLosses: 0 })).toContain("unbroken");
    expect(awardMedals({ ...base, killedGeneral: true })).toContain("headhunter");
  });

  it("every medal has a name, a reason and a ribbon", () => {
    for (const m of MEDALS) {
      expect(m.name.length).toBeGreaterThan(3);
      expect(m.why.length).toBeGreaterThan(3);
      expect(m.ribbon.length).toBeGreaterThanOrEqual(3);
    }
  });
});
