import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/config/balance";
import { Battle, type BattleEvent } from "../src/systems/objectives";

const O = BALANCE.objectives;
const run = (b: Battle, sec: number, men: (id: string, team: 0 | 1) => number) => {
  for (let t = 0; t < sec; t += 0.5) b.update(0.5, (p, team) => men(p.id, team));
};

describe("capture points", () => {
  it("one man takes a neutral point in captureSec; more men go faster", () => {
    const b = new Battle([{ id: "A", name: "A", x: 0, z: 0, r: 20 }]);
    run(b, O.captureSec - 1, (_id, t) => (t === 0 ? 1 : 0));
    expect(b.points[0].owner).toBe(-1);
    run(b, 1.5, (_id, t) => (t === 0 ? 1 : 0));
    expect(b.points[0].owner).toBe(0);
    const c = new Battle([{ id: "A", name: "A", x: 0, z: 0, r: 20 }]);
    run(c, O.captureSec / 2, (_id, t) => (t === 1 ? 4 : 0));
    expect(c.points[0].owner).toBe(1);
  });

  it("an enemy-held point goes neutral first, then flips; contested points freeze", () => {
    const events: BattleEvent[] = [];
    const b = new Battle([{ id: "A", name: "A", x: 0, z: 0, r: 20, owner: 1 }]);
    b.onEvent = (e) => events.push(e);
    run(b, 10, () => 1);
    expect(b.points[0].control).toBe(-1);
    run(b, O.captureSec + 0.5, (_id, t) => (t === 0 ? 1 : 0));
    expect(b.points[0].owner).toBe(-1);
    expect(events.some((e) => e.kind === "neutralised")).toBe(true);
    run(b, O.captureSec + 0.5, (_id, t) => (t === 0 ? 1 : 0));
    expect(b.points[0].owner).toBe(0);
    expect(events.filter((e) => e.kind === "captured")).toHaveLength(1);
  });

  it("holding more points bleeds the enemy's tickets", () => {
    const b = new Battle([
      { id: "A", name: "A", x: 0, z: 0, r: 20, owner: 0 },
      { id: "B", name: "B", x: 0, z: 0, r: 20, owner: 0 },
      { id: "C", name: "C", x: 0, z: 0, r: 20, owner: 1 },
    ]);
    run(b, 100, () => 0);
    expect(b.tickets[0]).toBe(BALANCE.battle.startingTickets);
    expect(b.tickets[1]).toBe(BALANCE.battle.startingTickets - Math.round(100 * O.bleedPerPointPerSec));
  });
});

describe("tickets and the clock", () => {
  it("a side at zero tickets loses", () => {
    const b = new Battle([], 10);
    b.spend(1, 4);
    expect(b.result).toBeNull();
    b.spend(1, 6);
    expect(b.result?.winner).toBe(0);
  });

  it("at time, more points wins; a tie goes to tickets", () => {
    const a = new Battle([{ id: "A", name: "A", x: 0, z: 0, r: 20, owner: 1 }], 300, 5);
    run(a, 6, () => 0);
    expect(a.result?.winner).toBe(1);
    const t = new Battle([], 300, 5);
    t.spend(0, 3);
    run(t, 6, () => 0);
    expect(t.result?.winner).toBe(1);
  });
});
