"""AudioSep runner. Executed with the AudioSep environment's Python (AUDIOSEP_PYTHON), never imported by the app.
Reads a WAV, extracts the sound described by a text query, writes a mono 32 kHz WAV.
Prints JSON lines: {"progress": ...} and a final {"done": {...}}.

UNTESTED in the build sandbox (needs about 4 GB RAM and the 1 GB+ checkpoint). Verify on a real machine."""
import argparse, json, os, sys, time


def emit(o):
    print(json.dumps(o), flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)      # AudioSep checkout
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--query", required=True)
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--threads", type=int, default=0)
    a = ap.parse_args()
    os.chdir(a.repo); sys.path.insert(0, a.repo)           # the repo loads 'checkpoint/...' relative to itself
    import numpy as np, torch, librosa, soundfile as sf
    if a.threads: torch.set_num_threads(a.threads)
    from pipeline import build_audiosep
    t0 = time.time(); emit({"progress": {"stage": "loading"}})
    model = build_audiosep("config/audiosep_base.yaml", "checkpoint/audiosep_base_4M_steps.ckpt", torch.device(a.device))
    x, sr = sf.read(a.input, dtype="float32", always_2d=True)
    mono = librosa.resample(x.mean(1), orig_sr=sr, target_sr=32000)
    emit({"progress": {"stage": "separating", "seconds": round(len(mono) / 32000, 1)}})
    with torch.no_grad():
        cond = model.query_encoder.get_query_embed(modality="text", text=[a.query], device=torch.device(a.device))
        inp = {"mixture": torch.Tensor(mono)[None, None, :].to(a.device), "condition": cond}
        out = model.ss_model.chunk_inference(inp)          # chunked (3 s windows with 1 s context) to bound memory
    out = np.squeeze(np.asarray(out)).astype("float32")
    sf.write(a.output, out, 32000, subtype="FLOAT")
    emit({"done": {"output": a.output, "sample_rate": 32000, "samples": int(len(out)), "wall_ms": int((time.time() - t0) * 1000)}})


if __name__ == "__main__":
    main()
