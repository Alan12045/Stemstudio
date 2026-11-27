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
