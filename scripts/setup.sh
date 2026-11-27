#!/usr/bin/env bash
# Linux/macOS setup. Needs python3.10/3.11, node 20+, ffmpeg.
set -euo pipefail; cd "$(dirname "$0")/.."
python3 -m venv .venv && . .venv/bin/activate && pip install -U pip
pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cpu
grep -vE '^(torch|torchaudio)==' backend/requirements.lock.txt | pip install -r /dev/stdin
(cd frontend && npm ci && npm run build)
cp -n .env.example .env || true; mkdir -p data; (cd backend && python -m app.migrate)
echo "Done. Run: PYTHONPATH=backend uvicorn app.main:app --host 127.0.0.1 --port 8000"
