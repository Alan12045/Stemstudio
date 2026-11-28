import type { Project, Job, VersionData, Models } from "../types/api";

export class ApiError extends Error { constructor(public code: string, message: string, public status: number) { super(message); } }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch("/api/v1" + path, init);
  if (r.status === 204) return undefined as T;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j?.error?.code ?? "ERROR", j?.error?.message ?? r.statusText, r.status);
  return j as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  models: () => req<Models>("/models"),
  projects: () => req<{ items: Project[] }>("/projects").then((r) => r.items),
  project: (id: string) => req<Project>(`/projects/${id}`),
  upload: (file: File, title: string) => { const f = new FormData(); f.append("file", file); f.append("title", title); f.append("rights_confirmed", "true"); return req<Project>("/projects", { method: "POST", body: f }); },
  rename: (id: string, title: string) => req<Project>(`/projects/${id}`, json("PATCH", { title })),
  remove: (id: string) => req<void>(`/projects/${id}`, { method: "DELETE" }),
  startJob: (id: string, mode: string, query?: string, language?: string) => req<{ job_id: string; status: string }>(`/projects/${id}/jobs`, json("POST", { mode, query, language })),
  job: (id: string) => req<Job>(`/jobs/${id}`),
  cancel: (id: string) => req<Job>(`/jobs/${id}/cancel`, { method: "POST" }),
  version: (pid: string, vid = "current") => req<VersionData>(`/projects/${pid}/versions/${vid}`),
  saveMix: (pid: string, vid: string, rev: number, mix: unknown) => req<{ mix_revision: number }>(`/projects/${pid}/versions/${vid}/mix`, json("PATCH", { expected_revision: rev, mix })),
  renameStem: (pid: string, vid: string, sid: string, label: string) => req(`/projects/${pid}/versions/${vid}/stems/${sid}`, json("PATCH", { label })),
  exportMix: (pid: string, o: { bit_depth: string; tempo: number; semitones: number; metronome: boolean }) => req<{ id: string; report: Record<string, any>; download_url: string }>(`/projects/${pid}/exports`, json("POST", { version_id: "current", ...o })),
  patchAnalysis: (pid: string, vid: string, body: Record<string, unknown>) => req<import("../types/api").Analysis>(`/projects/${pid}/versions/${vid}/analysis`, json("PATCH", body)),
};
