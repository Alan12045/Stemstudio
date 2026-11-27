import { describe, it, expect } from "vitest";
import { clickKind, parseGroups, barPos, nearestBeat } from "./metronome";
describe("metronome patterns", () => {
  const k = (a: any, bpb = 4, g = "") => Array.from({ length: bpb }, (_, i) => clickKind(i, a, bpb, g)[0]);
  it("patterns", () => {
    expect(k("downbeat")).toEqual(["a", "n", "n", "n"]); expect(k("equal")).toEqual(["n", "n", "n", "n"]);
    expect(k("half")).toEqual(["a", "n", "m", "n"]); expect(k("backbeat")).toEqual(["a", "m", "n", "m"]);
    expect(k("groups", 7, "3+2+2")).toEqual(["a", "n", "n", "m", "n", "m", "n"]);
    expect(k("groups", 16, "4+4+4+4").filter((x) => x !== "n")).toHaveLength(4);
    expect(k("groups", 7, "3+3")).toEqual(["a", "n", "n", "n", "n", "n", "n"]);   // invalid grouping falls back to downbeat
  });
  it("parse groups", () => { expect(parseGroups("3+2+2", 7)).toEqual([3, 2, 2]); expect(parseGroups("3+2", 7)).toBeNull(); expect(parseGroups("a+b", 2)).toBeNull(); expect(parseGroups("4+0+4", 8)).toBeNull(); });
  it("bar position wraps for negative and large indices", () => { expect(barPos(5, 1, 4)).toBe(0); expect(barPos(0, 1, 4)).toBe(3); expect(barPos(9, 0, 4)).toBe(1); });
  it("nearest beat", () => expect(nearestBeat([0, 0.5, 1, 1.5], 1.2)).toBe(2));
});
