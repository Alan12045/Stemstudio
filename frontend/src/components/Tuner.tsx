import { useCallback, useEffect, useRef, useState } from "react";
import { detectPitch, freqToNote, noteName, type Notation } from "../audio/music";

type Phase = "idle" | "asking" | "listening" | "denied" | "nomic" | "busy" | "unsupported" | "error";
const MESSAGES: Partial<Record<Phase, string>> = {
  denied: "Microphone access is blocked. Click the lock or camera icon in the address bar, set Microphone to Allow, then press Start again.",
  nomic: "No microphone was found. Plug one in or check your system sound settings, then press Start again.",
  busy: "The microphone is in use by another app or tab. Close it and press Start again.",
  unsupported: "This browser or page cannot use the microphone. Open Stem Studio at http://localhost:8000 (or https) in a current Chrome, Edge or Firefox.",
};

/** Microphone tuner. Pitch is detected in the browser (YIN); audio is never recorded or sent anywhere. The mic is released when the tuner closes. */
export default function Tuner({ onClose, notation, saPc }: { onClose: () => void; notation: Notation; saPc: number }) {
  const [phase, setPhase] = useState<Phase>("idle"); const [err, setErr] = useState("");
  const [a4, setA4] = useState(() => +(localStorage.getItem("ss.a4") ?? 440));
  const [read, setRead] = useState<{ freq: number; pc: number; octave: number; cents: number } | null>(null);
  const stream = useRef<MediaStream | null>(null), ctx = useRef<AudioContext | null>(null), raf = useRef(0), a4Ref = useRef(a4), hold = useRef(0), smooth = useRef<number[]>([]);
  a4Ref.current = a4;

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
    void ctx.current?.close().catch(() => undefined); ctx.current = null; setRead(null);
  }, []);
  useEffect(() => stop, [stop]);
  const dlg = useRef<HTMLDivElement>(null);
  useEffect(() => {   // modal behaviour: focus moves in, Tab stays inside, Escape closes, focus returns to the opener
    const opener = document.activeElement as HTMLElement | null; const els = () => [...(dlg.current?.querySelectorAll<HTMLElement>("button:not(:disabled),input,select") ?? [])];
    (dlg.current?.querySelector(".btn.primary") as HTMLElement | null)?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab") return; const f = els(); if (!f.length) return; const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); opener?.focus?.(); };
  }, [onClose]);

  const start = async () => {
    stop(); setErr("");
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) { setPhase("unsupported"); return; }
    setPhase("asking");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });   // raw signal: processing distorts pitch
      stream.current = s; const ac = new AudioContext(); ctx.current = ac; await ac.resume();
      const an = ac.createAnalyser(); an.fftSize = 4096; ac.createMediaStreamSource(s).connect(an);   // not connected to speakers: no feedback
      const buf = new Float32Array(an.fftSize); setPhase("listening");
      const loop = () => {
        an.getFloatTimeDomainData(buf); const r = detectPitch(buf, ac.sampleRate);
        if (r && r.clarity > 0.85) {
          smooth.current = [...smooth.current.slice(-4), r.freq].sort((x, y) => x - y);                   // median of 5 frames
          const f = smooth.current[Math.floor(smooth.current.length / 2)]; hold.current = performance.now();
          setRead({ freq: f, ...freqToNote(f, a4Ref.current) });
        } else if (performance.now() - hold.current > 700) { smooth.current = []; setRead(null); }
        raf.current = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) {
      const n = (e as DOMException).name;
      setPhase(n === "NotAllowedError" || n === "SecurityError" ? "denied" : n === "NotFoundError" || n === "OverconstrainedError" ? "nomic" : n === "NotReadableError" || n === "AbortError" ? "busy" : "error");
      setErr(String((e as Error).message ?? e));
    }
  };
  const inTune = read && Math.abs(read.cents) <= 5;
  const ncol = !read ? "var(--faint)" : inTune ? "var(--accent)" : Math.abs(read.cents) <= 20 ? "var(--warn)" : "var(--err)";
  return (
    <div className="modal-back" onClick={onClose}>
      <div ref={dlg} className="modal" role="dialog" aria-labelledby="tuner-h" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 style={{ margin: 0 }} id="tuner-h">Tuner</h2><span className="grow" /><button className="btn sm ghost" onClick={onClose} aria-label="Close tuner">Close</button></div>
        {phase !== "listening" && (
          <div style={{ textAlign: "center", padding: "10px 0" }}>
            <p className="muted" style={{ marginTop: 0 }}>Play or sing one note near your microphone. Your browser will ask to use the microphone. Audio stays on this computer and is not recorded.</p>
            <button className="btn primary" onClick={start} disabled={phase === "asking"}>{phase === "asking" ? "Waiting for permission..." : "Start microphone"}</button>
            {MESSAGES[phase] && <p className="err" role="alert" style={{ marginBottom: 0 }}>{MESSAGES[phase]}</p>}
            {phase === "error" && <p className="err" role="alert">Could not start the microphone: {err}</p>}
          </div>)}
        {phase === "listening" && (
          <div style={{ textAlign: "center" }} aria-live="polite">
            <div aria-label={read ? `${noteName(read.pc, notation, saPc)}${read.octave}, ${read.cents} cents` : "No note"} style={{ fontSize: 76, fontWeight: 750, lineHeight: 1.1, color: ncol, minHeight: 84 }}>{read ? noteName(read.pc, notation, saPc) : "\u2013"}<span style={{ fontSize: 24, opacity: .7 }}>{read ? read.octave : ""}</span></div>
            <div className="muted" style={{ minHeight: 22 }}>{read ? `${read.freq.toFixed(1)} Hz${notation === "sargam" ? ` \u00b7 ${noteName(read.pc, "western", 0)}` : ""}` : "Listening... play a single note"}</div>
            <div role="meter" aria-label="Cents from nearest note" aria-valuemin={-50} aria-valuemax={50} aria-valuenow={read?.cents ?? 0} style={{ position: "relative", height: 46, margin: "14px 8px 6px", background: "var(--bg2)", border: "1px solid var(--border)", borderRadius: 12 }}>
              <div style={{ position: "absolute", left: "50%", top: 6, bottom: 6, width: 2, background: "var(--border2)" }} />
              <div style={{ position: "absolute", left: "45%", width: "10%", top: 0, bottom: 0, background: "rgba(61,220,151,.10)" }} />
              {read && <div style={{ position: "absolute", top: 6, bottom: 6, width: 6, borderRadius: 3, background: ncol, left: `calc(${50 + Math.max(-50, Math.min(50, read.cents))}% - 3px)`, transition: "left .08s linear" }} />}
            </div>
            <div className="row" style={{ justifyContent: "space-between", margin: "0 8px" }}><span className="strip-sub">flat</span><b style={{ color: ncol }}>{read ? `${read.cents > 0 ? "+" : ""}${read.cents} cents${inTune ? " \u00b7 in tune" : read.cents > 0 ? " \u00b7 sharp" : " \u00b7 flat"}` : ""}</b><span className="strip-sub">sharp</span></div>
          </div>)}
        <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>Reference A4 =
          <input type="number" min={400} max={480} step={1} value={a4} aria-label="Reference pitch for A4 in hertz" style={{ width: 84 }} onChange={(e) => { const v = Math.max(400, Math.min(480, +e.target.value || 440)); setA4(v); localStorage.setItem("ss.a4", String(v)); }} /> Hz</label>
        {phase === "listening" && <button className="btn sm" onClick={() => { stop(); setPhase("idle"); }}>Stop microphone</button>}
      </div>
    </div>);
}
