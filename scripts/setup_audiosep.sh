#!/usr/bin/env bash
# Optional: install AudioSep (open-vocabulary, text-queried separation) into its OWN venv, next to the app.
# UNTESTED by the authors (the build sandbox had too little RAM). Needs ~4 GB disk for weights, python3.10/3.11, git.
# Code licence: MIT. Check the licence of the checkpoints yourself before any non-personal use.
set -euo pipefail; cd "$(dirname "$0")/.."
D="$PWD/model_envs/audiosep/AudioSep"; V="$PWD/model_envs/audiosep/venv"
[ -d "$D" ] || git clone --depth 1 https://github.com/Audio-AGI/AudioSep.git "$D"
python3 -m venv "$V"; . "$V/bin/activate"; pip install -U pip
pip install torch==2.5.1 torchaudio==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cpu
pip install lightning transformers librosa torchlibrosa ftfy braceexpand h5py webdataset open_clip_torch pandas scipy scikit-learn soundfile pyloudnorm wget huggingface_hub pyyaml regex pillow tqdm
mkdir -p "$D/checkpoint"; H=https://huggingface.co/spaces/Audio-AGI/AudioSep/resolve/main/checkpoint
for f in audiosep_base_4M_steps.ckpt music_speech_audioset_epoch_15_esc_89.98.pt; do [ -s "$D/checkpoint/$f" ] || curl -L -o "$D/checkpoint/$f" "$H/$f"; done
touch .env; grep -v '^AUDIOSEP_' .env > .env.tmp || true; mv .env.tmp .env
printf 'AUDIOSEP_DIR=%s\nAUDIOSEP_PYTHON=%s\n' "$D" "$V/bin/python" >> .env
echo "AudioSep installed. Restart the app, then check /api/v1/health (open_vocab.available)."
