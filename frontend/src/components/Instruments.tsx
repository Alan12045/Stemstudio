import type { Candidate } from "../types/api";
const note: Record<string, string> = { extracted: "extracted", unsupported: "detected, not extracted (no model installed)", failed: "extraction failed", not_started: "not extracted" };
export default function Instruments({ cands }: { cands: Candidate[] }) {
  const shown = cands.filter((c) => c.status !== "rejected");
  if (!cands.length) return <p className="muted">No discovery was run on this version. Use Adaptive to discover instruments.</p>;
  return (
    <div>
      <p className="muted">Scores are raw model evidence (CLAP cosine similarity / AudioSet tag score), not probabilities, and are not calibrated. "Detected" is a heuristic.</p>
      {shown.length === 0 && <p>No reliable instrument candidates. The audio is left as Unknown / residual.</p>}
      <table><thead><tr><th>Instrument</th><th>Status</th><th>Similarity</th><th>AudioSet tag</th><th>Time spans</th><th>Extraction</th></tr></thead><tbody>
        {shown.map((c) => (<tr key={c.candidate_id}>
          <td>{c.label} <span className="muted">({c.family})</span></td>
          <td><span className={`badge ${c.status === "detected" ? "ok" : "warn"}`}>{c.status}</span></td>
          <td>{c.score.toFixed(3)}</td><td>{c.evidence.ast_max?.toFixed(2) ?? "-"}</td>
          <td className="muted">{c.intervals_ms.slice(0, 3).map(([a, b]) => `${(a / 1000).toFixed(0)}-${(b / 1000).toFixed(0)}s`).join(", ")}{c.intervals_ms.length > 3 ? " ..." : ""}</td>
          <td title={c.extract_note ?? ""}>{note[c.extract_status] ?? c.extract_status}</td></tr>))}
      </tbody></table>
    </div>);
}
