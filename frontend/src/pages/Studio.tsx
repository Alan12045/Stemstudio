import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Engine } from "../audio/engine";
import { DEFAULT_MET, ACCENTS, parseGroups, nearestBeat, type MetSettings } from "../audio/metronome";
import { keyTonicPc, type Notation } from "../audio/music";
import SectionBar from "../components/SectionBar";
import Tuner from "../components/Tuner";
import Lyrics from "../components/Lyrics";
import { useStudio } from "../hooks/useStudio";
import JobPanel from "../components/JobPanel";
import Instruments from "../components/Instruments";
import AnalysisPanel from "../components/AnalysisPanel";
import Waveform from "../components/Waveform";
import { AppBar, PlayIcon, PauseIcon } from "../components/Chrome";
import type { Stem, Section } from "../types/api";

const COLORS = ["#E5E7EB", "#22D3EE", "#FB923C", "#A3E635", "#F472B6", "#FBBF24", "#60A5FA", "#34D399"];
const stemColor = (s: Stem, i: number) => { const k = `${s.label} ${s.family}`.toLowerCase();
  if (s.role === "residual") return "#8A8A97"; if (k.includes("vocal")) return "#F472B6"; if (k.includes("drum")) return "#F5B942"; if (k.includes("bass")) return "#60A5FA";
  if (k.includes("other") || k.includes("music")) return "#3DDC97"; return COLORS[i % COLORS.length]; };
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
  const qs = new URLSearchParams(location.search); // deep links: ?tab=analysis|info, ?export=1
  const [tab, setTab] = useState<"instruments" | "analysis" | "lyrics" | "info">((["analysis", "lyrics", "info"].includes(qs.get("tab") ?? "") ? qs.get("tab") : "instruments") as "instruments" | "analysis" | "lyrics" | "info");
  const [showExport, setShowExport] = useState(qs.get("export") === "1"); const [exp, setExp] = useState<string>(""); const [bits, setBits] = useState("24"); const [tempo, setTempo] = useState(1); const [semis, setSemis] = useState(0); const [metExport, setMetExport] = useState(false);
  const [liveTempo, setLiveTempo] = useState(1); const [livePitch, setLivePitch] = useState(0); const [liveErr, setLiveErr] = useState("");
  const applyLive = async (t: number, p: number) => { setLiveTempo(t); setLivePitch(p); try { await engine.current?.setTempoPitch(t, p); setLiveErr(""); } catch (e) { setLiveErr((e as Error).message); } };
  const [metOn, setMetOn] = useState(false);
  const [met, setMet] = useState<MetSettings>(() => { try { return { ...DEFAULT_MET, ...JSON.parse(localStorage.getItem("ss.met") ?? "{}"), downbeatIdx: 0 }; } catch { return DEFAULT_MET; } });
  const [showClick, setShowClick] = useState(false); const [showTuner, setShowTuner] = useState(false);
  const [notation, setNotation] = useState<Notation>(() => (localStorage.getItem("ss.notation") === "sargam" ? "sargam" : "western")); const [saOv, setSaOv] = useState<number | null>(() => { const v = localStorage.getItem("ss.sa"); return v === null ? null : +v; });
  useEffect(() => { localStorage.setItem("ss.notation", notation); }, [notation]);
  useEffect(() => { if (saOv === null) localStorage.removeItem("ss.sa"); else localStorage.setItem("ss.sa", String(saOv)); }, [saOv]);
  useEffect(() => { const { downbeatIdx, ...keep } = met; localStorage.setItem("ss.met", JSON.stringify(keep)); }, [met]);
  const autoSa = keyTonicPc(version.data?.analysis?.key?.label, livePitch); const saPc = saOv ?? autoSa ?? 0;
  const sections: Section[] = version.data?.analysis?.meta?.sections ?? [];
  const patchMet = (o: Partial<MetSettings>) => setMet((m) => ({ ...m, ...o })); const [anaBusy, setAnaBusy] = useState(false); const [saveErr, setSaveErr] = useState("");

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
  useEffect(() => { const e = engine.current, a = version.data?.analysis; if (!e) return; e.metronomeOn = metOn; e.beats = a?.beats_s ?? []; e.bpm = a?.bpm ?? 0; e.met = met; e.refreshMetronome(); }, [metOn, met, version.data, loaded]);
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
  const onKey = (ev: React.KeyboardEvent) => { if (ev.key === "Escape") { setShowExport(false); setShowClick(false); } if (ev.target instanceof HTMLInputElement && ev.target.type !== "range") return; if (ev.code === "Space" && !(ev.target instanceof HTMLButtonElement)) { ev.preventDefault(); toggle(); } };
  const stems = useMemo(() => version.data?.stems ?? [], [version.data]);
  const order = (s: Stem) => (s.role === "residual" ? 2 : s.role === "alternate" ? 1 : 0);
  const sorted = [...stems].sort((a, b) => order(a) - order(b));
  const p = project.data;

  const doExport = async () => { setExp("Rendering..."); try { const r = await api.exportMix(id, { bit_depth: bits, tempo, semitones: semis, metronome: metExport }); setExp(`Mixed ${r.report.tracks_mixed} tracks${r.report.attenuation_db ? `, attenuated ${r.report.attenuation_db} dB to avoid clipping` : ""}${r.report.transform ? `. Tempo ${r.report.tempo}x, ${r.report.semitones} semitones (${r.report.transform})` : ""}.`); window.location.href = r.download_url; } catch (e) { setExp(String((e as Error).message)); } };

  return (
    <div onKeyDown={onKey}>
      <AppBar back>
        <h1 className="title grow">{p?.title ?? "..."}</h1>
        {p?.active_job && <span className="chip ok"><span className="dot" />{p.active_job.stage}</span>}
        <button className="btn" onClick={() => setShowTuner(true)}>Tuner</button>
        <div className="pop-wrap">
          <button className="btn primary" onClick={() => setShowExport((x) => !x)} disabled={!stems.length} aria-expanded={showExport}>Export</button>
          {showExport && (
            <div className="pop" role="dialog" aria-label="Export mix">
              <div><div className="eyebrow">Export mix as WAV</div><p className="strip-sub" style={{ margin: "4px 0 0" }}>Renders the current mute, solo, gain and pan.</p></div>
              <div className="row">
                <label className="field" style={{ flex: 1 }}>Bit depth<select value={bits} onChange={(e) => setBits(e.target.value)} aria-label="WAV bit depth"><option value="16">16-bit</option><option value="24">24-bit</option><option value="32f">32-bit float</option></select></label>
                <label className="field" style={{ width: 90 }}>Tempo (x)<input type="number" min={0.5} max={2} step={0.05} value={tempo} onChange={(e) => setTempo(Math.max(0.5, Math.min(2, +e.target.value || 1)))} aria-label="Export tempo multiplier" /></label>
                <label className="field" style={{ width: 90 }}>Pitch (st)<input type="number" min={-12} max={12} step={1} value={semis} onChange={(e) => setSemis(Math.max(-12, Math.min(12, Math.round(+e.target.value || 0))))} aria-label="Export pitch shift in semitones" /></label>
              </div>
              <label className="toggle" style={{ alignSelf: "flex-start" }}><input type="checkbox" checked={metExport} onChange={(e) => setMetExport(e.target.checked)} disabled={!version.data?.analysis?.beats_s?.length} />Add click track</label>
              <button className="btn primary" onClick={doExport}>Render and download</button>
              {exp && <p role="status" className="muted" style={{ margin: 0 }}>{exp}</p>}
              <hr style={{ border: 0, borderTop: "1px solid var(--border)", width: "100%" }} />
              <button className="btn danger sm" onClick={async () => { if (confirm("Delete this project and all files?")) { try { await api.remove(id); nav("/"); } catch (e) { alert((e as Error).message); } } }}>Delete project</button>
            </div>)}
        </div>
      </AppBar>
      <main id="main" tabIndex={-1}>
        {saveErr && <p role="alert" className="err">Mix not saved: {saveErr}. Reload to resync.</p>}
        <div className="studio">
          <div>
            {p && <JobPanel project={p} onDone={() => qc.invalidateQueries({ queryKey: ["version", id] })} />}
            {!vid && p && !p.active_job && <p className="muted">Nothing separated yet. Choose a mode above. Playback never starts automatically.</p>}
            {version.data && (
              <section className="panel" aria-label="Mixer">
                <div className="panel-h"><div><div className="eyebrow">Step 2</div><h2>Mixer</h2></div>
                  <span className="chip">{sorted.length} tracks</span></div>
                {loadErr && <p className="err" role="alert">Could not load audio: {loadErr}</p>}
                {!loaded && !loadErr && <p className="muted">Decoding stems...</p>}
                {sections.length > 0 && <SectionBar sections={sections} dur={dur} tempo={liveTempo} position={position} onSeek={(t) => engine.current?.seek(t)} note={version.data.analysis?.meta?.sections_note}
                  onLoop={(sc) => { const l = { a: sc.start_s, b: sc.end_s }; setLoop(l); engine.current?.setLoop(l); }} />}
                {mix && sorted.map((s, i) => { const t = mix.tracks[s.id]; if (!t) return null; const col = stemColor(s, i); return (
                  <div className="strip" key={s.id}>
                    <div className="strip-l">
                      <span className="swatch" style={{ background: col }} aria-hidden="true" />
                      <div style={{ minWidth: 0 }}>
                        <div className="strip-name">{s.label}</div>
                        <div className="strip-sub">{s.role === "residual" ? "Unknown sound / residual" : s.family} &middot; <a href={s.download_url} download>Download</a></div>
                        {s.quality !== "usable" && <div className="warn strip-sub">quality: {s.quality}</div>}
                        {s.warnings.map((w, k) => <div key={k} className="warn strip-sub">! {w}</div>)}
                      </div>
                      <div className="strip-ctl">
                        <button className="ms m" aria-pressed={t.mute} aria-label={`Mute ${s.label}`} onClick={() => setTrack(s.id, { mute: !t.mute })}>M</button>
                        <button className="ms s" aria-pressed={t.solo} aria-label={`Solo ${s.label}`} onClick={() => setTrack(s.id, { solo: !t.solo })}>S</button>
                        <label className="knob">Gain <b>{t.gain.toFixed(2)}</b><input type="range" min={0} max={2} step={0.01} value={t.gain} onChange={(e) => setTrack(s.id, { gain: +e.target.value })} aria-label={`Gain ${s.label}`} /></label>
                        <label className="knob">Pan <b>{t.pan.toFixed(2)}</b><input type="range" min={-1} max={1} step={0.01} value={t.pan} onChange={(e) => setTrack(s.id, { pan: +e.target.value })} aria-label={`Pan ${s.label}`} /></label>
                      </div>
                    </div>
                    <Waveform name={s.label} peaks={s.peaks} color={col} duration={dur} position={position} loop={loop} scale={1 / liveTempo} onSeek={(x) => engine.current?.seek(x)} />
                  </div>); })}
                {mix && <label className="master"><span className="strip-name" style={{ minWidth: 70 }}>Master</span><input type="range" min={0} max={2} step={0.01} value={mix.master_gain} onChange={(e) => setMaster(+e.target.value)} aria-label="Master gain" /><b className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>{mix.master_gain.toFixed(2)}</b></label>}
              </section>)}
          </div>
          {version.data && (
            <aside className="panel side" aria-label="Analysis">
              <div className="seg" role="tablist" aria-label="Side panel" onKeyDown={(e) => { const ids = ["instruments", "analysis", "lyrics", "info"] as const; const i = ids.indexOf(tab); const n = e.key === "ArrowRight" ? (i + 1) % 4 : e.key === "ArrowLeft" ? (i + 3) % 4 : e.key === "Home" ? 0 : e.key === "End" ? 3 : -1; if (n >= 0) { e.preventDefault(); setTab(ids[n]); setTimeout(() => (document.getElementById("tab-" + ids[n]) as HTMLElement | null)?.focus(), 0); } }}>
                <button id="tab-instruments" role="tab" tabIndex={tab === "instruments" ? 0 : -1} aria-controls="tabpanel" aria-selected={tab === "instruments"} onClick={() => setTab("instruments")}>Instruments</button>
                <button id="tab-analysis" role="tab" tabIndex={tab === "analysis" ? 0 : -1} aria-controls="tabpanel" aria-selected={tab === "analysis"} onClick={() => setTab("analysis")}>Key &amp; chords</button>
                <button id="tab-lyrics" role="tab" tabIndex={tab === "lyrics" ? 0 : -1} aria-controls="tabpanel" aria-selected={tab === "lyrics"} onClick={() => setTab("lyrics")}>Lyrics</button>
                <button id="tab-info" role="tab" tabIndex={tab === "info" ? 0 : -1} aria-controls="tabpanel" aria-selected={tab === "info"} onClick={() => setTab("info")}>Details</button></div>
              <div id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>{tab === "instruments" ? <Instruments cands={version.data.candidates} /> : tab === "lyrics" ? (
                <Lyrics pid={id} vid={version.data.id} a={version.data.analysis} pos={position()} onSeek={(t) => engine.current?.seek(t)} canRun={!p?.active_job} running={!!p?.active_job} hasVocals={stems.some((x) => x.role === "active" && `${x.label} ${x.family}`.toLowerCase().includes("vocal"))} />
              ) : tab === "analysis" ? (
                <AnalysisPanel pid={id} vid={version.data.id} a={version.data.analysis} pos={position()} onSeek={(t) => engine.current?.seek(t)} canRun={!p?.active_job} running={anaBusy || !!p?.active_job}
                  tempo={liveTempo} semis={livePitch} dur={dur} position={position} notation={notation} onNotation={setNotation} sa={saOv} onSa={setSaOv} saPc={saPc} onRun={async () => { setAnaBusy(true); try { await api.startJob(id, "analysis"); qc.invalidateQueries({ queryKey: ["project", id] }); } catch (e) { alert((e as Error).message); } finally { setAnaBusy(false); } }} />
              ) : (
                <div><p className="muted" style={{ marginTop: 0 }}>Mode: {version.data.mode}. Sum of stems + residual vs original: relative RMS error {version.data.model_config.consistency?.relative_rms_error?.toExponential(2) ?? "n/a"} ({version.data.model_config.consistency?.pass ? "pass" : "fail"}; gate 1e-5).</p>
                  </div>)}</div>
            </aside>)}
        </div>
      </main>
      {showTuner && <Tuner onClose={() => setShowTuner(false)} notation={notation} saPc={saPc} />}
      {version.data && (
        <div className="dock" role="region" aria-label="Transport controls">
          <div className="dock-in" role="toolbar" aria-label="Transport">
            <div className="dock-top">
              <button className="play" onClick={toggle} disabled={!loaded} aria-label={playing ? "Pause" : "Play"}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
              <span className="time" aria-live="off"><b>{fmt(position() / liveTempo)}</b> / {fmt(dur / liveTempo)}{liveTempo !== 1 ? ` · ${liveTempo.toFixed(2)}x` : ""}</span>
              <input type="range" min={0} max={dur} step={0.01} value={position()} onChange={(e) => engine.current?.seek(+e.target.value)} aria-label="Seek" aria-valuetext={`${fmt(position() / liveTempo)} of ${fmt(dur / liveTempo)}`} style={{ flex: 1, minWidth: 160 }} />
            </div>
            <div className="dock-ctl">
              <div className="group">Speed <input type="range" min={0.5} max={2} step={0.05} value={liveTempo} onChange={(e) => applyLive(+e.target.value, livePitch)} aria-label="Live playback speed, pitch preserved" />
                <span className="val">{liveTempo.toFixed(2)}x{liveTempo > 1.5 || liveTempo < 0.7 ? <span className="warn" title="Quality drops outside 0.7x to 1.5x"> !</span> : null}</span></div>
              <div className="group">Transpose <button className="btn icon-btn" aria-label="Pitch down one semitone" onClick={() => applyLive(liveTempo, Math.max(-12, livePitch - 1))}>&minus;</button>
                <span className="val">{livePitch > 0 ? "+" : ""}{livePitch} st</span>
                <button className="btn icon-btn" aria-label="Pitch up one semitone" onClick={() => applyLive(liveTempo, Math.min(12, livePitch + 1))}>+</button></div>
              <button className="btn sm" onClick={() => applyLive(1, 0)} disabled={liveTempo === 1 && livePitch === 0}>Reset</button>
              <span className="grow" />
              {liveErr && <span className="err" role="alert">{liveErr}</span>}
              <div className="pop-wrap">
                <label className="toggle"><input type="checkbox" checked={metOn} onChange={(e) => setMetOn(e.target.checked)} disabled={!version.data.analysis?.beats_s?.length} />Metronome</label>
              </div>
              <div className="pop-wrap">
                <button className="btn sm" onClick={() => setShowClick((x) => !x)} aria-expanded={showClick} disabled={!version.data.analysis?.beats_s?.length} title={version.data.analysis?.beats_s?.length ? "" : "Run the analysis first: the click follows the detected beats"}>Click settings</button>
                {showClick && version.data.analysis?.beats_s?.length ? (
                  <div className="dockpop" role="dialog" aria-label="Metronome settings">
                    <div className="row"><div className="eyebrow">Click settings</div><span className="grow" /><button className="btn sm ghost" onClick={() => setShowClick(false)} aria-label="Done, close click settings">Done</button></div>
                    <label className="field">Click volume <b style={{ color: "var(--muted)" }}>{Math.round(met.volume * 100)}%</b>
                      <input type="range" min={0.05} max={1.5} step={0.05} value={met.volume} onChange={(e) => patchMet({ volume: +e.target.value })} aria-label="Click volume" /></label>
                    <div className="row">
                      <label className="field" style={{ flex: 1 }}>Beats per bar
                        <select value={met.bpb} onChange={(e) => patchMet({ bpb: +e.target.value })} aria-label="Beats per bar">{[2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 16].map((n) => <option key={n}>{n}</option>)}</select></label>
                      <label className="field" style={{ flex: 1 }}>Count-in
                        <select value={met.countInBars} onChange={(e) => patchMet({ countInBars: +e.target.value as 0 | 1 | 2 })} aria-label="Count-in length"><option value={0}>Off</option><option value={1}>1 bar</option><option value={2}>2 bars</option></select></label>
                    </div>
                    <label className="field">Accent pattern
                      <select value={met.accent} onChange={(e) => patchMet({ accent: e.target.value as MetSettings["accent"] })} aria-label="Accent pattern">{ACCENTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
                    {met.accent === "groups" && (<label className="field">Groups (must add up to {met.bpb})
                      <input type="text" value={met.groups} placeholder={met.bpb === 7 ? "3+2+2" : met.bpb === 16 ? "4+4+4+4" : `e.g. ${met.bpb}`} onChange={(e) => patchMet({ groups: e.target.value })} aria-label="Accent groups" aria-invalid={!!met.groups && !parseGroups(met.groups, met.bpb)} />
                      {met.groups && !parseGroups(met.groups, met.bpb) && <span className="err">Groups must be whole numbers adding up to {met.bpb}. Using beat 1 only for now.</span>}</label>)}
                    <label className="toggle" style={{ alignSelf: "flex-start" }}><input type="checkbox" checked={met.sub} onChange={(e) => patchMet({ sub: e.target.checked })} />Subdivide (8th-note clicks)</label>
                    <div className="row"><button className="btn sm" onClick={() => patchMet({ downbeatIdx: nearestBeat(version.data!.analysis!.beats_s, position()) })}>Set bar 1 at playhead</button>
                      <span className="strip-sub">The detected beats do not say which one starts a bar. Use this if the accent lands on the wrong beat.</span></div>
                    <p className="strip-sub" style={{ margin: 0 }}>Clicks follow the detected beat grid, the live speed, and the loop. Settings are remembered.</p>
                  </div>) : null}
              </div>
              <button className="btn sm" disabled={!loaded} onClick={() => { const a = position(); const l = { a, b: Math.min(dur, a + 8) }; setLoop(l); engine.current?.setLoop(l); }}>Loop 8 s</button>
              <button className="btn sm" disabled={!loop} onClick={() => { setLoop(null); engine.current?.setLoop(null); }}>Clear loop</button>
            </div>
          </div>
        </div>)}
    </div>
  );
}
