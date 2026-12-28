---
name: buck-rogers-cutscene-video
description: >-
  Generate, chain, QA, clean audio, and install Buck Rogers remake cutscene
  videos using Google Flow via gflow-cli (strictly Flow consumer credits, never
  Google Cloud / Vertex AI / Gemini API credits). Use when creating,
  regenerating, stitching, looping, cleaning audio, or installing a cutscene,
  briefing video, Flow clip, spoken NPC intro, looping still, or CS_* MP4.
---

# Buck Rogers Cutscene Video

Produce game-ready 1988 Japanese sci-fi anime OVA MP4 cutscenes for the Buck Rogers remake using Google Flow (`gflow-cli`), multimodal visual/audio QA, Demucs speech isolation, synchronized dead-air trimming, loudness normalization, and safe installation.

Read [references/commands.md](./references/commands.md) before running any `gflow-cli` command. Use the scripts in `scripts/` rather than ad-hoc `ffmpeg` or Demucs pipelines.

## Hard Constraints

- **NO Google Cloud credits (strict):** Always use Google Flow account credits via `uvx --python 3.14 gflow-cli` with `--profile geekinutah` and explicit `--provider flow` on image calls. **NEVER** pass `--provider gemini`, **NEVER** call Vertex AI, `gcloud`, or paid Gemini/Veo GCP APIs, and **NEVER** fall back to API-key billing.
- **1988 OVA art bible:** Hand-drawn cel-shading, crisp ink linework, vibrant 1980s space-opera palette, subtle 35mm film grain. Always anchor on `contrib/art-style-dossier.jpg` plus the verified character/scene still. Wilma Deering must match `contrib/Wilma-Deering.jpeg`.
- **Original dialogue only:** Spoken lines come verbatim from `data/parsed/dialogue_lines.json` (normalized via `data/parsed/dialogue_segments.json`). Never let Flow invent or skip lines.
- **Zero story spoilers:** Never paste story twists or narrative spoilers in chat, logs, filenames, or review notes. Identify beats by cutscene ID, ECL block/address, picture key, and line ID.
- **Party staging gate:** `involves_party: true` cutscenes stay paused until staging is approved. `CS_CAMPAIGN_VICTORY_SQUAD` is an in-engine 2x3 composite over an empty hangar backdrop.
- **Protected title assets:** Do not overwrite `CS_INTRO_TITLE` or `CS_TITLE_DOCKED_LOOP` unless explicitly asked.
- **Flow voice limitation:** Flow cannot accept Gemini TTS `voice_...` IDs or uploaded speech audio; describe the vocal character from `cutscenes/VOICE_BIBLE.md` directly in the Flow prompt.
- **Credit discipline:** Never spend Flow credits until the user has asked to generate that scene. Never retry in a blind loop on WAF/unusual-activity errors.

## 1. Resolve Target Filename & Engine Wiring

Before generating, verify what filename the game actually loads (code wins over manifest):

1. Search `src/` (`src/main.ts`, `src/engine/campaignState.ts`, `src/engine/solarNavigation.ts`) for `spokenVideoUrl`, `loopVideoUrl`, `npcVideoUrl`, or `/hd_assets/cutscenes/<name>.mp4`.
2. Check `cutscenes/manifest.json` (`output_file`) and `public/data/cutscenes_manifest.json` (the runtime copy loaded by `dataLoader.ts`).
3. Check shared DAX archive mapping (`OG_DUNGEON_ANIMATIONS.md`):
   - `>= 112` -> `BIGPIC{dataset}.DAX`
   - `64` or `105` -> `PIC7.DAX`
   - `72`, `74`, or `92` -> `PIC8.DAX`
   - `62` -> `PIC9.DAX`
   - otherwise -> `PIC{dataset}.DAX`

Game URL `/hd_assets/cutscenes/<NAME>.mp4` installs to `public/hd_assets/cutscenes/<NAME>.mp4`.

## 2. Classify the Clip & Budget Duration

| Kind | Playback Path | Generation Strategy |
|---|---|---|
| Spoken on-camera NPC | `spokenVideoUrl` (unmuted, TTS skipped) | Lip-synced Omni 1.2 Flash speech of exact lines; 1 clip if `<= 15s` (~35 words), else split by line ID and chain last-frame -> initial-frame |
| Muted loop under voiceover | `loopVideoUrl` (muted, looping) | Closed-mouth living portrait or seamless loop; no speech, no music |
| Manifest cinematic | `CutscenePlayer` (`output_file`) | Dynamic `one_shot` (or chained clips) with diegetic SFX, no music bed |

## 3. Preflight & Start Frame

Follow [references/commands.md](./references/commands.md):

1. Verify Flow auth and balance (`auth status` + `credits user`). Run all `gflow-cli` commands **sequentially** (single Playwright profile).
2. Inspect the source still in `public/hd_assets/stills/` with `read_file` (`ImageOptions: { MediaResolution: "high" }`) before using it as `--ref`. If it is off-subject or off-style, anchor primarily on `contrib/art-style-dossier.jpg`.
3. Generate a 16:9 Nano Banana 3 (`nano3`, `--provider flow`) start frame into `cutscenes/review/<scene>/start_16x9.jpg`.
4. Visually inspect `start_16x9.jpg` with `read_file` (`MediaResolution: "high"`). Verify 1988 cel-shaded OVA style, accurate character likeness, zero text/borders/watermarks, and strong framing before spending video credits.

## 4. Generate Video (Omni 1.2 Flash)

Use `omni-1.2-flash` at `720p`, `16:9`, `--duration <3-15>`.

- **Forbid music:** Explicitly forbid music, score, soundtrack, and ambient synth beds in every prompt so audio doesn't clash with the game's OPL2/remastered soundtrack.
- **Looping policy (prevent freeze/melt artifacts):**
  - **NEVER** pass `--end-frame` = `--initial-frame` on action scenes (strafing, dogfights, launches, breaches) or continuously drifting/rotating space scenes (planets, asteroids). Generate continuous motion without `--end-frame`, then build a seamless crossfade loop with [scripts/make_loop.sh](./scripts/make_loop.sh).
  - Reserve `--end-frame` = `--initial-frame` strictly for locked-camera ambient loops (living portraits, blinking consoles, empty hangars; max 10s; mouths closed).
- **Spoken lip-sync hygiene:**
  - Quote the exact original line(s) clearly inside the prompt and state to speak them once, clearly, at an unhurried pace, with no extra words before or after.
  - Spell out coordinates (`"3,7"` -> `"three, seven"`) and acronyms/invented names phonetically when ambiguous (`"SCOT.DOS"` -> `"Scot dot Doss"`, `"Chi-cag-ORG"`).
  - Keep standard English spelling for accented/sibilant characters and put the accent/hiss in vocal direction only.
  - Keep camera movement smooth/subtle (or locked) so multi-clip chains don't jump.

## 5. Chain Multi-Clip Sequences (> 15s)

Never restart a continuation clip from the wide opening frame. Extract the exact last frame of keeper N and pass it as `--initial-frame` for clip N+1:

```bash
SKILL=.agents/skills/buck-rogers-cutscene-video
"$SKILL/scripts/extract_frame.sh" cutscenes/review/<scene>/part1.mp4 last cutscenes/review/<scene>/part1_last.png
```

After generating part 2, verify continuity:

```bash
"$SKILL/scripts/extract_frame.sh" cutscenes/review/<scene>/part2.mp4 first /tmp/join_after.png
python3 "$SKILL/scripts/check_join.py" cutscenes/review/<scene>/part1_last.png /tmp/join_after.png
```

## 6. Multimodal & Automated QA (Mandatory)

Inspect every candidate take **both** programmatically and multimodally:

1. Run the unified QA check:
   ```bash
   .agents/skills/buck-rogers-cutscene-video/scripts/qa_cutscene.sh cutscenes/review/<scene>/take1.mp4 --spoken
   ```
   This reports stream geometry, `freezedetect` static-tail/mid-clip freezes, `silencedetect` speech boundaries (head/tail dead air), mean/max loudness, edge peak/RMS, and `mlx-whisper` (or Swift) transcription.
2. Directly inspect the video using `read_file` with `VideoOptions: { FPS: 2, ContentLayers: ["frames", "audio"] }` (for spoken clips) or `["frames"]` (for muted loops).
3. Reject takes with: dropped/added/garbled words, **clipped final syllables** (if raw tail Peak in `check_edges.sh` is `> -20 dB`, listen closely to the final 2 seconds with `read_file` and regenerate with a longer `--duration` if the last syllable hits the clip boundary), wrong voice timbre, awkward lip-sync, morphing hands/faces/props, identity drift, mid-clip freezes, or unwanted music that Demucs cannot cleanly separate. Keep rejected takes in `cutscenes/review/<scene>/` as `take1`, `take2`, etc.

## 7. Trim Dead Air, Isolate Speech, Normalize Loudness & Silence Edges

For spoken clips, run [scripts/clean_spoken_audio.sh](./scripts/clean_spoken_audio.sh). Pass `--trim-start` / `--trim-end` (derived from `silencedetect` so leading/trailing dead air is `<= 0.5–0.8s` while preserving natural visual entrances and exits):

```bash
SKILL=.agents/skills/buck-rogers-cutscene-video
"$SKILL/scripts/clean_spoken_audio.sh" \
  cutscenes/review/<scene>/take1.mp4 \
  cutscenes/review/<scene>/take1_clean.mp4 \
  --trim-start 0.0 \
  --trim-end 7.6
```

This script:
1. Synchronously trims video and audio (`libx264`, `yuv420p`, `24fps`) when trim bounds are set (preserving exact lip-sync).
2. Isolates speech via Demucs (`htdemucs --two-stems=vocals`) to strip any residual Flow music bed.
3. Normalizes speech loudness to game-consistent levels (`-18 LUFS` / `~-24 dB` mean, `-1.5 dBTP` ceiling) unless `--no-loudnorm` is passed.
4. Enforces 200 ms hard silence at head and tail with 60 ms smooth fades (peaks `<= -60 dB`).

Verify the cleaned result:

```bash
"$SKILL/scripts/qa_cutscene.sh" cutscenes/review/<scene>/take1_clean.mp4 --spoken
```

And listen/watch again with `read_file` to confirm every syllable survived cleanly.

For action cinematics whose value is diegetic SFX (explosions, thrusters, alarms), do **not** run vocal isolation.

## 8. Assemble, Install & Sync Manifests

For multi-segment scenes, stitch cleaned clips with [scripts/assemble_clips.sh](./scripts/assemble_clips.sh) (`gflow video assemble` fails without PyAV):

```bash
.agents/skills/buck-rogers-cutscene-video/scripts/assemble_clips.sh \
  cutscenes/review/<scene>/assembled_clean.mp4 \
  cutscenes/review/<scene>/part1_clean.mp4 \
  cutscenes/review/<scene>/part2_clean.mp4
```

Install the approved MP4:

```bash
.agents/skills/buck-rogers-cutscene-video/scripts/install_cutscene.sh \
  cutscenes/review/<scene>/take1_clean.mp4 \
  public/hd_assets/cutscenes/<GAME_FILENAME>.mp4
```

When adding a **new** cutscene ID (not just replacing an existing file):
1. Update **both** `cutscenes/manifest.json` and `public/data/cutscenes_manifest.json` so they match byte-for-byte.
2. For new spoken NPC cutscenes, add the line ID(s) to `FLOW_LIP_SYNC_RULES` in `scripts/build_dialogue_segments.py`.
3. Wire `spokenVideoUrl` / `loopVideoUrl` / `PICTURE_KEY_VIDEO_MAP` in `src/` only when requested.
4. Remind the user to run `npm run assets:sync` before Cloudflare Workers deployment (`npm run deploy` strips local `public/hd_assets/` and serves them from R2).
