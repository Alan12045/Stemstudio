<div align="center">

# Stem Studio

**Find every instrument in a song, split it into stems, and practise along with it.**

Real-audio AI running on your own machine: no uploads, no accounts, no simulated results.

`Demucs` · `AST + CLAP discovery` · `AudioSep (optional)` · `FastAPI` · `React + Web Audio`

![Stem Studio mixer](docs/screenshots/studio.png)

</div>

---

## What it does

Stem Studio takes one song and answers three questions: *what is in it*, *can I hear each part on its own*, and *can I play along*.

1. **Discover** which instruments are present, from any vocabulary (not a fixed list of four).
2. **Separate** the song into stems with real models, then check that stems plus residual add back up to the original.
3. **Practise** in a synchronized browser studio: mix, loop, change speed and key live, follow chords, sections and a smart click.

Everything runs locally. The server binds to `127.0.0.1`, there is no login, and no audio leaves the computer.

## Features

| | |
|---|---|
| **Stem separation** | Quick 2 (vocals + accompaniment) and Quick 4 (vocals, drums, bass, other) with Demucs `htdemucs`. Stems are sample-aligned and verified: `sum(stems) + residual` must reproduce the mixture within a strict error gate, or the job fails loudly. |
| **Open-vocabulary discovery** | AST (AudioSet tags) plus CLAP text-prompt similarity over a 40-instrument, alias-aware taxonomy you can extend in `configs/taxonomy.json`. Each candidate is reported as *detected* or *uncertain*, with time spans and the evidence behind it. |
| **Classical instrument extraction** | Optional AudioSep integration extracts text-queried instruments from the "other" stem one at a time (tabla, dholak, mridangam, sitar, veena, tanpura, sarod, santoor, harmonium, bansuri, shehnai, or any phrase you type). With `CLASSICAL_AUTO=true` every Adaptive run also attempts the classical candidates. Results are labelled experimental. |
| **Honest by design** | Instruments that are detected but cannot be extracted show as *detected, not extracted*. Every extracted stem carries quality checks and warnings. No fabricated detections, no placeholder controls. |
| **Tempo, key and chords** | BPM and beat grid, musical key, and a beat-synchronous chord timeline with a Viterbi smoother. Everything is editable, and your corrections survive re-analysis. |
| **Live tempo and pitch** | Change speed (0.5x to 2x) and transpose (-12 to +12 semitones) during playback, pitch-preserving, applied identically to every stem (SoundTouch). Waveforms and the chord strip rescale with the speed, and chord names and key transpose with the pitch. |
| **Song sections** | Intro, Verse, Chorus, Outro and "Section A/B..." estimated from repetition and loudness. A clickable bar sits above the waveforms: click to jump, double-click to loop a section. Marked *estimated*. |
| **Smart metronome** | Follows the detected beats, the live speed and the loop. Beats per bar up to 16, accent patterns (beat 1, all equal, 1 and 3, backbeat, custom groups such as `3+2+2` or `4+4+4+4`), 8th-note subdivision, 1 or 2 bar count-in, volume, and "set bar 1 at playhead". |
| **Tuner** | Microphone tuner (YIN pitch detection) with a cents meter and adjustable A4 reference. Runs in the browser; audio is never recorded or sent anywhere. |
| **Sargam or Western names** | One switch between `C D E` and `Sa Re Ga`. Sa follows the song's key or any pitch you pick. Renames chords, scale notes, key and tuner readings. It names notes only: no raga or taal is ever detected or implied. |
| **Mixer and export** | Per-stem mute, solo, gain and pan with a master fader, autosaved. Export the current mix as 16/24-bit or float WAV, optionally with changed tempo and pitch and a click track. |

## Screenshots

| Library | Studio |
|---|---|
| ![Library](docs/screenshots/library.png) | ![Studio](docs/screenshots/studio.png) |

| Song sections | Key, chords and sargam names |
|---|---|
| ![Sections](docs/screenshots/sections.png) | ![Sargam](docs/screenshots/sargam.png) |

| Metronome settings | Tuner (sargam mode) |
|---|---|
| ![Click settings](docs/screenshots/click_settings.png) | ![Tuner](docs/screenshots/tuner_sargam.png) |

| Analysis | Export |
|---|---|
| ![Analysis](docs/screenshots/analysis.png) | ![Export](docs/screenshots/export.png) |

Captured from the running app in headless Chrome on a real Quick 4 run.

## Quick start (Windows)

You need **Python 3.10 or 3.11** (the setup scripts look for one of these), **Node 20+** and **FFmpeg**.

```powershell
winget install Python.Python.3.11 OpenJS.NodeJS.LTS Gyan.FFmpeg    # then reopen the terminal
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
powershell -ExecutionPolicy Bypass -File scripts\run.ps1
```

Open <http://127.0.0.1:8000>. Model weights download into `data/models` on first use: Demucs (about 80 MB) on the first Quick run, then AST (about 330 MB) and CLAP (about 590 MB) on the first **Adaptive** run. It runs on CPU: expect a few minutes per song for Quick 4. Existing databases are migrated automatically on start.

### Optional: classical and open-vocabulary extraction

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup_audiosep.ps1     # one time, about 3.6 GB
```

This installs [AudioSep](https://github.com/Audio-AGI/AudioSep) into its own virtual environment and writes `AUDIOSEP_DIR` and `AUDIOSEP_PYTHON` to `.env`. Restart the app, then run **Adaptive** or use **Custom extraction** (for example `tabla`). `/api/v1/health` shows `open_vocab.available` once it is wired up. See [`docs/OPEN_VOCAB.md`](docs/OPEN_VOCAB.md).

### Linux and macOS

`scripts/setup.sh`, then, in the same shell so the virtualenv is active, `PYTHONPATH=backend uvicorn app.main:app --host 127.0.0.1 --port 8000`.

## Using it

1. Drop a song on the library page and confirm you have the rights to it.
2. Choose a mode: **Quick 2**, **Quick 4**, **Adaptive** (discover, then extract what the installed models can) or **Custom** (type an instrument; it adds an extraction to the project's current separation, so run one of the others first).
3. Mix in the studio. Use **Key & chords** for the analysis, **Click settings** for the metronome, **Tuner** in the top bar, and **Export** when you are done.
4. For sections on a track, press **Analyse** (or **Re-run analysis**). Tracks under about 40 s get none.

## Project structure

```
backend/
  app/
    main.py            REST API, SSE job progress, static UI and SPA fallback
    worker.py          job queue: quick, adaptive, custom, analysis
    models.py          SQLAlchemy models        migrate.py   safe auto-migration
    services/
      separation.py    Demucs and AudioSep adapters (subprocess runners)
      discovery.py     AST + CLAP open-vocabulary detection
      analysis.py      BPM, key, chords, sections
      validation.py    stem checks and the reconstruction gate
      mixer.py transform.py audio.py   mixing, tempo/pitch export, decoding
  tests/               backend tests
frontend/src/
  audio/               Web Audio engine, metronome, SoundTouch, music theory, tuner DSP
  components/ pages/   mixer, waveforms, chord strip, sections, tuner, analysis panel
model_envs/            isolated runners for Demucs, AudioSep and Whisper
configs/               instrument taxonomy and model registry
migrations/            Alembic migrations
scripts/               setup, run and benchmark scripts
docs/                  limitations, open-vocabulary notes, benchmarks, screenshots
```

## Tech stack

- **Backend:** Python, FastAPI, SQLAlchemy, Alembic, SQLite, librosa, PyTorch (CPU)
- **Models:** Demucs `htdemucs` (separation), Audio Spectrogram Transformer and CLAP (discovery), AudioSep (optional, text-queried extraction)
- **Frontend:** React 18, TypeScript, Vite, TanStack Query, Web Audio API, SoundTouch (AudioWorklet)
- **Quality:** pytest and Vitest suites, plus a headless-Chrome check that stems stay sample-aligned under live tempo and pitch (see [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md))

## Development

```bash
PYTHONPATH=backend uvicorn app.main:app --reload     # API on :8000 (docs at /docs)
cd frontend && npm run dev                           # UI on :5173
cd backend && python -m pytest tests                 # backend tests
cd frontend && npm test && npx tsc --noEmit          # frontend tests and typecheck
```

Settings are read from `.env` (copy `.env.example`): `DEVICE`, `ENABLE_QUICK6`, `AUDIOSEP_DIR`, `CLASSICAL_AUTO` and more.

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the test commands and the PR checklist; participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md). Please report security issues privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Limitations

This project is explicit about what it has and has not verified. Read [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) before relying on it. The short version:

- Instrument discovery thresholds are uncalibrated, and tabla versus dholak cannot be told apart. No accuracy figure is claimed without labelled data.
- AudioSep extraction is implemented but has not been run end to end by the authors, and the licence of its checkpoints is unverified. Treat extracted classical stems as attempts and check them by ear.
- Tempo, key, chords and sections are estimates. Half or double tempo is a common error.
- Live tempo and pitch quality drops outside 0.7x to 1.5x, and costs CPU on slow machines.
- The tuner was tested with synthetic tones, not with real instruments.
- Quick 6 is off until benchmarked.

## Credits

Built on [Demucs](https://github.com/facebookresearch/demucs), [AudioSep](https://github.com/Audio-AGI/AudioSep), AST and CLAP via Hugging Face Transformers, [librosa](https://librosa.org) and [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS) (MPL-2.0). Model weights keep their own licences.

Stem Studio is released under the [MIT licence](LICENSE).
