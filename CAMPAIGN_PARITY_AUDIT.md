# Full-Campaign OG Parity Audit & Ship Boarding Report

> **Scope:** Exhaustive bytecode audit of all 24 original `ECL*.DAX` blocks (`data/parsed/event_trees.json` + raw `ECL*.DAX` tables + `GEO*.DAX` maps + `SHIPS.DAX`) against the browser remake, plus live Playwright verification of Space Combat & Ship Boarding for all 5 hostile ship classes.
>
> **Spoiler Policy (`AGENTS.md` §2):** Structural IDs, opcodes, monster rosters, and system mechanics only.

---

## 1. Systemic Discrepancies Found & Fixed

| # | Area / Sector(s) | Discrepancy vs. Original 1990 Game | Fix Implemented |
|---|---|---|---|
| 1 | **All 5 Ship Boarding Classes (`ECL3_B52`, `SHIPS.DAX` #40–#44)** | `spaceCombatEngine.ts` previously routed Scout Cruisers to `ECL2_B35` (actually the Psyche Bio-Asteroid!) and Heavy Cruisers to `ECL4_B67` (actually the Belt Outposts!), and populated all 3 boarding bridge garrisons with Level 1 Terrines (`#41`/`#32`). In the OG game, **all 5 hostile vessels** (`40 Hubble`, `41 Adder`, `42 Mohave`, `43 Flare`, `44 Liberator`) board onto **`ECL3_B52` (`GEO 52`)** using dynamic lookup tables (`0x8adb..0x8b70`) for ship-class lift coordinates and faction crew rosters. | Built dedicated **`src/engine/shipBoardingRuntime.ts`** implementing the exact OG `ECL3_B52` loop: Boarding Tube entry `(8,3)` facing West, initial zero-G assault (`0x80CD`), Space Combat `Control`/`Engines` damage carryover (`v0x4d70`/`v0x4d76`), Ship Lift (`Zone 1`) between `AIRLOCK`, class-specific `BRIDGE` (`(7,7)`, `(2,9)`, `(6,12)`), and class-specific `ENGINEERING` (`(12,3)`, `(12,12)`), authentic `RAM`/`PIRATE`/`MERCURIAN` crew combats, 4-bit ship control capture mask (`v0x4c0d === 15`), Airlock Escape (`Zone 2`), and prize salvage payout. |
| 2 | **Acts 2–6 Objective & Default Encounter Rosters** | `SECTOR_OBJECTIVES` in `src/engine/campaignState.ts` and `getSectorDefaultMonsters()` in `src/main.ts` used Level 1 Terrine Warriors (`#41`) as fallback/objective guards across `ECL2_B35`, `ECL3_B48`, `ECL3_B50`, `ECL4_B65`, `ECL4_B66`, `ECL5_B81`, `ECL5_B82`, `ECL6_B96`, `ECL6_B98`. | Replaced 100% of Act 2–6 Terrine placeholders with authentic OG per-sector monsters (`#11/#42` on `ECL2_B35`; `#30/#27` on `ECL3_B48`; `#17/#18` on `ECL3_B49`; `#12/#13/#14` on `ECL3_B50`; `#16/#20/#23/#24/#30` on `ECL4_B65–B67`; `#15/#22/#28/#30/#34` on `ECL5_B81–B83`; `#7/#9/#21/#23/#24/#45` on `ECL6_B96–B98`). Verified **0** `#41` Terrine violations across Acts 2–6 and all 5 ships. |
| 3 | **`ECL4_B66` Off-by-10 Event Shift** | `ECL4_B66` runs `SUB 10, v0x7f79, v0x7f79` before `ON_GOTO @0x8C22` (events `10..33`) and uses a second `ON_GOTO @0x8291` on `v0x7f82` (events `1..10`). `extract_zone_events.py` missed `0x8291` and did not apply `+10`, shifting every `ECL4_B66` zone event by 10. | Upgraded `scripts/extract_zone_events.py` with automatic `SUB` offset detection + secondary table support. `ECL4_B66` now extracts **30 accurately aligned zones (`1..33`)**. |
| 4 | **`ECL3_B48` & `ECL3_B49` Bulkhead Doors & Dispatch** | Both Ceres Base decks dispatch room events via `AND 63` + `COMPARE N, v0x7f7a; IF_EQ; GOTO` chains (previously only 5 and 6 events extracted), AND `GEO 48`/`GEO 49` mark bulkhead doors as `wall = 7` or `wall = 13` with `barrier = 0` (handled in OG `preInput`), trapping the player in 6-tile / 30-tile starting boxes. | Added `COMPARE/IF_EQ/GOTO` extraction in `scripts/extract_zone_events.py` (`ECL3_B48`: **5 → 25 zones**; `ECL3_B49`: **6 → 24 zones**), added `cell.event & 63` lookup fallback in `src/engine/eclRunner.ts`, and enabled passable bulkhead doors (`wall 7 & 13`) in `canStepInDirection` for `ECL3_B48`/`ECL3_B49` (unlocking **129** and **162** reachable tiles). |
| 5 | **Multi-Floor Elevators (`ECL3_B50`, `ECL5_B82`, `ECL6_B97`, `ECL6_B98`)** | Four multi-compartment dungeons require repeatable vertical lift menus (`Zone 1`, plus `Zone 2` in `ECL6_B98`) to traverse disconnected quadrants/tiers (e.g., `ECL5_B82` 4×64-tile quadrants, `ECL6_B97` 8-level vertical elevator transitioning to `ECL6_B98` at Level 8). | Built **`src/engine/sectorMultiFloorRuntime.ts`** and wired it into `src/main.ts` + repeatable transit flags in `src/engine/eclRunner.ts` so all 4 vertical lift systems operate authentically. |
| 6 | **Cross-Handler Sprite/Line Bleed & Missing Signs** | `extract_zone_events.py` did not stop tracing at adjacent handler start addresses or `MENU`/`ACTION_MENU`/`YES_NO` opcodes (causing sprites/combat from option branches or adjacent handlers to bleed backward), and missed 11 shared sign-subroutine handlers (`SAVE str, 0x7b90; GOTO sign_sub` in `ECL1_B16` and `ECL6_B96`) as well as `ECL5_B82` Zone 26 and all of `ECL5_B83`. | Enforced strict `handler_boundaries` and `CHOICE_MNEMONICS` stops in `scripts/extract_zone_events.py`, resolved all **11** shared room/hologram door signs (`6` in `ECL1_B16`, `5` in `ECL6_B96`) into `ZoneEventRecord.inlineText`, added `ECL5_B83` (**13 zones**), and regenerated `public/data/sector_events.json` & `public/data/ecl_choices.json` (**90** authentic OG choices). |
| 7 | **Truncated Dynamic `PRINT` Variable Lines** | Several ECLs follow a literal prefix with `PRINT_CONT(var)` (e.g., `"YOU ARE ON LEVEL "`, `"A VOICE INTONES, 'SQUAD "`, `"ON DECK "`), leaving dialogue cut off mid-sentence. | Added `resolveDynamicPrintText()` in `src/engine/sectorMultiFloorRuntime.ts` and applied it in `src/main.ts` to populate live floor/deck/status values cleanly. |

---

## 2. Live Ship Boarding Verification Matrix (All 5 `SHIPS.DAX` Classes)

All 5 hostile vessel classes were engaged in Space Combat, maneuvered to Range ≤ 1, crippled to Speed 0, boarded onto `ECL3_B52` (`GEO 52`), navigated across Airlock → Bridge → Engineering via the Ship Lift, fought through authentic faction crews, and captured (`controlBitmask === 15`) in headless Playwright with **0 console/page errors**:

| Block | Vessel Name | Class | Faction | Bridge Lift | Eng Lift | Bridge Crew Verified | Prize Salvage | Result |
|---:|---|---|---|---|---|---|---:|---|
| 40 | **Hubble** | RAM Scout Cruiser | RAM | `(7, 7)` | `(12, 3)` | `TERRINE LEADER`, `RAM WARRIOR` | 600 CR / 450 XP | **CAPTURED (PASS)** |
| 41 | **Adder** | RAM Medium Cruiser | RAM | `(2, 9)` | `(12, 12)` | `TERRINE LEADER`, `RAM WARRIOR` | 1,100 CR / 750 XP | **CAPTURED (PASS)** |
| 42 | **Mohave** | RAM Heavy Cruiser | RAM | `(6, 12)` | `(12, 3)` | `TERRINE LEADER`, `RAM ASSAULT BOT`, `RAM WARRIOR` | 2,500 CR / 1,200 XP | **CAPTURED (PASS)** |
| 43 | **Flare** | Pirate Medium Cruiser | PIRATE | `(7, 7)` | `(12, 12)` | `PIRATE LEADER`, `PIRATE WARRIOR` | 1,250 CR / 800 XP | **CAPTURED (PASS)** |
| 44 | **Liberator** | Mercurian Medium Cruiser | MERCURIAN | `(2, 9)` | `(12, 3)` | `MER. LEADER`, `MER. WARRIOR` | 1,600 CR / 950 XP | **CAPTURED (PASS)** |

---

## 3. Build & Live Runtime Verification

- `npm run build && npm run build:worker`: **PASS** (`0` TypeScript / Vite / Worker errors).
- Playwright Full-Parity & 5-Vessel Boarding Suite: **PASS** (`0` console errors, `0` page errors, `0` failures, `0` Act 2–6 Terrine violations).
- Playwright Live DOM Smoke Test (Title → Quick Deploy → 3D Exploration HUD → Space Combat UI): **PASS** (`hasHud: true`, `hasCanvas: true`, `spaceOk: true`, `errs: []`).
