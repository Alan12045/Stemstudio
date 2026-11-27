import { useEffect, useRef } from "react";
import { transposeChord, viewOffset } from "../audio/music";
import type { Chord } from "../types/api";

/** Proportional chord timeline. Width scales with 1/tempo (slower = wider), labels transpose with live pitch, playhead stays centred. */
export default function ChordStrip({ chords, dur, tempo, semis, position, onSeek }: { chords: Chord[]; dur: number; tempo: number; semis: number; position: () => number; onSeek: (t: number) => void }) {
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
    <div ref={box} style={{ overflow: "hidden", width: "100%", marginBottom: 12, border: "1px solid var(--border)", borderRadius: 6 }} aria-label={`Chord timeline at ${tempo.toFixed(2)}x speed, transposed ${semis} semitones`} role="group">
      <div ref={inner} style={{ position: "relative", height: 44 }}>
        {chords.map((c, i) => (
          <button key={i} onClick={() => onSeek(c.start_s)} title={`${c.start_s.toFixed(1)}s`} style={{ position: "absolute", top: 0, bottom: 0, left: `${(c.start_s / (dur || 1)) * 100}%`, width: `${((c.end_s - c.start_s) / (dur || 1)) * 100}%`, overflow: "hidden", background: c.chord === "N" ? "#000" : "#15151a", border: "1px solid #3A3A42", color: "#fff", padding: 0, cursor: "pointer", fontWeight: 600 }}>
            {transposeChord(c.chord, semis)}
          </button>))}
        <div ref={head} style={{ position: "absolute", top: 0, bottom: 0, width: 2, background: "#fff", pointerEvents: "none" }} />
      </div>
    </div>);
}
