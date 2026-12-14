# Known limitations and deviations (this build)

Deviations from the blueprint, made because the owner asked for a locally runnable product, not a deployment:
1. SQLite + in-process job queue instead of PostgreSQL + Redis + Celery. SQLAlchemy models and an Alembic migration are portable; the production path (Postgres/Celery/S3, Docker) is not built or tested.
2. No accounts, sessions, rate limits or TLS. The server binds to 127.0.0.1 only. Do not expose it to a network.
3. Still missing: a screen-reader pass (an automated axe-core scan has run, but not NVDA or VoiceOver), phone testing (the layout has two CSS breakpoints and has not been tried on a phone), and Quick 6 (code path exists, marked experimental, not benchmarked). Chords, lyrics, BPM/key detection, tempo/pitch change and the metronome were listed as missing here and are now built; their limits are in the sections below.
4. Open-vocabulary extraction: see OPEN_VOCAB.md.
5. Discovery thresholds are proposed defaults, uncalibrated. Scores are raw similarity, never probabilities. The 4 labelled fixed-stem checks below are the only quality evidence.

Measured so far (see docs/benchmarks): htdemucs on one 8 s excerpt of one song, CPU, forced into 2 s chunks on a 1.8 GB machine: SI-SDRi vocals +18.9, drums +18.4, bass +18.3, other +16.1 dB; stems + residual reconstruct the mixture to 6.6e-10 relative RMS. One excerpt, one song: not a benchmark. Run `scripts/benchmark_quick.py` on a full song on the target machine.
Discovery was run on real audio (a CC BY-SA sitar+tabla clip and the owner's songs); it finds sitar and vocals reliably, tabla and regional instruments weakly. No F1 is claimed because no labelled multi-instrument set was available.
Not verified: Windows setup scripts (written, never run on Windows), browser playback timing (T06), cross-browser behaviour.

## Added in the polish pass
- **Tempo/key/chords** are heuristic estimates (librosa beat tracking, Krumhansl-Schmuckler key, chroma-template chords with Viterbi smoothing). Verified only on synthetic fixtures with known truth plus one real-song sanity run; no accuracy figure is claimed. Half/double tempo and relative major/minor mix-ups are expected; every value is editable and edits survive re-analysis.
- **Tempo/pitch export** uses FFmpeg rubberband when your ffmpeg build has it, otherwise an asetrate+atempo fallback (the export report says which). Tested on synthetic tones only.
- **Metronome/count-in** follow the analysed beat grid, so they are only as good as it. Inside an A-B loop the click schedule wraps back to the loop start with the audio (`frontend/src/audio/engine.ts`, covered by a test).
- **Quick 6** is disabled unless ENABLE_QUICK6=true: it has no benchmark yet.
- **Lyrics** (faster-whisper) and the **AudioSep** adapter are implemented; their limits are in the two sections below. An instrument with no extractor installed still shows as "detected, not extracted".
- The studio screenshots in `docs/screenshots/` come from a real Quick 4 run in headless Chrome; nothing has been checked in a second browser or on a phone.

## Live tempo and pitch (feature/live-tempo-pitch)
- Playback speed 0.5-2.0x and pitch -12..+12 semitones use SoundTouch (MPL-2.0) per stem in AudioWorklets. CPU cost grows with the number of stems; quality drops outside about 0.7x to 1.5x.
- Offline test (headless Chrome, synthetic tones, 4 stems): rendered lengths matched the expected length exactly, and the four stems were bit-identical, so no drift between stems. Pitch was measured with a crude zero-crossing estimate and landed within about 3% of target; this is not a perceptual or accuracy benchmark.
- Metronome clicks do not account for SoundTouch's processing latency (tens of ms).
- Not yet tried on the local machine or with real stems in a populated Studio page; timeline scaling was verified only on a synthetic test page.

## Song sections, smart metronome, tuner, sargam names
- **Song sections** are heuristic. They come from repeated chroma and timbre patterns plus loudness: unique first part = Intro, unique last part = Outro, repeated parts = Verse, the loudest repeated part = Chorus, anything else "Section A/B...". They are labelled "estimated" in the UI. Tracks under about 40 s get none. Checked on two real songs by reading the output and on a synthetic A-B-A-B-A test of structure only; no annotated data, so no accuracy figure.
- **Metronome** follows the detected beat grid, so it is only as good as the BPM estimate (half or double tempo is common). The grid does not say which beat starts a bar: use "Set bar 1 at playhead". Click timing is covered by tests with a fake audio clock; how it sounds against the music was not heard by the authors. Under live tempo/pitch the click and the stems share one clock, but SoundTouch adds a small latency that was not measured.
- **Tuner** uses the browser microphone (YIN pitch detection, one note at a time, 55 to 1400 Hz). Needs `http://localhost` or https and the user's permission. Tested with synthetic tones; not tested with a real microphone or instrument. Voice and instruments with strong overtones can be read an octave off.
- **Sargam names** are names only. Sa is the song's key tonic unless chosen. No raga, taal or gamaka is detected or implied. Komal swaras are lowercase and tivra Ma is Ma'. Chords in sargam mode name the root swara plus the chord quality (for example "Re m").
## AudioSep (open-vocabulary extraction)
- Implemented but never run end to end by the authors: the build sandbox (about 1.8 GB RAM) cannot load it. Only the glue code is tested, with a fake runner. First real run is on your machine.
- Checkpoint licence not verified. Quality on classical Indian instruments (tabla, sitar, etc.) is unmeasured. Expect leakage between percussion and other stems.

## Lyrics and accessibility
- **Lyrics** are a machine transcription (faster-whisper, `WHISPER_MODEL`, default `small`, CPU int8) of the separated vocals stem. First use downloads the model (small is about 480 MB). Quality depends heavily on language and singing style: on a 45 s excerpt of a Malayalam song it detected Hindi at 37% and returned one nonsense line, which the app correctly flagged low confidence and "language unsure". Pick the language yourself and expect errors in Indian languages; larger models (`medium`) help but are slow on CPU. Lines can be corrected by hand and corrections are never overwritten. No word-level timing or karaoke highlighting.
- **Accessibility** was checked with an automated axe-core scan (WCAG 2.1 A/AA plus best practices) on the library, studio, key/chords, lyrics, click settings, tuner and export views: zero violations after fixes. Automated scans catch only part of the problems. It has not been tested with a screen reader (NVDA, VoiceOver) or on a phone. Waveforms are visual only: seeking by keyboard uses the Seek slider. Contrast was raised for secondary text; the colour-coded stem swatches are decorative, and stems are always named in text.

## Discovery calibration
- Thresholds are still **uncalibrated proposed defaults**. They now live in `configs/discovery_thresholds.json` (the app reads them, and says "uncalibrated" in each candidate's evidence until a calibration is written).
- `scripts/calibrate_discovery.py manifest.json` scores your labelled clips, reports per-label precision, recall and F1 at the current thresholds, and with `--write` grid-searches new ones. It refuses to write unless there are at least 40 clips and 15 positives, because less than that is a sanity check, not a calibration. Written values are fitted on the same clips (not held out) and say so.
- Sanity check run (3 clips, the 8 s isolated vocals, drums and bass stems from the user's song): drum kit was detected (AST 0.49, CLAP rank 1); vocals and bass guitar were not, although CLAP ranked them 1st and 2nd (robust z 2.9 and 2.4). AST gives low scores on isolated stems (vocals 0.04, bass 0.01) and the rule requires AST >= 0.10 alongside CLAP. Isolated stems are not the normal input (discovery runs on full mixtures), and 3 clips cannot justify changing a threshold, so none were changed. On the drums clip dholak scored the same AST value as drum kit, which is the known tabla/dholak confusion.
- To calibrate properly: about 40+ clips of mixtures with every audible instrument listed, including tabla, dholak, sitar and harmonium clips.
