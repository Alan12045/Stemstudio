"""Job state machine: a failed or cancelled job must settle (never stay "running") and publish nothing.

These run without any model: the separation step is either skipped (calling _finish directly) or driven by a fake runner
that exits non-zero, so the job never downloads a checkpoint."""
import sys, uuid
import numpy as np, soundfile as sf, pytest
from app import migrate, worker
from app.config import settings
from app.db import engine, SessionLocal
from app.models import Asset, Job, Project, Stem, Version


@pytest.fixture(scope="module", autouse=True)
def _schema():
    migrate.run(engine)


def _wav(key: str, frames: int = 88200) -> None:
    t = np.arange(frames) / 44100
    x = np.stack([0.2 * np.sin(2 * np.pi * 220 * t)] * 2, 1).astype("float32")
    sf.write(str(settings.storage_root / key), x, 44100, subtype="FLOAT")


def _asset(db, suffix: str) -> Asset:
    a = Asset(object_key=f"{uuid.uuid4()}{suffix}", mime="audio/wav", bytes=1, sha256="0" * 64, sample_count=88200)
    db.add(a); db.flush(); _wav(a.object_key)
    return a


def _job(stem_count: int = 2, committed: bool = False, job_status: str = "running"):
    """A project with a running quick4 job (and, optionally, stems already stored on its version)."""
    with SessionLocal() as db:
        orig = _asset(db, ".wav")
        p = Project(title="t", original_asset_id=orig.id, canonical_asset_id=orig.id, status="processing")
        db.add(p); db.flush()
        v = Version(project_id=p.id, mode="quick4", status="committed" if committed else "building")
        db.add(v); db.flush()
        files = []
        for i in range(stem_count):
            a = _asset(db, ".wav")
            db.add(Stem(version_id=v.id, asset_id=a.id, label=f"s{i}", role="active", quality="usable"))
            files.append(settings.storage_root / a.object_key)
        if committed:
            p.current_version_id = v.id; p.status = "ready"
        j = Job(project_id=p.id, version_id=v.id, type="quick4", status=job_status, stage="queued",
                lease_token="lease-1" if job_status == "running" else None, idempotency_key=str(uuid.uuid4()),
                request_json={"mode": "quick4", "query": None, "language": None})
        db.add(j); db.commit()
        return j.id, p.id, v.id, files


def _settle(jid: str, status: str) -> None:
    ctx = worker._Ctx(jid); ctx.lease = "lease-1"
    if status == "failed":
        worker._finish(jid, "failed", "failed", "SEPARATION_FAILED", "boom", ctx)
    else:
        worker._finish(jid, "cancelled", "cancelled", None, None, ctx)


def _state(jid, pid, vid):
    with SessionLocal() as db:
        return db.get(Job, jid), db.get(Project, pid), db.get(Version, vid), db.query(Stem).filter_by(version_id=vid).all()


@pytest.mark.parametrize("status", ["failed", "cancelled"])
def test_failed_or_cancelled_job_settles_and_discards_stems(status):
    jid, pid, vid, files = _job(stem_count=3)
    _settle(jid, status)
    j, p, v, stems = _state(jid, pid, vid)
    assert j.status == status, f"job must not stay {j.status!r}"
    assert j.stage == status
    if status == "failed":
        assert j.error_code == "SEPARATION_FAILED"
    else:
        assert j.error_code is None
    assert stems == [] and all(not f.exists() for f in files), "uncommitted stems and their files must be dropped"
    assert p.status == ("failed" if status == "failed" else "new")
    assert p.current_version_id is None and v.status == "building", "nothing is published"


def test_failed_analysis_on_a_committed_version_keeps_it():
    jid, pid, vid, files = _job(stem_count=2, committed=True)
    _settle(jid, "failed")
    j, p, v, stems = _state(jid, pid, vid)
    assert j.status == "failed" and j.error_code == "SEPARATION_FAILED"
    assert v.status == "committed" and p.current_version_id == vid and len(stems) == 2
    assert all(f.exists() for f in files)


def test_pipeline_failure_settles_the_job(tmp_path, monkeypatch):
    """The real _run wrapper: the model subprocess fails, the job ends as failed instead of staying running."""
    fake = tmp_path / "fake_demucs.py"
    fake.write_text(f"#!{sys.executable}\nimport sys\nsys.stderr.write('out of memory\\n')\nraise SystemExit(1)\n")
    fake.chmod(0o755)
    monkeypatch.setattr("app.services.separation.DEMUCS_PY", str(fake))

    jid, pid, vid, files = _job(stem_count=0, job_status="queued")
    worker._run(jid)
    j, p, v, stems = _state(jid, pid, vid)
    assert j.status == "failed", f"job must not stay {j.status!r}"
    assert j.error_code in ("SEPARATION_FAILED", "OUT_OF_MEMORY") and j.error_message
    assert p.status == "failed"
