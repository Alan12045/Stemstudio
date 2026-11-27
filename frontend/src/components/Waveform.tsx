import { useEffect, useRef } from "react";
/** Draws real peak data returned by the server. Tracks with no audio data get no waveform (never fabricated). */
export default function Waveform({ peaks, color, duration, position, loop, onSeek }: { peaks: number[]; color: string; duration: number; position: () => number; loop: { a: number; b: number } | null; onSeek: (t: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0; const c = ref.current!; const g = c.getContext("2d")!;
    const draw = () => {
      const w = c.clientWidth * devicePixelRatio, h = c.clientHeight * devicePixelRatio;
      if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
      g.clearRect(0, 0, w, h);
      if (loop && duration) { g.fillStyle = "rgba(167,139,250,.18)"; g.fillRect((loop.a / duration) * w, 0, ((loop.b - loop.a) / duration) * w, h); }
      g.fillStyle = color; const n = peaks.length || 1;
      for (let x = 0; x < w; x++) { const v = peaks[Math.floor((x / w) * n)] ?? 0; const bh = Math.max(1, v * h * 0.95); g.fillRect(x, (h - bh) / 2, 1, bh); }
      g.fillStyle = "#fff"; g.fillRect((position() / (duration || 1)) * w, 0, 2, h);
      raf = requestAnimationFrame(draw);
    };
    draw(); return () => cancelAnimationFrame(raf);
  }, [peaks, color, duration, loop, position]);
  return <canvas ref={ref} className="wave" role="img" aria-label="Waveform. Click to seek."
    onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * duration); }} />;
}
