import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { GENERALS } from "../src/data/generals";
import { GeneralOrders, type BattleSnapshot } from "../src/systems/generalOrders";

const snap = (owners: number[], extra: Partial<BattleSnapshot> = {}): BattleSnapshot => ({
  points: owners.map((owner, i) => ({ name: `Point ${"ABC"[i]}`, owner, contested: false })),
  tickets: [1, 1],
  enemyArmour: 0,
  enemyAir: 0,
  ourGeneralAlive: true,
  enemyGeneralAlive: true,
  ...extra,
});

describe("the general's shouted orders", () => {
  it("opens with an order naming an objective to take, signed by the nation's general", () => {
    const g = new GeneralOrders("usa");
    const o = g.update(1, snap([0, 1, 1]))!;
    expect(o.text).toContain("Point B");
    expect(o.name).toBe(GENERALS.usa.name);
  });

  it("shouts when an objective is lost, and not again straight away", () => {
    const g = new GeneralOrders("uk");
    g.update(1, snap([0, 1, 1]));
    expect(g.update(1, snap([0, 1, 1]))).toBeNull();
    // Past the minimum gap, point A falls.
    for (let t = 0; t < BALANCE.generals.minGapSec; t++) g.update(1, snap([0, 1, 1]));
    const o = g.update(1, snap([1, 1, 1]));
    expect(o?.text).toContain("Point A");
  });

  it("stays silent once he is dead", () => {
    const g = new GeneralOrders("ussr");
    expect(g.update(1, snap([0, 1], { ourGeneralAlive: false }))).toBeNull();
  });

  it("gives a standing order when nothing happens for a while", () => {
    const g = new GeneralOrders("france");
    g.update(1, snap([0, 1]));
    let got = null;
    for (let t = 0; t <= BALANCE.generals.standingOrderSec + 1 && !got; t++) got = g.update(1, snap([0, 1]));
    expect(got).not.toBeNull();
  });
});
