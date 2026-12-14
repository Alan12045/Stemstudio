"""Job runner. PostgreSQL/SQLite is the source of truth for job state; an in-process queue only schedules work.
Claim by conditional update + lease token; heartbeat; cooperative cancel; stale-lease reconciliation."""
import logging, shutil, tempfile, threading, uuid, hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
import numpy as np
from sqlalchemy import update, select
from .config import settings
from .db import SessionLocal
from .models import Job, JobEvent, Project, Version, Candidate, Stem, Asset, ModelRun, Analysis, now
from .services import audio, discovery, validation
from .services.separation import demucs, audiosep, lyrics_model, SeparationError, Cancelled

log = logging.getLogger("worker")
pool = ThreadPoolExecutor(max_workers=settings.worker_threads, thread_name_prefix="job")
QUICK_STEMS = {"quick2": ["vocals", "accompaniment"], "quick4": ["vocals", "drums", "bass", "other"]}
DISPLAY = {"other": "Other instruments (music)", "accompaniment": "Accompaniment"}


def asset_path(a: Asset) -> Path:
    return settings.storage_root / a.object_key


def new_asset(db, path_src: Path, mime: str, info: dict | None = None, ext="wav") -> Asset:
    key = f"{uuid.uuid4()}.{ext}"
    dst = settings.storage_root / key
    shutil.move(str(path_src), dst) if str(path_src).startswith(tempfile.gettempdir()) else shutil.copy(path_src, dst)
    a = Asset(object_key=key, mime=mime, bytes=dst.stat().st_size, sha256=audio.sha256_file(dst), **(info or {}))
    db.add(a); db.flush()
    return a


def enqueue(job_id: str):
    pool.submit(_run, job_id)


def recover():
    """At startup: requeue queued jobs; reconcile running jobs with stale heartbeat (blueprint 5)."""
    with SessionLocal() as db:
        cutoff = now() - timedelta(seconds=settings.heartbeat_stale_sec)
        for j in db.scalars(select(Job).where(Job.status.in_(["queued", "running"]))):
            if j.status == "running":
                hb = j.heartbeat.replace(tzinfo=timezone.utc) if j.heartbeat and j.heartbeat.tzinfo is None else j.heartbeat
                if hb and hb > cutoff and False:
                    continue
                if j.attempt >= 3:
                    j.status, j.error_code, j.error_message = "failed", "STALE_WORKER", "Worker died; retry limit reached"
                    continue
                j.status, j.lease_token = "queued", None
                _evt(db, j, {"stage": "requeued", "note": "orphaned attempt reconciled"})
        db.commit()
        for j in db.scalars(select(Job).where(Job.status == "queued")):
            enqueue(j.id)


def _evt(db, job: Job, payload: dict):
    db.add(JobEvent(job_id=job.id, payload={"status": job.status, "stage": job.stage, **payload}))


class _Ctx:
    def __init__(self, job_id):
        self.job_id, self.lease = job_id, str(uuid.uuid4())
        self.last_hb = 0.0

    db = None  # the pipeline's session; one writer per job avoids SQLite lock contention

    def beat(self, stage=None, progress=None, **extra):
        own = self.db is None
        db = SessionLocal() if own else self.db
        try:
            j = db.get(Job, self.job_id)
            if j.lease_token != self.lease:
                raise Cancelled()              # stale worker cannot publish
            if j.cancel_requested:
                raise Cancelled()
            j.heartbeat = now()
            if stage: j.stage = stage
            if progress is not None: j.progress = progress
            _evt(db, j, {"progress": j.progress, **extra})
            db.commit()
        finally:
            if own: db.close()

    def cancelled(self) -> bool:
        with SessionLocal() as db:
            j = db.get(Job, self.job_id)
            return j.cancel_requested or j.lease_token != self.lease


def _run(job_id: str):
    ctx = _Ctx(job_id)
    with SessionLocal() as db:   # claim
        r = db.execute(update(Job).where(Job.id == job_id, Job.status == "queued")
                       .values(status="running", lease_token=ctx.lease, attempt=Job.attempt + 1, heartbeat=now(), stage="preprocessing"))
        db.commit()
        if r.rowcount != 1:
            return
    try:
        _pipeline(ctx)
    except Cancelled:
        _finish(job_id, "cancelled", "cancelled", None, None, ctx)
    except SeparationError as ex:
        _finish(job_id, "failed", "failed", ex.code, ex.message, ctx)
    except discovery_errors() as ex:  # pragma: no cover
        _finish(job_id, "failed", "failed", "DISCOVERY_FAILED", str(ex), ctx)
    except Exception as ex:
        log.exception("job failed")
        _finish(job_id, "failed", "failed", "INTERNAL", f"{type(ex).__name__}: {ex}", ctx)


def discovery_errors():
    return (InterruptedError,)


def _finish(job_id, status, stage, code, msg, ctx, progress=None):
    with SessionLocal() as db:
        j = db.get(Job, job_id)
        if j.lease_token != ctx.lease and status != "cancelled":
            return
        vid = j.version_id
        # Failed and cancelled attempts publish nothing, so drop the uncommitted stems first: _discard_version starts with a
        # rollback, which would otherwise throw away the job status written below and leave the job "running" for ever.
        if status in ("failed", "cancelled") and vid:
            _discard_version(db, vid)
        j.status, j.stage, j.error_code, j.error_message = status, stage, code, msg
        p = db.get(Project, j.project_id)
        if vid:
            v = db.get(Version, vid)
            if status in ("completed", "partial") and v:
                v.status = "committed"; p.current_version_id = v.id
        if p.status != "deleted":
            p.status = "ready" if (p.current_version_id) else ("failed" if status == "failed" else "new")
        _evt(db, j, {"final": True, "error_code": code, "error_message": msg})
        db.commit()


def _discard_version(db, vid):
    """Failed/cancelled attempts publish nothing: drop uncommitted stems and their files."""
    db.rollback()
    v = db.get(Version, vid)
    if not v or v.status == "committed": return
    stems = list(db.scalars(select(Stem).where(Stem.version_id == vid)))
    assets = [db.get(Asset, st.asset_id) for st in stems]
    for st in stems: db.delete(st)
    db.flush()          # the stem rows go first: assets.id is referenced by stems.asset_id and the FK is enforced
    for a in assets:
        if a: (settings.storage_root / a.object_key).unlink(missing_ok=True); db.delete(a)
    db.flush()


def _pipeline(ctx: _Ctx):
    with SessionLocal() as db:
        job = db.get(Job, ctx.job_id); proj = db.get(Project, job.project_id)
        ctx.db = db
        req = dict(job.request_json); mode = req["mode"]
        mix_asset = db.get(Asset, proj.canonical_asset_id)
        mix = audio.read(asset_path(mix_asset)); n = mix.shape[1]
        ver = db.get(Version, job.version_id)
        proj.status = "processing"; db.commit()
        parent = db.get(Version, ver.parent_version_id) if ver.parent_version_id else None
        tmp = Path(tempfile.mkdtemp(prefix="job-", dir=settings.storage_root))
        try:
            if mode in ("quick2", "quick4", "quick6"):
                _quick(ctx, db, job, ver, mix, n, mix_asset, mode, tmp)
            elif mode == "adaptive":
                _adaptive(ctx, db, job, ver, mix, n, mix_asset, tmp, req)
            elif mode == "analysis":
                _analysis(ctx, db, job, ver, mix)
            elif mode == "lyrics":
                _lyrics(ctx, db, job, ver, tmp, req)
            elif mode == "custom":
                _custom(ctx, db, job, ver, parent, mix, n, mix_asset, tmp, req)
            else:
                raise SeparationError("UNSUPPORTED_MODE", mode)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def _sep(ctx, job, db, mix_asset, model, tmp, label):
    ctx.beat("separating", {"model": model, "units": label, "fraction": 0.0})
    last = [0.0]
    def prog(f):
        if f - last[0] >= 0.05:
            last[0] = f
            ctx.beat("separating", {"model": model, "fraction": round(f, 3)})
    res = demucs.run(asset_path(mix_asset), tmp / model, model, progress=prog, should_cancel=ctx.cancelled)
    run = ModelRun(job_id=job.id, model_id=f"demucs/{model}", checkpoint_hash=None, config={"segment": res["segment"], "torch": res["torch"]},
                   runtime_ms=res["runtime_ms"], device=res["device"])
    db.add(run); db.flush()
    return res, run


def _store_stem(db, ver, label, family, role, x, run_id, n, cand_id=None, extra_warn=None):
    chk = validation.check_stem(x, n)
    p = Path(tempfile.gettempdir()) / f"stem-{uuid.uuid4()}.wav"
    audio.write(p, x)
    a = new_asset(db, p, "audio/wav", {"sample_rate": audio.SR, "channels": 2, "sample_count": x.shape[1]})
    st = Stem(version_id=ver.id, candidate_id=cand_id, asset_id=a.id, label=label, family=family, role=role,
              model_run_id=run_id, quality=chk["quality"], warnings=chk["warnings"] + (extra_warn or []),
              metrics=chk["metrics"], peaks=audio.peaks(x))
    db.add(st); db.flush()
    return st


def _commit_mix(db, ver, stems):
    ver.mix = {"master_gain": 1.0, "tracks": {s.id: {"gain": 1.0, "pan": 0.0, "mute": s.role != "active" and s.role != "residual" or s.role == "residual", "solo": False}
                                              for s in stems}}
    # residual starts muted-by-default only if it carries real energy; active stems start unmuted
    for s in stems:
        ver.mix["tracks"][s.id]["mute"] = (s.role == "alternate") or (s.role == "residual" and s.metrics.get("rms", 0) < 1e-4)
    ver.mix_revision = 0


def _finalize(ctx, db, job, ver, mix, n, active, residual_run, partial: bool, notes: list):
    """Refinement + publish: residual = X - sum(active); verify consistency; atomic commit."""
    ctx.beat("validating")
    arrs = [a for a in active.values()]
    res = validation.residual_of(mix, arrs)
    cons = validation.consistency(mix, arrs, res)
    ver.model_config_json = {**ver.model_config_json, "consistency": cons, "notes": notes}
    stems = [s for s in db.scalars(select(Stem).where(Stem.version_id == ver.id))]
    rs = _store_stem(db, ver, "Residual", "residual", "residual", res, residual_run, n)
    if cons["residual_energy_ratio"] > validation.RESIDUAL_WARN:
        rs.warnings = rs.warnings + [f"residual holds {cons['residual_energy_ratio']*100:.0f}% of mixture energy"]
    stems.append(rs)
    _commit_mix(db, ver, stems)
    if not cons["pass"]:
        raise SeparationError("CONSISTENCY_FAILED", f"stems+residual do not reconstruct mixture (err {cons['relative_rms_error']:.2e})")
    # final lease check, then publish atomically
    j = db.get(Job, job.id)
    if j.lease_token != ctx.lease or j.cancel_requested:
        db.rollback(); raise Cancelled()
    db.commit()
    _finish(job.id, "partial" if partial else "completed", "completed", None, None, ctx)


def _quick(ctx, db, job, ver, mix, n, mix_asset, mode, tmp):
    model = "htdemucs_6s" if mode == "quick6" else "htdemucs"
    res, run = _sep(ctx, job, db, mix_asset, model, tmp, "quick")
    ctx.beat("validating")
    raw = {k: audio.read(Path(v)) for k, v in res["files"].items()}
    if mode == "quick2":
        raw = {"vocals": raw["vocals"], "accompaniment": sum(raw[k].astype(np.float64) for k in raw if k != "vocals").astype(np.float32)}
    active = {}
    for k, x in raw.items():
        st = _store_stem(db, ver, DISPLAY.get(k, k.capitalize()), "quick:" + k, "active", x, run.id, n)
        active[st.id] = x
    _finalize(ctx, db, job, ver, mix, n, active, run.id, False, [f"fixed {mode} stems from {model}"])


CLASSICAL = {"tabla", "dholak", "mridangam", "sitar", "veena", "tanpura", "sarod", "santoor", "harmonium", "bansuri flute", "shehnai"}
AUDIOSEP_NOTE = "Extracted by AudioSep (text-queried, experimental). Verify by ear; it can leak other instruments."


def _audiosep_extract(ctx, src, query, tmp):
    """Run AudioSep on `src` (2 x n, 44.1 kHz) with a text query. Returns (target 2 x n, rms ratio target/src)."""
    import librosa
    ip, op = Path(tmp) / f"as-in-{uuid.uuid4()}.wav", Path(tmp) / f"as-out-{uuid.uuid4()}.wav"
    audio.write(ip, src)
    audiosep.run(ip, query, op, beat=lambda: ctx.beat("separating", {"query": query}), should_cancel=ctx.cancelled)
    import soundfile as sf
    y, sr = sf.read(str(op), dtype="float32", always_2d=True)
    y = librosa.resample(y.mean(1), orig_sr=sr, target_sr=audio.SR)
    n = src.shape[1]; y = np.pad(y, (0, max(0, n - len(y))))[:n]
    t = np.stack([y, y]).astype(np.float32)
    ratio = validation.rms(t) / max(validation.rms(src), 1e-9)
    for f in (ip, op):
        try: f.unlink()
        except OSError: pass
    return t, float(ratio)


def _adaptive(ctx, db, job, ver, mix, n, mix_asset, tmp, req):
    ctx.beat("detecting", {"fraction": 0.0})
    def prog(i, tot): ctx.beat("detecting", {"completed_units": i, "total_units": tot})
    cands = discovery.detect(mix.mean(0), progress=prog, should_cancel=ctx.cancelled)
    rows = {}
    for c in cands:
        row = Candidate(version_id=ver.id, label=c["label"], family=c["family"], score_type=c["score_type"], score=c["score"],
                        evidence={**c["evidence"], "quick_stem": c["quick_stem"]}, intervals_ms=c["intervals_ms"], status=c["status"])
        db.add(row); rows[c["label"]] = row
    db.flush(); db.commit()
    res, run = _sep(ctx, job, db, mix_asset, "htdemucs", tmp, "adaptive-base")
    ctx.beat("validating")
    raw = {k: audio.read(Path(v)) for k, v in res["files"].items()}
    active, partial, notes = {}, False, []
    detected = [c for c in cands if rows[c["label"]].status == "detected"]
    # 1) fixed-family candidates map to the vetted specialised model (Demucs)
    fam_map = {"vocals": "vocals", "drum kit": "drums", "bass guitar": "bass"}
    mrms = max(validation.rms(mix), 1e-9)
    for label, stem in fam_map.items():
        c = rows[label]
        ratio = validation.rms(raw[stem]) / mrms       # evidence from the separated stem itself (blueprint 8: re-check extracted audio)
        c.evidence = {**c.evidence, "stem_rms_ratio": round(ratio, 4)}
        if c.status != "detected" and ratio >= 0.10:
            c.status = "detected"; c.evidence = {**c.evidence, "promoted_by": "separated stem carries >= 10% of mixture RMS (proposed default)"}
        elif c.status == "detected" and ratio < 0.02:
            c.status = "uncertain"; c.evidence = {**c.evidence, "demoted_by": "separated stem is near-silent"}
        if c.status == "detected":
            st = _store_stem(db, ver, label, c.family, "active", raw[stem], run.id, n, cand_id=c.id)
            active[st.id] = raw[stem]; c.extract_status = "extracted"
    mapped_stems = {fam_map[l] for l in fam_map if rows[l].status == "detected"}
    # unmatched fixed stems stay as their own track so nothing is hidden
    for stem in ("vocals", "drums", "bass"):
        if stem not in mapped_stems:
            st = _store_stem(db, ver, DISPLAY.get(stem, stem.capitalize()) + " (fixed stem)", "quick:" + stem, "active", raw[stem], run.id, n,
                             extra_warn=["fixed-model output; discovery did not confirm this instrument"])
            active[st.id] = raw[stem]
    other = raw["other"]
    # 2) other candidates: open-vocab extraction from the 'other' stem (hierarchical refinement), if available
    queue = [c for c in cands if rows[c["label"]].status == "detected" and c["label"] not in fam_map and c["label"] not in ("choir",)][: settings.auto_extract_limit]
    health = audiosep.health()
    forced = []
    if settings.classical_auto and health["available"]:   # the project's standing request: always try classical instruments, even when discovery is only "uncertain"
        forced = sorted([c for c in cands if c["label"] in CLASSICAL and rows[c["label"]].status == "uncertain"], key=lambda c: -c["score"])[: settings.classical_auto_limit]
    work = other.copy(); extracted = []
    for c in queue + forced:
        row = rows[c["label"]]
        if not health["available"]:
            row.extract_status = "unsupported"
            row.extract_note = "Detected, but no open-vocabulary separator is installed. Audio not extracted."
            continue
        try:
            ctx.beat("separating", {"query": c["label"]})
            tgt, ratio = _audiosep_extract(ctx, work, c["label"], tmp)
            row.evidence = {**row.evidence, "audiosep_rms_ratio": round(ratio, 4)}
            if ratio < 0.02:
                row.extract_status = "failed"; row.extract_note = f"AudioSep returned near-silence for '{c['label']}' (RMS ratio {ratio:.3f}); nothing published."; partial = True; continue
            warn = [AUDIOSEP_NOTE] + (["Discovery was only 'uncertain' for this instrument; extraction was attempted because classical instruments are always tried."] if c in forced else [])
            st = _store_stem(db, ver, c["label"].title(), c["family"], "active", tgt, run.id, n, cand_id=row.id, extra_warn=warn)
            active[st.id] = tgt; work = work - tgt; extracted.append(c["label"]); row.extract_status = "extracted"
        except SeparationError as ex:
            row.extract_status = "failed"; row.extract_note = ex.message[:300]; partial = True
    other = work
    pending = [c["label"] for c in queue if rows[c["label"]].extract_status != "extracted"]
    st = _store_stem(db, ver, DISPLAY["other"], "quick:other", "active", other, run.id, n,
                     extra_warn=([f"contains {', '.join(pending)} (detected, not separately extracted)"] if pending else []) + ([f"remainder after AudioSep removed: {', '.join(extracted)}"] if extracted else []) or None)
    active[st.id] = other
    if any(rows[c["label"]].extract_status in ("unsupported", "failed") for c in queue):
        partial = True
    detected = [c for c in cands if rows[c["label"]].status == "detected"]
    notes.append(f"{len(detected)} detected, {sum(1 for r in rows.values() if r.status=='uncertain')} uncertain")
    _finalize(ctx, db, job, ver, mix, n, active, run.id, partial, notes)


def _custom(ctx, db, job, ver, parent, mix, n, mix_asset, tmp, req):
    q = (req.get("query") or "").strip()
    tax = discovery.taxonomy()["entries"]
    hit = next((e for e in tax if q.lower() in [e["label"].lower()] + [a.lower() for a in e["aliases"]]), None)
    stem_name = hit.get("quick_stem") if hit else None
    if stem_name in ("vocals", "drums", "bass"):
        res, run = _sep(ctx, job, db, mix_asset, "htdemucs", tmp, "custom")
        x = audio.read(Path(res["files"][stem_name]))
        st = _store_stem(db, ver, q, hit["family"], "active", x, run.id, n)
        active = {st.id: x}
        # carry over the remainder of the mixture as 'music (remainder)'
        rem = validation.residual_of(mix, [x])
        st2 = _store_stem(db, ver, "Everything else", "remainder", "active", rem, run.id, n)
        active[st2.id] = rem
        _finalize(ctx, db, job, ver, mix, n, active, run.id, False, [f"custom query '{q}' routed to fixed model stem '{stem_name}'"])
        return
    h = audiosep.health()
    if not h["available"]:
        raise SeparationError("MODEL_UNAVAILABLE", f"No approved separator can extract '{q}' on this install (open-vocabulary model not installed).", retryable=False)
    # open-vocabulary custom query on the parent's "other"/remainder material, falling back to the full mixture
    src_stem = next((st for st in db.scalars(select(Stem).where(Stem.version_id == parent.id)) if st.family in ("quick:other", "remainder")), None) if parent else None
    src = audio.read(asset_path(db.get(Asset, src_stem.asset_id))) if src_stem else mix
    ctx.beat("separating", {"query": q})
    tgt, ratio = _audiosep_extract(ctx, src, q, tmp)
    if ratio < 0.02:
        raise SeparationError("NO_SIGNAL", f"AudioSep found almost nothing for '{q}' (RMS ratio {ratio:.3f}); nothing published.", retryable=False)
    st = _store_stem(db, ver, q.title(), "open-vocab", "active", tgt, None, n, extra_warn=[AUDIOSEP_NOTE])
    active = {st.id: tgt}
    rem = validation.residual_of(mix, [tgt])
    st2 = _store_stem(db, ver, "Everything else", "remainder", "active", rem, None, n)
    active[st2.id] = rem
    _finalize(ctx, db, job, ver, mix, n, active, None, False, [f"custom query '{q}' extracted by AudioSep from {'the parent remainder stem' if src_stem else 'the full mixture'}"])


def _analysis(ctx, db, job, ver, mix):
    """BPM / key / chords on the canonical mixture. Corrected (manual) fields are preserved."""
    from .services import analysis as an
    ctx.beat("analysing", {"fraction": 0.1})
    res = an.analyse(mix.mean(0))
    ctx.beat("analysing", {"fraction": 0.9})
    a = db.get(Analysis, ver.id) or Analysis(version_id=ver.id)
    man = set(a.manual_fields or [])
    if "bpm" not in man: a.bpm, a.bpm_confidence, a.beats_s = res["bpm"], res["bpm_confidence"], res["beats_s"]
    if "key" not in man: a.key = res["key"]
    if "chords" not in man: a.chords = res["chords"]
    a.meta = {**(a.meta or {}), "sections": res["sections"], "sections_note": "Estimated from repetition and loudness. Names are guesses. Not available under about 40 s.", "method": res["method"], "bpm_note": res["bpm_note"], "analysed_at": now().isoformat()}
    db.add(a); db.commit()
    _finish(job.id, "completed", "completed", None, None, ctx)


def _lyrics(ctx, db, job, ver, tmp, req):
    """Transcribe the vocals stem of the current version with Whisper. Segments carry the model's own confidence; low-confidence lines are
    flagged, never silently cleaned up. Corrected (manual) lyrics are never overwritten."""
    stems = list(db.scalars(select(Stem).where(Stem.version_id == ver.id, Stem.role == "active")))
    voc = next((s for s in stems if s.family == "quick:vocals"), None) or next((s for s in stems if "vocal" in f"{s.label} {s.family}".lower()), None)
    if not voc:
        raise SeparationError("NO_VOCALS_STEM", "This version has no vocals stem. Run Quick 2, Quick 4 or Adaptive first.", retryable=False)
    h = lyrics_model.health()
    if not h["available"]:
        raise SeparationError("MODEL_UNAVAILABLE", h["error"], retryable=False)
    ctx.beat("transcribing", {"model": settings.whisper_model})
    res = lyrics_model.run(asset_path(db.get(Asset, voc.asset_id)), (req.get("language") or ""), beat=lambda: ctx.beat("transcribing", {"model": settings.whisper_model}), should_cancel=ctx.cancelled)
    segs = res["segments"]
    low = [s for s in segs if s["avg_logprob"] < -1.0 or s["no_speech_prob"] > 0.5]
    for s in segs: s["low_confidence"] = s in low
    a = db.get(Analysis, ver.id) or Analysis(version_id=ver.id)
    if "lyrics" not in set(a.manual_fields or []): a.lyrics = segs
    a.meta = {**(a.meta or {}), "lyrics_info": {"language": res["language"], "language_probability": res["language_probability"], "model": res["model"],
              "source_stem": voc.label, "low_confidence_lines": len(low), "lines": len(segs), "forced_language": req.get("language") or None, "at": now().isoformat(),
              "note": "Machine transcription of the separated vocals. Accuracy depends heavily on language and singing style; check against the song."}}
    db.add(a); db.commit()
    _finish(job.id, "completed", "completed", None, None, ctx)
