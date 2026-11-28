"""Open-vocabulary instrument discovery: AST (AudioSet) tags + CLAP text-prompt similarity.
Windows: 8 s with 4 s hop. Scores are NOT probabilities: CLAP is cosine similarity, AST is a sigmoid tag score.
Status thresholds are proposed defaults (uncalibrated) and are reported as such."""
import json, threading
import numpy as np
from ..config import settings, ROOT

_lock = threading.Lock()
_models = {}
WIN, HOP = 8.0, 4.0
AST_ID = "MIT/ast-finetuned-audioset-10-10-0.4593"
CLAP_ID = "laion/clap-htsat-unfused"


def taxonomy() -> dict:
    return json.loads(settings.taxonomy_path.read_text())


def _load():
    with _lock:
        if _models:
            return _models
        import torch
        from transformers import ASTFeatureExtractor, ASTForAudioClassification, ClapModel, ClapProcessor
        cd = str(settings.model_cache)
        _models["fe"] = ASTFeatureExtractor.from_pretrained(AST_ID, cache_dir=cd)
        _models["ast"] = ASTForAudioClassification.from_pretrained(AST_ID, cache_dir=cd).eval()
        _models["cm"] = ClapModel.from_pretrained(CLAP_ID, cache_dir=cd).eval()
        _models["cp"] = ClapProcessor.from_pretrained(CLAP_ID, cache_dir=cd)
        tax = taxonomy(); tpl = tax["prompt_templates"]; T = {}
        with torch.inference_mode():
            for e in tax["entries"]:
                names = [e["label"]] + e["aliases"]
                texts = [t.format(n) for n in names for t in tpl]
                emb = _models["cm"].get_text_features(**_models["cp"](text=texts, return_tensors="pt", padding=True))
                emb = torch.nn.functional.normalize(emb, dim=-1).mean(0)
                T[e["label"]] = torch.nn.functional.normalize(emb, dim=0)
        _models["T"] = T
        return _models


def health() -> dict:
    try:
        import transformers, torch  # noqa
        return {"available": True, "models": [AST_ID, CLAP_ID], "loaded": bool(_models)}
    except Exception as ex:  # pragma: no cover
        return {"available": False, "error": str(ex)}


def _windows(n_samples: int, sr: int):
    w, h = int(WIN * sr), int(HOP * sr)
    starts = list(range(0, max(1, n_samples - w + 1), h))
    if starts[-1] + w < n_samples:           # pad the final partial window, record valid span
        starts.append(starts[-1] + h)
    return [(s, min(s + w, n_samples)) for s in starts]


def _merge(ivs, gap=1000):
    out = []
    for a, b in sorted(ivs):
        if out and a <= out[-1][1] + gap:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def thresholds() -> dict:
    """Status thresholds. Defaults live in configs/discovery_thresholds.json; scripts/calibrate_discovery.py can propose new values."""
    base = {"ast_detect": 0.40, "ast_uncertain": 0.15, "ast_with_clap": 0.10, "z_detect": 2.0, "z_uncertain": 1.5, "clap_rank_max": 5, "calibrated": False}
    f = ROOT / "configs" / "discovery_thresholds.json"
    if f.exists():
        try: base.update(json.loads(f.read_text()))
        except Exception: pass
    return base


def detect(mono_44k: np.ndarray, progress=None, should_cancel=lambda: False) -> list[dict]:
    """mono_44k: float32 mono at 44.1 kHz. Returns candidates (all statuses) with evidence."""
    import torch, librosa
    M = _load(); tax = taxonomy(); T = thresholds()
    y16 = librosa.resample(mono_44k, orig_sr=44100, target_sr=16000)
    y48 = librosa.resample(mono_44k, orig_sr=44100, target_sr=48000)
    w16 = _windows(len(y16), 16000); w48 = _windows(len(y48), 48000)
    n = len(w16)
    id2l = M["ast"].config.id2label; l2i = {v: k for k, v in id2l.items()}
    ast_win, clap_win = [], {e["label"]: [] for e in tax["entries"]}
    with torch.inference_mode():
        for i, ((a, b), (c, d)) in enumerate(zip(w16, w48)):
            if should_cancel(): raise InterruptedError()
            seg = y16[a:b]
            x = M["fe"](seg, sampling_rate=16000, return_tensors="pt")
            ast_win.append(torch.sigmoid(M["ast"](**x).logits[0]).numpy())
            seg48 = y48[c:d]
            f = M["cm"].get_audio_features(**M["cp"](audios=[seg48], sampling_rate=48000, return_tensors="pt"))
            f = torch.nn.functional.normalize(f, dim=-1)[0]
            for k, t in M["T"].items():
                clap_win[k].append(float(f @ t))
            if progress: progress(i + 1, n)
    ast_win = np.array(ast_win)
    stats = {k: (float(np.percentile(v, 90)), float(np.mean(v))) for k, v in clap_win.items()}
    p90s = np.array([s[0] for s in stats.values()])
    med, mad = float(np.median(p90s)), float(np.median(np.abs(p90s - np.median(p90s)))) + 1e-6
    ranked = sorted(stats, key=lambda k: -stats[k][0])
    out = []
    for e in tax["entries"]:
        k = e["label"]; p90, mean = stats[k]
        z = (p90 - med) / (1.4826 * mad)
        idx = [l2i[s] for s in e["ast_labels"] if s in l2i]
        ast_max = float(ast_win[:, idx].max()) if idx else 0.0
        ast_wmax = ast_win[:, idx].max(axis=1) if idx else np.zeros(n)
        rank = ranked.index(k) + 1
        if ast_max >= T["ast_detect"] or (z >= T["z_detect"] and rank <= T["clap_rank_max"] and ast_max >= T["ast_with_clap"]):
            status = "detected"
        elif ast_max >= T["ast_uncertain"] or z >= T["z_uncertain"]:
            status = "uncertain"
        else:
            status = "rejected"
        thr = med + 1.0 * 1.4826 * mad
        ivs = []
        for i, (a, b) in enumerate(w16):
            if clap_win[k][i] >= thr or ast_wmax[i] >= 0.3:
                ivs.append([int(a / 16 * 1), int(b / 16 * 1)])   # samples@16k -> ms
        out.append({"label": k, "family": e["family"], "status": status, "score_type": "cosine_similarity",
                    "score": round(p90, 4), "calibrated_probability": None,
                    "intervals_ms": _merge(ivs),
                    "evidence": {"clap_p90": round(p90, 4), "clap_mean": round(mean, 4), "clap_rank": rank,
                                 "clap_robust_z": round(z, 2), "ast_max": round(ast_max, 4),
                                 "windows": n, "thresholds": ("calibrated: " + str(T.get("calibration_note", ""))) if T.get("calibrated") else "proposed defaults, uncalibrated"},
                    "quick_stem": e.get("quick_stem")})
    out.sort(key=lambda d: ({"detected": 0, "uncertain": 1, "rejected": 2}[d["status"]], -d["score"]))
    return out


def tag_score(mono_44k: np.ndarray, label: str) -> float:
    """Re-tag an extracted stem: AST max tag score + CLAP similarity for one taxonomy label (heuristic evidence)."""
    import torch, librosa
    M = _load(); y48 = librosa.resample(mono_44k, orig_sr=44100, target_sr=48000)[: 8 * 48000]
    with torch.inference_mode():
        f = M["cm"].get_audio_features(**M["cp"](audios=[y48], sampling_rate=48000, return_tensors="pt"))
        f = torch.nn.functional.normalize(f, dim=-1)[0]
    return float(f @ M["T"][label]) if label in M["T"] else float("nan")
