"""AudioSep integration glue, tested with a FAKE runner. This does not test AudioSep's separation quality."""
import numpy as np, soundfile as sf
from pathlib import Path
from app import worker
from app.services import audio
from app.services.separation import audiosep


class Ctx:
    def beat(self, *a, **k): pass
    def cancelled(self): return False


def test_health_unavailable_without_dir(monkeypatch):
    monkeypatch.setattr("app.services.separation.settings.audiosep_dir", "")
    assert audiosep.health()["available"] is False


def test_health_reports_missing_checkpoints(monkeypatch, tmp_path):
    (tmp_path / "pipeline.py").write_text("")
    monkeypatch.setattr("app.services.separation.settings.audiosep_dir", str(tmp_path))
    h = audiosep.health()
    assert h["available"] is False and "audiosep_base_4M_steps.ckpt" in h["error"]


def test_extract_resamples_pads_and_scores(monkeypatch, tmp_path):
    n = audio.SR * 2
    t = np.arange(n) / audio.SR
    src = np.stack([0.3 * np.sin(2 * np.pi * 440 * t)] * 2).astype(np.float32)

    def fake_run(inp, query, out, beat=None, should_cancel=None):
        assert query == "tabla"
        y = 0.15 * np.sin(2 * np.pi * 440 * np.arange(32000 * 2 - 100) / 32000)   # 32 kHz, slightly short
        sf.write(str(out), y.astype("float32"), 32000)
        return {"done": True}
    monkeypatch.setattr(worker.audiosep, "run", fake_run)
    tgt, ratio = worker._audiosep_extract(Ctx(), src, "tabla", tmp_path)
    assert tgt.shape == src.shape
    assert 0.4 < ratio < 0.6          # 0.15 / 0.3
    assert not list(Path(tmp_path).glob("as-*.wav"))   # temp files cleaned
