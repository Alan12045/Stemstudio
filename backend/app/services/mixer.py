"""Offline mix render. Pan law matches Web Audio StereoPannerNode (equal-power, stereo input) so playback == export."""
import math
import numpy as np


def pan_stereo(x: np.ndarray, p: float) -> np.ndarray:
    p = max(-1.0, min(1.0, p)); L, R = x[0].astype(np.float64), x[1].astype(np.float64)
    if p <= 0:
        t = (p + 1) * math.pi / 2
        return np.stack([L + R * math.cos(t), R * math.sin(t)])
    t = p * math.pi / 2
    return np.stack([L * math.cos(t), R + L * math.sin(t)])


def render(tracks: list[dict], master_gain: float, n: int) -> tuple[np.ndarray, dict]:
    """tracks: [{audio (2,n), gain, pan, mute, solo}]. Solo wins over mute for soloed tracks; if any solo, non-solo silent."""
    any_solo = any(t["solo"] for t in tracks)
    out = np.zeros((2, n), dtype=np.float64); used = 0
    for t in tracks:
        audible = t["solo"] if any_solo else not t["mute"]
        if not audible: continue
        out += pan_stereo(t["audio"], t["pan"]) * t["gain"]; used += 1
    out *= master_gain
    peak = float(np.abs(out).max()) if out.size else 0.0
    report = {"tracks_mixed": used, "peak_before_limit": peak, "attenuation_db": 0.0}
    if peak > 0.999:            # common attenuation (no per-sample limiter) to avoid clipping; reported
        g = 0.999 / peak; out *= g; report["attenuation_db"] = round(20 * math.log10(g), 3)
    return out.astype(np.float32), report


def add_metronome(out: np.ndarray, beats_s: list[float], sr: int = 44100, gain: float = 0.35) -> np.ndarray:
    """Mix a short 1 kHz click at every beat in the analysed beat grid. Added to the export only on request."""
    y = out.astype(np.float64).copy(); n = int(0.03 * sr); t = np.arange(n) / sr
    click = gain * np.sin(2 * np.pi * 1000 * t) * np.exp(-t * 120)
    for b in beats_s:
        i = int(b * sr)
        if i + n <= y.shape[1]: y[:, i:i + n] += click
    peak = float(np.abs(y).max())
    if peak > 0.999: y *= 0.999 / peak
    return y.astype(np.float32)
