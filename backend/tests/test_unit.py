import numpy as np
from app.services import validation, mixer

def tone(f, n=44100, a=0.3):
    t = np.arange(n) / 44100; return np.stack([a*np.sin(2*np.pi*f*t)]*2).astype("float32")

def test_residual_consistency_T11():
    a, b, c = tone(220), tone(440, a=.2), tone(880, a=.1)
    mix = a + b + c + 0.01
    r = validation.residual_of(mix, [a, b]); cons = validation.consistency(mix, [a, b], r)
    assert cons["pass"] and cons["relative_rms_error"] <= 1e-5

def test_check_stem_flags_silence_and_clipping():
    assert validation.check_stem(np.zeros((2, 100), "float32"), 100)["quality"] == "low_quality"
    assert validation.check_stem(np.full((2, 100), 1.0, "float32"), 100)["quality"] == "low_quality"
    assert validation.check_stem(np.full((2, 90), .1, "float32"), 100)["quality"] == "failed"
    bad = np.full((2, 100), .1, "float32"); bad[0, 3] = np.nan
    assert validation.check_stem(bad, 100)["quality"] == "failed"

def test_si_sdr_perfect_and_noisy():
    x = tone(300)
    assert validation.si_sdr(x, x) > 60
    assert validation.si_sdr(x + np.random.default_rng(0).normal(0, .3, x.shape).astype("float32"), x) < 10

def test_pan_matches_webaudio_stereo_law():
    # Web Audio StereoPannerNode (stereo input): hard pan folds the opposite channel into the target side.
    x = np.stack([np.ones(4), np.ones(4)]).astype("float32")
    assert np.allclose(mixer.pan_stereo(x, 0), 1)
    l = mixer.pan_stereo(x, -1); assert np.allclose(l[0], 2) and np.allclose(l[1], 0, atol=1e-9)
    r = mixer.pan_stereo(x, 1); assert np.allclose(r[1], 2) and np.allclose(r[0], 0, atol=1e-9)
    h = mixer.pan_stereo(x, -0.5); assert np.allclose(h[0], 1 + np.cos(np.pi / 4)) and np.allclose(h[1], np.sin(np.pi / 4))

def test_render_mute_solo_and_attenuation_T07():
    a, b = tone(220), tone(440); n = a.shape[1]
    out, rep = mixer.render([{"audio": a, "gain": 1, "pan": 0, "mute": False, "solo": False}, {"audio": b, "gain": 1, "pan": 0, "mute": True, "solo": False}], 1.0, n)
    assert np.allclose(out, a, atol=1e-6) and rep["tracks_mixed"] == 1
    out, rep = mixer.render([{"audio": a, "gain": 1, "pan": 0, "mute": True, "solo": True}, {"audio": b, "gain": 1, "pan": 0, "mute": False, "solo": False}], 1.0, n)
    assert np.allclose(out, a, atol=1e-6)
    loud = tone(100, a=.9); out, rep = mixer.render([{"audio": loud, "gain": 1, "pan": 0, "mute": False, "solo": False}]*2, 1.0, n)
    assert np.abs(out).max() <= 0.9991 and rep["attenuation_db"] < 0
