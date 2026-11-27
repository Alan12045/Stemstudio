import type { TrackMix } from "../types/api";
export function audibleSet(tracks: Record<string, TrackMix>): string[] {
  const anySolo = Object.values(tracks).some((t) => t.solo);
  return Object.entries(tracks).filter(([, t]) => (anySolo ? t.solo : !t.mute)).map(([id]) => id);
}
