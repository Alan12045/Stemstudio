import type { Candidate } from "../types/api";
const note: Record<string, string> = { extracted: "Extracted", unsupported: "Detected, not extracted (no model)", failed: "Extraction failed", not_started: "Not extracted" };
export default function Instruments({ cands }: { cands: Candidate[] }) {
  const shown = cands.filter((c) => c.status !== "rejected");
  if (!cands.length) return <p className="muted">No discovery was run on this version. Use Adaptive to discover instruments.</p>;
  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>Scores are raw model evidence (CLAP similarity, AudioSet tag score), not probabilities, and are not calibrated. "Detected" is a heuristic.</p>
      {shown.length === 0 && <p>No reliable instrument candidates. The audio is left as Unknown / residual.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {shown.map((c) => (
          <div key={c.candidate_id} className="chordcell" style={{ padding: 12 }}>
            <div className="row"><strong>{c.label}</strong><span className="strip-sub">{c.family}</span><span className="grow" />
              <span className={`chip ${c.status === "detected" ? "ok" : "warn"}`}>{c.status}</span></div>
            <div className="strip-sub" style={{ marginTop: 4 }}>
              similarity {c.score.toFixed(3)} &middot; AST {c.evidence.ast_max?.toFixed(2) ?? "-"}
              {c.intervals_ms.length ? ` · ${c.intervals_ms.slice(0, 3).map(([a, b]) => `${(a / 1000).toFixed(0)}-${(b / 1000).toFixed(0)}s`).join(", ")}${c.intervals_ms.length > 3 ? " ..." : ""}` : ""}</div>
            <div style={{ marginTop: 4 }} title={c.extract_note ?? ""}>{note[c.extract_status] ?? c.extract_status}</div>
          </div>))}
      </div>
    </div>);
}
