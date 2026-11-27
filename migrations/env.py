from alembic import context
from app.config import settings
from app.db import Base, engine
import app.models  # noqa: F401

target = Base.metadata

def run():
    if context.is_offline_mode():
        context.configure(url=settings.database_url, target_metadata=target, literal_binds=True, render_as_batch=True)
        with context.begin_transaction(): context.run_migrations()
    else:
        with engine.connect() as c:
            context.configure(connection=c, target_metadata=target, render_as_batch=True)
            with context.begin_transaction(): context.run_migrations()
run()
