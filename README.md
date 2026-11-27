# Stem Studio (working title)

Upload a song, discover the instruments in it, separate it into stems with real models (Demucs, AST, CLAP), then mix, loop and export in a synchronized browser studio. Runs locally. Built from the Stem Studio Master Engineering Blueprint V2.0; deviations are listed in `docs/LIMITATIONS.md`.

## Run on Windows
**Python must be 3.10 or 3.11** (3.12+ will not work with the pinned PyTorch). Unzip so that `scripts\` sits directly inside the folder you open.
1. Install Python 3.11 (python.org, tick the py launcher), Node 20+, and FFmpeg (`winget install Gyan.FFmpeg`), then reopen the terminal.
2. `powershell -ExecutionPolicy Bypass -File scripts\setup.ps1`
3. `powershell -ExecutionPolicy Bypass -File scripts\run.ps1` and open http://127.0.0.1:8000
First separation downloads model weights (Demucs ~80 MB, AST ~350 MB, CLAP ~1.2 GB) into `data/models`. CPU only: expect a few minutes per song for Quick 4.

## Modes
Quick 2 / Quick 4 (Demucs htdemucs), Adaptive (discovery + extraction of what installed models can do), Custom (see `docs/OPEN_VOCAB.md`).

## Develop
Backend `PYTHONPATH=backend uvicorn app.main:app --reload`; frontend `cd frontend && npm run dev` (port 5173). Tests: `cd backend && python -m pytest tests`, `cd frontend && npm test`. Real-model runs: `backend/tests/e2e_run.py`, `scripts/benchmark_quick.py`. API: `/docs` (FastAPI) and `openapi.json` from the blueprint companion.
Layout: `backend/app/{main,worker,models}.py`, `backend/app/services/*`, `model_envs/demucs/run.py`, `configs/`, `migrations/`, `frontend/src/`.

Note: `uvloop` is Unix-only. It is excluded on Windows (uvicorn falls back to asyncio). `setup.ps1` stops at the first failing step.
