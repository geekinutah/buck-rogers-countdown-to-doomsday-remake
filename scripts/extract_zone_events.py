#!/usr/bin/env python3
"""
Extract authentic per-sector map-event handlers (ON_GOTO on map_byte / 0x7F79)
from data/parsed/event_trees.json into public/data/sector_events.json.

Replaces heuristic event%3 / event%2 triggers with exact, non-repeating
zone handlers (authentic lineIds, SPRITE_START, PICTURE, ADD_MONSTERS + COMBAT,
TREASURE/GIVE_XP, and LOAD_ECL sector transitions).

Prints counts and structural IDs only (zero story text).
"""
from __future__ import annotations

import json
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
    ("ECL6_B96", 6, 96),
    ("ECL6_B97", 6, 97),
    ("ECL6_B98", 6, 98),
    ("ECL6_B99", 6, 99),
]

STOP_MNEMONICS = {"EXIT", "CLEAR_EXIT", "RETURN"}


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


def find_map_event_table(insns: List[Dict[str, Any]], look_addr: int) -> Optional[Dict[str, Any]]:
    """Find the primary ON_GOTO dispatching on map_event (var 0x7F79 / 32633 or 0xC04F)
    at or after lookOrStep."""
    candidates: List[Tuple[int, Dict[str, Any]]] = []
    for ins in insns:
        a = to_int(ins["addr"])
        if ins["mnemonic"] != "ON_GOTO":
            continue
        args = ins.get("args") or []
        if len(args) < 4:
            continue
        var_addr = args[0].get("addr")
        # Primary map-event dispatch in lookOrStep uses var 32633 (0x7F79) or 0xC04F,
        # or the largest ON_GOTO in lookOrStep.
        score = len(args)
        if var_addr in (0x7F79, 0xC04F):
            score += 1000
        if a >= look_addr:
            score += 500
        candidates.append((score, ins))
    if not candidates:
        return None
    candidates.sort(key=lambda t: t[0], reverse=True)
    return candidates[0][1]


def trace_handler(
    ecl_key: str,
    dataset: int,
    start_addr: int,
    by_addr: Dict[int, int],
    insns: List[Dict[str, Any]],
    valid_line_ids: Set[str],
    enc_by_addr: Dict[Tuple[str, int], str],
    max_ops: int = 120,
) -> Dict[str, Any]:
    """Walk linear + primary fallthrough + 1-level GOTO/GOSUB of an event handler
    to collect its authentic dialogue lines, sprite, picture, monsters, combat,
    treasure, and ECL transitions without pulling in unrelated handlers."""
    idx = by_addr.get(start_addr)
    if idx is None:
        return {}

    line_ids: List[str] = []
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
        visited.add(addr)
        steps += 1

        mn = ins["mnemonic"]
        args = ins.get("args") or []

        if mn in STOP_MNEMONICS:
            break

        if mn in ("PRINT", "PRINT_CLEAR"):
            lid = f"{ecl_key}_{addr:04X}"
            if lid in valid_line_ids and lid not in line_ids:
                # Cap at 4 narrative lines per zone step so branching outcomes don't over-fire
                if len(line_ids) < 4:
                    line_ids.append(lid)

        elif mn == "SPRITE_START":
            eid = enc_by_addr.get((ecl_key, addr))
            if eid and not sprite_enc_id:
                sprite_enc_id = eid

        elif mn == "PICTURE" and len(args) >= 1:
            pic_id = arg_int(args[0])
            if isinstance(pic_id, int) and 0 < pic_id < 255 and not picture_key:
                # PIC{dataset}.DAX#{pic_id} or BIGPIC{dataset}.DAX#{pic_id} if >= 110
                prefix = f"BIGPIC{dataset}" if pic_id >= 110 else f"PIC{dataset}"
                picture_key = f"{prefix}.DAX#{pic_id}"

        elif mn == "ADD_MONSTERS" and len(args) >= 2:
            mon_id = arg_int(args[0])
            cnt = arg_int(args[1])
            if isinstance(mon_id, int) and isinstance(cnt, int) and cnt > 0:
                monsters.append({"monsterId": mon_id, "count": min(cnt, 6)})

        elif mn == "COMBAT":
            has_combat = True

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
                # Follow short forward jumps inside the same handler; stop on backward/exit jumps
                if tgt > addr and (tgt - addr) < 400:
                    cur = by_addr[tgt]
                    continue
            break

        elif mn in ("IF_EQ", "IF_NE", "IF_LT", "IF_GT", "IF_LE", "IF_GE"):
            # In Gold Box ECL, IF_* executes the NEXT instruction if true, or skips it if false.
            # If the very next op is EXIT/CLEAR_EXIT/GOTO-out (the "already visited flag" guard!),
            # skip over that guard instruction so we extract the primary first-visit event body!
            if cur + 1 < len(insns):
                nxt = insns[cur + 1]
                if nxt["mnemonic"] in STOP_MNEMONICS or nxt["mnemonic"] == "GOTO":
                    cur += 2
                    continue
            cur += 1
            continue

        elif mn == "MENU":
            # Stop after the first prompt/choice so we don't bleed mutually-exclusive branches together
            cur += 1
            continue

        cur += 1

    return {
        "handlerAddr": f"0x{start_addr:04X}",
        "lineIds": line_ids,
        "spriteEncId": sprite_enc_id,
        "pictureKey": picture_key,
        "monsters": monsters,
        "hasCombat": has_combat,
        "hasTreasure": has_treasure,
        "eclTransition": ecl_transition,
    }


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
                        # Facing in ECL is 0..3 (N,E,S,W) or even 0,2,4,6
                        sf = (val // 2) % 4 if val in (2, 4, 6) and val > 3 else val % 4

        # ECL1_B16 post-briefing start in brctd-port Save A / courtyard is (5, 5) facing North
        if ecl_key == "ECL1_B16":
            sx, sy, sf = 5, 5, 0

        # Validate against GEO map if missing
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

        table = find_map_event_table(insns, look_addr)
        events_out: Dict[str, Any] = {}
        if table:
            raw_args = table.get("args") or []
            jump_targets = [
                v for a in raw_args[2:]
                if (v := arg_int(a)) is not None and v >= 0x8000
            ]
            # Gold Box ON_GOTO is strictly 0-indexed: jump_targets[0] = value 0 (no event),
            # jump_targets[1] = map_event 1, ..., jump_targets[k] = map_event k!
            base_ev = 0

            for i, tgt in enumerate(jump_targets):
                ev_id = base_ev + i
                if ev_id <= 0:
                    continue
                rec = trace_handler(ecl_key, ds, tgt, by_addr, insns, valid_line_ids, enc_by_addr)
                if not rec:
                    continue
                # Only keep events that actually do something
                if rec["lineIds"] or rec["spriteEncId"] or rec["pictureKey"] or rec["hasCombat"] or rec["hasTreasure"] or rec["eclTransition"] is not None:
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
        xfer_n = sum(1 for e in events_out.values() if e["eclTransition"] is not None)
        print(
            f"  {ecl_key}: start=({sx},{sy}) f={sf} | zones={len(events_out):2d} | lines={line_n:2d} | spr={spr_n} | pic={pic_n} | cbt={cbt_n} | xfer={xfer_n}"
        )

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps({"schemaVersion": "1.0.0", "sectors": out_sectors}, indent=2) + "\n")
    print(f"Wrote {OUT_PATH}")


if __name__ == "__main__":
    main()
