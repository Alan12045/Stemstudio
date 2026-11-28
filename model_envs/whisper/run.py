"""Lyrics transcription runner (faster-whisper, CTranslate2, CPU int8). Executed as a subprocess by the app.
Prints JSON lines: {"progress": {...}} and a final {"done": {...}} containing the segments and the detected language."""
import argparse, json, sys, time


def emit(o):
    print(json.dumps(o, ensure_ascii=False), flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True); ap.add_argument("--model", default="small")
    ap.add_argument("--language", default=""); ap.add_argument("--cache", default="")
    ap.add_argument("--threads", type=int, default=0)
    a = ap.parse_args(); t0 = time.time()
    from faster_whisper import WhisperModel
    emit({"progress": {"stage": "loading", "model": a.model}})
    m = WhisperModel(a.model, device="cpu", compute_type="int8", cpu_threads=a.threads, download_root=a.cache or None)
    segs, info = m.transcribe(a.input, language=a.language or None, vad_filter=True, condition_on_previous_text=False, beam_size=5)
    out = []
    for s in segs:                                   # generator: transcription happens as we iterate
        out.append({"start_s": round(s.start, 2), "end_s": round(s.end, 2), "text": s.text.strip(),
                    "avg_logprob": round(s.avg_logprob, 3), "no_speech_prob": round(s.no_speech_prob, 3)})
        emit({"progress": {"stage": "transcribing", "t": round(s.end, 1), "total": round(info.duration, 1)}})
    emit({"done": {"language": info.language, "language_probability": round(info.language_probability, 3), "duration": round(info.duration, 1),
                   "model": a.model, "segments": out, "wall_ms": int((time.time() - t0) * 1000)}})


if __name__ == "__main__":
    main()
