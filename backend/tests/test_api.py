import io, uuid, numpy as np, soundfile as sf, pytest
from fastapi.testclient import TestClient
from app.main import app
from app import worker
from app.db import SessionLocal
from app.models import Version, Stem, Asset, Project
from app.config import settings

@pytest.fixture(scope="module")
def c():
    worker.pool.submit = lambda *a, **k: None   # API tests do not run inference; see e2e_run.py / benchmark for real runs
    with TestClient(app) as cl: yield cl

def wav(seconds=2, ch=2):
    t = np.arange(int(44100 * seconds)) / 44100; x = 0.2 * np.sin(2 * np.pi * 330 * t)
    b = io.BytesIO(); sf.write(b, np.stack([x] * ch, 1), 44100, format="WAV"); return b.getvalue()

def up(c, data, name="a.wav", rights="true"):
    return c.post("/api/v1/projects", files={"file": (name, data)}, data={"rights_confirmed": rights})

def test_T01_upload_validation(c):
    assert up(c, wav(), rights="false").status_code == 422
    assert up(c, b"").status_code == 422
    r = up(c, b"this is not audio at all" * 100); assert r.status_code == 422 and r.json()["error"]["code"] == "CORRUPT_AUDIO"
    assert up(c, wav(), name="evil/../../x.wav").status_code == 201
    old = settings.max_duration_sec; settings.max_duration_sec = 1
    r = up(c, wav(2)); settings.max_duration_sec = old; assert r.json()["error"]["code"] == "TOO_LONG"
    old = settings.max_upload_mb; settings.max_upload_mb = 0
    r = up(c, wav()); settings.max_upload_mb = old; assert r.status_code == 413

def test_job_rules_and_idempotency(c):
    pid = up(c, wav()).json()["id"]
    assert c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": "bogus"}).status_code == 422
    assert c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": "custom"}).status_code == 422
    assert c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": "custom", "query": "tabla"}).status_code == 409  # no base version yet
    h = {"Idempotency-Key": str(uuid.uuid4())}
    a = c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": "quick4"}, headers=h); b = c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": "quick4"}, headers=h)
    assert a.status_code == 202 and a.json()["job_id"] == b.json()["job_id"]
    assert c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": "quick4"}).status_code == 409  # identical active job
    jid = a.json()["job_id"]; assert c.post(f"/api/v1/jobs/{jid}/cancel").json()["status"] == "cancelled"
    assert c.post(f"/api/v1/jobs/{jid}/cancel").status_code == 409
    assert c.delete(f"/api/v1/projects/{pid}").status_code == 204 and c.get(f"/api/v1/projects/{pid}").status_code == 404

def _seed_version(c):
    """Insert a committed version with two real tone stems (arithmetic fixture, not an AI result)."""
    pid = up(c, wav()).json()["id"]
    with SessionLocal() as db:
        p = db.get(Project, pid); v = Version(project_id=pid, mode="quick4", status="committed"); db.add(v); db.flush(); ids = []
        for i, f in enumerate((220, 440)):
            t = np.arange(88200) / 44100; x = np.stack([0.2 * np.sin(2 * np.pi * f * t)] * 2, 1).astype("float32")
            key = f"{uuid.uuid4()}.wav"; sf.write(str(settings.storage_root / key), x, 44100, subtype="FLOAT")
            a = Asset(object_key=key, mime="audio/wav", bytes=1, sha256="0" * 64, sample_count=88200); db.add(a); db.flush()
            s = Stem(version_id=v.id, asset_id=a.id, label=f"t{i}", role="active", quality="usable", peaks=[0.2]); db.add(s); db.flush(); ids.append(s.id)
        v.mix = {"master_gain": 1.0, "tracks": {i: {"gain": 1, "pan": 0, "mute": False, "solo": False} for i in ids}}
        p.current_version_id = v.id; p.status = "ready"; db.commit(); return pid, v.id, ids

def test_mix_revision_and_export_T07(c):
    pid, vid, ids = _seed_version(c)
    v = c.get(f"/api/v1/projects/{pid}/versions/current").json(); rev = v["mix_revision"]
    m = v["mix"]; m["tracks"][ids[0]]["mute"] = True
    assert c.patch(f"/api/v1/projects/{pid}/versions/{vid}/mix", json={"expected_revision": rev, "mix": m}).status_code == 200
    r = c.patch(f"/api/v1/projects/{pid}/versions/{vid}/mix", json={"expected_revision": rev, "mix": m}); assert r.status_code == 409 and r.json()["error"]["retryable"]
    e = c.post(f"/api/v1/projects/{pid}/exports", json={"bit_depth": "32f"}).json(); assert e["report"]["tracks_mixed"] == 1
    data = c.get(e["download_url"]).content; y, sr = sf.read(io.BytesIO(data), dtype="float32")
    t = np.arange(88200) / 44100; assert sr == 44100 and np.allclose(y[:, 0], 0.2 * np.sin(2 * np.pi * 440 * t), atol=1e-6)
    m["tracks"][ids[1]]["mute"] = True; rev += 1
    c.patch(f"/api/v1/projects/{pid}/versions/{vid}/mix", json={"expected_revision": rev, "mix": m})
    assert c.post(f"/api/v1/projects/{pid}/exports", json={}).status_code == 422   # nothing audible: explicit, not silent audio

def test_T09_deleted_assets_denied_and_files_removed(c):
    pid, vid, ids = _seed_version(c)
    v = c.get(f"/api/v1/projects/{pid}/versions/current").json(); url = v["stems"][0]["download_url"]
    assert c.get(url).status_code == 200
    assert c.delete(f"/api/v1/projects/{pid}").status_code == 204
    assert c.get(url).status_code == 404

def test_analysis_job_manual_edit_and_export_transform(c):
    pid, vid, ids = _seed_version(c)
    with SessionLocal() as db:
        from app.models import Analysis
        db.add(Analysis(version_id=vid, bpm=120.0, beats_s=[0.5 * i for i in range(4)], key={"label": "C major"}, chords=[], manual_fields=[])); db.commit()
    v = c.get(f"/api/v1/projects/{pid}/versions/current").json(); a = v["analysis"]; assert a["bpm"] == 120.0
    r = c.patch(f"/api/v1/projects/{pid}/versions/{vid}/analysis", json={"expected_revision": a["revision"], "bpm": 90.0}); assert r.status_code == 200 and "bpm" in r.json()["manual_fields"]
    assert c.patch(f"/api/v1/projects/{pid}/versions/{vid}/analysis", json={"expected_revision": a["revision"], "bpm": 91.0}).status_code == 409
    e = c.post(f"/api/v1/projects/{pid}/exports", json={"bit_depth": "16", "tempo": 2.0, "semitones": 0, "metronome": True}); assert e.status_code == 201, e.text
    y, sr = sf.read(io.BytesIO(c.get(e.json()["download_url"]).content)); assert abs(len(y) / sr - 1.0) < 0.1   # 2 s of audio at 2x tempo
    assert c.post(f"/api/v1/projects/{pid}/exports", json={"tempo": 3.0}).status_code == 422
