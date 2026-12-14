import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Project } from "../types/api";

const STAGES = ["queued", "preprocessing", "detecting", "separating", "validating", "completed"];

export default function JobPanel({ project, onDone }: { project: Project; onDone: () => void }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState(""); const [err, setErr] = useState("");
  const models = useQuery({ queryKey: ["models"], queryFn: api.models });   // shared with the library page
  const quick6 = models.data?.capabilities?.quick6;                         // false unless ENABLE_QUICK6 is on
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
      <div className="panel-h"><div><div className="eyebrow">Step 1</div><h2 id="job-h">Separate stems</h2></div>
        {busy && j && <span className="chip ok"><span className="dot" />{j.stage}</span>}</div>
      <div className="modes">
        <button className="mode" disabled={busy} onClick={() => start.mutate({ mode: "quick2" })}><strong>Quick 2</strong><span>Vocals + accompaniment</span></button>
        <button className="mode" disabled={busy} onClick={() => start.mutate({ mode: "quick4" })}><strong>Quick 4</strong><span>Vocals, drums, bass, other</span></button>
        <button className="mode" disabled={busy || !quick6} onClick={() => start.mutate({ mode: "quick6" })}
          title={quick6 ? "Experimental six-stem model, not benchmarked" : "Experimental, not benchmarked. Enable with ENABLE_QUICK6=true in .env"}>
          <strong>Quick 6</strong><span>{quick6 ? "Vocals, drums, bass, guitar, piano, other" : "Off until benchmarked"}</span></button>
        <button className="mode hl" disabled={busy} onClick={() => start.mutate({ mode: "adaptive" })}><strong>Adaptive</strong><span>Discover instruments, extract what models support</span></button>
      </div>
      <form className="row" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); if (query.trim()) start.mutate({ mode: "custom", q: query.trim() }); }}>
        <label htmlFor="q" className="muted">Custom extraction</label>
        <input id="q" type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder='e.g. "tabla", "acoustic guitar"' className="grow" disabled={!hasBase || busy} style={{ minWidth: 180 }} />
        <button className="btn" disabled={!hasBase || busy || !query.trim()}>Extract</button>
      </form>
      {!hasBase && <p className="muted" style={{ marginBottom: 0 }}>Run a separation first. Custom extractions are added to an existing project.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {busy && j && (
        <div style={{ marginTop: 16 }} aria-live="polite">
          <div className="row" style={{ marginBottom: 8 }}><strong>{j.type}</strong>
            {j.progress?.completed_units != null && <span className="muted">window {j.progress.completed_units}/{j.progress.total_units}</span>}
            <span className="grow" /><button className="btn sm" onClick={() => cancel.mutate()} disabled={j.cancel_requested}>{j.cancel_requested ? "Cancelling..." : "Cancel"}</button></div>
          <div className="progress" role="progressbar" aria-valuenow={Math.round((frac ?? STAGES.indexOf(j.stage) / 5) * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${Math.round((frac ?? Math.max(0.05, STAGES.indexOf(j.stage) / 5)) * 100)}%` }} /></div>
        </div>)}
      {!busy && last && last.status === "failed" && <p className="err" role="alert">Last job failed: {last.error?.code} - {last.error?.message}</p>}
      {!busy && last && last.status === "partial" && <p className="warn">Last job finished partially: some detected instruments could not be extracted (see Instruments).</p>}
      {!busy && last && last.status === "cancelled" && <p className="muted">Last job was cancelled; nothing was published.</p>}
    </section>
  );
}
