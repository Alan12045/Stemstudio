from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    database_url: str = f"sqlite:///{ROOT / 'data' / 'stemstudio.db'}"
    storage_root: Path = ROOT / "data" / "storage"
    model_cache: Path = ROOT / "data" / "models"
    device: str = "cpu"                 # cpu | cuda
    max_upload_mb: int = 100
    max_duration_sec: int = 15 * 60
    cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"
    max_outstanding_jobs: int = 3
    worker_threads: int = 1             # one inference job at a time
    demucs_segment: float | None = None  # seconds; None = model default. Lower to cut RAM.
    demucs_threads: int = 0              # 0 = torch default
    demucs_disable_mkldnn: bool = False  # set true on low-RAM hosts
    heartbeat_stale_sec: int = 120
    auto_extract_limit: int = 12
    whisper_model: str = "small"        # tiny | base | small | medium (lyrics). Bigger is slower and better.
    classical_auto: bool = True          # the project's standing instruction: try classical Indian instruments on every Adaptive run (needs AudioSep)
    classical_auto_limit: int = 3
    enable_quick6: bool = False         # blueprint 16: Quick 6 only after its benchmark passes
    audiosep_python: str = ""            # python of the AudioSep venv (written by scripts/setup_audiosep.*)
    audiosep_dir: str = ""              # optional: path to a checked-out AudioSep + checkpoint
    taxonomy_path: Path = ROOT / "configs" / "taxonomy.json"
    registry_path: Path = ROOT / "configs" / "model_registry.json"


settings = Settings()
settings.storage_root.mkdir(parents=True, exist_ok=True)
settings.model_cache.mkdir(parents=True, exist_ok=True)
