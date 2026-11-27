# Open-vocabulary extraction: status

**Discovery is open-vocabulary and works** (AST AudioSet tags + CLAP text-prompt similarity over a 40-instrument, alias-aware taxonomy in `configs/taxonomy.json`; add entries to extend).

**Text-queried extraction of arbitrary instruments (AudioSep / SAM Audio) is NOT included or tested in this build.**
- Not installable in the build environment (1 CPU, 1.8 GB RAM); nothing was run, so nothing is claimed.
- What happens today: a detected instrument with no extractor is shown as "detected, not extracted" with its time spans. Custom queries that name a fixed-family instrument (vocals, drum kit, bass guitar, and aliases) are routed to Demucs. Any other custom query fails with `MODEL_UNAVAILABLE`. No audio is invented.
- Plugging one in: implement `AudioSepAdapter.run` in `backend/app/services/separation.py` (query on the Demucs "other" stem, then residual = other - target, per blueprint 8 hierarchical refinement) and set `AUDIOSEP_DIR`. Expect minutes per query on a CPU-only machine. Requires approval of the model licence first (blueprint 16).
