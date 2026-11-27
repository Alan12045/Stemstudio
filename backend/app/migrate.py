"""Bring the SQLite database to the latest schema, including databases created before Alembic tracking."""
from pathlib import Path
from sqlalchemy import inspect

ROOT = Path(__file__).resolve().parents[2]


def run(engine) -> str:
    from alembic import command
    from alembic.config import Config
    cfg = Config(str(ROOT / "alembic.ini")); cfg.set_main_option("script_location", str(ROOT / "migrations"))
    tables = set(inspect(engine).get_table_names())
    note = "upgraded"
    if "alembic_version" not in tables and "assets" in tables:
        # Pre-existing database whose tables were created without version tracking: it has the 0001 schema.
        # Record that fact (no data is touched), then apply only the newer migrations.
        command.stamp(cfg, "0001"); note = "adopted existing database (stamped 0001)"
    command.upgrade(cfg, "head")
    return note


if __name__ == "__main__":
    from app.db import engine
    print("database:", run(engine))
