"""Quick-4 separation benchmark against ground-truth stems (blueprint M0 / acceptance T02, T05, T11).
usage: python scripts/benchmark_quick.py --mix mix.wav --ref vocals=v.wav drums=d.wav bass=b.wav other=o.wav [--model htdemucs]
Reports per-stem SI-SDR of the estimate, SI-SDR of the raw mixture as an estimate (baseline), SI-SDRi, runtime, peak RAM,
and the arithmetic stem-sum consistency. Writes JSON next to --out. All numbers are measured, nothing is assumed."""
import argparse, json, os, resource, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import numpy as np
from app.services import audio, validation
from app.services.separation import demucs

ap = argparse.ArgumentParser()
ap.add_argument("--mix", required=True); ap.add_argument("--ref", nargs="+", required=True)
ap.add_argument("--model", default="htdemucs"); ap.add_argument("--out", default="benchmark_result.json")
a = ap.parse_args()
tmp = Path(tempfile.mkdtemp()); canon = tmp / "mix.wav"; audio.canonicalize(Path(a.mix), canon)
mix = audio.read(canon)
refs = {}
for kv in a.ref:
    k, v = kv.split("=", 1); c = tmp / f"ref_{k}.wav"; audio.canonicalize(Path(v), c); refs[k] = audio.read(c)
t0 = time.time()
res = demucs.run(canon, tmp / "out", a.model, progress=lambda f: print(f"\r  separating {f*100:.0f}%", end="", flush=True))
print()
est = {k: audio.read(Path(p)) for k, p in res["files"].items()}
n = min(mix.shape[1], *[r.shape[1] for r in refs.values()])
rows = {}
for k, r in refs.items():
    e = est[k][:, :n]; r = r[:, :n]
    s = validation.si_sdr(e, r); base = validation.si_sdr(mix[:, :n], r)
    rows[k] = {"si_sdr_db": round(s, 2), "mixture_baseline_db": round(base, 2), "si_sdri_db": round(s - base, 2)}
res_arr = validation.residual_of(mix, list(est.values()))
cons = validation.consistency(mix, list(est.values()), res_arr)
out = {"model": a.model, "audio_seconds": round(n / audio.SR, 1), "runtime_s": round(res["runtime_ms"] / 1000, 1),
       "real_time_factor": round(res["runtime_ms"] / 1000 / (n / audio.SR), 2), "device": res["device"],
       "demucs_segment": res["segment"], "torch": res["torch"],
       "peak_rss_mb_parent": round(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024) if os.name != "nt" else None,
       "per_stem": rows, "median_si_sdri_db": round(float(np.median([r["si_sdri_db"] for r in rows.values()])), 2),
       "stem_sum_consistency": cons}
print(json.dumps(out, indent=1)); Path(a.out).write_text(json.dumps(out, indent=1))
