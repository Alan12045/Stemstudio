"""Tempo / pitch transforms for export (blueprint 9, T14). Independent tempo and pitch via FFmpeg rubberband when the
FFmpeg build has it; otherwise asetrate (pitch) + atempo chain (tempo), which preserves duration semantics but is lower quality."""
import math, subprocess, functools
from pathlib import Path


@functools.lru_cache(maxsize=1)
def has_rubberband() -> bool:
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True, timeout=20)
        return " rubberband " in r.stdout
    except Exception:
        return False


def _atempo_chain(t: float) -> str:
    parts = []
    while t > 2.0: parts.append("atempo=2.0"); t /= 2.0
    while t < 0.5: parts.append("atempo=0.5"); t /= 0.5
    parts.append(f"atempo={t:.6f}")
    return ",".join(parts)


def build_filter(tempo: float, semitones: float, sr: int = 44100, force_fallback: bool = False) -> str:
    pitch = 2 ** (semitones / 12)
    if has_rubberband() and not force_fallback:
        return f"rubberband=tempo={tempo:.6f}:pitch={pitch:.6f}"
    # pitch up by `pitch` via faster sample rate (also speeds up by `pitch`), then compensate tempo
    return f"asetrate={sr * pitch:.3f},aresample={sr},{_atempo_chain(tempo / pitch)}"


def apply(src: Path, dst: Path, tempo: float, semitones: float, subtype_args: list[str], force_fallback=False):
    if not (0.5 <= tempo <= 2.0) or not (-12 <= semitones <= 12):
        raise ValueError("tempo must be 0.5-2.0 and semitones -12..12")
    f = build_filter(tempo, semitones, force_fallback=force_fallback)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", f, *subtype_args, str(dst)], capture_output=True, text=True, timeout=900)
    if r.returncode != 0: raise RuntimeError("transform failed: " + r.stderr[-300:])
