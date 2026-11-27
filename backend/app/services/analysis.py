"""Musical analysis (blueprint 9, P1): BPM + beat grid, key, chords. All estimates are heuristics, reported with confidence.
Algorithms: librosa beat tracking; Krumhansl-Schmuckler key profiles on CQT chroma; beat-synchronous triad-template chord matching."""
import numpy as np
import librosa

NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
KS_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KS_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
SR = 22050


def _chroma(y):
    h = librosa.effects.harmonic(y, margin=2.0)
    return librosa.feature.chroma_cqt(y=h, sr=SR, hop_length=512)


def estimate_bpm(y) -> dict:
    tempo, beats = librosa.beat.beat_track(y=y, sr=SR, hop_length=512, units="frames")
    bt = librosa.frames_to_time(beats, sr=SR, hop_length=512)
    bpm = float(np.atleast_1d(tempo)[0])
    # confidence: regularity of inter-beat intervals (1 = metronomic)
    reg = float(max(0.0, 1.0 - np.std(np.diff(bt)) / max(np.mean(np.diff(bt)), 1e-6))) if len(bt) > 4 else 0.0
    return {"bpm": round(bpm, 1), "beats_s": [round(float(t), 3) for t in bt], "confidence": round(reg, 2),
            "note": "tempo may be reported at half or double the felt tempo"}


def estimate_key(chroma) -> dict:
    v = chroma.mean(axis=1)
    best = None; scores = []
    for tonic in range(12):
        for mode, prof in (("major", KS_MAJOR), ("minor", KS_MINOR)):
            r = float(np.corrcoef(v, np.roll(prof, tonic))[0, 1]); scores.append((r, tonic, mode))
    scores.sort(reverse=True)
    (r1, t1, m1), (r2, _, _) = scores[0], scores[1]
    return {"tonic": NOTES[t1], "mode": m1, "label": f"{NOTES[t1]} {m1}", "correlation": round(r1, 3), "margin": round(r1 - r2, 3)}


def _templates():
    T, names = [], []
    for root in range(12):
        for q, third in (("", 4), ("m", 3)):
            t = np.zeros(12); t[root] = 1.0; t[(root + third) % 12] = 0.8; t[(root + 7) % 12] = 0.9
            T.append(t / np.linalg.norm(t)); names.append(NOTES[root] + q)
    return np.array(T), names


def estimate_chords(chroma, beats_s, duration, min_conf=0.55, stay=0.5) -> list[dict]:
    """Beat-synchronous (0.5 s frames without a beat grid) triad matching, smoothed by Viterbi decoding with a high
    self-transition probability so chords do not flicker. State 25 = 'N' (no chord / weak evidence)."""
    T, names = _templates(); names = names + ["N"]
    frame_t = librosa.frames_to_time(np.arange(chroma.shape[1]), sr=SR, hop_length=512)
    edges = list(beats_s) if len(beats_s) > 4 else list(np.arange(0, duration, 0.5))
    if not edges or edges[0] > 0.01: edges = [0.0] + edges
    if edges[-1] < duration: edges.append(duration)
    segs, scores = [], []
    for a, b in zip(edges[:-1], edges[1:]):
        m = (frame_t >= a) & (frame_t < b)
        if m.sum() == 0: continue
        c = chroma[:, m].mean(axis=1); n = np.linalg.norm(c)
        sc = (T @ (c / n)) if n > 1e-6 else np.zeros(24)
        scores.append(np.append(sc, min_conf if n > 1e-6 else 1.0)); segs.append((a, b))
    if not segs: return []
    S = np.array(scores)                                   # (segments, 25)
    P = np.exp(12 * S); P /= P.sum(axis=1, keepdims=True)
    path = librosa.sequence.viterbi(P.T, librosa.sequence.transition_loop(25, stay))
    out = []
    for (a, b), st, row in zip(segs, path, S):
        lab = names[st]; conf = float(row[st]) if st < 24 else 0.0
        if out and out[-1]["chord"] == lab: out[-1]["end_s"] = round(float(b), 3)
        else: out.append({"start_s": round(float(a), 3), "end_s": round(float(b), 3), "chord": lab, "confidence": round(conf, 2)})
    return out


def estimate_sections(y, beats_s, duration) -> list[dict]:
    """Heuristic song sections. Beat-synchronous chroma + MFCC features are split with agglomerative clustering (librosa.segment),
    segments are grouped by feature similarity (repeats share a group letter) and named by simple rules: unique first segment ->
    Intro, unique last segment -> Outro, repeated groups -> the louder one is Chorus, the others Verse, any other unique segment -> "Section <group letter>". These names are guesses from repetition and loudness, not from lyrics or musical knowledge. Returns [] for very short audio."""
    if duration < 40 or len(beats_s) < 16: return []
    h = librosa.effects.harmonic(y, margin=2.0)
    chroma = librosa.feature.chroma_cqt(y=h, sr=SR, hop_length=512)
    mfcc = librosa.feature.mfcc(y=y, sr=SR, n_mfcc=13, hop_length=512)
    rms = librosa.feature.rms(y=y, hop_length=512)[0]
    n = min(chroma.shape[1], mfcc.shape[1], len(rms))
    bf = librosa.time_to_frames(np.asarray(beats_s), sr=SR, hop_length=512); bf = bf[(bf > 0) & (bf < n - 1)]
    if len(bf) < 16: return []
    def sync(F):
        F = F[:, :n]; M = librosa.util.sync(F, bf, aggregate=np.mean)
        return (M - M.mean(axis=1, keepdims=True)) / (M.std(axis=1, keepdims=True) + 1e-6)
    feat = np.vstack([sync(chroma) * 1.0, sync(mfcc) * 0.6])
    k = int(max(3, min(10, round(duration / 22))))
    k = min(k, feat.shape[1] - 1)
    cut = librosa.segment.agglomerative(feat, k)                     # beat-index boundaries
    bounds = [0] + [int(c) for c in cut if 0 < c < feat.shape[1]] + [feat.shape[1]]
    bt = np.concatenate([[0.0], librosa.frames_to_time(bf, sr=SR, hop_length=512), [duration]])
    segs = []
    for a, b in zip(bounds[:-1], bounds[1:]):
        if b <= a: continue
        v = feat[:, a:b].mean(axis=1)
        fa, fb = int(bt[a] * SR / 512), int(bt[b] * SR / 512)
        segs.append({"start_s": float(bt[a]), "end_s": float(bt[b]), "v": v, "rms": float(rms[fa:max(fb, fa + 1)].mean())})
    # merge segments shorter than 6 s into their neighbour
    merged = []
    for sg in segs:
        if merged and (sg["end_s"] - sg["start_s"] < 6.0):
            merged[-1]["end_s"] = sg["end_s"]; merged[-1]["rms"] = (merged[-1]["rms"] + sg["rms"]) / 2
        else: merged.append(sg)
    segs = merged
    if len(segs) < 2: return []
    # group by cosine similarity of segment means (greedy)
    groups: list[int] = []; reps: list[np.ndarray] = []
    for sg in segs:
        v = sg["v"] / (np.linalg.norm(sg["v"]) + 1e-9); best, bi = -1.0, -1
        for i, r in enumerate(reps):
            c = float(v @ r)
            if c > best: best, bi = c, i
        if best > 0.55: groups.append(bi)
        else: reps.append(v); groups.append(len(reps) - 1)
    cnt = {g: groups.count(g) for g in set(groups)}
    loud = {g: np.mean([sg["rms"] for sg, gg in zip(segs, groups) if gg == g]) for g in cnt}
    repeated = [g for g in cnt if cnt[g] >= 2]
    chorus = max(repeated, key=lambda g: loud[g]) if repeated else None
    seen: dict[str, int] = {}; out = []
    for i, (sg, g) in enumerate(zip(segs, groups)):
        if i == 0 and cnt[g] == 1: lab = "Intro"
        elif i == len(segs) - 1 and cnt[g] == 1: lab = "Outro"
        elif g == chorus: lab = "Chorus"
        elif cnt[g] >= 2: lab = "Verse"
        else: lab = f"Section {chr(65 + g % 26)}"        # unique, unnamed part: no guess at a role
        seen[lab] = seen.get(lab, 0) + 1
        out.append({"start_s": round(sg["start_s"], 2), "end_s": round(sg["end_s"], 2), "label": lab, "group": chr(65 + g % 26), "n": seen[lab]})
    for o in out:
        if seen[o["label"]] > 1: o["label"] = f"{o['label']} {o['n']}"
        del o["n"]
    return out


def analyse(mono_44k: np.ndarray) -> dict:
    y = librosa.resample(mono_44k.astype(np.float32), orig_sr=44100, target_sr=SR)
    dur = len(y) / SR
    bpm = estimate_bpm(y); ch = _chroma(y)
    return {"bpm": bpm["bpm"], "bpm_confidence": bpm["confidence"], "bpm_note": bpm["note"], "beats_s": bpm["beats_s"],
            "key": estimate_key(ch), "chords": estimate_chords(ch, bpm["beats_s"], dur), "duration_s": round(dur, 2),
            "sections": estimate_sections(y, bpm["beats_s"], dur),
            "method": "librosa beat_track; Krumhansl-Schmuckler key; triad template chords (heuristic, unverified accuracy)"}
