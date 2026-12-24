# Antigravity Agent Guidelines: Buck Rogers Remake

## 1. Core Art Style Rule (Non-Negotiable)
- Style Reference: 1988 Japanese Sci-Fi Anime OVA (Ref: `contrib/art-style-dossier.jpg`).
- Inspired by: Bubblegum Crisis, Macross (Do You Remember Love?), Dirty Pair, Gunbuster, Outlaw Star.
- Visual Language: Hand-drawn cel-shading, rich ink linework, vibrant 1980s space-opera colors, vintage grain, tailored flight suits, and tactical brass/gold accents.
- Character Bible Baseline: Wilma Deering must strictly follow `contrib/Wilma-Deering.jpeg` (tailored white-and-blue flight suit with gold piping, low-slung drop-leg holster, voluminous feathered 1980s blonde hair, tactical headset).

## 2. Spoiler & Narrative Boundary
- Do NOT spoil the story in chat, summary notes, terminal outputs, commit messages, or PRs.
- Discuss development purely through system mechanics, asset pipelines, bug fixes, UI layout, and functional event triggers (e.g., `EVENT_AIRLOCK_BREACH_01`, `MAP_MARS_SURFACE_3`, `LOG_ENTRY_14`).
- Refer to NPCs, bosses, and missions by structural IDs or standard designations rather than plot twists or character betrayals.

## 3. Party Creation & Cutscene Tagging Policy
- The game supports a 100% custom 6-person party creation suite (classic Gold Box race/class/stat/portrait customization).
- Cutscenes MUST be tagged in `cutscenes/manifest.json`:
  - `type: "world_or_npc"` (ship arrivals, orbit flybys, briefings, first-person airlock breaches, villain encounters) -> Fully rendered via Google Flow into `public/hd_assets/cutscenes/`.
  - `type: "involves_party"` -> Flagged with tag `"involves_party: true"` and a staging note describing view/framing (e.g., "Airless boarding pod interior; 2 squad members visible from behind"). Paused for user approval on whether to render with generic NEO helmets, first-person POV, or party portraits.

## 4. Bug Triage Policy
- Present bug fixes from `TiCoKH` (v1.0 -> v1.3) and `abnotus/brctd-port` in a clean, non-spoiler `BUG_TRIAGE.md` table.
- Ask the user for confirmation before altering any gameplay behaviors or fixing legacy exploits.

## 5. Original Dungeon Encounter Animations
- Original `SPRIT*.DAX` and multi-frame `PIC*.DAX` encounter beats are documented in `OG_DUNGEON_ANIMATIONS.md`.
- Read that file before extracting stills, wiring dungeon events, or treating a PIC/SPRIT block as a single image.
- Sprite frames are distance cels. Multi-frame PICs loop on `WAIT`. Approach steps are script-driven `SPRITE_ADVANCE` ops, not a default for every encounter.

## 6. Sound & Music Modernization
- Extract AdLib OPL2 and Tandy/PC Speaker sound events from original game files.
- Re-synthesize and remaster procedurally using Web Audio API:
  - Add deep sub-bass octave followers, stereo chorus, tape echo, and space reverb.
  - Procedural "whooms", resonant filter laser sweeps, and dynamic vacuum audio dampening.
  - Implement an real-time F9 hotkey toggle: [1990 Authentic OPL2] <-> [25th-Century Synth Remaster].

