# Buck Rogers: Countdown to Doomsday — Exhaustive Side-by-Side Parity Audit

> **Strictly Spoiler-Free Engineering Audit** (`AGENTS.md` §2). All references use structural IDs (`ECL1_B16`–`ECL6_B99`, `GEO` IDs, memory addresses, opcodes, and file:line citations).
>
> **Methodology:**
> 1. Compiled `reference/brctd-port` (`cotd_core`) headlessly against `game_data/unpacked/DOOMSDAY` (`tmp/brctd_audit/audit_og`, `tmp/brctd_audit/dump_ds`).
> 2. Wired `src/engine/eclVm.ts` as the primary live game driver in `src/main.ts`.
> 3. Ran `scripts/parity_diff_audit.mjs` across **3 skill-distributed 6-person squads** (`Squad A: High-Skill Specialists`, `Squad B: Low-Skill Warrior Brutes`, `Squad C: Balanced NEO Default`) through **all 25 original `ECL1.DAX`–`ECL6.DAX` bytecode blocks**, probing every event zone on both `YES` and `NO` branches, all `SKILL_CHECK` pass/fail branches, all 5 `ECL3_B52` ship boardings, `COMBAT`/`COMBAT_SOLO`, `SPACE_COMBAT`, `INPUT_NUMBER`/`INPUT_STRING`, and `TREASURE`/`ADD_NPC`/`STASH_ITEMS`.
> 4. Performed a full line-by-line C++ (`reference/brctd-port/src/game/*.cpp`) vs. TypeScript (`src/`) code & UI audit.

---

## 3-Squad Exhaustive Branch Coverage Summary (25/25 ECL Blocks)

| Metric | Squad A (High-Skill) | Squad B (Low-Skill Brute) | Squad C (Balanced NEO) |
|---|---:|---:|---:|
| ECL Blocks Audited | 25 / 25 | 25 / 25 | 25 / 25 |
| Skill-Check Blocks Exercised | 14 blocks (50 checks) | 14 blocks (52 checks) | 14 blocks (52 checks) |
| Mean Skill Check Tier (`0=Fail, 2-3=Pass`) | `2.20 – 3.00` | `0.00` | `0.00 – 2.00` |
| Combat Branches Triggered (incl. Solo) | 276 (10 solo) | 213 (10 solo) | 238 (10 solo) |
| Missing Monster IDs | `0` | `0` | `0` |
| `TREASURE` Lookup Bug Caught (`itemType` vs `id`) | 5 dropped high-tier items (`#56, #63, #64, #83, #90`) | same | same |

---

## PASS 1 — Raw Side-by-Side Differences (`OG 1990 brctd-port` vs. `Remake`)

### Category A: Character Creation & Starting State
| ID | System | OG 1990 (`reference/brctd-port`) | Remake (Pre-Fix) | Pass 2 Classification |
|---|---|---|---|---|
| **A-01** | Starting Inventory | `chargen.cpp:37-53`, `DS:0C4C..0C4F`: **2 items only** — `Bolt Gun` (`id=7`, `qty=100`, readied) + `Spacesuit` (`id=20`, readied) + `1,000 CR`. | `rulesEngine.ts:569-620`: **6 items** — `Rocket Pistol` (`400 CR`), `Bolt Gun`, `Spacesuit`, `Sword` (`150 CR`), career grenade, + synthetic `2× Field Med-Kits` (`~2,200+ CR` free value). | **NON-PARITY (P0 — Easier / Free Gear)** |
| **A-02** | Free Career Bonus Skills | `skills.cpp:49-56`: Free `+10` bonus skills granted **only if `skill_prereq_ok` passes** (e.g., skill `75` blocked without `74 > 19`). | `rulesEngine.ts:562-566`: Applies `+10` unconditionally ignoring prerequisites. | **NON-PARITY (P1 — Rules Drift)** |
| **A-03** | Skill Allocation Prereq Refund | `skills.cpp:200-232`: Lowering a prerequisite automatically clears/refunds dependent skills. | `partyCreator.ts:1416-1445`: Lowering a prerequisite leaves dependent skills orphaned. | **NON-PARITY (P2 — Rules Drift)** |
| **A-04** | Encumbrance Move Tiers | `sheet.cpp:67-77`: Single threshold (`load > allowance/2` → `MV/2`). | `rulesEngine.ts:224-231`: Adds a 2nd `MV/4` tier (`> allowance`), inconsistent with `combatEngine.ts:360`. | **NON-PARITY (P2 — Rules Drift)** |
| **A-05** | `getSkillTotal` Status Gate | `skills.cpp:64-68`: Returns `0` for any inactive status (`!b(0xD5)`: Unconscious, Dying, Comatose, Dead, Poisoned). | `rulesEngine.ts:97`: Only zeroes `Dead` and `Comatose`. | **NON-PARITY (P1 — Easier / Rules Drift)** |
| **A-06** | Party Creator UX | Multi-screen DOS menus (`chargen.cpp`). | Single-screen OVA creator with stat/vital/skill briefing, left-column Squad Skill Coverage radar, auto-callsign, 5-pt stepper, and requiring full point spend before enlist. | **CONSCIOUS IMPROVEMENT** |

### Category B: Shortcuts, Economy & Progression Gating
| ID | System | OG 1990 (`reference/brctd-port`) | Remake (Pre-Fix) | Pass 2 Classification |
|---|---|---|---|---|
| **B-01** | Free Ammo at Clinic & Camp | `shop.cpp:241-331`: Ammo is **never** free; must be bought at shops (`C` clip / `F` fill for CR). | `campaignState.ts:625-666`, `campScreen.ts:1182`, `specialEclModals.ts:790`: Clinics & Camp refill ammo to 60 for **free**. | **NON-PARITY (P0 — Easier / Economy Bypass)** |
| **B-02** | Dungeon Camp Full-Heal Anywhere | `adventure.cpp:200-275`, `travel.cpp:150-161`: No dungeon Camp command; `rest(n)` heals only **1 HP/day** (and `Unconscious -> Okay`); does not revive `Dying`/`Comatose` or give instant 100% heal in hostile dungeons. | `campScreen.ts:1150-1228`, `main.ts:4425`: Camp available on any dungeon tile; 8-hr rest grants **100% HP**, revives `Dying`/`Comatose`, clears all effects, and refills ammo. | **NON-PARITY (P0 — Easier / Shortcut)** |
| **B-03** | Synthetic Explore HUD Bypass Buttons | `adventure.cpp:200-275`: All exits, terminals, duels, stashes, and objectives strictly gated by tile coords & ECL flags. | `main.ts:6355-6396`: Exposes `#ctl-return-hub` (teleport out of active dungeons/boardings from any tile), `#ctl-trigger-obj` (bypass ECL flags/walls within 1 tile), `#ctl-recover-stash` (one-click stash recovery from any tile), `#ctl-solo-duel` (farm duels anywhere), `#ctl-passcode` (terminal from any tile + free XP/CR). | **NON-PARITY (P0 — Shortcut / Cheating)** |
| **B-04** | Salvation Depot Late-Game Shops Unlocked Early | `shop.cpp:36-65`: `SHOP n` opens only the single scripted shop for that location. | `salvationStationView.ts:100-112, 336`: Exposes full late-game Armory + all `OG SHOP #1..#16` immediately in Act 1. | **NON-PARITY (P0 — Early Access)** |
| **B-05** | Shop Sell Price Floor & Selling Readied Gear | `gear.cpp:102, 205-210`: Sell price is `floor(value / 2)` (`0` for 0-value items); readied gear cannot be sold. | `shipSystems.ts:751-768`: Minimum `15 CR` sell floor (10 CR Knife sells for 15 CR — infinite money exploit!) and allows selling readied gear. | **NON-PARITY (P0 — Economy Exploit)** |
| **B-06** | Bank of Luna 5% Compound Interest | `ECL6_B99` var32 `0x4CE2`: Deposit/Withdraw only (**0% interest**). | `main.ts:4319-4321`: Compounds **+5% interest** per planet transit (infinite money by bouncing between worlds). | **NON-PARITY (P0 — Economy Exploit)** |
| **B-07** | Early Unlock of Solar Map & Destinations | `ECL2_B34`: Derelict (`ECL2_B32`) precedes full Solar System access; `"HUNT WARSHIP"` on-demand prize farming does not exist. | `salvationStationView.ts:461`: Lets player launch to Solar Map before `act2DerelictCleared`; `solarSystemView.ts:266` exposes `"HUNT WARSHIP"` on demand. | **NON-PARITY (P0 — Early Access / Farming)** |
| **B-08** | Hub Visuals, Save Slots, Pool Credits | DOS menu text, 10 file slots (`SAVGAM A..J`). | 1988 Anime OVA station hubs, 10 browser `localStorage` slots (`AUTO` + `A..I`), Pool Credits button, Logbook viewer, Audio F9 toggle, Flow cutscenes & TTS voiceover. | **CONSCIOUS IMPROVEMENT** |

### Category C: Ground Combat Parity
| ID | System | OG 1990 (`reference/brctd-port`) | Remake (Pre-Fix) | Pass 2 Classification |
|---|---|---|---|---|
| **C-01** | Zero-G Check Reset & Floor | `combat_turn.cpp:169, 191-220`: Resets `FailedZeroG` every turn before rolling; untrained characters (`0` pts) have `0%` and always fail. | `combatEngine.ts:1803-1815`: Never clears `FailedZeroG` at turn start (stuck permanently!) AND grants a free **30% floor** to untrained operatives. | **NON-PARITY (P0 — Bug & Easier)** |
| **C-02** | Post-Combat Medic 35% Free Floor | `combat_after.cpp:365-383`: Wound treatment requires `skill_total(m, skill) > 0` (respecting prereqs). | `combatEngine.ts:4241-4249`: Grants any Medic a free **35% floor** on Treat Light, Serious & Critical Wounds even with `0` points. | **NON-PARITY (P1 — Easier)** |
| **C-03** | Rear Attack / Flanking Rules | `combat_attack.cpp:969-977`: Requires `>= 2` attackers this round AND defender `size <= 1` AND attacker behind facing (`diff <= 1`). | `combatEngine.ts:418-433`: Any 2nd attack OR any single rear attacker grants rear-attack bonus regardless of size/facing. | **NON-PARITY (P1 — Easier)** |
| **C-04** | Chaff/Mist Ammo & Attack Consumption | `combat_attack.cpp:884-891`: Deflected attack still consumes ammo and attack action. | `combatEngine.ts:2447-2455`: Early return consumes neither ammo nor attack. | **NON-PARITY (P1 — Bug)** |
| **C-05** | Heavy Weapons (Rocket/Plasma Launcher) | `combat_area.cpp:80-135, 282`: Kind `7`/`9` heavy weapons fire AoE blasts, end turn, and **unready** after firing. | `combatEngine.ts:2491`: Fires as single-target attack and stays readied. | **NON-PARITY (P1 — Rules Drift)** |
| **C-06** | Fleeing Enemy XP & Post-Combat XP Split | `combat_rules.cpp:176, 181-189`: Fleeing enemies award **0 XP**; XP divides by active (`Okay`) members only and goes only to active members. | `combatEngine.ts:2981`, `main.ts:5915`: Fleeing enemies give **50% XP**; XP divides by total `party.length` and goes to downed/unconscious members. | **NON-PARITY (P1 — Rules Drift)** |
| **C-07** | Enemy Roster Cap (`<= 6`) | `interp.cpp:396-429`: `ADD_MONSTERS` spawns exact scripted count (no cap at 6). | `main.ts:2653`: Caps each monster group to `Math.min(6, m.count)`. | **NON-PARITY (P1 — Easier)** |
| **C-08** | Isometric Battlefield UI, Range Preview & Speed Toggle | Top-down 2D tile grid. | Isometric 3D tactical canvas with reachable-tile highlight, hit-chance preview, weapon VFX, and Quick/Auto-Combat toggle. | **CONSCIOUS IMPROVEMENT** |

### Category D: Space Combat, Ship Boarding & Overland Treks
| ID | System | OG 1990 (`reference/brctd-port`) | Remake (Pre-Fix) | Pass 2 Classification |
|---|---|---|---|---|
| **D-01** | Targeted Subsystem 50% Miss Rule | `space_combat.cpp:620-640`: Targeting any specific subsystem (`sys != 7`) rolls 50% pre-check; failure = **complete miss**. | `spaceCombatEngine.ts:1013-1021`: Hull hits 100%; other subsystems hit random subsystem on fail instead of missing. | **NON-PARITY (P1 — Easier)** |
| **D-02** | Space Combat Maneuver Fuel Burn | `space_combat.cpp:654-671`: `close()` and `withdraw()` cost **0 fuel**. | `spaceCombatEngine.ts:1182, 1192`: Burns `2` fuel per maneuver. | **NON-PARITY (P2 — Harder / Drift)** |
| **D-03** | Post-Space Ship Repair Stacking & Fuel Plunder | `space_combat.cpp:1357-1410`: Only exact subsystem skill; **`break` after 1st repair per subsystem**; plunder `(((2d4+7)*fuel)>>4)+1d16`. | `spaceCombatEngine.ts:1693-1806`: Any Engineer gets 25% floor & multiple crew stack repairs without `break`; flat `50%` plunder. | **NON-PARITY (P1 — Easier)** |
| **D-04** | Hull-0 Destruction vs Soft Escape | `space_combat.cpp:497, 575-591`: Hull `0` triggers fatal `crew_hit(100, true)` (`5d20 + maxHP`). | `spaceCombatEngine.ts:1707-1719`: Sets crew Unconscious and triggers free `"emergency jump"`. | **NON-PARITY (P1 — Easier)** |
| **D-05** | Passive Helm Speed/Evasion Buffs | `space_combat.cpp:47-57`: Ship speed uses base speed + engine boost - damage only. | `spaceCombatEngine.ts:542-553`: Adds non-OG passive `+1/+2` speed & evasion bonus from Pilot skill. | **NON-PARITY (P2 — Easier)** |
| **D-06** | Star Chart Canvas & Crew Station UI | Text/cursor solar map & sequential per-member space menus. | Animated 22×22 solar chart with click-to-fly autopilot & visual crew station selector. | **CONSCIOUS IMPROVEMENT** |

### Category E: `EclVm` Bytecode VM & Live Browser Integration
| ID | System | OG 1990 (`reference/brctd-port`) | Remake (Pre-Fix) | Pass 2 Classification |
|---|---|---|---|---|
| **E-01** | `TREASURE` (`0x27`) Item Lookup & Premature Payout | `interp.cpp:744-765`: Operand is 1-based `ITEM0` record `id` (1..91), NOT `itemType`; held in booty pool until `COMBAT` completes (`combat_after.cpp:54`). | `main.ts:2383-2412`: Looked up by `itemType` (dropping `#56, #63, #64, #83, #90`!) AND paid out prematurely before combat on any `WAIT`/`MENU`/`YES_NO`. | **NON-PARITY (P0 — Bug & Exploit)** |
| **E-02** | `COMBAT` (`0x24`) With 0 Enemies | `combat.cpp:40-45`: 0 queued monsters skips combat and awards booty directly. | `main.ts:2659`: Spawns phantom default sector monsters when `y.monsters` is empty! | **NON-PARITY (P0 — Bug)** |
| **E-03** | `ADD_NPC` (`0x36`) & `REMOVE_CHAR` (`0x3E`) Dropped | `interp.cpp:975-999, 1057`: Immediately loads/removes NPC from `party_` & updates `v1(0x7F3E)`. | `eclVm.ts:1693`, `main.ts:2276`: Neither mutates `party` nor updates `0x7F3E` — completely dropped! | **NON-PARITY (P0 — Missing Feature)** |
| **E-04** | `SHOP` (`0x4B`) & `TEAM_MENU` (`0x38`) Synchronous Resume | `interp.cpp:1000-1029, 1211`: Opens exact `shopId`, blocks until closed. | `main.ts:2674-2680`: Ignores `shopId` and calls `vm.resumeModal()` synchronously without waiting for modal close! | **NON-PARITY (P0 — Bug)** |
| **E-05** | `SKILL_CHECK` (`0x22`/`0x23`) Single Roll & Non-Deterministic RNG | `interp.cpp:689-732`: Rolls for **every** active party member using `seed_`, picks best result; `0x23` logs outcome. | `eclVm.ts:1512-1536`: Rolls once for highest-total member only, uses `Math.random()`, ignores `0x23` output. | **NON-PARITY (P1 — Rules Drift)** |
| **E-06** | `DAMAGE` (`0x2E`) Attack-Roll Mode & Random Target | `interp.cpp:856-933`: `(flags & 0x80) == 0` rolls `flags` attacks (`1d20 + a5 > AC`) against random targets; `!whole && !(a5 & 0x80)` targets random member. | `eclVm.ts:1625-1649`: Skips attack-roll mode (auto damage) and always hits `curChar` when `!whole`. | **NON-PARITY (P1 — Rules Drift)** |
| **E-07** | `TAKE_ITEM` (`0x40`) & `STASH_ITEMS` (`0x48`) Deferred Mutation & Scope | `interp.cpp:1078-1106, 1163`: Mutates inventory immediately inside opcode; respects `scope == 0` (`curChar`) and decrements stack `quantity -= 1` when `oneOnly`. | `eclVm.ts:1744, 1803`, `main.ts:2413`: Deferred to side effects (stale `PARTY_HAS_ITEM`), ignores `scope`, deletes whole stack. | **NON-PARITY (P0 — Bug)** |
| **E-08** | `PASS_TIME` (`0x34`) ECL Clock Vars (`0x4BC6..0x4BCC`) | `game.cpp:629-650`: Increments `vars0[0xC6..0xCC]` with radix carry `[10,10,6,24,30,12,100]`. | `eclVm.ts:1680`: Leaves `vars0[0xC6..0xCC]` frozen at `0`. | **NON-PARITY (P1 — Bug)** |
| **E-09** | `resumeCombat` Defeat Code & `0x7EC8` Count | `combat_after.cpp:36, 226`: Sets `v1(0x7EC7) = 0x80` (128) on defeat and `v1(0x7EC8)` = defeated enemies. | `eclVm.ts:785`: Writes `255` instead of `128`, never sets `0x7EC8`. | **NON-PARITY (P1 — Bug)** |
| **E-10** | `readVar`/`setVar` Character Abilities/Skills/Status & `0x7D0C` Hostile Flip | `game.cpp:187-286`: Maps abilities (`0x10..0x24`), full status (`1..8`), `0x7D0C` hostile bit. | `eclVm.ts:998-1079`: Missing ability/skill/status/hostile mappings. | **NON-PARITY (P1 — Bug)** |
| **E-11** | Voiced Dialogue Beats, Flow Cutscenes, HD 3D Corridors & Landmarks | 1990 EGA/VGA static frames & silent text box. | Coalesced TTS dialogue beats, Flow MP4 cutscenes, 3D corridors with lifts/ladders/airshafts/consoles, 25th-Century Synth Remaster (F9 toggle). | **CONSCIOUS IMPROVEMENT** |

---

## PASS 2 — Conscious Improvements Kept vs. Non-Parity Fix Queue

### Conscious Improvements Explicitly Kept (Preserve 1990 Spirit & Difficulty)
1. **1988 Anime OVA Visuals & Audio:** 3D first-person corridors with architectural landmarks (lifts, ladders, airshafts, consoles, Ceres doors), Flow MP4 cutscenes, HD portraits/sprites, full TTS voiceover, and `F9` OPL2 ↔ Synth Remaster toggle.
2. **Modern UI & Inspection Aids:** Single-screen Party Creator with Stat/Vital/Skill briefings, left-column Squad Skill Coverage radar, auto-callsign generator, general skill search filter, 10 browser save slots (`AUTO` + `A..I`), interactive Logbook reader, visual Solar System star-chart, and isometric combat range/hit previews.
3. **Streamlined Controls & Speed:** Clickable UI buttons for VM `MENU`/`YES_NO`/`INPUT_NUMBER`/`INPUT_STRING`/`PICK_CHARACTER`, Quick/Auto-Combat speed toggle, and Pool Credits at shops.

### Non-Parity Fix Resolution Ledger (Pass 2 — ALL 28 ITEMS FIXED & VERIFIED)

| ID | Status | Fix Applied |
|---|---|---|
| **A-01** | **FIXED** | `src/engine/rulesEngine.ts`: `createNewCharacter()` now issues the exact OG `DS:0C4C..0C4F` 2-item kit (`Bolt Gun` `id=7` `qty=100` + `Spacesuit` `id=20`, readied) + `1,000 CR`; updated `partyCreator.ts` weapon spec tags & briefing. |
| **A-02** | **FIXED** | `src/engine/rulesEngine.ts`: Career free `+10` bonus skills check `checkSkillPrerequisites()` before applying. |
| **A-03** | **FIXED** | `src/ui/partyCreator.ts`: Lowering a prerequisite skill cascade-refunds dependent skills whose prereqs are no longer met (`skills.cpp:200-232`). |
| **A-04** | **FIXED** | `src/engine/rulesEngine.ts`: `computeEffectiveMove()` uses the exact OG single threshold (`carried > allowance / 2` → `MV / 2`). |
| **A-05** | **FIXED** | `src/engine/rulesEngine.ts`: `getSkillTotal()` returns `0` for any non-`'Okay'` status (`!b(0xD5)`). |
| **B-01** | **FIXED** | `src/engine/campaignState.ts`, `src/ui/campScreen.ts`, `src/ui/specialEclModals.ts`: Removed all free ammo refills from Clinics and Camp Rest. |
| **B-02** | **FIXED** | `src/engine/campaignState.ts`, `src/ui/campScreen.ts`: Aligned Camp Rest with OG `rest(n)` (`+1 HP/day`, `Unconscious → Okay` only; never revives Dying/Comatose/Dead or refills ammo). |
| **B-03** | **FIXED** | `src/main.ts`: Gated all synthetic explore shortcuts (`#ctl-trigger-obj`, `#ctl-return-hub`, `#ctl-passcode`, `#ctl-solo-duel`, `#ctl-recover-stash`) behind `devOn` (`F10` Dev Mode only). |
| **B-04** | **FIXED** | `src/ui/salvationStationView.ts`, `src/engine/campaignState.ts`: Salvation Depot restricted to authentic Act 1 base-tier gear (`plus === 0`, `value <= 1200`) + `OG SHOP #1` only. |
| **B-05** | **FIXED** | `src/engine/shipSystems.ts`, `src/ui/salvationStationView.ts`: Exact OG sell value `floor(value / 2)` (no 15 CR minimum exploit) and readied items cannot be sold until unreadied. |
| **B-06** | **FIXED** | `src/main.ts`, `src/ui/spaceportBankModal.ts`: Removed invented 5% compounding orbital transit interest (Bank of Luna is authentic `0%` secure vault storage). |
| **B-07** | **FIXED** | `src/ui/salvationStationView.ts`, `src/ui/solarSystemView.ts`: Locked Solar System launch until `act2DerelictCleared` and gated `"HUNT WARSHIP"` on-demand farm button to Dev Mode only. |
| **C-01** | **FIXED** | `src/engine/combatEngine.ts`: Cleared `'FailedZeroG'` at start of each turn and removed the artificial `30%` untrained Zero-G floor. |
| **C-02** | **FIXED** | `src/engine/combatEngine.ts`: Removed the artificial `35%` free Medic floor on post-combat wound treatment. |
| **C-03** | **FIXED** | `src/engine/combatEngine.ts`: `isRearAttack()` enforces all three OG conditions (`targetedCountThisRound >= 1`, `size <= 1`, attacker behind facing). |
| **C-04** | **FIXED** | `src/engine/combatEngine.ts`: Chaff/Mist deflections consume ammo and decrement `attacksRemaining`. |
| **C-05** | **FIXED** | `src/engine/combatEngine.ts`: Heavy weapons (`wcls === 7 / 9`) splash adjacent tiles, end turn, and unready after firing. |
| **C-06** | **FIXED** | `src/engine/combatEngine.ts`, `src/main.ts`: Morale-broken fleeing enemies award `0 XP` (`status = 'Fled'`); post-combat XP divides by and awards only to active (`'Okay'`) members. |
| **C-07** | **FIXED** | `src/main.ts`: Removed `Math.min(6, m.count)` cap on `EclVm` `COMBAT` spawns. |
| **D-01** | **FIXED** | `src/engine/spaceCombatEngine.ts`: Targeted subsystem shots roll the OG `50%` pre-check before to-hit; failing causes a clean miss. |
| **D-02** | **FIXED** | `src/engine/spaceCombatEngine.ts`: `close()` and `withdraw()` in space combat cost `0` fuel. |
| **D-03** | **FIXED** | `src/engine/spaceCombatEngine.ts`: Post-space `ShipRepair` checks only the exact subsystem skill and `break`s after 1 successful repair per subsystem; fuel plunder uses exact `(((2d4+7)*enemyFuel)>>4)+1d16`. |
| **D-04** | **FIXED** | `src/engine/spaceCombatEngine.ts`: Hull reaching `0` deals lethal `5d20 + hpMax` crew blast (`space_combat.cpp:497, 575-591`). |
| **D-05** | **FIXED** | `src/engine/spaceCombatEngine.ts`: Removed invented passive Helm speed/evasion buffs. |
| **E-01** | **FIXED** | `src/main.ts`: `TREASURE` resolves 1-based `ITEM0` record `id` (`t.id === itemId`, fixing 5 dropped high-tier items) and awards booty only on `COMBAT` completion (never prematurely). |
| **E-02** | **FIXED** | `src/main.ts`: `COMBAT` with `0` queued monsters skips tactical combat and awards booty directly (`combat.cpp:40-45`). |
| **E-03** | **FIXED** | `src/main.ts`: Implemented live `add_npc` and `remove_char` handlers synced with `EclVm`. |
| **E-04** | **FIXED** | `src/main.ts`, `src/ui/specialEclModals.ts`: `SHOP` yields block `EclVm` until the shop modal actually closes via `onClose`. |
| **E-05** | **FIXED** | `src/engine/eclVm.ts`, `src/main.ts`: `SKILL_CHECK` rolls deterministically (`rngSeed`) for every active party member, picks best tier/margin, and logs non-quiet `0x23` checks. |
| **E-06** | **FIXED** | `src/engine/eclVm.ts`: Implemented `(dFlags & 0x80) === 0` attack-roll mode and random target selection on `DAMAGE`. |
| **E-07** | **FIXED** | `src/engine/eclVm.ts`: `TAKE_ITEM` and `STASH_ITEMS` mutate `party` inventories immediately inside the opcode (respecting `scope` and stack `quantity -= 1`). |
| **E-08** | **FIXED** | `src/engine/eclVm.ts`: `PASS_TIME` updates `vars0[0xC6..0xCC]` clock bytes with exact OG radix carry. |
| **E-09** | **FIXED** | `src/engine/eclVm.ts`: `resumeCombat` writes `0x80` (`128`) on defeat, sets `v1(0x7EC8)` defeated count, and clears combat modifiers. |
| **E-10** | **FIXED** | `src/engine/eclVm.ts`, `src/engine/types.ts`: Mapped character abilities (`0x10..0x16`), full status codes (`1..7` incl. `'Fled'`), and `0x7D0C` side flip in `readVar`/`setVar`. |

### Post-Fix Verification Results
- `npm run build && npm run build:worker`: **PASS** (`0` errors)
- `npm run ecl-play -- --verify-all`: **PASS** (`25/25` blocks, `5/5` ship boardings, `failures: []`)
- `node scripts/parity_diff_audit.mjs` (3 squads × 25 blocks): **PASS** (`missingMonsters: []`, `missingItems: []`; High-Skill Squad A cleanly diverges from Low-Skill Squad B across all 14 skill-check blocks, e.g., `ECL6_B96`: `33` vs `47` combats)
- Live Browser Playwright Parity Verification: **PASS** (`0` console/page errors; verified authentic 2-item starting kit, zero non-dev shortcut buttons, live `EclVm` exploration, Salvation Act 1 Depot/Port gating, and 0%-interest Bank of Luna).
