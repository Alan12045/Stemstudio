import { describe, it, expect } from "vitest";
import { transposeChord, transposeKey, viewOffset, diatonicChords } from "./music";
describe("transpose", () => {
  it("chords", () => { expect(transposeChord("C", 2)).toBe("D"); expect(transposeChord("Am", 3)).toBe("Cm"); expect(transposeChord("A#m", -1)).toBe("Am"); expect(transposeChord("B", 1)).toBe("C"); expect(transposeChord("N", 5)).toBe("N"); });
  it("key", () => { expect(transposeKey("D major", 2)).toBe("E major"); expect(transposeKey("C minor", -1)).toBe("B minor"); });
  it("view offset", () => { expect(viewOffset(50, 100, 1, 800)).toBe(0); expect(viewOffset(50, 100, 2, 800)).toBe(400); expect(viewOffset(0, 100, 2, 800)).toBe(0); expect(viewOffset(100, 100, 2, 800)).toBe(800); });  it("diatonic chords", () => {
    expect(diatonicChords("D major").map((c) => c.chord)).toEqual(["D", "Em", "F#m", "G", "A", "Bm", "C#dim"]);
    expect(diatonicChords("A minor").map((c) => c.chord)).toEqual(["Am", "Bdim", "C", "Dm", "Em", "F", "G"]);
    expect(diatonicChords("D major", 2).map((c) => c.chord)[0]).toBe("E");
    expect(transposeChord("C#dim", 1)).toBe("Ddim");
  });
});
import { SARGAM, noteName, chordName, scaleNotes, keyTonicPc, freqToNote, detectPitch } from "./music";
describe("sargam naming", () => {
  it("names relative to Sa", () => {
    expect(noteName(2, "sargam", 2)).toBe("Sa"); expect(noteName(4, "sargam", 2)).toBe("Re"); expect(noteName(3, "sargam", 2)).toBe("re");
    expect(noteName(9, "sargam", 2)).toBe("Pa"); expect(noteName(0, "sargam", 2)).toBe("ni"); expect(noteName(1, "sargam", 2)).toBe("Ni"); expect(noteName(1, "western", 2)).toBe("C#");
    expect(SARGAM).toHaveLength(12);
  });
  it("chords and scale", () => {
    expect(chordName("Em", "sargam", 2)).toBe("Re m"); expect(chordName("G", "sargam", 2)).toBe("Ma"); expect(chordName("C#dim", "sargam", 2)).toBe("Ni dim"); expect(chordName("N", "sargam", 2)).toBe("N"); expect(chordName("Em", "western", 2)).toBe("Em");
    expect(scaleNotes("D major").map((s) => s.sargam)).toEqual(["Sa", "Re", "Ga", "Ma", "Pa", "Dha", "Ni"]);
    expect(scaleNotes("A minor").map((s) => s.western)).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
    expect(scaleNotes("A minor").map((s) => s.sargam)).toEqual(["Sa", "Re", "ga", "Ma", "Pa", "dha", "ni"]);
    expect(keyTonicPc("D major", 2)).toBe(4); expect(keyTonicPc(null)).toBeNull();
  });
});
describe("tuner", () => {
  const tone = (f: number, sr = 44100, n = 4096) => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / sr));
  it("detects tones within 0.5 percent", () => { for (const f of [82.41, 110, 220, 440, 987.77]) { const r = detectPitch(tone(f), 44100)!; expect(r).not.toBeNull(); expect(Math.abs(r.freq / f - 1)).toBeLessThan(0.005); } });
  it("returns null for silence and noise-free quiet input", () => { expect(detectPitch(new Float32Array(4096), 44100)).toBeNull(); });
  it("maps frequency to note and cents", () => {
    expect(freqToNote(440)).toMatchObject({ pc: 9, octave: 4, cents: 0 }); expect(freqToNote(261.63)).toMatchObject({ pc: 0, octave: 4 });
    expect(freqToNote(442).cents).toBe(8); expect(freqToNote(438).cents).toBe(-8); expect(freqToNote(415.3, 415).pc).toBe(9);
  });
});
