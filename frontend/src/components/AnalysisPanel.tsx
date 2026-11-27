import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import type { Analysis } from "../types/api";
import ChordStrip from "./ChordStrip";
import { transposeChord, transposeKey } from "../audio/music";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const CHORDS = ["N", ...NOTES, ...NOTES.map((n) => n + "m")];

export default function AnalysisPanel({ pid, vid, a, pos, onSeek, canRun, running, onRun, tempo = 1, semis = 0, dur = 0, position }: { pid: string; vid: string; a: Analysis | null; pos: number; onSeek: (t: number) => void; canRun: boolean; running: boolean; onRun: () => void; tempo?: number; semis?: number; dur?: number; position?: () => number }) {
  const qc = useQueryClient(); const [err, setErr] = useState(""); const [bpm, setBpm] = useState("");
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patchAnalysis(pid, vid, { expected_revision: a?.revision ?? 0, ...body }),
    onSuccess: () => { setErr(""); qc.invalidateQueries({ queryKey: ["version", pid] }); },
    onError: (e: Error) => setErr(e.message),
  });
  if (!a) return (<div><p className="muted">No analysis yet for this version. Tempo, key and chords are estimated from the mixture (heuristics, accuracy not guaranteed).</p>
    <button className="btn primary" disabled={!canRun || running} onClick={onRun}>{running ? "Analysing..." : "Analyse tempo, key and chords"}</button></div>);
  const man = (f: string) => a.manual_fields.includes(f) ? <span className="badge" title="Corrected by you; re-analysis will not overwrite it">edited</span> : null;
  const cur = a.chords.findIndex((c) => pos >= c.start_s && pos < c.end_s);
  return (
    <div>
      {(tempo !== 1 || semis !== 0) && a.bpm && <p className="ok" aria-live="polite">Live: {(a.bpm * tempo).toFixed(1)} BPM{semis ? `, key ${a.key ? transposeKey(a.key.label, semis) : "?"} (${semis > 0 ? "+" : ""}${semis} st)` : ""}. Values below are the original song.</p>}
      {position && <ChordStrip chords={a.chords} dur={dur} tempo={tempo} semis={semis} position={position} onSeek={onSeek} />}
      <div className="row" style={{ marginBottom: 12 }}>
        <label>BPM {man("bpm")} <input type="text" inputMode="decimal" style={{ width: 80 }} value={bpm || (a.bpm ?? "")} onChange={(e) => setBpm(e.target.value)}
          onBlur={() => { const v = parseFloat(bpm); if (bpm && v > 20 && v < 400 && v !== a.bpm) save.mutate({ bpm: v }); setBpm(""); }} aria-label="Tempo in BPM" /></label>
        <span className="muted">confidence {a.bpm_confidence?.toFixed(2)}{a.manual_fields.includes("bpm") ? "" : " (beat regularity)"}. Half or double tempo is a common error: edit if it feels wrong.</span>
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <label>Key {man("key")} <select value={a.key?.label ?? ""} onChange={(e) => { const [tonic, mode] = e.target.value.split(" "); save.mutate({ key: { tonic, mode, label: e.target.value } }); }} aria-label="Musical key">
          {a.key && !NOTES.some((n) => ["major", "minor"].some((m) => `${n} ${m}` === a.key!.label)) && <option>{a.key.label}</option>}
          {NOTES.flatMap((n) => ["major", "minor"].map((m) => <option key={n + m}>{`${n} ${m}`}</option>))}</select></label>
        {a.key?.margin !== undefined && a.key.margin < 0.06 && !a.key.manual && <span className="warn">low confidence: close to a neighbouring key</span>}
      </div>
      <h3 style={{ marginBottom: 4 }}>Chords {man("chords")}</h3>
      <p className="muted">Estimated per beat from the mixture. Click a chord to jump to it; change the label if it is wrong. "N" means no clear chord.</p>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", maxHeight: 220, overflowY: "auto" }}>
        {a.chords.map((c, i) => (
          <div key={i} style={{ border: `1px solid ${i === cur ? "var(--accent)" : "var(--border)"}`, borderRadius: 6, padding: 4, background: i === cur ? "rgba(255,255,255,.18)" : "transparent" }}>
            <button className="btn" style={{ width: "100%", padding: 2 }} onClick={() => onSeek(c.start_s)} aria-label={`Jump to ${c.chord} at ${c.start_s.toFixed(1)} seconds`}>{c.start_s.toFixed(1)}s</button>
            <select value={c.chord} aria-label={`Chord at ${c.start_s.toFixed(1)} seconds`} style={{ width: "100%", background: "var(--bg)" }} onChange={(e) => save.mutate({ chords: a.chords.map((x, k) => k === i ? { ...x, chord: e.target.value, confidence: 1 } : x) })}>
              {CHORDS.map((n) => <option key={n}>{n}</option>)}</select>
          </div>))}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="muted" style={{ marginTop: 12 }}>{a.meta.method}</p>
      <button className="btn" disabled={!canRun || running} onClick={onRun}>{running ? "Analysing..." : "Re-run analysis (keeps your edits)"}</button>
      <p className="muted">Lyrics: not available in this build.</p>
    </div>);
}
