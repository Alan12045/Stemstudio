import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Project } from "../types/api";

const STAGES = ["queued", "preprocessing", "detecting", "separating", "validating", "completed"];

export default function JobPanel({ project, onDone }: { project: Project; onDone: () => void }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState(""); const [err, setErr] = useState("");
  const jobId = project.active_job?.job_id ?? null;
  const job = useQuery({ queryKey: ["job", jobId], queryFn: () => api.job(jobId!), enabled: !!jobId, refetchInterval: 1500 });
  const j = job.data ?? project.active_job;
  const start = useMutation({
    mutationFn: ({ mode, q }: { mode: string; q?: string }) => api.startJob(project.id, mode, q),
    onSuccess: () => { setErr(""); qc.invalidateQueries({ queryKey: ["project", project.id] }); },
    onError: (e: Error) => setErr(e.message),
  });
  const cancel = useMutation({ mutationFn: () => api.cancel(j!.job_id), onSuccess: () => qc.invalidateQueries({ queryKey: ["project", project.id] }) });
  useEffect(() => { if (job.data && !["queued", "running"].includes(job.data.status)) { qc.invalidateQueries({ queryKey: ["project", project.id] }); onDone(); } }, [job.data?.status]); // eslint-disable-line
  const busy = !!j && ["queued", "running"].includes(j.status);
  const hasBase = !!project.current_version_id;
  const last = project.last_job;
  const frac = j?.progress?.fraction ?? (j?.progress?.total_units ? j.progress.completed_units / j.progress.total_units : null);
  return (
    <section className="panel" aria-labelledby="job-h">
      <h2 id="job-h" style={{ marginTop: 0 }}>Separate</h2>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => start.mutate({ mode: "quick2" })} title="Vocals + accompaniment">Quick 2</button>
        <button className="btn" disabled={busy} onClick={() => start.mutate({ mode: "quick4" })} title="Vocals, drums, bass, other">Quick 4</button>
        <button className="btn" disabled title="Experimental, not benchmarked. Enable with ENABLE_QUICK6=true in .env">Quick 6 (off)</button>
        <button className="btn primary" disabled={busy} onClick={() => start.mutate({ mode: "adaptive" })} title="Discover instruments, then extract what the installed models support">Adaptive (discover instruments)</button>
      </div>
      <form className="row" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); if (query.trim()) start.mutate({ mode: "custom", q: query.trim() }); }}>
        <label htmlFor="q" className="muted">Custom extraction</label>
        <input id="q" type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder='e.g. "vocals", "drum kit", "tabla"' className="grow" disabled={!hasBase || busy} />
        <button className="btn" disabled={!hasBase || busy || !query.trim()}>Extract</button>
      </form>
      {!hasBase && <p className="muted">Run a separation first; custom extractions are added to an existing project.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {busy && j && (
        <div style={{ marginTop: 12 }} aria-live="polite">
          <div className="row"><strong>{j.type}</strong><span className="badge">{j.stage}</span>
            {j.progress?.completed_units != null && <span className="muted">window {j.progress.completed_units}/{j.progress.total_units}</span>}
            <span className="grow" /><button className="btn" onClick={() => cancel.mutate()} disabled={j.cancel_requested}>{j.cancel_requested ? "Cancelling..." : "Cancel"}</button></div>
          <div className="progress" role="progressbar" aria-valuenow={Math.round((frac ?? STAGES.indexOf(j.stage) / 5) * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${Math.round((frac ?? Math.max(0.05, STAGES.indexOf(j.stage) / 5)) * 100)}%` }} /></div>
        </div>)}
      {!busy && last && last.status === "failed" && <p className="err" role="alert">Last job failed: {last.error?.code} - {last.error?.message}</p>}
      {!busy && last && last.status === "partial" && <p className="warn">Last job finished partially: some detected instruments could not be extracted (see Instruments).</p>}
      {!busy && last && last.status === "cancelled" && <p className="muted">Last job was cancelled; nothing was published.</p>}
    </section>
  );
}
