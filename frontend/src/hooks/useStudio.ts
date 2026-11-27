import { create } from "zustand";
import type { Mix, TrackMix } from "../types/api";
interface S { mix: Mix | null; revision: number; dirty: boolean; setServer: (m: Mix, r: number) => void; setTrack: (id: string, p: Partial<TrackMix>) => void; setMaster: (g: number) => void; saved: (r: number) => void }
export const useStudio = create<S>((set) => ({
  mix: null, revision: 0, dirty: false,
  setServer: (mix, revision) => set({ mix, revision, dirty: false }),
  setTrack: (id, p) => set((s) => s.mix ? ({ mix: { ...s.mix, tracks: { ...s.mix.tracks, [id]: { ...s.mix.tracks[id], ...p } } }, dirty: true }) : s),
  setMaster: (g) => set((s) => s.mix ? ({ mix: { ...s.mix, master_gain: g }, dirty: true }) : s),
  saved: (revision) => set({ revision, dirty: false }),
}));
