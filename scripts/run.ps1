# Starts Stem Studio on http://127.0.0.1:8000 (API + built UI). Local only: no login, bound to localhost.
Set-Location (Split-Path $PSScriptRoot -Parent)
$env:PYTHONPATH = "backend"
Start-Process "http://127.0.0.1:8000"
.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
