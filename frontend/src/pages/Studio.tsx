import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Engine } from "../audio/engine";
import { useStudio } from "../hooks/useStudio";
import JobPanel from "../components/JobPanel";
import Instruments from "../components/Instruments";
import AnalysisPanel from "../components/AnalysisPanel";
import Waveform from "../components/Waveform";
import type { Stem } from "../types/api";

const COLORS = ["#E5E7EB", "#60A5FA", "#34D399", "#FBBF24", "#F472B6", "#22D3EE", "#FB923C", "#A3E635"];
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export default function Studio() {
  const { id = "" } = useParams(); const qc = useQueryClient(); const nav = useNavigate();
  const project = useQuery({ queryKey: ["project", id], queryFn: () => api.project(id), refetchInterval: (q) => (q.state.data?.active_job ? 2000 : false) });
  const vid = project.data?.current_version_id;
  const version = useQuery({ queryKey: ["version", id, vid], queryFn: () => api.version(id, vid!), enabled: !!vid });
  const { mix, revision, dirty, setServer, setTrack, setMaster, saved } = useStudio();
  const engine = useRef<Engine | null>(null);
  const [loaded, setLoaded] = useState(false); const [loadErr, setLoadErr] = useState("");
  const [playing, setPlaying] = useState(false); const [, tick] = useState(0);
  const [loop, setLoop] = useState<{ a: number; b: number } | null>(null);
  const [tab, setTab] = useState<"instruments" | "analysis" | "info">("instruments");
  const [exp, setExp] = useState<string>(""); const [bits, setBits] = useState("24"); const [tempo, setTempo] = useState(1); const [semis, setSemis] = useState(0); const [metExport, setMetExport] = useState(false);
  const [liveTempo, setLiveTempo] = useState(1); const [livePitch, setLivePitch] = useState(0); const [liveErr, setLiveErr] = useState("");
  const applyLive = async (t: number, p: number) => { setLiveTempo(t); setLivePitch(p); try { await engine.current?.setTempoPitch(t, p); setLiveErr(""); } catch (e) { setLiveErr((e as Error).message); } };
  const [metOn, setMetOn] = useState(false); const [countIn, setCountIn] = useState(false); const [anaBusy, setAnaBusy] = useState(false); const [saveErr, setSaveErr] = useState("");

  // build the audio engine whenever a (new) version is ready; do not auto-play
  useEffect(() => {
    const v = version.data; if (!v) return;
    let dead = false; setLoaded(false); setLoadErr(""); setPlaying(false);
    engine.current?.dispose(); const e = new Engine(); engine.current = e; setServer(v.mix, v.mix_revision);
    Promise.all(v.stems.map((s) => e.addTrack(s.id, s.download_url, v.mix.tracks[s.id]))).then(() => { if (!dead) { e.setMaster(v.mix.master_gain); setLoaded(true); } })
      .catch((x) => !dead && setLoadErr(String(x)));
    return () => { dead = true; };
  }, [version.data?.id, version.dataUpdatedAt]); // eslint-disable-line
  useEffect(() => () => engine.current?.dispose(), []);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 250); return () => clearInterval(t); }, []);
  useEffect(() => { const e = engine.current, a = version.data?.analysis; if (!e) return; e.metronomeOn = metOn; e.beats = a?.beats_s ?? []; e.bpm = a?.bpm ?? 0; e.countInBeats = countIn && a?.bpm ? 4 : 0; }, [metOn, countIn, version.data, loaded]);
  useEffect(() => { if (mix && loaded) { engine.current?.applyAll(mix.tracks); engine.current?.setMaster(mix.master_gain); } }, [mix, loaded]);

  // debounced autosave with optimistic-concurrency revision
  useEffect(() => {
    if (!dirty || !mix || !version.data) return;
    const t = setTimeout(() => api.saveMix(id, version.data!.id, revision, mix).then((r) => { saved(r.mix_revision); setSaveErr(""); }).catch((e) => setSaveErr(e.message)), 600);
    return () => clearTimeout(t);
  }, [mix, dirty]); // eslint-disable-line

  const position = useCallback(() => engine.current?.position() ?? 0, []);
  const dur = version.data?.duration_sec ?? 0;
  const toggle = async () => { const e = engine.current; if (!e) return; if (e.playing) { e.pause(); setPlaying(false); } else { await e.play(); setPlaying(true); } };
  const onKey = (ev: React.KeyboardEvent) => { if (ev.target instanceof HTMLInputElement && ev.target.type !== "range") return; if (ev.code === "Space" && !(ev.target instanceof HTMLButtonElement)) { ev.preventDefault(); toggle(); } };
  const stems = useMemo(() => version.data?.stems ?? [], [version.data]);
  const order = (s: Stem) => (s.role === "residual" ? 2 : s.role === "alternate" ? 1 : 0);
  const sorted = [...stems].sort((a, b) => order(a) - order(b));
  const p = project.data;

  const doExport = async () => { setExp("Rendering..."); try { const r = await api.exportMix(id, { bit_depth: bits, tempo, semitones: semis, metronome: metExport }); setExp(`Mixed ${r.report.tracks_mixed} tracks${r.report.attenuation_db ? `, attenuated ${r.report.attenuation_db} dB to avoid clipping` : ""}${r.report.transform ? `. Tempo ${r.report.tempo}x, ${r.report.semitones} semitones (${r.report.transform})` : ""}.`); window.location.href = r.download_url; } catch (e) { setExp(String((e as Error).message)); } };

  return (
    <div onKeyDown={onKey}>
      <header className="top"><Link to="/">&larr; Library</Link><h1 className="grow">{p?.title ?? "..."}</h1>
        <label className="muted">Export <select value={bits} onChange={(e) => setBits(e.target.value)} aria-label="WAV bit depth"><option value="16">16-bit</option><option value="24">24-bit</option><option value="32f">32-bit float</option></select></label>
        <label className="muted">Tempo <input type="number" min={0.5} max={2} step={0.05} value={tempo} onChange={(e) => setTempo(Math.max(0.5, Math.min(2, +e.target.value || 1)))} style={{ width: 64 }} aria-label="Export tempo multiplier" />x</label>
        <label className="muted">Pitch <input type="number" min={-12} max={12} step={1} value={semis} onChange={(e) => setSemis(Math.max(-12, Math.min(12, Math.round(+e.target.value || 0))))} style={{ width: 56 }} aria-label="Export pitch shift in semitones" /> st</label>
        <label className="muted"><input type="checkbox" checked={metExport} onChange={(e) => setMetExport(e.target.checked)} disabled={!version.data?.analysis} /> click</label>
        <button className="btn primary" onClick={doExport} disabled={!stems.length}>Export mix (WAV)</button>
        <button className="btn" onClick={async () => { if (confirm("Delete this project and all files?")) { try { await api.remove(id); nav("/"); } catch (e) { alert((e as Error).message); } } }}>Delete</button></header>
      <main>
        {exp && <p role="status" className="muted">{exp}</p>}
        {saveErr && <p role="alert" className="err">Mix not saved: {saveErr}. Reload to resync.</p>}
        {p && <JobPanel project={p} onDone={() => qc.invalidateQueries({ queryKey: ["version", id] })} />}
        {!vid && p && !p.active_job && <p className="muted">Nothing separated yet. Choose a mode above. Playback never starts automatically.</p>}
        {version.data && (
          <section className="panel" aria-label="Mixer">
            {loadErr && <p className="err" role="alert">Could not load audio: {loadErr}</p>}
            {!loaded && !loadErr && <p className="muted">Decoding stems...</p>}
            {mix && sorted.map((s, i) => { const t = mix.tracks[s.id]; if (!t) return null; return (
              <div className="track" key={s.id}>
                <div className="ctrl">
                  <strong>{s.label}</strong>
                  <span className="muted">{s.role === "residual" ? "Unknown sound / residual" : s.family}</span>
                  {s.quality !== "usable" && <span className="warn">quality: {s.quality}</span>}
                  {s.warnings.map((w, k) => <span key={k} className="warn" style={{ fontSize: 12 }}>! {w}</span>)}
                  <a href={s.download_url} download>Download stem</a>
                </div>
                <div className="ctrl">
                  <div className="row"><button className="ms m" aria-pressed={t.mute} aria-label={`Mute ${s.label}`} onClick={() => setTrack(s.id, { mute: !t.mute })}>M</button>
                    <button className="ms s" aria-pressed={t.solo} aria-label={`Solo ${s.label}`} onClick={() => setTrack(s.id, { solo: !t.solo })}>S</button></div>
                  <label className="muted" style={{ fontSize: 12 }}>Gain {t.gain.toFixed(2)}<input type="range" min={0} max={2} step={0.01} value={t.gain} onChange={(e) => setTrack(s.id, { gain: +e.target.value })} aria-label={`Gain ${s.label}`} /></label>
                  <label className="muted" style={{ fontSize: 12 }}>Pan {t.pan.toFixed(2)}<input type="range" min={-1} max={1} step={0.01} value={t.pan} onChange={(e) => setTrack(s.id, { pan: +e.target.value })} aria-label={`Pan ${s.label}`} /></label>
                </div>
                <Waveform peaks={s.peaks} color={COLORS[i % COLORS.length]} duration={dur} position={position} loop={loop} scale={1 / liveTempo} onSeek={(x) => engine.current?.seek(x)} />
              </div>); })}
            {mix && <label className="row" style={{ marginTop: 12 }}><span className="muted">Master {mix.master_gain.toFixed(2)}</span><input type="range" min={0} max={2} step={0.01} value={mix.master_gain} onChange={(e) => setMaster(+e.target.value)} aria-label="Master gain" style={{ maxWidth: 240 }} /></label>}
          </section>)}
        {version.data && (
          <section className="panel" aria-label="Analysis">
            <div className="row" role="tablist"><button role="tab" aria-selected={tab === "instruments"} className="btn" onClick={() => setTab("instruments")}>Instruments</button>
              <button role="tab" aria-selected={tab === "analysis"} className="btn" onClick={() => setTab("analysis")}>Tempo, key, chords</button>
              <button role="tab" aria-selected={tab === "info"} className="btn" onClick={() => setTab("info")}>Details</button></div>
            {tab === "instruments" ? <Instruments cands={version.data.candidates} /> : tab === "analysis" ? (
              <AnalysisPanel pid={id} vid={version.data.id} a={version.data.analysis} pos={position()} onSeek={(t) => engine.current?.seek(t)} canRun={!p?.active_job} running={anaBusy || !!p?.active_job}
                tempo={liveTempo} semis={livePitch} dur={dur} position={position} onRun={async () => { setAnaBusy(true); try { await api.startJob(id, "analysis"); qc.invalidateQueries({ queryKey: ["project", id] }); } catch (e) { alert((e as Error).message); } finally { setAnaBusy(false); } }} />
            ) : (
              <div><p className="muted">Mode: {version.data.mode}. Sum of stems + residual vs original: relative RMS error {version.data.model_config.consistency?.relative_rms_error?.toExponential(2) ?? "n/a"} ({version.data.model_config.consistency?.pass ? "pass" : "fail"}; gate 1e-5).</p>
                <p className="muted">Chords, lyrics, BPM and key detection are not part of this build.</p></div>)}
          </section>)}
      </main>
      {version.data && (
        <div className="transport" role="toolbar" aria-label="Transport">
          <button className="btn primary" onClick={toggle} disabled={!loaded} aria-label={playing ? "Pause" : "Play"}>{playing ? "Pause" : "Play"}</button>
          <span aria-live="off">{fmt(position() / liveTempo)} / {fmt(dur / liveTempo)}{liveTempo !== 1 ? ` (${liveTempo.toFixed(2)}x)` : ""}</span>
          <input type="range" min={0} max={dur} step={0.01} value={position()} onChange={(e) => engine.current?.seek(+e.target.value)} className="grow" aria-label="Seek" style={{ minWidth: 160 }} />
          <button className="btn" disabled={!loaded} onClick={() => { const a = position(); const l = { a, b: Math.min(dur, a + 8) }; setLoop(l); engine.current?.setLoop(l); }}>Loop 8 s from here</button>
          <label className="muted">Speed <input type="range" min={0.5} max={2} step={0.05} value={liveTempo} onChange={(e) => applyLive(+e.target.value, livePitch)} style={{ width: 110 }} aria-label="Live playback speed, pitch preserved" /> {liveTempo.toFixed(2)}x{liveTempo > 1.5 || liveTempo < 0.7 ? <span className="warn" title="Quality drops outside 0.7x to 1.5x"> !</span> : null}</label>
          <label className="muted">Pitch <button className="btn" aria-label="Pitch down one semitone" onClick={() => applyLive(liveTempo, Math.max(-12, livePitch - 1))}>-</button> {livePitch > 0 ? "+" : ""}{livePitch} st <button className="btn" aria-label="Pitch up one semitone" onClick={() => applyLive(liveTempo, Math.min(12, livePitch + 1))}>+</button></label>
          <button className="btn" onClick={() => applyLive(1, 0)} disabled={liveTempo === 1 && livePitch === 0}>Reset</button>
          {liveErr && <span className="err" role="alert">{liveErr}</span>}
          <label className="muted"><input type="checkbox" checked={metOn} onChange={(e) => setMetOn(e.target.checked)} disabled={!version.data.analysis} /> Metronome</label>
          <label className="muted"><input type="checkbox" checked={countIn} onChange={(e) => setCountIn(e.target.checked)} disabled={!version.data.analysis} /> 4-beat count-in</label>
          <button className="btn" disabled={!loop} onClick={() => { setLoop(null); engine.current?.setLoop(null); }}>Clear loop</button>
        </div>)}
    </div>
  );
}
