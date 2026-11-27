const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const idx = (n: string) => SHARP.indexOf(n);
/** Transpose a chord label such as "C#m" or "N" by whole semitones (sharps only, matching the analysis output). */
export function transposeChord(label: string, st: number): string {
  const m = /^([A-G]#?)(m|dim)?$/.exec(label); if (!m || !st) return label;
  return SHARP[(((idx(m[1]) + st) % 12) + 12) % 12] + (m[2] ?? "");
}
export function transposeKey(label: string, st: number): string {
  const [n, mode] = label.split(" "); if (idx(n) < 0 || !st) return label;
  return `${SHARP[(((idx(n) + st) % 12) + 12) % 12]} ${mode}`;
}
/** Horizontal scroll offset (px) that keeps the playhead centred when the scaled timeline is wider than its viewport. */
export function viewOffset(pos: number, dur: number, scale: number, viewW: number): number {
  const full = viewW * scale; if (full <= viewW || !dur) return 0;
  return Math.max(0, Math.min(full - viewW, (pos / dur) * full - viewW / 2));
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MAJOR_Q = ["", "m", "m", "", "", "m", "dim"];
const MINOR = [0, 2, 3, 5, 7, 8, 10], MINOR_Q = ["m", "dim", "", "m", "m", "", ""];
const ROMAN_MAJ = ["I", "ii", "iii", "IV", "V", "vi", "vii\u00b0"], ROMAN_MIN = ["i", "ii\u00b0", "III", "iv", "v", "VI", "VII"];
/** The seven diatonic triads of a key label such as "D major" or "A minor" (natural minor), with roman numerals. */
export function diatonicChords(key: string, st = 0): { chord: string; roman: string }[] {
  const [n, mode] = key.split(" "); const r = idx(n); if (r < 0 || (mode !== "major" && mode !== "minor")) return [];
  const maj = mode === "major", iv = maj ? MAJOR : MINOR, q = maj ? MAJOR_Q : MINOR_Q, rn = maj ? ROMAN_MAJ : ROMAN_MIN;
  return iv.map((d, i) => ({ chord: SHARP[(((r + d + st) % 12) + 12) % 12] + q[i], roman: rn[i] }));
}

// ---- note naming: Western (C D E) or Sargam (Sa Re Ga). Naming only: no raga or taal is ever inferred. ----
export type Notation = "western" | "sargam";
/** Hindustani swara names for the 12 semitones above Sa: lowercase = komal (flat), Ma' = tivra (sharp) Ma. */
export const SARGAM = ["Sa", "re", "Re", "ga", "Ga", "Ma", "Ma\u2032", "Pa", "dha", "Dha", "ni", "Ni"];
export const pcOf = (note: string) => idx(note);
export const westernName = (pc: number) => SHARP[((pc % 12) + 12) % 12];
/** Name a pitch class (0 = C) in the chosen notation. `saPc` is the pitch class that is Sa; sargam names are relative to it. */
export function noteName(pc: number, notation: Notation, saPc: number): string {
  return notation === "western" ? westernName(pc) : SARGAM[(((pc - saPc) % 12) + 12) % 12];
}
/** Tonic pitch class of a key label such as "D major" after a live transpose, or null. */
export function keyTonicPc(key: string | null | undefined, st = 0): number | null {
  if (!key) return null; const r = idx(key.split(" ")[0]); return r < 0 ? null : (((r + st) % 12) + 12) % 12;
}
/** Chord label (already in Western form, e.g. "C#m") shown in the chosen notation; "N" passes through. */
export function chordName(label: string, notation: Notation, saPc: number): string {
  if (notation === "western") return label;
  const m = /^([A-G]#?)(m|dim)?$/.exec(label); if (!m) return label;
  return SARGAM[(((idx(m[1]) - saPc) % 12) + 12) % 12] + (m[2] ? ` ${m[2]}` : "");
}
/** The seven scale tones of a key (natural minor for minor), each as {pc, western, sargam}. Naming only. */
export function scaleNotes(key: string, st = 0): { pc: number; western: string; sargam: string }[] {
  const [n, mode] = key.split(" "); const r = idx(n); if (r < 0 || (mode !== "major" && mode !== "minor")) return [];
  return (mode === "major" ? MAJOR : MINOR).map((d) => { const pc = (((r + d + st) % 12) + 12) % 12; return { pc, western: SHARP[pc], sargam: SARGAM[d] }; });
}

// ---- tuner ----
/** Frequency to nearest note: MIDI number, pitch class, octave, cents off (-50..50). */
export function freqToNote(freq: number, a4 = 440) {
  const midi = 69 + 12 * Math.log2(freq / a4), n = Math.round(midi);
  return { midi: n, pc: ((n % 12) + 12) % 12, octave: Math.floor(n / 12) - 1, cents: Math.round((midi - n) * 100) };
}
/** YIN pitch detector (de Cheveigne and Kawahara 2002). Returns null when the signal is too quiet or not clearly periodic. */
export function detectPitch(buf: Float32Array, sr: number, fmin = 55, fmax = 1400): { freq: number; clarity: number } | null {
  let e = 0; for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
  if (Math.sqrt(e / buf.length) < 0.01) return null;
  const tauMax = Math.min(Math.floor(sr / fmin), Math.floor(buf.length / 2) - 1), tauMin = Math.max(2, Math.floor(sr / fmax));
  const W = buf.length - tauMax, d = new Float32Array(tauMax + 1), c = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) { let s = 0; for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; } d[tau] = s; }
  let run = 0; c[0] = 1; for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; c[tau] = run > 0 ? (d[tau] * tau) / run : 1; }
  let tau = -1;
  for (let t = tauMin; t < tauMax; t++) { if (c[t] < 0.12) { while (t + 1 < tauMax && c[t + 1] < c[t]) t++; tau = t; break; } }
  if (tau < 0) return null;
  const a = c[tau - 1] ?? c[tau], b = c[tau], g = c[tau + 1] ?? c[tau], den = a + g - 2 * b;
  const better = den !== 0 ? tau + (a - g) / (2 * den) : tau;       // parabolic interpolation
  return { freq: sr / better, clarity: 1 - c[tau] };
}
