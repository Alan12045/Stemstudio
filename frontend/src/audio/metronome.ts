export type Accent = "downbeat" | "equal" | "half" | "backbeat" | "groups";
export type ClickKind = "accent" | "medium" | "normal";
export interface MetSettings { bpb: number; accent: Accent; groups: string; sub: boolean; volume: number; countInBars: 0 | 1 | 2; downbeatIdx: number }
export const DEFAULT_MET: MetSettings = { bpb: 4, accent: "downbeat", groups: "", sub: false, volume: 0.6, countInBars: 0, downbeatIdx: 0 };
export const ACCENTS: { id: Accent; label: string }[] = [
  { id: "downbeat", label: "Accent beat 1" }, { id: "equal", label: "All beats equal" }, { id: "half", label: "Beats 1 and 3 (4 beats)" },
  { id: "backbeat", label: "Backbeat (2 and 4)" }, { id: "groups", label: "Custom groups, e.g. 4+4+4+4" }];

/** "3+2+2" -> [3,2,2]. Returns null unless every part is a positive integer and the parts add up to `bpb`. */
export function parseGroups(s: string, bpb: number): number[] | null {
  const parts = s.split("+").map((x) => x.trim()); if (parts.some((x) => !/^\d+$/.test(x) || +x < 1)) return null;
  const g = parts.map(Number); return g.reduce((a, b) => a + b, 0) === bpb ? g : null;
}
/** Which click to play at a position inside the bar (0 = first beat of the bar). */
export function clickKind(pos: number, accent: Accent, bpb: number, groups: string): ClickKind {
  if (accent === "equal") return "normal";
  if (accent === "half") return pos === 0 ? "accent" : bpb >= 4 && pos === Math.floor(bpb / 2) ? "medium" : "normal";
  if (accent === "backbeat") return pos === 0 ? "accent" : pos % 2 === 1 ? "medium" : "normal";
  if (accent === "groups") {
    const g = parseGroups(groups, bpb); if (!g) return pos === 0 ? "accent" : "normal";
    let s = 0; for (const n of g) { if (pos === s) return s === 0 ? "accent" : "medium"; s += n; } return "normal";
  }
  return pos === 0 ? "accent" : "normal";
}
export const barPos = (beatIdx: number, downbeatIdx: number, bpb: number) => (((beatIdx - downbeatIdx) % bpb) + bpb) % bpb;
/** Index of the beat nearest to a song position. */
export function nearestBeat(beats: number[], t: number): number {
  let best = 0; for (let i = 1; i < beats.length; i++) if (Math.abs(beats[i] - t) < Math.abs(beats[best] - t)) best = i; return best;
}
