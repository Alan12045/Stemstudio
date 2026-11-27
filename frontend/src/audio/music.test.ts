import { describe, it, expect } from "vitest";
import { transposeChord, transposeKey, viewOffset } from "./music";
describe("transpose", () => {
  it("chords", () => { expect(transposeChord("C", 2)).toBe("D"); expect(transposeChord("Am", 3)).toBe("Cm"); expect(transposeChord("A#m", -1)).toBe("Am"); expect(transposeChord("B", 1)).toBe("C"); expect(transposeChord("N", 5)).toBe("N"); });
  it("key", () => { expect(transposeKey("D major", 2)).toBe("E major"); expect(transposeKey("C minor", -1)).toBe("B minor"); });
  it("view offset", () => { expect(viewOffset(50, 100, 1, 800)).toBe(0); expect(viewOffset(50, 100, 2, 800)).toBe(400); expect(viewOffset(0, 100, 2, 800)).toBe(0); expect(viewOffset(100, 100, 2, 800)).toBe(800); });
});
