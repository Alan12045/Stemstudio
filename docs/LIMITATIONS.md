# Known limitations and deviations (this build)

Deviations from the blueprint, made because the owner asked for a locally runnable product, not a deployment:
1. SQLite + in-process job queue instead of PostgreSQL + Redis + Celery. SQLAlchemy models and an Alembic migration are portable; the production path (Postgres/Celery/S3, Docker) is not built or tested.
2. No accounts, sessions, rate limits or TLS. The server binds to 127.0.0.1 only. Do not expose it to a network.
3. Not built: chords, lyrics, BPM/key detection, tempo/pitch change, metronome (P1); mobile layout polish; screen-reader audit; Quick 6 (code path exists, marked experimental, not benchmarked).
4. Open-vocabulary extraction: see OPEN_VOCAB.md.
5. Discovery thresholds are proposed defaults, uncalibrated. Scores are raw similarity, never probabilities. The 4 labelled fixed-stem checks below are the only quality evidence.

Measured so far (see docs/benchmarks): htdemucs on one 8 s excerpt of one song, CPU, forced into 2 s chunks on a 1.8 GB machine: SI-SDRi vocals +18.9, drums +18.4, bass +18.3, other +16.1 dB; stems + residual reconstruct the mixture to 6.6e-10 relative RMS. One excerpt, one song: not a benchmark. Run `scripts/benchmark_quick.py` on a full song on the target machine.
Discovery was run on real audio (a CC BY-SA sitar+tabla clip and the owner's songs); it finds sitar and vocals reliably, tabla and regional instruments weakly. No F1 is claimed because no labelled multi-instrument set was available.
Not verified: Windows setup scripts (written, never run on Windows), browser playback timing (T06), cross-browser behaviour.

## Added in the polish pass
- **Tempo/key/chords** are heuristic estimates (librosa beat tracking, Krumhansl-Schmuckler key, chroma-template chords with Viterbi smoothing). Verified only on synthetic fixtures with known truth plus one real-song sanity run; no accuracy figure is claimed. Half/double tempo and relative major/minor mix-ups are expected; every value is editable and edits survive re-analysis.
- **Tempo/pitch export** uses FFmpeg rubberband when your ffmpeg build has it, otherwise an asetrate+atempo fallback (the export report says which). Tested on synthetic tones only.
- **Metronome/count-in** follow the analysed beat grid, so they are only as good as it; clicks are not scheduled across an A-B loop wrap.
- **Quick 6** is disabled unless ENABLE_QUICK6=true: it has no benchmark yet.
- **Lyrics** are not implemented. **AudioSep** adapter is not yet built; unextracted open-vocabulary instruments remain "detected, not extracted".
- Studio page has not been verified with a browser screenshot on a populated project; only the library page was.

## Live tempo and pitch (feature/live-tempo-pitch)
- Playback speed 0.5-2.0x and pitch -12..+12 semitones use SoundTouch (MPL-2.0) per stem in AudioWorklets. CPU cost grows with the number of stems; quality drops outside about 0.7x to 1.5x.
- Offline test (headless Chrome, synthetic tones, 4 stems): rendered lengths matched the expected length exactly, and the four stems were bit-identical, so no drift between stems. Pitch was measured with a crude zero-crossing estimate and landed within about 3% of target; this is not a perceptual or accuracy benchmark.
- Metronome clicks do not account for SoundTouch's processing latency (tens of ms).
- Not yet tried on Alan's machine or with real stems in a populated Studio page; timeline scaling was verified only on a synthetic test page.

## AudioSep (open-vocabulary extraction)
- Implemented but never run end to end by the authors: the build sandbox (about 1.8 GB RAM) cannot load it. Only the glue code is tested, with a fake runner. First real run is on your machine.
- Checkpoint licence not verified. Quality on classical Indian instruments (tabla, sitar, etc.) is unmeasured. Expect leakage between percussion and other stems.
