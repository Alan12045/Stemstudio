import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { AppBar } from "../components/Chrome";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
/** Decorative bars derived from the project id so each card is recognisable. Not audio data. */
const bars = (id: string) => Array.from({ length: 36 }, (_, i) => 20 + ((id.charCodeAt(i % id.length) * (i + 3)) % 70));

export default function Library() {
  const qc = useQueryClient(), nav = useNavigate();
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects, refetchInterval: 4000 });
  const models = useQuery({ queryKey: ["models"], queryFn: api.models });
  const fileRef = useRef<HTMLInputElement>(null);
  const [rights, setRights] = useState(false), [error, setError] = useState(""), [over, setOver] = useState(false), [picked, setPicked] = useState<File | null>(null);
  const up = useMutation({
    mutationFn: (f: File) => api.upload(f, f.name.replace(/\.[^.]+$/, "")),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["projects"] }); nav(`/p/${p.id}`); },
    onError: (e: Error) => setError(e.message),
  });
  const del = useMutation({ mutationFn: api.remove, onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }), onError: (e: Error) => setError(e.message) });
  const h = models.data?.health;
  const pick = (f?: File | null) => { if (f) { setPicked(f); setError(""); } };
  const submit = () => { if (!picked) { setError("Choose a file first"); return; } up.mutate(picked); };
  const sys = [
    { n: "Separation", d: "Demucs", ok: h?.demucs?.available, off: "unavailable", tone: "err" },
    { n: "Instrument discovery", d: "AST + CLAP", ok: h?.ast?.available, off: "unavailable", tone: "err" },
    { n: "Open-vocabulary extraction", d: "AudioSep", ok: h?.audiosep?.available, off: "not installed", tone: "warn" },
  ];
  return (
    <>
      <AppBar><span className="grow" /><span className="chip">Runs locally on this computer</span></AppBar>
      <main id="main" tabIndex={-1}>
        <h1 className="sr-only">Stem Studio library</h1>
        <section className="hero" aria-label="Upload">
          <div className={`drop${over ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}>
            <div className="big-ico" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#3DDC97" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg></div>
            <h2>Drop a song to split it into stems</h2>
            <p className="muted" style={{ margin: "0 0 18px" }}>MP3, WAV, FLAC, M4A and other audio. Up to 100 MB and 15 minutes.</p>
            <input ref={fileRef} type="file" hidden accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.oga" aria-label="Audio file" onChange={(e) => pick(e.target.files?.[0])} />
            <div className="row" style={{ justifyContent: "center" }}>
              <button className="btn" onClick={() => fileRef.current?.click()}>{picked ? "Change file" : "Choose file"}</button>
              {picked && <span className="chip">{picked.name}</span>}
            </div>
            <div className="row" style={{ justifyContent: "center", marginTop: 18 }}>
              <label className="toggle"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />I have the right to process this audio</label>
              <button className="btn primary" disabled={!rights || !picked || up.isPending} onClick={submit}>{up.isPending ? "Uploading and decoding..." : "Upload and open studio"}</button>
            </div>
            {error && <p className="err" role="alert" style={{ marginBottom: 0 }}>{error}</p>}
          </div>
          <div className="panel sys" aria-labelledby="sys-h">
            <div className="panel-h"><h2 id="sys-h">System</h2><span className="chip">{models.data ? models.data.device.toUpperCase() : "..."}</span></div>
            {!models.data ? <span className="muted">Checking...</span> : sys.map((s) => (
              <div className="sys-row" key={s.n}><div><div>{s.n}</div><div className="strip-sub">{s.d}</div></div>
                <span className={`chip ${s.ok ? "ok" : s.tone}`}><span className="dot" />{s.ok ? "ready" : s.off}</span></div>))}
            {models.data && !h?.audiosep?.available && <p className="strip-sub" style={{ margin: 0 }}>See docs/OPEN_VOCAB.md to add AudioSep.</p>}
          </div>
        </section>
        <section aria-labelledby="lib-h">
          <div className="panel-h"><h2 id="lib-h" style={{ fontSize: 20 }}>Your library</h2><span className="muted">{projects.data?.length ?? 0} project{projects.data?.length === 1 ? "" : "s"}</span></div>
          {projects.data?.length === 0 && <div className="card muted">No projects yet. Upload a song above to get started.</div>}
          <div className="grid-cards">
            {projects.data?.map((p) => (
              <article className="proj" key={p.id}>
                <Link to={`/p/${p.id}`} aria-label={`Open ${p.title}`}><div className="art" aria-hidden="true">{bars(p.id).map((v, i) => <i key={i} style={{ height: `${v}%` }} />)}</div></Link>
                <div><h3><Link to={`/p/${p.id}`}>{p.title}</Link></h3>
                  <div className="strip-sub">{fmt(p.source.duration_sec ?? 0)} &middot; {p.source.filename}</div></div>
                <div className="row"><span className={`chip ${p.status === "ready" || p.status === "completed" ? "ok" : ""}`}>{p.active_job ? `${p.active_job.stage}...` : p.status}</span><span className="grow" />
                  <Link className="btn sm" to={`/p/${p.id}`}>Open</Link>
                  <button className="btn sm danger ghost" onClick={() => { if (confirm(`Delete "${p.title}" and all its files?`)) del.mutate(p.id); }}>Delete</button></div>
              </article>))}
          </div>
        </section>
      </main>
    </>
  );
}
