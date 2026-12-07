import { MAPS } from "../src/data/maps";
import { describe, expect, it } from "vitest";
import { tallyVotes } from "../src/systems/mapVote";

describe("map vote", () => {
  it("most votes wins", () => {
    expect(tallyVotes(["test_range", "normandy", "normandy"])).toBe("normandy");
    expect(tallyVotes(["test_range", "test_range", "normandy"])).toBe("test_range");
  });
  it("ties are broken among the tied maps only", () => {
    expect(tallyVotes(["test_range", "normandy"], () => 0)).not.toBe(tallyVotes(["test_range", "normandy"], () => 0.99));
  });
  it("no votes still picks a map", () => {
    expect(MAPS.map((m) => m.id)).toContain(tallyVotes([]));
  });
});
