"""Measure (and optionally recalibrate) instrument-discovery thresholds against YOUR labelled clips.

Manifest (JSON): {"clips": [{"audio": "path.wav", "present": ["vocals", "tabla"]}, ...]}
`present` lists every taxonomy label that is audible in the clip. A label not listed is treated as ABSENT, so label carefully.

  python scripts/calibrate_discovery.py manifest.json            # report only: per-label precision/recall/F1 at current thresholds
  python scripts/calibrate_discovery.py manifest.json --write    # also grid-search and write configs/discovery_thresholds.json

Safety: thresholds are only written when there are at least MIN_CLIPS clips AND at least MIN_POS positives for the labels used.
Results from a handful of clips are a sanity check, not a calibration. Raw detector outputs are cached next to the manifest."""
import argparse, itertools, json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; sys.path.insert(0, str(ROOT / "backend"))
MIN_CLIPS, MIN_POS = 40, 5


def raw_for(manifest: Path, clips):
    cache = manifest.with_suffix(".raw.json"); have = json.loads(cache.read_text()) if cache.exists() else {}
    import librosa
    from app.services import discovery
    for c in clips:
        if c["audio"] in have: continue
        y, _ = librosa.load(str(Path(c["audio"])), sr=44100, mono=True)
        have[c["audio"]] = [{"label": d["label"], "ast_max": d["evidence"]["ast_max"], "z": d["evidence"]["clap_robust_z"], "rank": d["evidence"]["clap_rank"]} for d in discovery.detect(y)]
        cache.write_text(json.dumps(have)); print("scored", c["audio"], flush=True)
    return have


def status(r, T):
    if r["ast_max"] >= T["ast_detect"] or (r["z"] >= T["z_detect"] and r["rank"] <= T["clap_rank_max"] and r["ast_max"] >= T["ast_with_clap"]): return "detected"
    return "uncertain" if (r["ast_max"] >= T["ast_uncertain"] or r["z"] >= T["z_uncertain"]) else "rejected"


def evaluate(clips, raw, T):
    per = {}
    for c in clips:
        for r in raw[c["audio"]]:
            m = per.setdefault(r["label"], {"tp": 0, "fp": 0, "fn": 0, "tn": 0}); pred = status(r, T) == "detected"; truth = r["label"] in c["present"]
            m["tp" if pred and truth else "fp" if pred else "fn" if truth else "tn"] += 1
    return per


def f1(m):
    p = m["tp"] / (m["tp"] + m["fp"]) if m["tp"] + m["fp"] else 0.0; r = m["tp"] / (m["tp"] + m["fn"]) if m["tp"] + m["fn"] else 0.0
    return p, r, (2 * p * r / (p + r) if p + r else 0.0)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("manifest"); ap.add_argument("--write", action="store_true"); a = ap.parse_args()
    mf = Path(a.manifest).resolve(); clips = json.loads(mf.read_text())["clips"]
    from app.services import discovery
    T = discovery.thresholds(); raw = raw_for(mf, clips)
    per = evaluate(clips, raw, T)
    print(f"\n{len(clips)} clips. Thresholds: {T}\n{'label':22}{'pos':>4}{'prec':>7}{'rec':>7}{'F1':>7}")
    for k, m in sorted(per.items(), key=lambda kv: -(kv[1]['tp'] + kv[1]['fn'])):
        if m["tp"] + m["fn"] == 0 and m["fp"] == 0: continue
        p, r, f = f1(m); print(f"{k:22}{m['tp'] + m['fn']:>4}{p:>7.2f}{r:>7.2f}{f:>7.2f}")
    tot = {k: sum(m[k] for m in per.values()) for k in ("tp", "fp", "fn", "tn")}; p, r, f = f1(tot); print(f"{'MICRO (all labels)':22}{tot['tp'] + tot['fn']:>4}{p:>7.2f}{r:>7.2f}{f:>7.2f}")
    if not a.write: return
    pos = tot["tp"] + tot["fn"]
    if len(clips) < MIN_CLIPS or pos < MIN_POS * 3:
        sys.exit(f"\nNOT writing thresholds: {len(clips)} clips / {pos} positives is below the minimum ({MIN_CLIPS} clips, {MIN_POS * 3} positives). This is a sanity check, not a calibration.")
    best = None
    for ad, zd in itertools.product([0.2, 0.3, 0.4, 0.5, 0.6], [1.5, 2.0, 2.5, 3.0, 99]):
        t = {**T, "ast_detect": ad, "z_detect": zd}; s = f1({k: sum(m[k] for m in evaluate(clips, raw, t).values()) for k in ("tp", "fp", "fn", "tn")})[2]
        if best is None or s > best[0]: best = (s, t)
    s, t = best; t.update(calibrated=True, calibration_note=f"grid-searched on {len(clips)} labelled clips ({pos} positives), micro F1 {s:.2f} on those same clips (not held out)")
    (ROOT / "configs" / "discovery_thresholds.json").write_text(json.dumps(t, indent=2)); print("\nwrote configs/discovery_thresholds.json", t)


if __name__ == "__main__":
    main()
