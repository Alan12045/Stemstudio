import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Integer, BigInteger, Float, Boolean, DateTime, ForeignKey, JSON, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .db import Base


def uid() -> str:
    return str(uuid.uuid4())


def now() -> datetime:
    return datetime.now(timezone.utc)


class Asset(Base):
    __tablename__ = "assets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    object_key: Mapped[str] = mapped_column(String(200), unique=True)
    mime: Mapped[str] = mapped_column(String(80))
    bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(String(64))
    sample_rate: Mapped[int | None] = mapped_column(Integer)
    channels: Mapped[int | None] = mapped_column(Integer)
    sample_count: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    title: Mapped[str] = mapped_column(String(160))
    original_asset_id: Mapped[str] = mapped_column(ForeignKey("assets.id"))
    canonical_asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"))
    current_version_id: Mapped[str | None] = mapped_column(String(36))
    status: Mapped[str] = mapped_column(String(20), default="new")  # new|ready|processing|failed|deleted
    source_info: Mapped[dict] = mapped_column(JSON, default=dict)
    rights_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Version(Base):
    __tablename__ = "project_versions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"))
    parent_version_id: Mapped[str | None] = mapped_column(String(36))
    mode: Mapped[str] = mapped_column(String(20))
    mix: Mapped[dict] = mapped_column(JSON, default=dict)
    mix_revision: Mapped[int] = mapped_column(Integer, default=0)
    model_config_json: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="building")  # building|committed
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (UniqueConstraint("idempotency_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"))
    version_id: Mapped[str | None] = mapped_column(String(36))
    type: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="queued")
    stage: Mapped[str] = mapped_column(String(30), default="queued")
    attempt: Mapped[int] = mapped_column(Integer, default=0)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    lease_token: Mapped[str | None] = mapped_column(String(36))
    idempotency_key: Mapped[str] = mapped_column(String(80))
    request_json: Mapped[dict] = mapped_column(JSON, default=dict)
    heartbeat: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    progress: Mapped[dict] = mapped_column(JSON, default=dict)
    error_code: Mapped[str | None] = mapped_column(String(60))
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class JobEvent(Base):
    __tablename__ = "job_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"), index=True)
    payload: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Candidate(Base):
    __tablename__ = "candidates"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    version_id: Mapped[str] = mapped_column(ForeignKey("project_versions.id"), index=True)
    label: Mapped[str] = mapped_column(String(80))
    family: Mapped[str] = mapped_column(String(40))
    score_type: Mapped[str] = mapped_column(String(40), default="cosine_similarity")
    score: Mapped[float] = mapped_column(Float)
    evidence: Mapped[dict] = mapped_column(JSON, default=dict)
    calibrated_probability: Mapped[float | None] = mapped_column(Float)
    intervals_ms: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(20))  # detected|uncertain|rejected|unknown
    extract_status: Mapped[str] = mapped_column(String(30), default="not_started")
    extract_note: Mapped[str | None] = mapped_column(Text)


class ModelRun(Base):
    __tablename__ = "model_runs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"))
    model_id: Mapped[str] = mapped_column(String(80))
    checkpoint_hash: Mapped[str | None] = mapped_column(String(64))
    prompt: Mapped[str | None] = mapped_column(String(200))
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    runtime_ms: Mapped[int | None] = mapped_column(BigInteger)
    device: Mapped[str] = mapped_column(String(20))


class Stem(Base):
    __tablename__ = "stems"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    version_id: Mapped[str] = mapped_column(ForeignKey("project_versions.id"), index=True)
    candidate_id: Mapped[str | None] = mapped_column(String(36))
    asset_id: Mapped[str] = mapped_column(ForeignKey("assets.id"))
    label: Mapped[str] = mapped_column(String(80))
    family: Mapped[str] = mapped_column(String(40), default="")
    role: Mapped[str] = mapped_column(String(12))  # active|alternate|residual
    model_run_id: Mapped[str | None] = mapped_column(String(36))
    quality: Mapped[str] = mapped_column(String(20))  # usable|low_quality|failed
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)
    peaks: Mapped[list] = mapped_column(JSON, default=list)


class Export(Base):
    __tablename__ = "exports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    version_id: Mapped[str] = mapped_column(ForeignKey("project_versions.id"))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"))
    asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"))
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="done")
    report: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Analysis(Base):
    __tablename__ = "analysis"
    version_id: Mapped[str] = mapped_column(ForeignKey("project_versions.id"), primary_key=True)
    bpm: Mapped[float | None] = mapped_column(Float)
    bpm_confidence: Mapped[float | None] = mapped_column(Float)
    beats_s: Mapped[list] = mapped_column(JSON, default=list)
    key: Mapped[dict | None] = mapped_column(JSON)
    chords: Mapped[list] = mapped_column(JSON, default=list)
    lyrics: Mapped[list] = mapped_column(JSON, default=list)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)
    manual_fields: Mapped[list] = mapped_column(JSON, default=list)   # fields the user corrected; re-analysis never overwrites them
    revision: Mapped[int] = mapped_column(Integer, default=0)
