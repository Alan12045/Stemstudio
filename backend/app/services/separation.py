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
    """Optional open-vocabulary text-queried separator (AudioSep). Not bundled. Available only when AUDIOSEP_DIR points to a
    checkout that has both checkpoints, and AUDIOSEP_PYTHON (or the app's Python) can run it. See docs/OPEN_VOCAB.md.
    UNTESTED in the build sandbox: it could not hold the model in memory."""
    RUN = ROOT / "model_envs" / "audiosep" / "run.py"
    CKPTS = ("checkpoint/audiosep_base_4M_steps.ckpt", "checkpoint/music_speech_audioset_epoch_15_esc_89.98.pt")

    def capabilities(self):
        return {"labels": "open-vocabulary", "prompt_types": ["text"], "sample_rate": 32000, "channels": 1}

    def health(self):
        d = settings.audiosep_dir
        if not d or not Path(d).exists():
            return {"available": False, "error": "AudioSep not installed (AUDIOSEP_DIR unset)"}
        missing = [c for c in self.CKPTS if not (Path(d) / c).exists()] + ([] if (Path(d) / "pipeline.py").exists() else ["pipeline.py"])
        if missing:
            return {"available": False, "error": "AudioSep folder is incomplete, missing: " + ", ".join(missing)}
        return {"available": True, "device": settings.device, "untested_by_authors": True}

    def run(self, input_wav: Path, query: str, output_wav: Path, beat=lambda: None, should_cancel=lambda: False) -> dict:
        py = settings.audiosep_python or sys.executable
        cmd = [py, str(self.RUN), "--repo", str(settings.audiosep_dir), "--input", str(input_wav), "--output", str(output_wav),
               "--query", query, "--device", settings.device]
        if settings.demucs_threads: cmd += ["--threads", str(settings.demucs_threads)]
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        import threading, queue
        q: "queue.Queue[str|None]" = queue.Queue(); errbuf: list[str] = []
        threading.Thread(target=lambda: ([q.put(l) for l in proc.stdout], q.put(None)), daemon=True).start()
        threading.Thread(target=lambda: errbuf.extend(proc.stderr), daemon=True).start()
        done = None
        while True:
            if should_cancel():
                proc.terminate(); proc.wait(10); raise Cancelled()
            beat()
            try:
                line = q.get(timeout=2)
            except queue.Empty:
                continue
            if line is None:
                break
            try:
                m = json.loads(line)
            except Exception:
                continue
            if "done" in m: done = m["done"]
        rc = proc.wait()
        if rc != 0 or not done:
            tail = "".join(errbuf)[-400:]
            oom = rc in (-9, 137) or "out of memory" in tail.lower() or "memoryerror" in tail.lower()
            raise SeparationError("OUT_OF_MEMORY" if oom else "SEPARATION_FAILED", f"audiosep exit {rc}: {tail}", retryable=oom)
        return done


class LyricsAdapter:
    """faster-whisper in a subprocess. The model downloads on first use (small is about 480 MB). Quality varies a lot by language."""
    RUN = ROOT / "model_envs" / "whisper" / "run.py"

    def health(self):
        try:
            import faster_whisper  # noqa
        except Exception as ex:
            return {"available": False, "error": "faster-whisper is not installed: " + str(ex)}
        return {"available": True, "model": settings.whisper_model}

    def run(self, wav: Path, language: str, beat=lambda: None, should_cancel=lambda: False) -> dict:
        cmd = [sys.executable, str(self.RUN), "--input", str(wav), "--model", settings.whisper_model, "--cache", str(settings.model_cache / "whisper")]
        if language: cmd += ["--language", language]
        if settings.demucs_threads: cmd += ["--threads", str(settings.demucs_threads)]
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        import threading, queue
        q: "queue.Queue[str|None]" = queue.Queue(); errbuf: list[str] = []
        threading.Thread(target=lambda: ([q.put(l) for l in proc.stdout], q.put(None)), daemon=True).start()
        threading.Thread(target=lambda: errbuf.extend(proc.stderr), daemon=True).start()
        done = None
        while True:
            if should_cancel():
                proc.terminate(); proc.wait(10); raise Cancelled()
            beat()
            try:
                line = q.get(timeout=2)
            except queue.Empty:
                continue
            if line is None: break
            try: m = json.loads(line)
            except Exception: continue
            if "done" in m: done = m["done"]
        rc = proc.wait()
        if rc != 0 or not done:
            tail = "".join(errbuf)[-400:]
            net = any(k in tail.lower() for k in ("connection", "offline", "resolve", "huggingface"))
            raise SeparationError("MODEL_DOWNLOAD_FAILED" if net else "LYRICS_FAILED", f"lyrics model failed (exit {rc}): {tail}", retryable=net)
        return done


demucs = DemucsAdapter()
lyrics_model = LyricsAdapter()
audiosep = AudioSepAdapter()
