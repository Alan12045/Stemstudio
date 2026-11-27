"""T14: tempo/pitch independent; duration matches speed; pitch of a test tone correct. Synthetic tone fixtures with known frequency."""
import numpy as np, soundfile as sf, pytest
from app.services import transform

SR = 44100
def tone(f, sec=4):
    t = np.arange(SR * sec) / SR; return np.stack([0.3 * np.sin(2 * np.pi * f * t)] * 2, 1).astype("float32")
def peak_hz(x):
    m = x[:, 0][SR // 2: -SR // 2]; sp = np.abs(np.fft.rfft(m * np.hanning(len(m)))); return float(np.argmax(sp) * SR / len(m))

@pytest.mark.parametrize("fb", [False, True])
@pytest.mark.parametrize("tempo,st", [(1.0, 12), (1.0, -12), (2.0, 0), (0.5, 0), (1.25, 7)])
def test_duration_and_pitch(tmp_path, tempo, st, fb):
    src, dst = tmp_path / "a.wav", tmp_path / "b.wav"; sf.write(str(src), tone(440), SR, subtype="FLOAT")
    transform.apply(src, dst, tempo, st, ["-c:a", "pcm_f32le"], force_fallback=fb)
    y, sr = sf.read(str(dst), dtype="float32"); assert sr == SR
    assert abs(len(y) / SR - 4 / tempo) < 0.08, (len(y) / SR, 4 / tempo)
    want = 440 * 2 ** (st / 12); assert abs(peak_hz(y) - want) / want < 0.02, (peak_hz(y), want)
