# Optional: install AudioSep (open-vocabulary, text-queried separation) into its own venv. UNTESTED by the authors.
# Needs git, Python 3.10/3.11 (py launcher) and about 4 GB of disk. Run: powershell -ExecutionPolicy Bypass -File scripts\setup_audiosep.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot; Set-Location $root
$D = Join-Path $root "model_envs\audiosep\AudioSep"; $V = Join-Path $root "model_envs\audiosep\venv"
function Run($exe, $argv) { & $exe @argv; if ($LASTEXITCODE -ne 0) { throw "failed: $exe $argv" } }
if (-not (Test-Path $D)) { Run git @("clone","--depth","1","https://github.com/Audio-AGI/AudioSep.git",$D) }
Run py @("-3.11","-m","venv",$V)
$py = Join-Path $V "Scripts\python.exe"
Run $py @("-m","pip","install","-U","pip")
Run $py @("-m","pip","install","torch==2.5.1","torchaudio==2.5.1","torchvision==0.20.1","--index-url","https://download.pytorch.org/whl/cpu")
Run $py (@("-m","pip","install") + "lightning transformers librosa torchlibrosa ftfy braceexpand h5py webdataset open_clip_torch pandas scipy scikit-learn soundfile pyloudnorm wget huggingface_hub pyyaml regex pillow tqdm".Split(" "))
New-Item -ItemType Directory -Force (Join-Path $D "checkpoint") | Out-Null
$H = "https://huggingface.co/spaces/Audio-AGI/AudioSep/resolve/main/checkpoint"
foreach ($f in "audiosep_base_4M_steps.ckpt","music_speech_audioset_epoch_15_esc_89.98.pt") {
  $t = Join-Path $D "checkpoint\$f"
  if (-not (Test-Path $t) -or (Get-Item $t).Length -lt 1000000) { Run curl.exe @("-L","-o",$t,"$H/$f") }
}
$envf = Join-Path $root ".env"; if (-not (Test-Path $envf)) { New-Item $envf -ItemType File | Out-Null }
$keep = Get-Content $envf | Where-Object { $_ -notmatch "^AUDIOSEP_" }
$keep + "AUDIOSEP_DIR=$D" + "AUDIOSEP_PYTHON=$py" | Set-Content $envf
Write-Host "AudioSep installed. Restart the app, then check /api/v1/health (open_vocab.available)."
