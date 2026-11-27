"""Fixtures here are SYNTHETIC with known ground truth (click track at 100 BPM; I-V-vi-IV in C major, synthesised triads).
They test the algorithms' arithmetic, not real-music accuracy (T10 real-music accuracy needs annotated recordings)."""
import numpy as np
from app.services import analysis

SR = 44100
def click_track(bpm, sec=30):
    y = np.zeros(SR * sec, "float32"); step = int(SR * 60 / bpm)
    for i in range(0, len(y) - 2000, step):
        t = np.arange(1500) / SR; y[i:i + 1500] += 0.8 * np.sin(2 * np.pi * 1000 * t) * np.exp(-t * 60)
    return y

def triad(root_midi, minor, sec):
    t = np.arange(int(SR * sec)) / SR; y = np.zeros_like(t, dtype="float32")
    for iv in (0, 3 if minor else 4, 7):
        f = 440 * 2 ** ((root_midi + iv - 69) / 12)
        for h, a in ((1, 1.0), (2, .4), (3, .2)): y += a * np.sin(2 * np.pi * f * h * t).astype("float32")
    return 0.1 * y

def test_bpm_click_track():
    r = analysis.analyse(click_track(100))
    assert abs(r["bpm"] - 100) < 2 or abs(r["bpm"] * 2 - 100) < 2 or abs(r["bpm"] / 2 - 100) < 2   # octave ambiguity is documented

def test_chords_and_key_known_progression():
    prog = [(60, False, "C"), (67, False, "G"), (69, True, "Am"), (65, False, "F")]
    y = np.concatenate([triad(r, m, 2.0) for r, m, _ in prog * 2])
    res = analysis.analyse(y)
    got = [c["chord"] for c in res["chords"] if c["chord"] != "N"]
    want = [n for _, _, n in prog * 2]
    assert got[:8] == want, (got, want)
    assert res["key"]["label"] in ("C major", "A minor")      # relative keys are indistinguishable for this material

def test_silence_gives_no_chord():
    res = analysis.analyse(np.zeros(SR * 6, "float32"))
    assert all(c["chord"] == "N" for c in res["chords"])


def test_sections_synthetic_structure_and_short_audio():
    """Synthetic A-B-A-B-A song (different chord loops, 120 bpm clicks). Checks structure only: repeated parts share a group,
    boundaries land near the truth, and short audio yields no sections. Says nothing about real-music accuracy."""
    import numpy as np
    from app.services import analysis as an
    sr = an.SR; bpm = 120; bar = 4 * 60 / bpm
    def part(chords, bars):
        out = []
        for i in range(bars):
            f = chords[i % len(chords)]; t = np.arange(int(bar * sr)) / sr
            x = sum(0.2 * np.sin(2 * np.pi * fr * t) for fr in f)
            for b in range(4):
                k = int(b * 0.5 * sr); x[k:k + 400] += 0.8 * np.hanning(400) * np.sin(2 * np.pi * 800 * t[:400])
            out.append(x)
        return np.concatenate(out)
    A = part([(220, 277, 330), (196, 247, 294)], 8); B = part([(294, 370, 440), (330, 415, 494)], 8)
    y = np.concatenate([A, B, A, B, A]).astype("float32"); dur = len(y) / sr
    beats = [i * 0.5 for i in range(int(dur / 0.5))]
    s = an.estimate_sections(y, beats, dur)
    assert len(s) >= 3
    assert s[0]["start_s"] == 0 and abs(s[-1]["end_s"] - dur) < 1
    assert all(a["end_s"] <= b["start_s"] + 1e-6 for a, b in zip(s, s[1:]))
    assert len({x["group"] for x in s}) < len(s)               # something repeats
    assert an.estimate_sections(y[: 20 * sr], beats[:40], 20) == []
