import { useEffect, useRef } from "react";
import { viewOffset } from "../audio/music";
import type { Section } from "../types/api";

const HUES: Record<string, string> = { Intro: "#60A5FA", Outro: "#60A5FA", Chorus: "#3DDC97", Verse: "#FBBF24" };
const colorOf = (l: string) => HUES[l.split(" ")[0]] ?? "#9CA3AF";

/** Clickable song sections on the same scaled timeline as the waveforms. Estimates only: the names are guesses. */
export default function SectionBar({ sections, dur, tempo, position, onSeek, onLoop, note }: { sections: Section[]; dur: number; tempo: number; position: () => number; onSeek: (t: number) => void; onLoop: (s: Section) => void; note?: string }) {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), cur = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0; const scale = 1 / tempo;
    const tick = () => {
      const vw = box.current!.clientWidth, w = vw * scale, p = position();
      inner.current!.style.width = w + "px"; inner.current!.style.transform = `translateX(${-viewOffset(p, dur, scale, vw)}px)`;
      head.current!.style.left = (dur ? (p / dur) * w : 0) + "px";
      const s = sections.find((x) => p >= x.start_s && p < x.end_s); if (cur.current) cur.current.textContent = s ? s.label : "";
      raf = requestAnimationFrame(tick);
    };
    tick(); return () => cancelAnimationFrame(raf);
  }, [tempo, dur, position, sections]);
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="row" style={{ marginBottom: 6 }}>
        <span className="eyebrow">Song sections</span>
        <span className="chip warn" title={note ?? "Estimated from repetition and loudness"}>estimated</span>
        <span className="strip-sub" aria-live="polite">Now: <b ref={cur} /></span>
        <span className="grow" />
        <span className="strip-sub">click to jump, double-click to loop a section</span>
      </div>
      <div ref={box} className="wavebox" style={{ overflow: "hidden" }} role="group" aria-label="Song sections (estimated)">
        <div ref={inner} style={{ position: "relative", height: 34 }}>
          {sections.map((s, i) => (
            <button key={i} onClick={() => onSeek(s.start_s)} onDoubleClick={() => onLoop(s)} title={`${s.label}, ${s.start_s.toFixed(0)}s to ${s.end_s.toFixed(0)}s (estimated)`} aria-label={`${s.label} section, starts at ${s.start_s.toFixed(0)} seconds`}
              style={{ position: "absolute", top: 3, bottom: 3, left: `calc(${(s.start_s / (dur || 1)) * 100}% + 1px)`, width: `calc(${((s.end_s - s.start_s) / (dur || 1)) * 100}% - 2px)`, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", background: colorOf(s.label) + "26", border: `1px solid ${colorOf(s.label)}88`, borderRadius: 7, color: "var(--text)", fontSize: 12, fontWeight: 600, cursor: "pointer", padding: "0 6px", textAlign: "left" }}>
              {s.label}</button>))}
          <div ref={head} style={{ position: "absolute", top: 0, bottom: 0, width: 2, background: "var(--accent)", pointerEvents: "none" }} />
        </div>
      </div>
    </div>);
}
