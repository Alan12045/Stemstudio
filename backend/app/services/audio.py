"""Audio IO: probing, canonicalisation (44.1 kHz stereo float32), peaks, mixing."""
import hashlib, json, subprocess
from pathlib import Path
import numpy as np
import soundfile as sf

SR = 44100


class AudioError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message); self.code, self.message = code, message


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def probe(path: Path, max_duration: int) -> dict:
    """Decode-probe with ffprobe (no shell, timeout). Validates by real decode, not suffix/MIME."""
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                            "stream=codec_name,channels,sample_rate:format=duration,format_name",
                            "-of", "json", str(path)], capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired:
        raise AudioError("CORRUPT_AUDIO", "Probe timed out")
    if r.returncode != 0:
        raise AudioError("CORRUPT_AUDIO", "File is not decodable audio")
    j = json.loads(r.stdout or "{}")
    if not j.get("streams"):
        raise AudioError("UNSUPPORTED_MEDIA", "No audio stream found")
    s = j["streams"][0]
    dur = float(j.get("format", {}).get("duration") or 0)
    ch = int(s.get("channels") or 0)
    if dur <= 0:
        raise AudioError("CORRUPT_AUDIO", "Zero or unknown duration")
    if dur > max_duration:
        raise AudioError("TOO_LONG", f"Duration {dur:.0f}s exceeds limit {max_duration}s")
    if ch < 1 or ch > 2:
        raise AudioError("UNSUPPORTED_MEDIA", f"Unsupported channel count {ch}")
    return {"codec": s.get("codec_name"), "channels": ch, "sample_rate": int(s.get("sample_rate") or 0),
            "duration_sec": dur, "container": j["format"].get("format_name")}


def canonicalize(src: Path, dst: Path) -> dict:
    """Decode to 44.1 kHz stereo float32 WAV. Mono is duplicated. Original is never modified."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vn", "-ac", "2", "-ar", str(SR),
                        "-c:a", "pcm_f32le", str(dst)], capture_output=True, text=True, timeout=600)
    if r.returncode != 0:
        raise AudioError("CORRUPT_AUDIO", "Decode failed: " + r.stderr[-200:])
    info = sf.info(str(dst))
    return {"sample_rate": info.samplerate, "channels": info.channels, "sample_count": info.frames}


def read(path: Path) -> np.ndarray:
    x, sr = sf.read(str(path), dtype="float32", always_2d=True)
    assert sr == SR, f"expected {SR} Hz got {sr}"
    return x.T.copy()  # (channels, samples)


def write(path: Path, x: np.ndarray):
    sf.write(str(path), x.T.astype("float32"), SR, subtype="FLOAT")


def peaks(x: np.ndarray, n: int = 1200) -> list[float]:
    m = np.abs(x).max(axis=0)
    if len(m) == 0:
        return []
    edges = np.linspace(0, len(m), n + 1, dtype=int)
    return [round(float(m[a:b].max()) if b > a else 0.0, 4) for a, b in zip(edges[:-1], edges[1:])]
