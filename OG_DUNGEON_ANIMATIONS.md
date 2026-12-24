# Original dungeon encounter animations

Notes for agents working on the Buck Rogers remake. Discuss these beats by archive IDs, ECL addresses, map events, and monster designations. Do not paste story text.

Original DOS data lives in `game_data/unpacked/DOOMSDAY/`. Ground-truth playback is in `reference/brctd-port/` (`src/core/image.cpp`, `src/game/screen.cpp`, `src/game/interp.cpp`) and `reference/ticokh/src/types.pas` (`TPortraitAnimation`).

## What the original game does

When the party hits certain dungeon spots, the original game can play a short visual beat before combat or a continue prompt. That beat is two separate systems:

1. **Dungeon-view sprites** from `SPRIT{dataset}.DAX`. These are 3 distance cels drawn in the 88x88 first-person view.
2. **Animated pictures** from `PIC*.DAX`. These are 88x88 multi-frame pictures drawn over the view. They loop while a `WAIT` or menu is up.

The remake still pipeline currently keeps only each picture's base frame. `src/engine/eclRunner.ts` `stepParty` does not run original `SPRITE_START`, `SPRITE_ADVANCE`, or `PICTURE` loads.

## SPRIT distance cels

Every shipped `SPRIT*.DAX` block is an animated-picture record with:

- size 88x88
- **exactly 3 frames**
- base/key frame 2
- loop start 0
- delays `[0, 0, 0]`

The three frames are distance cels, not a looping walk cycle:

| Frame index | Distance | `show_sprite` arg | Typical look |
|---|---|---|---|
| 2 | 2 | 3 | small figure far down the corridor |
| 1 | 1 | 2 | mid-size |
| 0 | 0 | 1 | full-size, close |

`Game::show_sprite(dist + 1)` selects the cel. Sprites never auto-animate (`menu_anim_step` clears the animation flag when the loaded image is a sprite). Color 0 is transparent after `sprite_view` swaps 0 and `0x0D`.

There are 35 SPRIT blocks:

- `SPRIT1.DAX`: 32
- `SPRIT2.DAX`: 11, 26, 30
- `SPRIT3.DAX`: 7, 13, 14, 17, 18, 19, 28, 30, 31, 32
- `SPRIT4.DAX`: 0, 4, 5, 6, 16, 24, 30, 32
- `SPRIT5.DAX`: 1, 22, 28, 30, 33, 34, 35, 36
- `SPRIT6.DAX`: 7, 24, 28, 30, 32

## ECL sprite opcodes

`SPRITE_START` (`0x0C`) operands:

1. sprite id in `SPRIT{dataset}.DAX`
2. max distance
3. close-up picture id, or `255` for none
4. approach mask

`SPRITE_ADVANCE` (`0x0D`) moves the already-started sprite one square nearer and redraws the matching distance cel.

Start distance is `min(maxDist, steps_ahead)`. `steps_ahead` counts free squares in the current facing, at most 5. On wilderness maps (`var 0x4BE6 == 0`) it is forced to 2.

When distance reaches 0 and the picture operand is not 255, the engine loads that `PIC` over the view and draws frame 0. If the picture has more than one frame, the following `WAIT` (`menu(..., anim := DS:82F7)`) plays the remaining frames.

`DELAY` (`0x3A`) is `Crt.Delay(var 0x4BFC * 100)` milliseconds. Approach scripts often put `DELAY` between `SPRITE_ADVANCE` steps.

## Approach is not the default

A full scan of `data/parsed/event_trees.json` found:

- 167 `SPRITE_START` instructions
- 44 `SPRITE_ADVANCE` instructions
- 27 starts that are followed by at least one `SPRITE_ADVANCE` before the next `SPRITE_START`

The other starts either appear already close (`maxDist` 0) or hold a distant cel with no advance.

| ECL block | GEO | Starts | Approach starts | Notes |
|---|---|---|---|---|
| `ECL1_B16` | 16 | 5 | 1 (`0x8812`) | First dungeon. Approach uses `SPRIT1#32` + `PIC1#32`. |
| `ECL1_B17` | 127 | 0 | 0 | No dungeon sprites. |
| `ECL1_B18` | 16 | 1 | 1 (`0x8181`) | Same sprite/pic pair as `B16`. |
| `ECL2_B32` | 32 | 7 | 1 (`0x9EA3`) | Approach uses `SPRIT2#11` + `PIC2#67`. |
| `ECL2_B33` | none in init | 10 | 1 (`0x8D6D`) | Approach uses `SPRIT2#11`, pic 255. |
| `ECL2_B34` | 127 | 0 | 0 | Travel/base script. |
| `ECL2_B35` | 35 | 6 | 0 | Holds or starts close. Several use `PIC2#67`. |
| `ECL3_B48` | 48 | 5 | 0 | Dataset 3 never advances. |
| `ECL3_B49` | 49 | 3 | 0 | Hold/close only. |
| `ECL3_B50` | 50/51 | 9 | 0 | Two starts load animated `PIC3#58`. |
| `ECL3_B52` | 52 | 7 | 0 | Sprite id is often a variable. |
| `ECL4_B64` | 127 | 4 | 0 | Wilderness holds. |
| `ECL4_B65` | 65 | 19 | 2 (`0x95AC`, `0x9BB6`) | Pic operand is 255. |
| `ECL4_B66` | 66 | 16 | 1 (`0x92A3`) | Pic 255. |
| `ECL4_B67` | 67 | 29 | 3 (`0x90F2`, `0x915E`, `0x9664`) | Pic 255. |
| `ECL5_B80` | 127 | 8 | 0 | Wilderness holds. One start uses still `PIC5#35`. |
| `ECL5_B81` | 81 | 4 | 1 (`0x84CD`) | Approach loads `PIC5#83`. |
| `ECL5_B82` | 82 | 9 | 6 | Heaviest approach map. Pic 255. |
| `ECL5_B83` | 81 | 3 | 1 (`0x8A12`) | Close start `0x8A3F` loads `PIC5#84`. |
| `ECL6_B94` | none | 0 | 0 | Loads animated `PIC6#86`. |
| `ECL6_B95` | 99/127 | 2 | 0 | Travel holds. |
| `ECL6_B96` | 96 | 7 | 1 (`0x9E6A`) | Pic 255. |
| `ECL6_B97` | 97 | 4 | 3 | Pic 255. |
| `ECL6_B98` | 98 | 7 | 5 | Pic 255. |
| `ECL6_B99` | 99/127 | 2 | 0 | Travel holds. Picture often comes from var `0x4C2F`. |

Blocks with no `SPRITE_START`: `ECL1_B17`, `ECL2_B34`, `ECL6_B94`.

## First dungeon (`GEO1` block 16, `ECL1_B16`)

`lookOrStep` is `0x86A6`. Map event is `0xC04F & 63`, dispatched by `ON_GOTO` at `0x86BE`.

Every sprite start on this map uses `SPRIT1.DAX#32` and close-up `PIC1.DAX#32`.

| Map event | Squares | Handler | Sprite behavior |
|---|---|---|---|
| 0 | squares with event 0 | `0x8718`, random encounter at `0x8812` | Approach: start at distance 2, `DELAY` + `SPRITE_ADVANCE` twice, then combat |
| 6 | `(5,14)` | `0x8C76` / `SPRITE_START 0x8C8A` | Distance 0, then `PIC1#32` |
| 9 | `(1,13)` | `0x8F19` / `SPRITE_START 0x8F2D` | Distance 2, no advance |
| 13 | `(11,10)` | `0x9113` / `SPRITE_START 0x912F` | Distance 0 after a facing check |
| 15 | `(14,9)` | `0x91CA` | Distance 0 |

`ECL1_B18` reuses the same pair at `0x8181` with two advances.

`PIC1.DAX#32` is a 6-frame close-up, delays `[8, 1, 1, 1, 2, 1]`, loop start 0. Frame delays are tenths of a second.

## Animated PIC format

`PIC*.DAX` and `SPRIT*.DAX` share `decode_anim`:

- header: height, width/8, x, y as little-endian words
- byte 8: `min(n, 8) + 1` = frame count, max 9
- palette, then EGA nibble map and 4-byte CGA map
- base/key frame index
- loop start frame
- per frame: encoded size word + delay byte
- packed frames; non-base frames are XOR deltas against the base frame

`scripts/extract_dax_stills.py` already knows this header, but it writes only `frames[base_idx]` and does not XOR the other frames. A still export is therefore one cel, not the animation.

Picture ID resolution used by ECL:

- 255 = clear
- `>= 112` = `BIGPIC{dataset}.DAX`
- 64 or 105 = `PIC7.DAX`
- 72, 74, or 92 = `PIC8.DAX`
- 62 = `PIC9.DAX`
- otherwise `PIC{dataset}.DAX`

`BIGPIC` blocks are single-frame 304x120 images. They do not use this animation format.

While a picture is covering the view, `WAIT` and menus pass `anim = true`. After the last frame, playback jumps to the loop-start byte. Only `PIC3.DAX#77` has loop start 1; every other multi-frame PIC loops from frame 0.

## Multi-frame PIC inventory

12 of 40 PIC blocks have more than one frame. The other 28 are stills.

| Picture | Frames | Base | Loop start | Delays | Role |
|---|---|---|---|---|---|
| `PIC1.DAX#32` | 6 | 0 | 0 | 8,1,1,1,2,1 | Dataset 1 encounter close-up |
| `PIC1.DAX#65` | 4 | 1 | 0 | 20,2,20,2 | Scene still; `ECL1_B18` `PICTURE 65`; `ECL1_B17` stores 65 in `0x4C2F` |
| `PIC2.DAX#67` | 9 | 4 | 0 | 6,2,2,2,2,2,2,2,2 | Dataset 2 encounter close-up |
| `PIC2.DAX#68` | 4 | 3 | 0 | 2,3,3,2 | Scene still; `ECL2_B32` event 15 at `(1,2)` |
| `PIC3.DAX#58` | 4 | 1 | 0 | 5,2,1,1 | Animated dialogue picture; `ECL3_B50` `0x953C` and `0x9B5E`; also two `SPRITE_START` close-ups |
| `PIC3.DAX#76` | 3 | 0 | 0 | 2,1,1 | Scene still; `ECL3_B49` `0x88C0` |
| `PIC3.DAX#77` | 3 | 0 | 1 | 7,1,1 | Loaded by `ECL3_B50` `0x98EB`. Extract tags it as a portrait; decoded frames are a 3-frame interior, not a face |
| `PIC5.DAX#83` | 8 | 2 | 0 | 2,2,2,2,2,2,2,2 | Encounter close-up; `ECL5_B81` `SPRITE_START 0x84CD` |
| `PIC5.DAX#84` | 6 | 3 | 0 | 1,1,1,2,2,1 | Encounter close-up; `ECL5_B83` `SPRITE_START 0x8A3F` |
| `PIC6.DAX#86` | 3 | 1 | 0 | 2,2,2 | Scene still; `ECL6_B94` init `PICTURE 86` |
| `PIC6.DAX#87` | 6 | 0 | 0 | 4,4,6,3,4,6 | Scene still with small light changes; `ECL2_B34` stores 87 in `0x4C2F`, then `ECL6_B99` shows var `0x4C2F` |
| `PIC6.DAX#93` | 4 | 1 | 0 | 2,1,1,2 | Scene still; `ECL6_B98` event 8 |

`data/parsed/cutscene_beats.json` `picture_loads` records `PICTURE` and `SET_MODE`. It does **not** record close-up pictures loaded by `SPRITE_START`. That is why `PIC1#32`, `PIC2#67`, `PIC5#83`, and `PIC5#84` are missing from `picture_loads`.

## Looping portraits

Most named dialogue portraits are single-frame stills:

- `PIC9.DAX#62`
- `PIC1.DAX#66`
- `PIC6.DAX#91`
- `PIC4.DAX#59`
- `PIC4.DAX#94`
- `PIC5.DAX#60`
- `PIC5.DAX#61`
- `PIC6.DAX#85`
- `PIC6.DAX#96`
- `PIC6.DAX#97`

The confirmed looping face picture is `PIC3.DAX#58` on `ECL3_B50`. Do not assume every bound portrait animates.

Shared hologram and comms pictures `PIC7#64`, `PIC7#105`, `PIC8#72`, `PIC8#74`, and `PIC8#92` are stills.

## Remake gaps

- `scripts/extract_dax_stills.py` exports one base frame per PIC.
- No remake path currently decodes `SPRIT*.DAX` distance cels.
- `src/engine/eclRunner.ts` `stepParty` does not execute original `lookOrStep`, `SPRITE_START`, `SPRITE_ADVANCE`, or encounter `PICTURE` loads.
- `cutscene_beats.json` is not a complete inventory of animated encounter pictures, because sprite close-ups are loaded by `SPRITE_START` rather than `PICTURE`.

## Related files

- `game_data/unpacked/DOOMSDAY/SPRIT*.DAX`
- `game_data/unpacked/DOOMSDAY/PIC*.DAX`
- `data/parsed/event_trees.json` (`SPRITE_START`, `SPRITE_ADVANCE`, `PICTURE`, `DELAY`, `WAIT`)
- `data/parsed/event_summary.json` (`triggers.sprites`)
- `data/parsed/maps.json`
- `data/parsed/cutscene_beats.json`
- `data/parsed/speakers.json` (`portrait_bindings`)
- `scripts/extract_dax_stills.py`
- `scripts/parse_dax.py` (`read_dax_archive`)
- `reference/brctd-port/src/core/image.cpp` (`decode_anim`, `sprite_view`)
- `reference/brctd-port/src/game/screen.cpp` (`sprite_step`, `menu_anim_step`)
- `reference/brctd-port/src/game/interp.cpp` (`SPRITE_START`, `SPRITE_ADVANCE`, `PICTURE`, `WAIT`, `DELAY`)
- `src/engine/eclRunner.ts`
