# Windows setup (PowerShell). Needs Python 3.10 or 3.11 (NOT newer: the pinned torch 2.5.1 has no wheels for 3.12+),
# Node 20+, and FFmpeg on PATH (winget install Gyan.FFmpeg).
$ErrorActionPreference = "Stop"
# PowerShell 5.1 does not stop on failing native commands, so check every one.
function Run { param([string]$what, [scriptblock]$cmd) & $cmd; if ($LASTEXITCODE -ne 0) { throw "FAILED: $what (exit code $LASTEXITCODE). Fix this and re-run setup." } }
Set-Location (Split-Path $PSScriptRoot -Parent)
foreach ($t in "node","npm","ffmpeg","ffprobe") { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { throw "Missing prerequisite: $t" } }

# Find a compatible Python via the py launcher (preferred), else a bare python that reports 3.10/3.11.
$py = $null
if (Get-Command py -ErrorAction SilentlyContinue) {
  foreach ($v in "3.11","3.10") { & py "-$v" -c "import sys" 2>$null; if ($LASTEXITCODE -eq 0) { $py = @("py","-$v"); break } }
}
if (-not $py -and (Get-Command python -ErrorAction SilentlyContinue)) {
  $ver = (& python -c "import sys;print('%d.%d'%sys.version_info[:2])").Trim()
  if ($ver -in "3.10","3.11") { $py = @("python") }
}
if (-not $py) { throw "Python 3.10 or 3.11 not found. Install Python 3.11 from python.org (tick 'py launcher'), then re-run. Newer versions (3.12+) are not supported." }
Write-Host "Using:" ($py -join " ")
Run "create venv" { & $py[0] $py[1..($py.Length-1)] -m venv .venv }

Run "upgrade pip" { .\.venv\Scripts\python -m pip install --upgrade pip }
Run "install torch (CPU)" { .\.venv\Scripts\python -m pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cpu }
Get-Content backend\requirements.lock.txt | Where-Object { $_ -notmatch '^(torch|torchaudio|uvloop)==' } | Set-Content "$env:TEMP\req-nolock.txt"
Run "install Python requirements" { .\.venv\Scripts\python -m pip install -r "$env:TEMP\req-nolock.txt" }
Push-Location frontend; Run "npm ci" { npm ci }; Run "frontend build" { npm run build }; Pop-Location
Copy-Item -Force .env.example .env -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force data | Out-Null
Run "database migration" { Push-Location backend; try { ..\.venv\Scripts\python -m app.migrate } finally { Pop-Location } }
Write-Host "Setup done. Run: .\scripts\run.ps1  (first run downloads ~1.6 GB of model weights)"
