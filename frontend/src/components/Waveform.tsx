import { useEffect, useRef } from "react";
import { viewOffset } from "../audio/music";
/** Draws real peak data returned by the server. Tracks with no audio data get no waveform (never fabricated). */
export default function Waveform({ peaks, color, duration, position, loop, onSeek, scale = 1, name = "track" }: { name?: string; peaks: number[]; color: string; duration: number; position: () => number; loop: { a: number; b: number } | null; onSeek: (t: number) => void; scale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null); const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0; const c = ref.current!; const g = c.getContext("2d")!;
    const draw = () => {
      const vw = box.current!.clientWidth; c.style.width = vw * scale + "px"; c.style.transform = `translateX(${-viewOffset(position(), duration, scale, vw)}px)`;
      const w = c.clientWidth * devicePixelRatio, h = c.clientHeight * devicePixelRatio;
      if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
      g.clearRect(0, 0, w, h);
      if (loop && duration) { g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect((loop.a / duration) * w, 0, ((loop.b - loop.a) / duration) * w, h); }
      g.fillStyle = color; const n = peaks.length || 1;
      for (let x = 0; x < w; x++) { const v = peaks[Math.floor((x / w) * n)] ?? 0; const bh = Math.max(1, v * h * 0.95); g.fillRect(x, (h - bh) / 2, 1, bh); }
      g.fillStyle = "#3DDC97"; g.fillRect((position() / (duration || 1)) * w, 0, 2, h);
      raf = requestAnimationFrame(draw);
    };
    draw(); return () => cancelAnimationFrame(raf);
  }, [peaks, color, duration, loop, position, scale]);
  return <div ref={box} className="wavebox"><canvas ref={ref} className="wave" role="img" aria-label={`${name} waveform. Click to seek, or use the Seek slider.`} style={{ width: "100%" }}
    onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * duration); }} /></div>;
}
