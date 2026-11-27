import { useEffect, useRef } from "react";
import { transposeChord, viewOffset, chordName, type Notation } from "../audio/music";
import type { Chord } from "../types/api";

/** Proportional chord timeline. Width scales with 1/tempo (slower = wider), labels transpose with live pitch, playhead stays centred. */
export default function ChordStrip({ chords, dur, tempo, semis, position, onSeek, notation = "western", saPc = 0 }: { notation?: Notation; saPc?: number; chords: Chord[]; dur: number; tempo: number; semis: number; position: () => number; onSeek: (t: number) => void }) {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0; const scale = 1 / tempo;
    const tick = () => {
      const vw = box.current!.clientWidth, w = vw * scale, p = position();
      inner.current!.style.width = w + "px"; inner.current!.style.transform = `translateX(${-viewOffset(p, dur, scale, vw)}px)`;
      head.current!.style.left = (dur ? (p / dur) * w : 0) + "px"; raf = requestAnimationFrame(tick);
    };
    tick(); return () => cancelAnimationFrame(raf);
  }, [tempo, dur, position]);
  return (
    <div ref={box} style={{ overflow: "hidden", width: "100%", marginBottom: 16, border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg2)" }} aria-label={`Chord timeline at ${tempo.toFixed(2)}x speed, transposed ${semis} semitones`} role="group">
      <div ref={inner} style={{ position: "relative", height: 52 }}>
        {chords.map((c, i) => (
          <button key={i} onClick={() => onSeek(c.start_s)} title={`${c.start_s.toFixed(1)}s`} style={{ position: "absolute", top: 4, bottom: 4, left: `calc(${(c.start_s / (dur || 1)) * 100}% + 2px)`, width: `calc(${((c.end_s - c.start_s) / (dur || 1)) * 100}% - 4px)`, overflow: "hidden", background: c.chord === "N" ? "transparent" : "var(--surface3)", border: "1px solid var(--border2)", borderRadius: 8, color: c.chord === "N" ? "var(--faint)" : "var(--text)", padding: 0, cursor: "pointer", fontWeight: 650, whiteSpace: "nowrap", textOverflow: "clip", fontSize: 13 }}>
            {chordName(transposeChord(c.chord, semis), notation, saPc)}
          </button>))}
        <div ref={head} style={{ position: "absolute", top: 0, bottom: 0, width: 2, background: "var(--accent)", pointerEvents: "none" }} />
      </div>
    </div>);
}
