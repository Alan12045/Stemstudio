import { describe, it, expect } from "vitest";
import { audibleSet } from "./audibility";
describe("mute/solo", () => {
  const m = (mute = false, solo = false) => ({ gain: 1, pan: 0, mute, solo });
  it("mute silences a track", () => expect(audibleSet({ a: m(true), b: m() })).toEqual(["b"]));
  it("solo wins over mute and silences the others", () => expect(audibleSet({ a: m(true, true), b: m(), c: m(false, true) })).toEqual(["a", "c"]));
  it("no solo, no mute -> all", () => expect(audibleSet({ a: m(), b: m() })).toEqual(["a", "b"]));
});
