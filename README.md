# Buck Rogers: Countdown to Doomsday — Remake

A modern browser-based remake and engine reimplementation of SSI's 1990 Gold Box sci-fi RPG *Buck Rogers: Countdown to Doomsday*.

Built with **TypeScript**, **Vite**, **PixiJS v8**, **Tailwind CSS**, and **Web Audio / Tone.js**, this project pairs a **1988 Japanese Sci-Fi Anime OVA** visual and audio overhaul with an authentic TypeScript **Gold Box ECL (Event Control Language) bytecode virtual machine** (`src/engine/eclVm.ts`) that executes the original game's scripts directly.

> **Important Notice — Bring Your Own Copy**
> This repository contains **source code, engine logic, and extraction/testing tooling only**. No copyrighted DOS executables, `.DAX` archives, game scripts, text, artwork, audio, or video assets are included. You must supply your own legal copy of the original 1990 DOS release of *Buck Rogers: Countdown to Doomsday* to extract playable data locally.
>
> *Buck Rogers: Countdown to Doomsday*, *Buck Rogers*, Strategic Simulations, Inc., and all related trademarks, names, artwork, and writing belong to their respective owners. This is an unofficial fan preservation and engineering project with no affiliation with or endorsement by the original rights holders.

---

## Acknowledgements & Reference Repositories

This project would not exist without the extraordinary reverse-engineering and preservation work of two open-source projects that we relied on heavily throughout development:

1. **[`abnotus/brctd-port`](https://github.com/abnotus/brctd-port)**
   A native C++ port of *Buck Rogers: Countdown to Doomsday* (DOS v1.00). `brctd-port` served as our primary behavioral ground truth for Gold Box rules, ECL opcode semantics, ground and Zero-G combat formulas, space combat and ship-boarding mechanics, shop/economy logic, and headless automated differential testing.

2. **[`TiCoKH/buck-rogers-countdown-to-doomsday`](https://github.com/TiCoKH/buck-rogers-countdown-to-doomsday)**
   A byte-for-byte source reconstruction of SSI's DOS `v1.0` and `v1.3` executables (`START.EXE` and `GAME.OVR`). `TiCoKH`'s reconstruction served as an authoritative reference for original binary data tables, memory layouts, and `v1.0` → `v1.3` bug triage (documented in [`BUG_TRIAGE.md`](BUG_TRIAGE.md)).

Deep gratitude to both authors and to the broader Gold Box preservation community for documenting these classic engines with such rigor.

---

## What This Is & Why It Was Created

*Buck Rogers: Countdown to Doomsday* (1990) is a standout entry in SSI's Gold Box lineup—blending first-person corridor exploration, squad-based tactical ground and Zero-G combat, skill-driven RPG encounters, orbital navigation, and ship-to-ship space combat with boarding actions.

This project was created to answer a specific engineering and design question:

> **Can a 1990 Gold Box RPG be modernized into a rich browser experience—with 1988 anime OVA aesthetics, smooth 3D corridors, isometric combat, modern party-creation ergonomics, and voiced presentation—while preserving strict mechanical and narrative parity with the original DOS game?**

### Core Design Pillars

- **True Script Fidelity via `EclVm`:** Rather than hand-rewriting encounters as approximations, the game runs a TypeScript Gold Box bytecode interpreter (`src/engine/eclVm.ts`) over all 25 original `ECL1.DAX`–`ECL6.DAX` script blocks as the live gameplay driver.
- **1988 Anime OVA Aesthetic:** Hand-drawn cel-shaded visual direction inspired by classic late-1980s space-opera OVAs (*Bubblegum Crisis*, *Macross: Do You Remember Love?*, *Dirty Pair*, *Gunbuster*, *Outlaw Star*).
- **Dual-Era Audio (`F9` Toggle):** Procedural Web Audio / Tone.js synthesis supporting an instant `F9` switch between authentic 1990 AdLib OPL2-style output and a modernized 25th-century synth remaster, with dynamic vacuum dampening in Zero-G/space combat.
- **Faithful Mechanics, Modern Ergonomics:** Starting loadouts, skill prerequisites, economy rules, Zero-G checks, morale/XP distribution, and subsystem targeting match the 1990 ruleset, while quality-of-life upgrades—such as a single-screen Party Creator with live Squad Skill Coverage, stat/vital/skill briefings, interactive Logbook viewer, isometric range/hit previews, and browser save slots—modernize usability without making the game easier.
- **Strictly Spoiler-Free Documentation:** All engineering audits, architecture notes, and test harnesses reference encounters strictly by structural IDs (`ECL1_B16`–`ECL6_B99`, `GEO` coordinates, and opcodes) rather than spoiling story events.

---

## Development Process

Building a faithful remake of a complex 1990 RPG required moving systematically from data extraction to authentic bytecode execution and automated differential verification:

1. **Binary Asset & Data Pipeline (`scripts/`):**
   Python parsers (`scripts/parse_dax.py`, `scripts/pack_ecl_bytecode.py`, `scripts/extract_door_events.py`, `scripts/extract_dungeon_animations.py`, `scripts/extract_dialogue.py`) unpack a local copy of the original DOS `.DAX` files into clean runtime JSON under `public/data/` (gitignored): maps (`GEO`), items (`ITEM0`), monsters (`MON0`), rules tables, dungeon animations (`OG_DUNGEON_ANIMATIONS.md`), and packed ECL bytecode.
2. **Modular Engine & Renderers (`src/`):**
   - `src/engine/` — `EclVm` bytecode VM, Gold Box rules engine, ground & Zero-G tactical combat, space combat & ship boarding, solar system navigation, overland trekking, and campaign state persistence.
   - `src/render/` — First-person 3D corridor renderer (with architectural landmarks, doors, lifts, ladders, and consoles), top-down radar minimap, PixiJS v8 isometric battlefield renderer, and space combat viewport.
   - `src/ui/` — 6-person Party Creator, Character Sheet & Inventory, Station/Spaceport Hubs, Bank & Shop modals, Camp Screen, Choice/Dialogue overlays, and Logbook reader.
   - `src/audio/` — Procedural FM/OPL2 & 25th-century synth engine (`synthEngine.ts`).
3. **Bug Triage (`BUG_TRIAGE.md`):**
   Cross-referenced original SSI `v1.0` → `v1.3` fixes and known engine quirks before altering any legacy gameplay behavior.
4. **Live `EclVm` Migration & Parity Convergence (`PARITY_DIFF_AUDIT.md`):**
   Replaced early heuristic event handlers with `EclVm` as the primary live game driver (`src/main.ts`), then ran systematic differential audits against `brctd-port` to separate **Conscious Improvements** from **Non-Parity Bugs/Shortcuts**, fixing all 28 identified parity gaps.

---

## Testing & Parity Verification (`EclVm`)

Because the remake is driven by `src/engine/eclVm.ts`, we test the actual live game engine headlessly at hyper speed—just like automated testing against `brctd-port`—and verify parity across the full campaign.

### 1. Headless `EclVm` Machine-Play Harness (`scripts/ecl_machine_play.mjs`)

Transpiles and runs `src/engine/eclVm.ts` + `src/engine/rulesEngine.ts` directly in Node.js with zero browser overhead:

```bash
# Verify all 25 ECL bytecode blocks and all 5 ECL3_B52 ship-boarding variants
npm run ecl-play -- --verify-all

# Drive a specific ECL block with seeded variables and scripted inputs
node scripts/ecl_machine_play.mjs --block ECL3_B52 --var 0x4c61=3 --script "wait,win,step,step,step,step,step,menu:0"
```

### 2. Three-Squad Exhaustive Branch & Differential Parity Audit (`scripts/parity_diff_audit.mjs`)

To verify that skill checks, branching dialogue, loot tables, monster spawns, and combat triggers behave identically across different party compositions, `scripts/parity_diff_audit.mjs` constructs three distinct 6-person parties:

- **Squad A (High-Skill Specialists):** Maxed technical, social, medical, and exploration skills.
- **Squad B (Low-Skill Warrior Brutes):** Minimal non-combat stats and zero exploration/tech/social skills.
- **Squad C (Balanced NEO Squad):** Standard mixed-career party.

It drives all three squads through **all 25 `ECL1`–`ECL6` bytecode blocks**, exercising every reachable map tile, both `YES` and `NO` branches, all `MENU` options, `SKILL_CHECK` pass/fail divergence, `COMBAT` / `COMBAT_SOLO`, `SPACE_COMBAT`, `TREASURE`, `ADD_NPC` / `REMOVE_CHAR`, and all 5 `ECL3_B52` ship boardings:

```bash
node scripts/parity_diff_audit.mjs
```

Side-by-side discrepancies against a headless build of `brctd-port` (`cotd_core`) and line-by-line C++ rules inspection are logged and categorized in [`PARITY_DIFF_AUDIT.md`](PARITY_DIFF_AUDIT.md) into:
- **Conscious Improvements** (visuals, audio, UI clarity, modern save/inspection ergonomics that preserve original difficulty), and
- **Non-Parity Items** (shortcuts, economy exploits, free gear/ammo, or rule drifts — all tracked and fixed).

### 3. Build & Browser End-to-End Verification

- **Typecheck & Production Build:** `npm run build`
- **Live Browser Checks:** Playwright-based live playthrough verification validates rendering, HUD layout, zero console/runtime errors, and live `EclVm` event progression in a real browser.

---

## Local Setup & Running

### Prerequisites

- **Node.js** 20+ and **npm**
- **Python 3.10+** (for extracting data from your local copy of the DOS game)
- Your own legal copy of *Buck Rogers: Countdown to Doomsday* (DOS v1.00) placed in `game_data/unpacked/DOOMSDAY/` (gitignored)

### Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Extract structured JSON & ECL bytecode from your local DOS game files into public/data/
npm run setup:parse
python3 scripts/pack_ecl_bytecode.py

# 3. Run the headless EclVm verification suite
npm run ecl-play -- --verify-all
node scripts/parity_diff_audit.mjs

# 4. Start the local dev server
npm run dev
```

Optional HD visual, cutscene, and voice assets (if generated or supplied locally) are loaded from `public/hd_assets/` (gitignored) with graceful fallbacks when absent.

---

## Repository Structure

| Path | Description |
|---|---|
| `src/engine/` | `EclVm` bytecode VM, Gold Box rules, ground/space combat, solar navigation, ship systems |
| `src/render/` | First-person 3D corridor renderer, PixiJS isometric combat, minimap, space combat renderer |
| `src/ui/` | Party creator, character sheet, hubs, shops, camp, dialogue/choice overlays, logbook |
| `src/audio/` | Procedural Web Audio / Tone.js synth & OPL2 emulation (`F9` toggle) |
| `src/cutscenes/` | Cutscene playback controller & subtitle/voiceover synchronization |
| `scripts/` | Local `.DAX` / ECL extractors, `ecl_machine_play.mjs`, and `parity_diff_audit.mjs` |
| `PARITY_DIFF_AUDIT.md` | Spoiler-free 3-squad differential parity ledger against `brctd-port` |
| `BUG_TRIAGE.md` | Spoiler-free `v1.0` → `v1.3` and engine bug triage ledger |
| `OG_DUNGEON_ANIMATIONS.md` | Technical reference for original `PIC*.DAX` and `SPRIT*.DAX` encounter animations |
