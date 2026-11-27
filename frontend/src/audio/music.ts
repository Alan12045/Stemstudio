const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const idx = (n: string) => SHARP.indexOf(n);
/** Transpose a chord label such as "C#m" or "N" by whole semitones (sharps only, matching the analysis output). */
export function transposeChord(label: string, st: number): string {
  const m = /^([A-G]#?)(m?)$/.exec(label); if (!m || !st) return label;
  return SHARP[(((idx(m[1]) + st) % 12) + 12) % 12] + m[2];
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
