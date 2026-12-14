# Security policy

## Reporting a vulnerability

Email **alanbkpillai@gmail.com** with the details. Please do not open a public issue for a security problem, and do not include a working exploit in a public place.

What helps:

- What you did, step by step, and what happened instead.
- The commit you tested (`git rev-parse HEAD`) and your OS.
- The smallest audio file or request that triggers it, if one exists.

This is a personal project with one maintainer, so a reply may take a few days. There is no bug bounty. If you want credit in the fix, say so and I will name you in the commit and the release notes.

Only the latest commit on `main` is supported. There are no older release branches to patch.

## What the app does and does not send off your machine

Stem Studio runs locally. The server binds to `127.0.0.1`, has no login, and has no telemetry, analytics, accounts or API keys.

**Your audio never leaves the computer.** An uploaded song is written to `data/storage`, decoded there, separated there, and served back to the browser on `127.0.0.1`. There is no upload step, no cloud job and no third-party audio API. Stems, exports and the SQLite database (`data/stemstudio.db`) stay in the project's `data/` directory.

**The only outbound requests are model downloads, once, on first use.** They write into `data/models`:

| What | When | From |
|---|---|---|
| Demucs weights (about 80 MB) | first separation | `dl.fbaipublicfiles.com` (PyTorch Hub cache) |
| AST (about 330 MB) and CLAP (about 590 MB) | first **Adaptive** run | `huggingface.co` |
| Whisper model (about 480 MB for `small`) | first **Lyrics** run | `huggingface.co` |
| AudioSep checkpoints (about 3.4 GB) | only if you run `scripts/setup_audiosep.*` | `huggingface.co` |

After that, a run with the models already cached needs no network at all. If you want to be sure, watch the connections or run it with networking off: separation, analysis, mixing and export all work offline.

The browser talks only to the same origin it was served from (`/api/v1` on `127.0.0.1:8000`). The tuner uses your microphone inside the browser page: the samples are analysed in the page for pitch and are not recorded, stored or sent anywhere.

## Scope and known limits

The threat model is one person on their own machine.

- There is no authentication, no TLS, no session handling and no rate limiting. **Do not expose the server to a network**, and do not put it behind a reverse proxy or a tunnel. Anyone who can reach the port can read and delete every project. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md), point 2.
- Uploaded audio is decoded with FFmpeg. A malformed file is rejected (size, duration and format are checked), but it is not sandboxed, so a bug in the decoder is reachable from the upload form.
- Job progress is served as server-sent events from the same unauthenticated API.
- Model weights and third-party code keep their own licences and their own upstream security posture. Demucs, AST, CLAP, AudioSep and Whisper are downloaded from their publishers, not vendored here.

Reports about those limits are still welcome as issues; they are the design, not a vulnerability, and are listed here so nobody has to guess.
