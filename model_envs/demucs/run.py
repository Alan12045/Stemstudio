"""Demucs worker process. Runs isolated from the API; communicates via files + JSON lines on stdout.
usage: python run.py --model htdemucs --input mix.wav --outdir DIR [--device cpu] [--segment S] [--shifts N]
Emits {"progress": f} lines and a final {"done": {...}} line. Exit code != 0 means failure (never silent audio)."""
import argparse, json, sys, time, hashlib
import torch, soundfile as sf, numpy as np

p = argparse.ArgumentParser()
p.add_argument("--model", default="htdemucs")
p.add_argument("--input", required=True)
p.add_argument("--outdir", required=True)
p.add_argument("--device", default="cpu")
p.add_argument("--segment", type=float, default=None)
p.add_argument("--shifts", type=int, default=0)
p.add_argument("--overlap", type=float, default=0.25)
p.add_argument("--threads", type=int, default=0)
p.add_argument("--no-mkldnn", action="store_true")
a = p.parse_args()

if a.threads: torch.set_num_threads(a.threads)
if a.no_mkldnn: torch.backends.mkldnn.enabled = False
from demucs.pretrained import get_model
from demucs.apply import apply_model

t0 = time.time()
bag = get_model(a.model); bag.eval()
sr = bag.samplerate
x, fsr = sf.read(a.input, dtype="float32", always_2d=True)
assert fsr == sr, f"input {fsr} Hz != model {sr} Hz"
wav = torch.from_numpy(x.T.copy())
ref = wav.mean(0); mean, std = ref.mean(), ref.std() + 1e-8
wav_n = (wav - mean) / std
total = wav.shape[1]

with torch.inference_mode():
    out = apply_model(bag, wav_n[None], device=a.device, shifts=a.shifts, split=True, overlap=a.overlap,
                      segment=a.segment, progress=False)
print(json.dumps({"progress": 1.0}), flush=True)
out = (out[0] * std + mean).numpy()  # (sources, ch, n)
import os
os.makedirs(a.outdir, exist_ok=True)
files = {}
for name, y in zip(bag.sources, out):
    fp = os.path.join(a.outdir, f"{name}.wav")
    sf.write(fp, y.T.astype("float32"), sr, subtype="FLOAT"); files[name] = fp
ck = hashlib.sha256(json.dumps({"model": a.model, "sources": bag.sources}).encode()).hexdigest()
print(json.dumps({"done": {"files": files, "runtime_ms": int((time.time() - t0) * 1000), "model": a.model,
                           "sample_rate": sr, "device": a.device, "segment": a.segment,
                           "torch": torch.__version__}}), flush=True)
