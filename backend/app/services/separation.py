"""Separator adapters. Each runs model code in an isolated subprocess and returns typed results or typed failures.
Adapter contract (blueprint 7): capabilities() / health() / run(...)"""
import json, os, subprocess, sys, time
from pathlib import Path
from ..config import settings, ROOT

DEMUCS_PY = os.environ.get("DEMUCS_PYTHON", sys.executable)
DEMUCS_RUN = ROOT / "model_envs" / "demucs" / "run.py"


class SeparationError(Exception):
    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(message); self.code, self.message, self.retryable = code, message, retryable


class Cancelled(Exception):
    pass


class DemucsAdapter:
    model_ids = {"quick2": "htdemucs", "quick4": "htdemucs", "quick6": "htdemucs_6s"}

    def capabilities(self):
        return {"labels": {"htdemucs": ["drums", "bass", "other", "vocals"],
                           "htdemucs_6s": ["drums", "bass", "other", "vocals", "guitar", "piano"]},
                "prompt_types": [], "sample_rate": 44100, "channels": 2}

    def health(self):
        ok = DEMUCS_RUN.exists()
        try:
            import demucs  # noqa
            ver = getattr(demucs, "__version__", "?")
        except Exception as ex:
            return {"loaded": False, "available": False, "error": str(ex)}
        return {"available": ok, "device": settings.device, "version": ver}

    def run(self, input_wav: Path, outdir: Path, model: str, progress=None, should_cancel=lambda: False) -> dict:
        cmd = [DEMUCS_PY, str(DEMUCS_RUN), "--model", model, "--input", str(input_wav), "--outdir", str(outdir),
               "--device", settings.device]
        if settings.demucs_segment: cmd += ["--segment", str(settings.demucs_segment)]
        if settings.demucs_threads: cmd += ["--threads", str(settings.demucs_threads)]
        if settings.demucs_disable_mkldnn: cmd += ["--no-mkldnn"]
        env = dict(os.environ, TORCH_HOME=str(settings.model_cache / "torch"))
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
        done = None; t0 = time.time()
        import threading, queue
        q: "queue.Queue[str|None]" = queue.Queue()
        threading.Thread(target=lambda: ([q.put(l) for l in proc.stdout], q.put(None)), daemon=True).start()
        errbuf = []
        threading.Thread(target=lambda: errbuf.extend(proc.stderr), daemon=True).start()
        while True:
            if should_cancel():
                proc.terminate(); proc.wait(10); raise Cancelled()
            try:
                line = q.get(timeout=1)
            except queue.Empty:
                continue
            if line is None:
                break
            try:
                m = json.loads(line)
            except Exception:
                continue
            if "progress" in m and progress: progress(m["progress"])
            if "done" in m: done = m["done"]
        rc = proc.wait()
        if rc != 0 or not done:
            tail = "".join(errbuf)[-400:]
            oom = rc in (-9, 137) or "out of memory" in tail.lower() or "memoryerror" in tail.lower()
            raise SeparationError("OUT_OF_MEMORY" if oom else "SEPARATION_FAILED",
                                  f"demucs exit {rc}: {tail}", retryable=oom)
        done["wall_ms"] = int((time.time() - t0) * 1000)
        return done


class AudioSepAdapter:
    """Optional open-vocabulary text-queried separator (AudioSep). Not bundled. Reports unavailable until
    AUDIOSEP_DIR points to a working checkout + checkpoint (see docs/OPEN_VOCAB.md)."""
    def capabilities(self):
        return {"labels": "open-vocabulary", "prompt_types": ["text"], "sample_rate": 32000, "channels": 1}

    def health(self):
        d = settings.audiosep_dir
        if not d or not Path(d).exists():
            return {"available": False, "error": "AudioSep not installed (AUDIOSEP_DIR unset)"}
        return {"available": (Path(d) / "run_audiosep.py").exists(), "device": settings.device}

    def run(self, *a, **k):
        raise SeparationError("MODEL_UNAVAILABLE", "Open-vocabulary separator is not available", retryable=False)


demucs = DemucsAdapter()
audiosep = AudioSepAdapter()
