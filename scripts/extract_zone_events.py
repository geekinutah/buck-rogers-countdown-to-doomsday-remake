#!/usr/bin/env python3
"""
Extract authentic per-sector map-event handlers from data/parsed/event_trees.json
into public/data/sector_events.json.

Handles ALL authentic Gold Box ECL dispatch mechanisms:
  1. Primary ON_GOTO on map_event (var 0x7F79, 0x7F7A, or 0xC04F), including
     preceding SUB offset adjustments (e.g. ECL4_B66 SUB 10).
  2. Secondary ON_GOTO tables (e.g. ECL4_B66 var 0x7F82 for events 1..10).
  3. Explicit COMPARE N, map_event / IF_EQ / GOTO dispatch chains (e.g.
     ECL3_B48, ECL3_B49, ECL5_B82 Zone 26, ECL5_B83 Zone 21, ECL2_B32 Zone 34).
  4. Shared room-sign subroutines (SAVE str_lit, 0x7B90; GOTO shared_sign_sub).

Strictly bounds handler tracing at adjacent handler start addresses and
interactive choice opcodes (MENU / ACTION_MENU / YES_NO) so sprites, combat,
and lines NEVER bleed across adjacent handlers.

Prints counts and structural IDs only (zero story text).
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROOT = Path(__file__).resolve().parents[1]
TREES_PATH = ROOT / "data" / "parsed" / "event_trees.json"
LINES_PATH = ROOT / "data" / "parsed" / "dialogue_lines.json"
ENCS_PATH = ROOT / "public" / "data" / "dungeon_encounters.json"
MAPS_PATH = ROOT / "public" / "data" / "maps.json"
OUT_PATH = ROOT / "public" / "data" / "sector_events.json"

SECTORS = [
    ("ECL1_B16", 1, 16),
    ("ECL2_B32", 2, 32),
    ("ECL2_B35", 2, 35),
    ("ECL3_B48", 3, 48),
    ("ECL3_B49", 3, 49),
    ("ECL3_B50", 3, 50),
    ("ECL3_B52", 3, 52),
    ("ECL4_B65", 4, 65),
    ("ECL4_B66", 4, 66),
    ("ECL4_B67", 4, 67),
    ("ECL5_B81", 5, 81),
    ("ECL5_B82", 5, 82),
    ("ECL5_B83", 5, 81),
    ("ECL6_B96", 6, 96),
    ("ECL6_B97", 6, 97),
    ("ECL6_B98", 6, 98),
    ("ECL6_B99", 6, 99),
]

STOP_MNEMONICS = {"EXIT", "CLEAR_EXIT", "RETURN"}
CHOICE_MNEMONICS = {"MENU", "ACTION_MENU", "YES_NO"}
MAP_EVENT_VARS = {0x7F79, 0x7F7A, 0xC04F}


def to_int(a: Any) -> int:
    return int(a, 16) if isinstance(a, str) else int(a)


def arg_int(a: Dict[str, Any]) -> Optional[int]:
    if "val" in a and isinstance(a["val"], int):
        return a["val"]
    if "addr" in a and isinstance(a["addr"], int):
        return a["addr"]
    if "word" in a and isinstance(a["word"], int):
        return a["word"]
    return None


def arg_str(a: Dict[str, Any]) -> Optional[str]:
    if isinstance(a, dict) and a.get("kind") == "str_lit" and isinstance(a.get("text"), str):
        return re.sub(r"\s+", " ", a["text"]).strip()
    return None


def detect_sub_offset(insns: List[Dict[str, Any]], og_idx: int, var_addr: int) -> int:
    """Check if the instructions immediately preceding ON_GOTO subtract a constant
    from var_addr (e.g. ECL4_B66: SUB 10, v0x7f79, v0x7f79 -> base_ev = 10)."""
    for k in range(max(0, og_idx - 6), og_idx):
        ins = insns[k]
        if ins["mnemonic"] == "SUB":
            args = ins.get("args") or []
            if len(args) >= 3:
                c = arg_int(args[0])
                v1 = args[1].get("addr")
                v2 = args[2].get("addr")
                if isinstance(c, int) and (v1 == var_addr or v2 == var_addr):
                    return c
    return 0


def find_all_dispatch_targets(
    ecl_key: str,
    insns: List[Dict[str, Any]],
    look_addr: int,
) -> Dict[int, int]:
    """Return mapping { event_id -> handler_start_addr } covering ON_GOTO tables
    (with SUB offset support) and COMPARE / IF_EQ / GOTO dispatch chains."""
    dispatch: Dict[int, int] = {}

    # 1. Primary ON_GOTO table(s) on map_event variables
    og_candidates: List[Tuple[int, int, Dict[str, Any]]] = []
    for idx, ins in enumerate(insns):
        if ins["mnemonic"] != "ON_GOTO":
            continue
        args = ins.get("args") or []
        if len(args) < 6:
            continue
        a = to_int(ins["addr"])
        var_addr = args[0].get("addr")
        score = len(args)
        if var_addr in MAP_EVENT_VARS:
            score += 1000
        elif ecl_key == "ECL4_B66" and var_addr == 0x7F82:
            score += 900
        else:
            continue
        if a >= look_addr:
            score += 500
        og_candidates.append((score, idx, ins))

    og_candidates.sort(key=lambda t: t[0], reverse=True)

    # For ECL4_B65, there are 4 phase-specific 27-target ON_GOTO tables; take the first (initial state).
    # For ECL4_B66, take BOTH 0x8291 (events 1..10 via 0x7F82) AND 0x8C22 (events 10..33 via SUB 10).
    selected_ogs: List[Tuple[int, Dict[str, Any]]] = []
    if ecl_key == "ECL4_B66":
        for _, idx, ins in og_candidates:
            a = to_int(ins["addr"])
            if a in (0x8291, 0x8C22):
                selected_ogs.append((idx, ins))
    elif ecl_key in ("ECL3_B48", "ECL3_B49"):
        # Ceres Base Decks 1 & 2 dispatch all room events via COMPARE N, v0x7f7a; IF_EQ; GOTO
        selected_ogs = []
    elif og_candidates:
        # Prefer the earliest table at/after look_addr if multiple share the same top score (ECL4_B65)
        best_score = og_candidates[0][0]
        top_group = [t for t in og_candidates if t[0] >= best_score - 10]
        top_group.sort(key=lambda t: to_int(t[2]["addr"]))
        selected_ogs = [(top_group[0][1], top_group[0][2])]

    for idx, table in selected_ogs:
        raw_args = table.get("args") or []
        var_addr = raw_args[0].get("addr")
        base_ev = detect_sub_offset(insns, idx, var_addr) if isinstance(var_addr, int) else 0
        jump_targets = [
            v for a in raw_args[2:]
            if (v := arg_int(a)) is not None and v >= 0x8000
        ]
        for i, tgt in enumerate(jump_targets):
            ev_id = base_ev + i
            if ev_id <= 0:
                continue
            # Don't overwrite an already-mapped lower-table event unless base_ev == 0
            if ev_id not in dispatch or base_ev > 0:
                dispatch[ev_id] = tgt

    # 2. Explicit COMPARE N, map_event; IF_EQ; GOTO target dispatch chains near look_addr
    # Captures ECL3_B48 (30 events), ECL3_B49 (23 events), ECL5_B82 Zone 26, ECL5_B83 Zone 21, ECL2_B32 Zone 34
    cmp_end = look_addr + (0x0400 if ecl_key in ("ECL3_B48", "ECL3_B49") else 0x00C0)
    for i in range(len(insns) - 2):
        a = to_int(insns[i]["addr"])
        if a < look_addr or a > cmp_end:
            continue
        if (
            insns[i]["mnemonic"] == "COMPARE"
            and insns[i + 1]["mnemonic"] == "IF_EQ"
            and insns[i + 2]["mnemonic"] == "GOTO"
        ):
            cargs = insns[i].get("args") or []
            if len(cargs) != 2:
                continue
            ev_val = None
            if cargs[0].get("addr") in MAP_EVENT_VARS and isinstance(cargs[1].get("val"), int):
                ev_val = cargs[1]["val"]
            elif cargs[1].get("addr") in MAP_EVENT_VARS and isinstance(cargs[0].get("val"), int):
                ev_val = cargs[0]["val"]
            if ev_val is not None and 1 <= ev_val <= 63:
                tgt = arg_int(insns[i + 2]["args"][0]) if insns[i + 2].get("args") else None
                if isinstance(tgt, int) and tgt >= 0x8000 and ev_val not in dispatch:
                    dispatch[ev_val] = tgt

    return dispatch


def resolve_shared_sign(
    insns: List[Dict[str, Any]],
    by_addr: Dict[int, int],
    sign_text: str,
    sub_addr: int,
) -> Optional[str]:
    """Resolve `SAVE str_lit, 0x7b90; GOTO sub_addr` (e.g. ECL1_B16 0x9e4a, ECL6_B96 0x99ad)."""
    sidx = by_addr.get(sub_addr)
    if sidx is None:
        return None
    header = None
    uses_str_var = False
    for k in range(sidx, min(sidx + 10, len(insns))):
        mn = insns[k]["mnemonic"]
        args = insns[k].get("args") or []
        if mn in STOP_MNEMONICS:
            break
        if mn in ("PRINT", "PRINT_CLEAR", "PRINT_CONT"):
            for a in args:
                t = arg_str(a)
                if t and header is None and len(t) > 3:
                    header = t
                if a.get("addr") == 0x7B90:
                    uses_str_var = True
    if uses_str_var and header:
        return f"{header} '{sign_text}'"
    return None


def trace_handler(
    ecl_key: str,
    dataset: int,
    start_addr: int,
    by_addr: Dict[int, int],
    insns: List[Dict[str, Any]],
    valid_line_ids: Set[str],
    enc_by_addr: Dict[Tuple[str, int], str],
    handler_boundaries: Set[int],
    max_ops: int = 120,
) -> Dict[str, Any]:
    """Walk linear + primary fallthrough of an event handler without bleeding into
    adjacent handlers or past interactive choice opcodes."""
    idx = by_addr.get(start_addr)
    if idx is None:
        return {}

    line_ids: List[str] = []
    inline_text: Optional[str] = None
    saved_sign_str: Optional[str] = None
    monsters: List[Dict[str, int]] = []
    has_combat = False
    has_treasure = False
    picture_key: Optional[str] = None
    sprite_enc_id: Optional[str] = None
    ecl_transition: Optional[int] = None

    visited: Set[int] = set()
    cur = idx
    steps = 0

    while cur is not None and 0 <= cur < len(insns) and steps < max_ops:
        ins = insns[cur]
        addr = to_int(ins["addr"])
        if addr in visited:
            break
        # Hard boundary: NEVER cross into another zone handler!
        if addr != start_addr and addr in handler_boundaries:
            break
        visited.add(addr)
        steps += 1

        mn = ins["mnemonic"]
        args = ins.get("args") or []

        if mn in STOP_MNEMONICS:
            break

        if mn == "SAVE" and len(args) >= 2:
            s_val = arg_str(args[0])
            d_addr = args[1].get("addr")
            if s_val and d_addr == 0x7B90:
                saved_sign_str = s_val

        elif mn in ("PRINT", "PRINT_CLEAR"):
            lid = f"{ecl_key}_{addr:04X}"
            if lid in valid_line_ids and lid not in line_ids:
                if len(line_ids) < 4:
                    line_ids.append(lid)

        elif mn == "SPRITE_START":
            eid = enc_by_addr.get((ecl_key, addr))
            if eid and not sprite_enc_id:
                sprite_enc_id = eid

        elif mn == "PICTURE" and len(args) >= 1:
            pic_id = arg_int(args[0])
            if isinstance(pic_id, int) and 0 < pic_id < 255 and not picture_key:
                prefix = f"BIGPIC{dataset}" if pic_id >= 110 else f"PIC{dataset}"
                picture_key = f"{prefix}.DAX#{pic_id}"

        elif mn == "ADD_MONSTERS" and len(args) >= 2:
            mon_id = arg_int(args[0])
            cnt = arg_int(args[1])
            if isinstance(mon_id, int) and isinstance(cnt, int) and cnt > 0:
                # Filter out register addresses (only immediate monster IDs 0..99)
                if args[0].get("kind") == "imm8" and mon_id < 100:
                    monsters.append({"monsterId": mon_id, "count": min(cnt, 6)})

        elif mn in ("COMBAT", "COMBAT_SOLO"):
            has_combat = True
            # Stop after combat so post-combat branches or subsequent handlers don't bleed in
            break

        elif mn in ("TREASURE", "GIVE_XP"):
            has_treasure = True

        elif mn == "LOAD_ECL" and len(args) >= 1:
            blk = arg_int(args[0])
            if isinstance(blk, int):
                ecl_transition = blk
            break

        elif mn == "GOTO" and len(args) >= 1:
            tgt = arg_int(args[0])
            if isinstance(tgt, int) and tgt in by_addr:
                # Resolve shared sign subroutine (SAVE str, 0x7b90; GOTO sub)
                if saved_sign_str and not line_ids and not inline_text:
                    resolved = resolve_shared_sign(insns, by_addr, saved_sign_str, tgt)
                    if resolved:
                        inline_text = resolved
                        break
                # Follow short forward jumps inside the same handler (never across another handler!)
                if tgt > addr and (tgt - addr) < 400 and tgt not in handler_boundaries:
                    cur = by_addr[tgt]
                    continue
            break

        elif mn in ("IF_EQ", "IF_NE", "IF_LT", "IF_GT", "IF_LE", "IF_GE"):
            # Skip single-instruction "already visited" guard exits/jumps so we extract the
            # first-visit body without falling through into unrelated code.
            if cur + 1 < len(insns):
                nxt = insns[cur + 1]
                if nxt["mnemonic"] in STOP_MNEMONICS or nxt["mnemonic"] == "GOTO":
                    cur += 2
                    continue
            cur += 1
            continue

        elif mn in CHOICE_MNEMONICS:
            # Stop at interactive MENU / ACTION_MENU / YES_NO so option-0 combat/sprites
            # NEVER bleed onto the prompt! (ecl_choices.json handles the choice branches.)
            break

        cur += 1

    rec: Dict[str, Any] = {
        "handlerAddr": f"0x{start_addr:04X}",
        "lineIds": line_ids,
        "spriteEncId": sprite_enc_id,
        "pictureKey": picture_key,
        "monsters": monsters,
        "hasCombat": has_combat,
        "hasTreasure": has_treasure,
        "eclTransition": ecl_transition,
    }
    if inline_text:
        rec["inlineText"] = inline_text
    return rec


def main() -> None:
    et = json.loads(TREES_PATH.read_text())
    dl = json.loads(LINES_PATH.read_text())["lines"]
    encs = json.loads(ENCS_PATH.read_text())["encounters"]
    maps = json.loads(MAPS_PATH.read_text())

    valid_line_ids = {l["id"] for l in dl if (l.get("text") or "").strip()}
    enc_by_addr: Dict[Tuple[str, int], str] = {}
    for e in encs:
        enc_by_addr[(e["ecl"], to_int(e["addr"]))] = e["id"]

    out_sectors: Dict[str, Any] = {}

    for ecl_key, ds, geo_id in SECTORS:
        blk = et[ecl_key]
        insns = blk["instructions"]
        by_addr = {to_int(ins["addr"]): i for i, ins in enumerate(insns)}
        pre_addr = to_int(blk["entryPoints"]["preInput"])
        look_addr = to_int(blk["entryPoints"]["lookOrStep"])

        # Authentic start coordinates from init vector
        sx, sy, sf = None, None, 0
        for ins in insns:
            a = to_int(ins["addr"])
            if a >= pre_addr:
                break
            if ins["mnemonic"] == "SAVE" and len(ins["args"]) >= 2:
                src, dst = ins["args"][0], ins["args"][1]
                val = src.get("val")
                daddr = dst.get("addr")
                if isinstance(val, int):
                    if daddr == 0xC04B and 0 <= val < 16:
                        sx = val
                    elif daddr == 0xC04C and 0 <= val < 16:
                        sy = val
                    elif daddr == 0xC04D:
                        sf = (val // 2) % 4 if val in (2, 4, 6) and val > 3 else val % 4

        # ECL1_B16 post-briefing start in brctd-port Save A / courtyard is (5, 5) facing North
        if ecl_key == "ECL1_B16":
            sx, sy, sf = 5, 5, 0
        # ECL3_B52 boarding tube start from init 0x8054..0x8060: (8, 3) facing West (3)
        elif ecl_key == "ECL3_B52":
            sx, sy, sf = 8, 3, 3

        geo = maps[f"dataset_{ds}"]["geoBlocks"].get(str(geo_id))
        if sx is None or sy is None:
            sx, sy = 7, 8
            if geo:
                for y in range(1, 15):
                    for x in range(1, 15):
                        cell = geo["grid"][y][x]
                        if sum(1 for d in range(4) if cell["walls"][d] == 0 or cell["barriers"][d] == 1) >= 2:
                            sx, sy = x, y
                            break
                    else:
                        continue
                    break

        dispatch = find_all_dispatch_targets(ecl_key, insns, look_addr)
        handler_boundaries = set(dispatch.values())
        events_out: Dict[str, Any] = {}

        for ev_id in sorted(dispatch.keys()):
            tgt = dispatch[ev_id]
            rec = trace_handler(
                ecl_key,
                ds,
                tgt,
                by_addr,
                insns,
                valid_line_ids,
                enc_by_addr,
                handler_boundaries,
            )
            if not rec:
                continue
            if (
                rec["lineIds"]
                or rec.get("inlineText")
                or rec["spriteEncId"]
                or rec["pictureKey"]
                or rec["hasCombat"]
                or rec["hasTreasure"]
                or rec["eclTransition"] is not None
            ):
                events_out[str(ev_id)] = rec

        out_sectors[ecl_key] = {
            "eclKey": ecl_key,
            "dataSet": ds,
            "geoId": geo_id,
            "startX": sx,
            "startY": sy,
            "startFacing": sf,
            "eventCount": len(events_out),
            "events": events_out,
        }
        cbt_n = sum(1 for e in events_out.values() if e["hasCombat"])
        spr_n = sum(1 for e in events_out.values() if e["spriteEncId"])
        pic_n = sum(1 for e in events_out.values() if e["pictureKey"])
        line_n = sum(len(e["lineIds"]) for e in events_out.values())
        inl_n = sum(1 for e in events_out.values() if e.get("inlineText"))
        xfer_n = sum(1 for e in events_out.values() if e["eclTransition"] is not None)
        print(
            f"  {ecl_key:8s}: start=({sx:2d},{sy:2d}) f={sf} | zones={len(events_out):2d} | lines={line_n:2d} | sign={inl_n:2d} | spr={spr_n:2d} | pic={pic_n:2d} | cbt={cbt_n:2d} | xfer={xfer_n}"
        )

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps({"schemaVersion": "1.1.0", "sectors": out_sectors}, indent=2) + "\n")
    print(f"Wrote {OUT_PATH}")


if __name__ == "__main__":
    main()
