import { westernName, type Notation } from "../audio/music";
/** Switch between Western (C D E) and Sargam (Sa Re Ga) note names, plus the Sa reference (Auto follows the song's key). Naming only. */
export default function NotationSwitch({ notation, onNotation, sa, onSa, autoSa, compact }: { notation: Notation; onNotation: (n: Notation) => void; sa: number | null; onSa: (v: number | null) => void; autoSa: number | null; compact?: boolean }) {
  return (
    <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
      <div className="seg" role="radiogroup" aria-label="Note names" onKeyDown={(e) => { if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)) { e.preventDefault(); const n = notation === "western" ? "sargam" : "western"; onNotation(n); setTimeout(() => (e.currentTarget.querySelector(`[data-n=${n}]`) as HTMLElement | null)?.focus(), 0); } }} style={{ margin: 0, padding: 3, flex: "none" }}>
        <button data-n="western" tabIndex={notation === "western" ? 0 : -1} style={{ whiteSpace: "nowrap", padding: "7px 14px", flex: "none" }} role="radio" aria-checked={notation === "western"} onClick={() => onNotation("western")}>C D E</button>
        <button data-n="sargam" tabIndex={notation === "sargam" ? 0 : -1} style={{ whiteSpace: "nowrap", padding: "7px 14px", flex: "none" }} role="radio" aria-checked={notation === "sargam"} onClick={() => onNotation("sargam")}>Sa Re Ga</button>
      </div>
      {notation === "sargam" && (
        <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>Sa =
          <select value={sa ?? "auto"} onChange={(e) => onSa(e.target.value === "auto" ? null : +e.target.value)} aria-label="Which pitch is Sa" style={{ padding: "5px 8px" }}>
            <option value="auto">{autoSa === null ? "Auto (C)" : `Auto (${westernName(autoSa)})`}</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{westernName(i)}</option>)}</select></label>)}
      {!compact && notation === "sargam" && <span className="strip-sub">komal swaras are lowercase, Ma&prime; is tivra Ma. Names only, no raga is detected.</span>}
    </div>);
}
