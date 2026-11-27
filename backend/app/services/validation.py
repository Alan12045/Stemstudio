"""Stem validation and mixture consistency (blueprint 8). Heuristics only; never proof of isolation."""
import numpy as np

RESIDUAL_WARN = 0.35  # residual energy / mixture energy above this -> warn (proposed default)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x, dtype=np.float64)))) if x.size else 0.0


def check_stem(x: np.ndarray, n_expected: int) -> dict:
    warns = []
    if x.shape[1] != n_expected: warns.append(f"length mismatch {x.shape[1]} vs {n_expected}")
    if not np.isfinite(x).all(): return {"quality": "failed", "warnings": ["non-finite samples"], "metrics": {}}
    r = rms(x); peak = float(np.abs(x).max()) if x.size else 0.0
    clip = float((np.abs(x) >= 0.999).mean())
    if r < 1e-4: warns.append("near-silent output")
    if clip > 1e-3: warns.append(f"clipping in {clip*100:.2f}% of samples")
    q = "failed" if x.shape[1] != n_expected else ("low_quality" if warns else "usable")
    return {"quality": q, "warnings": warns, "metrics": {"rms": r, "peak": peak, "clip_frac": clip}}


def correlation(a: np.ndarray, b: np.ndarray) -> float:
    a = a.mean(0); b = b.mean(0); n = min(len(a), len(b))
    if n == 0 or a[:n].std() < 1e-9 or b[:n].std() < 1e-9: return 0.0
    return float(np.corrcoef(a[:n], b[:n])[0, 1])


def residual_of(mix: np.ndarray, stems: list[np.ndarray]) -> np.ndarray:
    """R = X - sum(S_i) in float32 canonical domain. May contain cancellation, not necessarily 'unknown instrument'."""
    s = np.zeros_like(mix, dtype=np.float64)
    for st in stems: s += st
    return (mix.astype(np.float64) - s).astype(np.float32)


def consistency(mix: np.ndarray, stems: list[np.ndarray], residual: np.ndarray) -> dict:
    """Arithmetic test: sum(active)+residual reconstructs mixture. Relative RMS error (float64 sum)."""
    total = np.zeros_like(mix, dtype=np.float64)
    for st in stems + [residual]: total += st
    err = rms(total - mix) / max(rms(mix), 1e-12)
    return {"relative_rms_error": err, "pass": err <= 1e-5, "residual_energy_ratio": float(rms(residual) ** 2 / max(rms(mix) ** 2, 1e-12))}


def si_sdr(est: np.ndarray, ref: np.ndarray) -> float:
    est = est.mean(0).astype(np.float64); ref = ref.mean(0).astype(np.float64); n = min(len(est), len(ref))
    est, ref = est[:n] - est[:n].mean(), ref[:n] - ref[:n].mean()
    alpha = (est @ ref) / (ref @ ref + 1e-12); t = alpha * ref
    return float(10 * np.log10((t @ t + 1e-12) / (((est - t) @ (est - t)) + 1e-12)))
