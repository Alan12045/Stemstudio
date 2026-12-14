import asyncio, json, logging, shutil, tempfile, uuid, hashlib
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Depends, UploadFile, File, Form, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.orm import Session
import numpy as np
import soundfile as sf
from .config import settings, ROOT
from .db import get_db, engine, Base, SessionLocal
from . import models as M
from .models import Project, Asset, Version, Job, JobEvent, Candidate, Stem, Export, Analysis
from .services import audio, discovery, mixer, transform
from .services.separation import demucs, audiosep
from . import worker

log = logging.getLogger("stemstudio")
MODES = {"quick2", "quick4", "quick6", "adaptive", "custom", "analysis", "lyrics"}


@asynccontextmanager
async def lifespan(app):
    _migrate()
    worker.recover()
    yield


def _migrate():
    """Bring the local SQLite database to the latest schema on start (safe to run repeatedly)."""
    if not settings.database_url.startswith("sqlite"): return
    from . import migrate
    migrate.run(engine)


def _has_alembic() -> bool:
    from sqlalchemy import inspect
    return "alembic_version" in inspect(engine).get_table_names()


app = FastAPI(title="Stem Studio", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
                   allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Disposition"])


def err(status: int, code: str, message: str, retryable=False):
    return HTTPException(status, detail={"error": {"code": code, "message": message, "retryable": retryable}})


@app.exception_handler(HTTPException)
async def http_exc(request: Request, exc: HTTPException):
    d = exc.detail if isinstance(exc.detail, dict) and "error" in exc.detail else {"error": {"code": "HTTP_ERROR", "message": str(exc.detail), "retryable": False}}
    return JSONResponse(d | {"request_id": str(uuid.uuid4())}, status_code=exc.status_code)


def get_project(db: Session, pid: str) -> Project:
    p = db.get(Project, pid)
    if not p or p.status == "deleted": raise err(404, "NOT_FOUND", "Project not found")
    return p


def stem_json(s: Stem):
    return {"id": s.id, "label": s.label, "family": s.family, "role": s.role, "quality": s.quality, "warnings": s.warnings,
            "metrics": s.metrics, "peaks": s.peaks, "model_run_id": s.model_run_id, "candidate_id": s.candidate_id,
            "download_url": f"/api/v1/assets/{s.asset_id}/download?name={s.label}"}


def cand_json(c: Candidate):
    return {"candidate_id": c.id, "label": c.label, "family": c.family, "status": c.status, "score_type": c.score_type, "score": c.score,
            "calibrated_probability": c.calibrated_probability, "intervals_ms": c.intervals_ms, "extract_status": c.extract_status,
            "extract_note": c.extract_note, "evidence": c.evidence}


def analysis_json(a: Analysis | None):
    if not a: return None
    return {"bpm": a.bpm, "bpm_confidence": a.bpm_confidence, "beats_s": a.beats_s, "key": a.key, "chords": a.chords, "lyrics": a.lyrics,
            "meta": a.meta, "manual_fields": a.manual_fields, "revision": a.revision}


def job_json(j: Job):
    return {"job_id": j.id, "project_id": j.project_id, "version_id": j.version_id, "type": j.type, "status": j.status, "stage": j.stage,
            "attempt": j.attempt, "progress": j.progress, "error": ({"code": j.error_code, "message": j.error_message} if j.error_code else None),
            "cancel_requested": j.cancel_requested, "created_at": j.created_at.isoformat()}


def project_json(db, p: Project):
    last = db.scalars(select(Job).where(Job.project_id == p.id).order_by(Job.created_at.desc()).limit(1)).first()
    return {"id": p.id, "title": p.title, "status": p.status, "current_version_id": p.current_version_id, "created_at": p.created_at.isoformat(),
            "source": p.source_info, "active_job": job_json(last) if last and last.status in ("queued", "running") else None,
            "last_job": job_json(last) if last else None}


@app.get("/api/v1/health")
def health():
    return {"ok": True, "demucs": demucs.health(), "discovery": discovery.health(), "open_vocab": audiosep.health()}


@app.get("/api/v1/models")
def models():
    reg = json.loads(settings.registry_path.read_text())["models"]
    h = {"demucs": demucs.health(), "ast": discovery.health(), "clap": discovery.health(), "audiosep": audiosep.health()}
    return {"device": settings.device, "registry": reg, "health": h,
            "capabilities": {"quick2": True, "quick4": True, "quick6": "experimental" if settings.enable_quick6 else False, "adaptive": True,
                             "custom_fixed_family": True, "custom_open_vocab": bool(audiosep.health().get("available"))}}


@app.post("/api/v1/projects", status_code=201)
def create_project(file: UploadFile = File(...), title: str = Form(""), rights_confirmed: bool = Form(False), db: Session = Depends(get_db)):
    if not rights_confirmed:
        raise err(422, "RIGHTS_REQUIRED", "You must confirm you have the rights to process this audio")
    limit = settings.max_upload_mb * 1024 * 1024
    q = settings.storage_root / "quarantine"; q.mkdir(exist_ok=True)
    qp = q / f"{uuid.uuid4()}.upload"; size = 0
    try:
        with open(qp, "wb") as out:
            while chunk := file.file.read(1 << 20):
                size += len(chunk)
                if size > limit: raise err(413, "TOO_LARGE", f"File exceeds {settings.max_upload_mb} MB")
                out.write(chunk)
        if size == 0: raise err(422, "EMPTY_FILE", "File is empty")
        try:
            info = audio.probe(qp, settings.max_duration_sec)
            canon_tmp = Path(tempfile.gettempdir()) / f"canon-{uuid.uuid4()}.wav"
            cinfo = audio.canonicalize(qp, canon_tmp)
        except audio.AudioError as ex:
            code = {"TOO_LONG": 422, "UNSUPPORTED_MEDIA": 415}.get(ex.code, 422)
            raise err(code, ex.code, ex.message)
        orig = Asset(object_key=f"{uuid.uuid4()}.orig", mime="application/octet-stream", bytes=size, sha256=audio.sha256_file(qp),
                     sample_rate=info["sample_rate"], channels=info["channels"])
        shutil.move(str(qp), settings.storage_root / orig.object_key); db.add(orig); db.flush()
        canon = worker.new_asset(db, canon_tmp, "audio/wav", cinfo)
        name = (title or Path(file.filename or "Untitled").stem)[:160] or "Untitled"
        p = Project(title=name, original_asset_id=orig.id, canonical_asset_id=canon.id, rights_confirmed=True, status="new",
                    source_info={"filename": (file.filename or "")[:200], **info, "canonical": cinfo})
        db.add(p); db.commit()
        return project_json(db, p)
    finally:
        qp.unlink(missing_ok=True)


@app.get("/api/v1/projects")
def list_projects(db: Session = Depends(get_db)):
    ps = db.scalars(select(Project).where(Project.status != "deleted").order_by(Project.created_at.desc())).all()
    return {"items": [project_json(db, p) for p in ps]}


@app.get("/api/v1/projects/{pid}")
def get_project_route(pid: str, db: Session = Depends(get_db)):
    p = get_project(db, pid); return project_json(db, p)


class PatchProject(BaseModel):
    title: str = Field(min_length=1, max_length=160)


@app.patch("/api/v1/projects/{pid}")
def patch_project(pid: str, body: PatchProject, db: Session = Depends(get_db)):
    p = get_project(db, pid); p.title = body.title; db.commit(); return project_json(db, p)


@app.delete("/api/v1/projects/{pid}", status_code=204)
def delete_project(pid: str, db: Session = Depends(get_db)):
    p = get_project(db, pid)
    if db.scalars(select(Job).where(Job.project_id == pid, Job.status.in_(["queued", "running"]))).first():
        raise err(409, "JOB_ACTIVE", "Cancel the running job before deleting this project")
    vids = [v.id for v in db.scalars(select(Version).where(Version.project_id == pid))]
    aids = {p.original_asset_id, p.canonical_asset_id}
    for s in db.scalars(select(Stem).where(Stem.version_id.in_(vids))): aids.add(s.asset_id); db.delete(s)
    for e in db.scalars(select(Export).where(Export.project_id == pid)):
        if e.asset_id: aids.add(e.asset_id)
        db.delete(e)
    for c in db.scalars(select(Candidate).where(Candidate.version_id.in_(vids))): db.delete(c)
    jids = [j.id for j in db.scalars(select(Job).where(Job.project_id == pid))]
    from .models import ModelRun
    for r in db.scalars(select(ModelRun).where(ModelRun.job_id.in_(jids))): db.delete(r)
    for e in db.scalars(select(JobEvent).where(JobEvent.job_id.in_(jids))): db.delete(e)
    for j in db.scalars(select(Job).where(Job.project_id == pid)): db.delete(j)
    p.current_version_id = None; db.flush()
    for v in db.scalars(select(Version).where(Version.project_id == pid)): db.delete(v)
    db.flush(); db.delete(p); db.flush()
    for a in db.scalars(select(Asset).where(Asset.id.in_([x for x in aids if x]))):
        (settings.storage_root / a.object_key).unlink(missing_ok=True); db.delete(a)
    db.commit()


class JobIn(BaseModel):
    mode: str
    query: str | None = Field(default=None, max_length=120)
    language: str | None = Field(default=None, pattern=r"^[a-z]{2,3}$")   # lyrics: ISO 639-1 code, empty = auto-detect


@app.post("/api/v1/projects/{pid}/jobs", status_code=202)
def create_job(pid: str, body: JobIn, idempotency_key: str | None = Header(default=None), db: Session = Depends(get_db)):
    p = get_project(db, pid)
    if body.mode not in MODES: raise err(422, "INVALID_MODE", f"mode must be one of {sorted(MODES)}")
    if body.mode == "quick6" and not settings.enable_quick6: raise err(422, "QUICK6_DISABLED", "Quick 6 is experimental and not benchmarked; set ENABLE_QUICK6=true to try it")
    if body.mode == "custom" and not (body.query and body.query.strip()): raise err(422, "QUERY_REQUIRED", "custom mode needs a query")
    if body.mode == "custom" and not p.current_version_id: raise err(409, "NO_BASE_VERSION", "Run a separation first, then add custom extractions")
    key = idempotency_key or str(uuid.uuid4())
    ex = db.scalars(select(Job).where(Job.idempotency_key == key)).first()
    if ex: return {"job_id": ex.id, "status": ex.status}
    outstanding = db.scalar(select(func.count()).select_from(Job).where(Job.status.in_(["queued", "running"])))
    if outstanding >= settings.max_outstanding_jobs: raise err(429, "QUOTA", "Too many outstanding jobs", True)
    dup = db.scalars(select(Job).where(Job.project_id == pid, Job.status.in_(["queued", "running"]))).first()
    if dup and dup.request_json == body.model_dump(): raise err(409, "DUPLICATE_JOB", f"Identical job {dup.id} already active")
    if body.mode in ("analysis", "lyrics"):
        if not p.current_version_id: raise err(409, "NO_BASE_VERSION", "Run a separation first, then analyse")
        ver = db.get(Version, p.current_version_id)
    else:
        ver = Version(project_id=pid, mode=body.mode, parent_version_id=p.current_version_id if body.mode == "custom" else None,
                      model_config_json={"mode": body.mode, "query": body.query}); db.add(ver); db.flush()
    j = Job(project_id=pid, version_id=ver.id, type=body.mode, idempotency_key=key, request_json=body.model_dump())
    db.add(j); db.flush(); db.add(JobEvent(job_id=j.id, payload={"status": "queued", "stage": "queued"})); db.commit()
    worker.enqueue(j.id)
    return {"job_id": j.id, "status": "queued"}


@app.get("/api/v1/jobs/{jid}")
def get_job(jid: str, db: Session = Depends(get_db)):
    j = db.get(Job, jid)
    if not j: raise err(404, "NOT_FOUND", "Job not found")
    return job_json(j)


@app.post("/api/v1/jobs/{jid}/cancel", status_code=202)
def cancel_job(jid: str, db: Session = Depends(get_db)):
    j = db.get(Job, jid)
    if not j: raise err(404, "NOT_FOUND", "Job not found")
    if j.status in ("completed", "partial", "failed", "cancelled"): raise err(409, "JOB_FINISHED", "Job already finished")
    j.cancel_requested = True
    if j.status == "queued":
        j.status = "cancelled"; j.stage = "cancelled"
    db.commit(); return job_json(j)


@app.get("/api/v1/jobs/{jid}/events")
async def job_events(jid: str, request: Request, last_event_id: str | None = Header(default=None)):
    start = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
    async def gen():
        cur = start
        while True:
            if await request.is_disconnected(): return
            with SessionLocal() as db:
                evs = db.scalars(select(JobEvent).where(JobEvent.job_id == jid, JobEvent.id > cur).order_by(JobEvent.id)).all()
                j = db.get(Job, jid)
                for e in evs:
                    cur = e.id; yield f"id: {e.id}\ndata: {json.dumps(e.payload)}\n\n"
                if j and j.status in ("completed", "partial", "failed", "cancelled") and not evs: return
            await asyncio.sleep(1)
    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


def _version(db, pid, vid):
    p = get_project(db, pid)
    v = db.get(Version, p.current_version_id if vid == "current" else vid)
    if not v or v.project_id != pid: raise err(404, "NOT_FOUND", "Version not found")
    return p, v


@app.get("/api/v1/projects/{pid}/versions/{vid}")
def get_version(pid: str, vid: str, db: Session = Depends(get_db)):
    p, v = _version(db, pid, vid)
    stems = db.scalars(select(Stem).where(Stem.version_id == v.id)).all()
    cands = db.scalars(select(Candidate).where(Candidate.version_id == v.id).order_by(Candidate.score.desc())).all()
    canon = db.get(Asset, p.canonical_asset_id)
    return {"id": v.id, "mode": v.mode, "status": v.status, "mix": v.mix, "mix_revision": v.mix_revision, "model_config": v.model_config_json,
            "duration_sec": canon.sample_count / audio.SR, "sample_rate": audio.SR,
            "mixture_url": f"/api/v1/assets/{canon.id}/download?name={p.title}", "stems": [stem_json(s) for s in stems],
            "candidates": [cand_json(c) for c in cands], "analysis": analysis_json(db.get(Analysis, v.id))}


class MixIn(BaseModel):
    expected_revision: int
    mix: dict


@app.patch("/api/v1/projects/{pid}/versions/{vid}/mix")
def patch_mix(pid: str, vid: str, body: MixIn, db: Session = Depends(get_db)):
    p, v = _version(db, pid, vid)
    if body.expected_revision != v.mix_revision: raise err(409, "STALE_REVISION", "Mix was changed elsewhere; reload", True)
    ids = {s.id for s in db.scalars(select(Stem).where(Stem.version_id == v.id))}
    tracks = body.mix.get("tracks", {})
    if set(tracks) - ids: raise err(422, "UNKNOWN_STEM", "Mix references unknown stems")
    for t in tracks.values():
        t["gain"] = max(0.0, min(4.0, float(t.get("gain", 1)))); t["pan"] = max(-1.0, min(1.0, float(t.get("pan", 0))))
        t["mute"] = bool(t.get("mute")); t["solo"] = bool(t.get("solo"))
    v.mix = {"master_gain": max(0.0, min(2.0, float(body.mix.get("master_gain", 1)))), "tracks": tracks}
    v.mix_revision += 1; db.commit(); return {"mix": v.mix, "mix_revision": v.mix_revision}


class AnalysisPatch(BaseModel):
    expected_revision: int
    bpm: float | None = Field(default=None, gt=20, lt=400)
    key: dict | None = None
    chords: list[dict] | None = None
    lyrics: list[dict] | None = None


@app.patch("/api/v1/projects/{pid}/versions/{vid}/analysis")
def patch_analysis(pid: str, vid: str, body: AnalysisPatch, db: Session = Depends(get_db)):
    """Manual corrections persist (T10) and are protected from being overwritten by a re-run."""
    p, v = _version(db, pid, vid); a = db.get(Analysis, v.id)
    if not a: a = Analysis(version_id=v.id, revision=0); db.add(a); db.flush()
    if body.expected_revision != a.revision: raise err(409, "STALE_REVISION", "Analysis changed elsewhere; reload", True)
    man = set(a.manual_fields or [])
    if body.bpm is not None:
        a.bpm = body.bpm; a.bpm_confidence = 1.0; man.add("bpm")
        if a.beats_s:                                  # rebuild grid at the corrected tempo, keeping the first beat as anchor
            step = 60.0 / body.bpm; t0 = a.beats_s[0]; dur = (db.get(Asset, p.canonical_asset_id).sample_count or 0) / audio.SR
            a.beats_s = [round(t0 + i * step, 3) for i in range(int((dur - t0) / step) + 1)]
    if body.key is not None: a.key = {**body.key, "label": body.key.get("label") or f"{body.key.get('tonic','?')} {body.key.get('mode','')}".strip(), "manual": True}; man.add("key")
    if body.chords is not None: a.chords = body.chords; man.add("chords")
    if body.lyrics is not None: a.lyrics = body.lyrics; man.add("lyrics")
    a.manual_fields = sorted(man); a.revision += 1; db.commit()
    return analysis_json(a)


class StemPatch(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=80)


@app.patch("/api/v1/projects/{pid}/versions/{vid}/stems/{sid}")
def patch_stem(pid: str, vid: str, sid: str, body: StemPatch, db: Session = Depends(get_db)):
    p, v = _version(db, pid, vid); s = db.get(Stem, sid)
    if not s or s.version_id != v.id: raise err(404, "NOT_FOUND", "Stem not found")
    if body.label: s.label = body.label
    db.commit(); return stem_json(s)


class ExportIn(BaseModel):
    version_id: str = "current"
    kind: str = "mix"            # only the full mix is rendered (see create_export)
    stem_id: str | None = None   # unused; a single stem downloads from its own download_url
    bit_depth: str = "24"        # 16 | 24 | 32f
    tempo: float = Field(default=1.0, ge=0.5, le=2.0)
    semitones: float = Field(default=0.0, ge=-12, le=12)
    metronome: bool = False      # omitted unless requested (blueprint 9)


@app.post("/api/v1/projects/{pid}/exports", status_code=201)
def create_export(pid: str, body: ExportIn, db: Session = Depends(get_db)):
    p, v = _version(db, pid, body.version_id)
    if body.kind != "mix":     # only the full mix is rendered; a single stem has its own download_url
        raise err(422, "UNSUPPORTED_EXPORT", f"kind must be 'mix'; '{body.kind}' is not implemented")
    sub = {"16": "PCM_16", "24": "PCM_24", "32f": "FLOAT"}.get(body.bit_depth)
    if not sub: raise err(422, "INVALID_BIT_DEPTH", "bit_depth must be 16, 24 or 32f")
    stems = db.scalars(select(Stem).where(Stem.version_id == v.id)).all()
    snapshot = {"mix": json.loads(json.dumps(v.mix)), "revision": v.mix_revision}
    canon = db.get(Asset, p.canonical_asset_id); n = canon.sample_count
    tracks = []
    for s in stems:
        t = snapshot["mix"].get("tracks", {}).get(s.id, {"gain": 1, "pan": 0, "mute": s.role != "active", "solo": False})
        tracks.append({"audio": audio.read(worker.asset_path(db.get(Asset, s.asset_id))), **t})
    out, rep = mixer.render(tracks, float(snapshot["mix"].get("master_gain", 1)), n)
    if rep["tracks_mixed"] == 0: raise err(422, "NOTHING_AUDIBLE", "No audible tracks in the current mix")
    an = db.get(Analysis, v.id)
    if body.metronome:
        if not an or not an.beats_s: raise err(422, "NO_BEAT_GRID", "Run analysis first: the metronome needs a beat grid")
        out = mixer.add_metronome(out, an.beats_s)
        rep["metronome"] = True
    tmp = Path(tempfile.gettempdir()) / f"exp-{uuid.uuid4()}.wav"
    if body.tempo != 1.0 or body.semitones != 0.0:
        pre = Path(tempfile.gettempdir()) / f"pre-{uuid.uuid4()}.wav"; sf.write(str(pre), out.T, audio.SR, subtype="FLOAT")
        try:
            transform.apply(pre, tmp, body.tempo, body.semitones, ["-c:a", {"16": "pcm_s16le", "24": "pcm_s24le", "32f": "pcm_f32le"}[body.bit_depth]])
        except (RuntimeError, ValueError) as ex:
            raise err(500, "TRANSFORM_FAILED", str(ex))
        finally:
            pre.unlink(missing_ok=True)
        rep.update({"tempo": body.tempo, "semitones": body.semitones, "transform": "rubberband" if transform.has_rubberband() else "asetrate+atempo (lower quality)"})
        n = sf.info(str(tmp)).frames
    else:
        sf.write(str(tmp), out.T, audio.SR, subtype=sub)
    a = worker.new_asset(db, tmp, "audio/wav", {"sample_rate": audio.SR, "channels": 2, "sample_count": n})
    e = Export(version_id=v.id, project_id=pid, asset_id=a.id, settings={"bit_depth": body.bit_depth, **snapshot}, report=rep)
    db.add(e); db.commit()
    return {"id": e.id, "report": rep, "download_url": f"/api/v1/assets/{a.id}/download?name={p.title} - mix"}


@app.get("/api/v1/assets/{aid}/download")
def download(aid: str, name: str = "audio", db: Session = Depends(get_db)):
    a = db.get(Asset, aid)
    if not a: raise err(404, "NOT_FOUND", "Asset not found")
    path = settings.storage_root / a.object_key
    if not path.exists(): raise err(404, "NOT_FOUND", "Asset file missing")
    safe = "".join(c for c in name if c.isalnum() or c in " -_.()")[:100] or "audio"
    return FileResponse(path, media_type=a.mime if a.mime != "application/octet-stream" else "audio/wav", filename=f"{safe}.wav")


_dist = ROOT / "frontend" / "dist"
if _dist.exists():
    class _SPA(StaticFiles):
        """Serve index.html for client-side routes such as /p/<id>, so a browser reload on a studio page works."""
        async def get_response(self, path, scope):
            try:
                return await super().get_response(path, scope)
            except Exception as ex:  # starlette HTTPException 404 for unknown paths
                if getattr(ex, "status_code", None) == 404 and not path.startswith("api/"):
                    return await super().get_response("index.html", scope)
                raise
    app.mount("/", _SPA(directory=_dist, html=True), name="ui")
