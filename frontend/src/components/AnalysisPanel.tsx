import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import type { Analysis } from "../types/api";
import ChordStrip from "./ChordStrip";
import { diatonicChords, transposeChord, transposeKey, chordName, scaleNotes, noteName, keyTonicPc, type Notation } from "../audio/music";
import NotationSwitch from "./NotationSwitch";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const CHORDS = ["N", ...NOTES, ...NOTES.map((n) => n + "m")];

export default function AnalysisPanel({ pid, vid, a, pos, onSeek, canRun, running, onRun, tempo = 1, semis = 0, dur = 0, position, notation, onNotation, sa, onSa, saPc }: { notation: Notation; onNotation: (n: Notation) => void; sa: number | null; onSa: (v: number | null) => void; saPc: number; pid: string; vid: string; a: Analysis | null; pos: number; onSeek: (t: number) => void; canRun: boolean; running: boolean; onRun: () => void; tempo?: number; semis?: number; dur?: number; position?: () => number }) {
  const qc = useQueryClient(); const [err, setErr] = useState(""); const [bpm, setBpm] = useState("");
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patchAnalysis(pid, vid, { expected_revision: a?.revision ?? 0, ...body }),
    onSuccess: () => { setErr(""); qc.invalidateQueries({ queryKey: ["version", pid] }); },
    onError: (e: Error) => setErr(e.message),
  });
  if (!a) return (<div><p className="muted" style={{ marginTop: 0 }}>No analysis yet for this version. Tempo, key and chords are estimated from the mixture (heuristics, accuracy not guaranteed).</p>
    <button className="btn primary" disabled={!canRun || running} onClick={onRun}>{running ? "Analysing..." : "Analyse tempo, key and chords"}</button></div>);
  const man = (f: string) => a.manual_fields.includes(f) ? <span className="chip" title="Corrected by you; re-analysis will not overwrite it">edited</span> : null;
  const cur = a.chords.findIndex((c) => pos >= c.start_s && pos < c.end_s);
  const liveKey = a.key ? transposeKey(a.key.label, semis) : null;
  const scale = liveKey ? diatonicChords(liveKey) : [];
  const notes = liveKey ? scaleNotes(liveKey) : [];
  const nm = (c: string) => chordName(c, notation, saPc);
  const playing = cur >= 0 ? transposeChord(a.chords[cur].chord, semis) : "";
  return (
    <div>
      {a.bpm && (
        <div className="row" style={{ marginBottom: 16, gap: 12 }}>
          <div className="chordcell" style={{ flex: 1, padding: 12 }}><div className="eyebrow">Tempo</div><div style={{ fontSize: 24, fontWeight: 700 }}>{(a.bpm * tempo).toFixed(tempo === 1 ? 0 : 1)} <span className="muted" style={{ fontSize: 13, fontWeight: 400 }}>BPM</span></div></div>
          <div className="chordcell" style={{ flex: 1, padding: 12 }}><div className="eyebrow">Key{semis ? ` (${semis > 0 ? "+" : ""}${semis})` : ""}</div><div style={{ fontSize: 24, fontWeight: 700 }}>{liveKey ? (notation === "sargam" ? <>Sa = {noteName(saPc, "western", 0)}<div className="muted" style={{ fontSize: 12, fontWeight: 400 }}>song key {liveKey}</div></> : liveKey) : "?"}</div></div>
        </div>)}
      <div style={{ marginBottom: 14 }}><NotationSwitch notation={notation} onNotation={onNotation} sa={sa} onSa={onSa} autoSa={keyTonicPc(a.key?.label, semis)} /></div>
      {position && <ChordStrip chords={a.chords} dur={dur} tempo={tempo} semis={semis} position={position} onSeek={onSeek} notation={notation} saPc={saPc} />}

      {scale.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <div className="row" style={{ marginBottom: 8 }}><h3 style={{ fontSize: 14 }}>Chords in {liveKey}</h3><span className="strip-sub">{semis ? "transposed live" : "diatonic triads"}</span></div>
          <div className="chordgrid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(72px,1fr))", maxHeight: "none" }} aria-label={`Diatonic chords of ${liveKey}`}>
            {scale.map((c) => (
              <div key={c.roman} className={`chordcell${c.chord === playing ? " cur" : ""}`} style={{ textAlign: "center", padding: 8 }}>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{nm(c.chord)}</div><div className="strip-sub">{c.roman}</div></div>))}
          </div>
          {notes.length > 0 && <div className="row" style={{ marginTop: 10, flexWrap: "wrap", gap: 6 }} aria-label={`Scale notes of ${liveKey}`}>
            <span className="strip-sub">Scale notes</span>
            {notes.map((n) => <span key={n.pc} className="chip" title={`${n.western} / ${n.sargam}`}><b style={{ color: "var(--text)" }}>{notation === "sargam" ? noteName(n.pc, "sargam", saPc) : n.western}</b><span style={{ opacity: .6 }}>{notation === "sargam" ? n.western : noteName(n.pc, "sargam", saPc)}</span></span>)}
          </div>}
        </div>)}

      <details>
        <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: 12 }}>Correct the analysis {man("bpm")}{man("key")}{man("chords")}</summary>
        <div className="kv">
          <label className="field">Original BPM
            <input className="big-in" type="text" inputMode="decimal" value={bpm || (a.bpm ?? "")} onChange={(e) => setBpm(e.target.value)}
              onBlur={() => { const v = parseFloat(bpm); if (bpm && v > 20 && v < 400 && v !== a.bpm) save.mutate({ bpm: v }); setBpm(""); }} aria-label="Tempo in BPM" /></label>
          <label className="field">Original key
            <select value={a.key?.label ?? ""} onChange={(e) => { const [tonic, mode] = e.target.value.split(" "); save.mutate({ key: { tonic, mode, label: e.target.value } }); }} aria-label="Musical key">
              {a.key && !NOTES.some((n) => ["major", "minor"].some((m) => `${n} ${m}` === a.key!.label)) && <option>{a.key.label}</option>}
              {NOTES.flatMap((n) => ["major", "minor"].map((m) => <option key={n + m}>{`${n} ${m}`}</option>))}</select></label>
        </div>
        <p className="strip-sub">BPM confidence {a.bpm_confidence?.toFixed(2)}. Half or double tempo is a common error. {a.key?.margin !== undefined && a.key.margin < 0.06 && !a.key.manual ? <span className="warn">Key is close to a neighbouring key, check it.</span> : null}</p>
        <div className="chordgrid">
          {a.chords.map((c, i) => (
            <div key={i} className={`chordcell${i === cur ? " cur" : ""}`}>
              <button className="btn sm ghost" style={{ width: "100%" }} onClick={() => onSeek(c.start_s)} aria-label={`Jump to ${c.chord} at ${c.start_s.toFixed(1)} seconds`}>{c.start_s.toFixed(1)}s</button>
              <select value={c.chord} aria-label={`Chord at ${c.start_s.toFixed(1)} seconds`} onChange={(e) => save.mutate({ chords: a.chords.map((x, k) => k === i ? { ...x, chord: e.target.value, confidence: 1 } : x) })}>
                {CHORDS.map((n) => <option key={n}>{n}</option>)}</select>
            </div>))}
        </div>
      </details>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="strip-sub" style={{ marginTop: 14 }}>{a.meta.method}. Values above come from the original song; your edits survive re-analysis.</p>
      {!a.meta?.sections?.length && <p className="strip-sub">{a.meta?.sections ? "No song sections: the track is under about 40 s or has too few beats." : "No song sections yet. Re-run the analysis to estimate them."}</p>}
      <div className="row"><button className="btn sm" disabled={!canRun || running} onClick={onRun}>{running ? "Analysing..." : "Re-run analysis"}</button><span className="strip-sub">Lyrics are not available in this build.</span></div>
    </div>);
}
