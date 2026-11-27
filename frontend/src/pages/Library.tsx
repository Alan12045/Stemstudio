import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";

export default function Library() {
  const qc = useQueryClient(), nav = useNavigate();
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects, refetchInterval: 4000 });
  const models = useQuery({ queryKey: ["models"], queryFn: api.models });
  const fileRef = useRef<HTMLInputElement>(null);
  const [rights, setRights] = useState(false);
  const [error, setError] = useState("");
  const up = useMutation({
    mutationFn: (f: File) => api.upload(f, f.name.replace(/\.[^.]+$/, "")),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["projects"] }); nav(`/p/${p.id}`); },
    onError: (e: Error) => setError(e.message),
  });
  const del = useMutation({ mutationFn: api.remove, onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }), onError: (e: Error) => setError(e.message) });
  const h = models.data?.health;
  return (
    <>
      <header className="top"><h1>Stem Studio</h1><span className="muted">working title</span></header>
      <main>
        <section className="panel" aria-labelledby="up-h">
          <h2 id="up-h" style={{ marginTop: 0 }}>Upload a song</h2>
          <p className="muted">MP3, WAV, FLAC, M4A and other decodable audio. Up to 100 MB and 15 minutes. Processing runs locally on this computer.</p>
          <label className="row"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            I have the right to process this audio.</label>
          <div className="row" style={{ marginTop: 12 }}>
            <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.oga" aria-label="Audio file" />
            <button className="btn primary" disabled={!rights || up.isPending} onClick={() => { const f = fileRef.current?.files?.[0]; if (f) { setError(""); up.mutate(f); } else setError("Choose a file first"); }}>
              {up.isPending ? "Uploading and decoding..." : "Upload"}</button>
          </div>
          {error && <p className="err" role="alert">{error}</p>}
        </section>
        <section className="panel" aria-labelledby="sys-h">
          <h2 id="sys-h" style={{ marginTop: 0 }}>System</h2>
          {!models.data ? <span className="muted">Checking...</span> : (
            <table><tbody>
              <tr><td>Device</td><td>{models.data.device}</td></tr>
              <tr><td>Separation (Demucs)</td><td className={h?.demucs?.available ? "ok" : "err"}>{h?.demucs?.available ? "ready" : "unavailable"}</td></tr>
              <tr><td>Instrument discovery (AST + CLAP)</td><td className={h?.ast?.available ? "ok" : "err"}>{h?.ast?.available ? "ready" : "unavailable"}</td></tr>
              <tr><td>Open-vocabulary extraction (AudioSep)</td><td className={h?.audiosep?.available ? "ok" : "warn"}>{h?.audiosep?.available ? "ready" : "not installed, see docs/OPEN_VOCAB.md"}</td></tr>
            </tbody></table>)}
        </section>
        <section aria-labelledby="lib-h">
          <h2 id="lib-h">Library</h2>
          {projects.data?.length === 0 && <p className="muted">No projects yet.</p>}
          {projects.data?.map((p) => (
            <div className="lib-item" key={p.id}>
              <div><Link to={`/p/${p.id}`}><strong>{p.title}</strong></Link>
                <div className="muted">{Math.round(p.source.duration_sec ?? 0)} s - {p.source.filename}</div></div>
              <div className="row"><span className="badge">{p.active_job ? `${p.active_job.stage}...` : p.status}</span>
                <button className="btn" onClick={() => { if (confirm(`Delete "${p.title}" and all its files?`)) del.mutate(p.id); }}>Delete</button></div>
            </div>))}
        </section>
      </main>
    </>
  );
}
