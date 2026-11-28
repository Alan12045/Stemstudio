import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import type { Analysis } from "../types/api";

const LANGS: [string, string][] = [["", "Auto-detect"], ["en", "English"], ["hi", "Hindi"], ["ml", "Malayalam"], ["ta", "Tamil"], ["te", "Telugu"], ["kn", "Kannada"], ["bn", "Bengali"], ["pa", "Punjabi"], ["mr", "Marathi"], ["gu", "Gujarati"], ["ur", "Urdu"], ["es", "Spanish"], ["fr", "French"]];
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

/** Lyrics from a Whisper transcription of the separated vocals. Machine output: each line keeps the model's own confidence and
 *  low-confidence lines are marked, never hidden. Lines can be corrected by hand and survive re-transcription. */
export default function Lyrics({ pid, vid, a, pos, onSeek, canRun, running, hasVocals }: { pid: string; vid: string; a: Analysis | null; pos: number; onSeek: (t: number) => void; canRun: boolean; running: boolean; hasVocals: boolean }) {
  const qc = useQueryClient(); const [lang, setLang] = useState(""); const [err, setErr] = useState(""); const [edit, setEdit] = useState<number | null>(null); const [draft, setDraft] = useState("");
  const lines = a?.lyrics ?? []; const info = a?.meta?.lyrics_info as Record<string, any> | undefined; const manual = a?.manual_fields.includes("lyrics");
  const cur = lines.findIndex((l) => pos >= l.start_s && pos < l.end_s);
  const box = useRef<HTMLDivElement>(null); const [follow, setFollow] = useState(true);
  useEffect(() => { if (!follow || cur < 0) return; (box.current?.querySelector(`[data-i="${cur}"]`) as HTMLElement | null)?.scrollIntoView({ block: "nearest" }); }, [cur, follow]);
  const run = useMutation({ mutationFn: () => api.startJob(pid, "lyrics", undefined, lang || undefined), onSuccess: () => { setErr(""); qc.invalidateQueries({ queryKey: ["project", pid] }); }, onError: (e: Error) => setErr(e.message) });
  const save = useMutation({ mutationFn: (lyrics: unknown[]) => api.patchAnalysis(pid, vid, { expected_revision: a?.revision ?? 0, lyrics }),
    onSuccess: () => { setErr(""); setEdit(null); qc.invalidateQueries({ queryKey: ["version", pid] }); }, onError: (e: Error) => setErr(e.message) });
  const commit = (i: number) => { const t = draft.trim(); if (t === lines[i].text) { setEdit(null); return; } save.mutate(lines.map((l, k) => (k === i ? { ...l, text: t, low_confidence: false, edited: true } : l)).filter((l) => l.text)); };

  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>Transcribed from the separated vocals with Whisper. It is a machine transcription: it can be wrong, especially for Indian languages, sung words and heavy backing. Check it against the song.</p>
      <div className="row" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
        <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>Language
          <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Lyrics language">{LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
        <button className="btn primary sm" disabled={!canRun || running || !hasVocals || run.isPending} onClick={() => run.mutate()}>{running ? "Working..." : lines.length ? "Transcribe again" : "Transcribe lyrics"}</button>
      </div>
      {!hasVocals && <p className="warn strip-sub">This version has no vocals stem. Run Quick 2, Quick 4 or Adaptive first.</p>}
      {lines.length > 0 && manual && <p className="strip-sub">Contains your corrections. Transcribing again will not overwrite them.</p>}
      {info && (
        <div className="row" style={{ flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <span className="chip">{info.forced_language ? "language set to" : "detected"} {info.language}{!info.forced_language && typeof info.language_probability === "number" ? ` (${Math.round(info.language_probability * 100)}%)` : ""}</span>
          <span className="chip">model {info.model}</span>
          {info.low_confidence_lines > 0 && <span className="chip warn">{info.low_confidence_lines} of {info.lines} lines low confidence</span>}
          {!info.forced_language && info.language_probability < 0.6 && <span className="chip warn" title="Try choosing the language yourself">language unsure</span>}
        </div>)}
      {lines.length === 0 ? <p className="muted">{info ? "No sung words were found in the vocals stem." : "No lyrics yet."}</p> : (
        <>
          <label className="toggle" style={{ marginBottom: 8 }}><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />Follow playback</label>
          <div ref={box} className="lyrics" role="list" aria-label="Lyrics">
            {lines.map((l, i) => (
              <div key={i} data-i={i} role="listitem" className={`lyric${i === cur ? " cur" : ""}${l.low_confidence ? " low" : ""}`}>
                <button className="lt" onClick={() => onSeek(l.start_s)} aria-label={`Jump to ${fmt(l.start_s)}`}>{fmt(l.start_s)}</button>
                {edit === i ? (
                  <input type="text" autoFocus value={draft} aria-label={`Edit line at ${fmt(l.start_s)}`} onChange={(e) => setDraft(e.target.value)} onBlur={() => commit(i)}
                    onKeyDown={(e) => { if (e.key === "Enter") commit(i); if (e.key === "Escape") setEdit(null); }} style={{ flex: 1 }} />
                ) : (
                  <span className="tx" onDoubleClick={() => { setEdit(i); setDraft(l.text); }} title="Double-click to correct this line">{l.text}{l.low_confidence ? <em className="strip-sub" title="The model was not confident about this line"> (low confidence)</em> : null}</span>)}
              </div>))}
          </div>
          <p className="strip-sub">Double-click a line to correct it.</p>
        </>)}
      {err && <p className="err" role="alert">{err}</p>}
    </div>);
}
