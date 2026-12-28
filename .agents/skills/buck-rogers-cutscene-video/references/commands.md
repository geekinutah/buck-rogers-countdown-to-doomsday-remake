# Google Flow (`gflow-cli`) & Media Commands

All commands run via `uvx --python 3.14 gflow-cli` using the user's Google Flow account (`--profile geekinutah`).

**HARD BILLING RULE:** Never pass `--provider gemini`. Always pass `--provider flow` on image commands. Never invoke Vertex AI, `gcloud`, or Gemini API endpoints for cutscene generation.

**CONCURRENCY RULE:** Always run `gflow-cli` commands sequentially — `--profile geekinutah` shares one Playwright browser profile directory.

Shared Flow project ID: `0c5b090e-225c-4f0e-b463-069b4aca314a`
Required env var on this account: `GFLOW_CLI_AGENT_CENTRIC_COMPOSER=1`

## 1. Preflight (Zero Credits)

```bash
uvx --python 3.14 gflow-cli auth status --profile geekinutah
uvx --python 3.14 gflow-cli credits user --profile geekinutah
```

If cookies are expired, refresh with:

```bash
uvx --python 3.14 gflow-cli auth renew --profile geekinutah
```

If interactive Google login is needed, ask the user to run:

```bash
uvx --python 3.14 gflow-cli auth login --browser chrome --profile geekinutah
```

Never run `gflow auth accept-upload-terms`.

## 2. Generate 16:9 Start Frame (Nano Banana 3 on Flow)

```bash
GFLOW_CLI_AGENT_CENTRIC_COMPOSER=1 uvx --python 3.14 gflow-cli image i2i \
  --provider flow \
  --project 0c5b090e-225c-4f0e-b463-069b4aca314a \
  --profile geekinutah \
  --model nano3 --aspect 16:9 --resolution 2k \
  --ref public/hd_assets/stills/<PIC_OR_BIGPIC>.png \
  --ref contrib/art-style-dossier.jpg \
  --out-file cutscenes/review/<scene>/start_16x9.jpg \
  --json \
  "<style prefix from cutscenes/manifest.json>. <scene subject, lighting, framing>"
```

- Add `--ref contrib/Wilma-Deering.jpeg` whenever Wilma Deering appears.
- `image i2i` writes JPEG bytes even if the filename ends in `.png`; use `.jpg` for clarity.

## 3. Generate Video (Omni 1.2 Flash on Flow)

### Spoken Lip-Synced Clip or Action One-Shot

```bash
GFLOW_CLI_AGENT_CENTRIC_COMPOSER=1 uvx --python 3.14 gflow-cli video i2v \
  --project 0c5b090e-225c-4f0e-b463-069b4aca314a \
  --profile geekinutah \
  --model omni-1.2-flash --aspect 16:9 --resolution 720p --duration 8 \
  --initial-frame cutscenes/review/<scene>/start_16x9.jpg \
  --out-file cutscenes/review/<scene>/take1.mp4 \
  --json \
  "<1988 anime OVA motion, vocal timbre from VOICE_BIBLE.md, exact quoted speech, NO music/score/soundtrack>"
```

- `--duration` supports integers `3..15` on `omni-1.2-flash` (max `10` when `--end-frame` is set).
- Optional credit guardrail: add `--max-credits <N>` to abort pre-submit if Flow quotes higher than expected.

### Locked-Camera Ambient Loop ONLY (Portraits, Consoles, Empty Hangars)

Add `--end-frame cutscenes/review/<scene>/start_16x9.jpg` (max `--duration 10`). Explicitly state mouths remain closed and zero speech/music.

### Continuous Motion Seamless Loop (Planets, Asteroids, Drifting Vistas)

Do **not** use `--end-frame`. Generate a 10-second continuous clip, then run:

```bash
.agents/skills/buck-rogers-cutscene-video/scripts/make_loop.sh \
  cutscenes/review/<scene>/raw_10s.mp4 \
  cutscenes/review/<scene>/loop_8s.mp4 \
  1.0
```

## 4. Spoken-Line Prompt Checklist

- State the vocal character from `cutscenes/VOICE_BIBLE.md` (timbre, warmth, cadence, accent).
- Give the exact verbatim quote in double quotes, instructing Flow to speak every word once, clearly, and stop cleanly at the end with no ad-libs.
- Spell out digits/coordinates (`"3,7"` -> `"three, seven"`) and tricky proper nouns phonetically if needed (`"SCOT.DOS"` -> `"Scot dot Doss"`).
- Explicitly forbid background music, orchestral score, synth soundtrack, and ambient music beds.
- Request a locked or gently drifting camera so chained continuations match cleanly.

## 5. Review Archive Convention

Store all takes and intermediate artifacts in `cutscenes/review/<scene>/`:
- `start_16x9.jpg`
- `take1.mp4`, `take2.mp4`, ... (never overwrite a keeper)
- `take1_clean.mp4`
- `assembled_clean.mp4` (when stitched)
