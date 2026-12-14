# Contributing to Stem Studio

Stem Studio finds the instruments in a song, splits it into stems with Demucs, and lets you practise along in a browser studio. Bug reports, fixes and small features are welcome. It is maintained by one person, so a reply can take a while.

## What fits the project

The project is deliberately honest about its output (see [docs/LIMITATIONS.md](docs/LIMITATIONS.md)). Changes that fit:

- A fix for a wrong result, a crash, or a claim in the docs that no longer matches the code.
- Better separation or discovery quality, with a measured before/after (`scripts/benchmark_quick.py`).
- UI, keyboard and accessibility fixes.

Changes that do not fit: anything that fakes a result (a detection that was not made, a stem that was not separated, a "detected, not extracted" instrument shown as extracted), and anything that turns this into a hosted or multi-user service. It binds to `127.0.0.1` on purpose.

## Setup

You need **Python 3.10 or 3.11**, **Node 20+** and **FFmpeg**.

Windows (PowerShell):

```powershell
winget install Python.Python.3.11 OpenJS.NodeJS.LTS Gyan.FFmpeg    # then reopen the terminal
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

Linux and macOS:

```bash
scripts/setup.sh
```

Both scripts create `.venv`, install the pinned requirements, build the frontend, copy `.env.example` to `.env`, and migrate the SQLite database. Model weights are not part of setup: they download on first use into `data/models`.

## Running while you work

Two terminals, both with the virtualenv active:

```bash
PYTHONPATH=backend uvicorn app.main:app --reload     # API on :8000, docs at /docs
cd frontend && npm run dev                           # UI on :5173, proxies /api to :8000
```

Open <http://127.0.0.1:5173> for the dev UI. The first separation of a session downloads weights and is slow; after that the models are cached.

## Tests

```bash
cd backend && python -m pytest tests                 # API, analysis, transform, validation, AudioSep glue
cd frontend && npm test && npx tsc --noEmit          # audio engine, metronome, music theory, tuner; typecheck
```

The backend suite points the database, storage root and model cache at a temp directory (`backend/tests/conftest.py`) and runs offline with no model weights, in well under a minute. Keep it that way: drive model code through a fake runner instead of downloading a checkpoint in a test.

Frontend tests sit next to the code as `*.test.ts` under `frontend/src/audio/`. TypeScript is `strict`, and `npm run build` typechecks before it bundles.

## How the code is organised

```
backend/app/main.py           REST API, SSE job progress, static UI and SPA fallback
backend/app/worker.py         job queue and the quick/adaptive/custom/analysis/lyrics pipelines
backend/app/services/         adapters: separation, discovery, analysis, validation, mixer, transform, audio
backend/app/config.py         every setting (pydantic-settings, read from .env)
model_envs/<model>/run.py     one runner per model: demucs, audiosep, whisper
frontend/src/audio/           Web Audio engine, metronome, SoundTouch worklet, music theory, tuner DSP
migrations/versions/          Alembic migrations (the app migrates itself on start)
```

Each model runs in its own subprocess through a runner in `model_envs/`, so an OOM or a crash inside a model cannot take the server down. If you add a model, follow the adapter shape in `backend/app/services/separation.py`: `capabilities()`, `health()` and `run()`, with the model code in its own `model_envs/` runner.

Settings belong in `backend/app/config.py` with a commented line in `.env.example`, not as a constant in the code.

## Pull requests

1. Fork the repo and branch from `main` (`fix/bpm-half-tempo`, `feat/loop-bookmarks`).
2. Keep it to one change. For a UI change, a before/after screenshot helps.
3. Say what you ran and what it printed: the pytest and `npm test` lines above.
4. Update the docs the change touches. If behaviour described in the README or `docs/LIMITATIONS.md` changes, change that text in the same PR.

Commit messages follow the existing history: `feat(discovery): ...`, `fix(ui): ...`, `docs: ...`.

Never commit `.env`, `data/`, model weights or `model_envs/*/venv`. `.gitignore` covers them, and a leaked token or a multi-gigabyte checkpoint is painful to remove from history later.

## Reporting bugs and vulnerabilities

For a bug or a feature idea, open an issue with your OS, your Python and Node versions, and the job's error message. For a security problem, do not open an issue: follow [SECURITY.md](SECURITY.md).

All participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md).
