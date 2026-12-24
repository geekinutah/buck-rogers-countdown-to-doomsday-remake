#!/usr/bin/env python3
"""
Extract authentic 1990 Gold Box Locked Doors, 1-Way Sealed Doors, Forced Pushbacks,
and Teleports directly from original ECL bytecode and GEO maps into
public/data/door_events.json.

Sources:
  - public/data/event_trees.json
  - public/data/sector_events.json
  - public/data/dialogue_lines.json
  - public/data/maps.json
  - src/engine/campaignState.ts (SECTOR_OBJECTIVES for BFS anti-softlock verification)

Prints mechanical counts, structural IDs, and BFS verification status only (no spoilers).
"""
from __future__ import annotations

import json
import re
from collections import deque
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROOT = Path(__file__).resolve().parents[1]
EVENT_TREES_PATH = ROOT / "public" / "data" / "event_trees.json"
SECTOR_EVENTS_PATH = ROOT / "public" / "data" / "sector_events.json"
DIALOGUE_LINES_PATH = ROOT / "public" / "data" / "dialogue_lines.json"
MAPS_PATH = ROOT / "public" / "data" / "maps.json"
CAMPAIGN_STATE_PATH = ROOT / "src" / "engine" / "campaignState.ts"
OUT_PATH = ROOT / "public" / "data" / "door_events.json"

SECTORS: List[Tuple[str, int, int]] = [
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

SECTOR_BY_GEO: Dict[Tuple[int, int], str] = {(ds, gid): ek for ek, ds, gid in SECTORS}

# Authentic Gold Box ECL RAM addresses
ADDR_PARTY_X = 49227       # 0xC04B
ADDR_PARTY_Y = 49228       # 0xC04C
ADDR_PARTY_FACING = 49229  # 0xC04D
ADDR_MAP_EVENT = 49231     # 0xC04F (low 6 bits = eventId, bit 7 = altBackdrop)
ADDR_SCRATCH_0 = 32633     # 0x7F79 (common masked map_event / menu result)
ADDR_BLOCK_MOVE = 32457    # 0x7EC9 (SAVE 255 -> cancels/bounces step)
ADDR_REDRAW_CALL = 11723   # 0x2DCB (redraws 3D viewport after reposition)

DX = (0, 1, 0, -1)
DY = (-1, 0, 1, 0)

# Mechanical text classifiers (used only to classify bytecode handlers; never printed)
RE_LOCKED_DOOR = re.compile(
    r"\b(locked|won't open|cannot enter|entry denied|no entry|passcard|password|passcode|"
    r"retinal|keyring|need a key|security code|lock is sealed|fused shut|electronically sealed|"
    r"impervious|impenetrably|too strong to demo|airlock is sealed|doors to the outside are sealed|"
    r"entrance to the hangar has been sealed|door is closed|high-security door|"
    r"breaking it down would topple|authorization accepted|smoldering remains)\b",
    re.I,
)
RE_KEY_ITEM = re.compile(
    r"\b(key|keyring|keycard|passcard|passcode|password|retinal|security code)\b",
    re.I,
)
RE_SEAL_DOOR = re.compile(
    r"\b(fused the door shut|seal all doors|tearing at the seals|airlock door is leaking|"
    r"barricading the door)\b",
    re.I,
)
RE_PUSHBACK = re.compile(
    r"\b(drives you back|driven back|pushes you|ushered out|escorts you outside|"
    r"flee from the room|tiptoe out|back away|turn back|orderly shouts)\b",
    re.I,
)
RE_TELEPORT = re.compile(
    r"\b(elevator|ladder|stairwell|climb the stairs|descend the stairs|which level|"
    r"what level|which button|zero-g core|work your way upward|connecting hatch|lift)\b",
    re.I,
)


def to_int(a: Any) -> int:
    return int(a, 16) if isinstance(a, str) else int(a)


def arg_int(a: Dict[str, Any]) -> Optional[int]:
    for key in ("val", "addr", "word"):
        if key in a and isinstance(a[key], int):
            return a[key]
    return None


def parse_sector_objectives() -> Dict[str, Tuple[int, int]]:
    """Parse SECTOR_OBJECTIVES (x, y) directly from src/engine/campaignState.ts."""
    text = CAMPAIGN_STATE_PATH.read_text(encoding="utf-8")
    objectives: Dict[str, Tuple[int, int]] = {}
    pat = re.compile(
        r"(ECL\d+_B\d+)\s*:\s*\{\s*eclKey:\s*'[^']+'\s*,\s*x:\s*(\d+)\s*,\s*y:\s*(\d+)",
        re.S,
    )
    for m in pat.finditer(text):
        objectives[m.group(1)] = (int(m.group(2)), int(m.group(3)))
    return objectives


def can_step(geo: Dict[str, Any], x: int, y: int, d: int) -> bool:
    w = geo["width"]
    h = geo["height"]
    nx, ny = x + DX[d], y + DY[d]
    if not (0 <= nx < w and 0 <= ny < h):
        return False
    cell = geo["grid"][y][x]
    return cell["walls"][d] == 0 or cell["barriers"][d] == 1


def bfs_reachable(
    geo: Dict[str, Any],
    start: Tuple[int, int],
    blocked_cells: Optional[Set[Tuple[int, int]]] = None,
    blocked_entries: Optional[Set[Tuple[int, int, int]]] = None,
    blocked_edges: Optional[Set[Tuple[int, int, int]]] = None,
    teleports: Optional[Dict[Tuple[int, int], List[Tuple[int, int]]]] = None,
) -> Set[Tuple[int, int]]:
    """Directed BFS over GEO grid with optional blocked cells/entries/edges and teleports."""
    blocked_cells = blocked_cells or set()
    blocked_entries = blocked_entries or set()
    blocked_edges = blocked_edges or set()
    teleports = teleports or {}

    q: deque[Tuple[int, int]] = deque([start])
    seen: Set[Tuple[int, int]] = {start}
    while q:
        x, y = q.popleft()
        for d in range(4):
            if (x, y, d) in blocked_edges:
                continue
            if not can_step(geo, x, y, d):
                continue
            nx, ny = x + DX[d], y + DY[d]
            if (nx, ny) in blocked_cells:
                continue
            if (nx, ny, d) in blocked_entries:
                continue
            if (nx, ny) not in seen:
                seen.add((nx, ny))
                q.append((nx, ny))
        for tx, ty in teleports.get((x, y), ()):
            if (tx, ty) not in seen and (tx, ty) not in blocked_cells:
                seen.add((tx, ty))
                q.append((tx, ty))
    return seen


def find_main_event_table(
    insns: List[Dict[str, Any]], look_addr: int
) -> Tuple[Optional[int], Dict[int, int]]:
    """Locate the sector's primary lookOrStep ON_GOTO map-event table."""
    cands: List[Tuple[int, Dict[str, Any]]] = []
    for ins in insns:
        if ins["mnemonic"] != "ON_GOTO":
            continue
        args = ins.get("args") or []
        if len(args) < 4:
            continue
        var_addr = args[0].get("addr")
        score = len(args)
        if var_addr in (ADDR_SCRATCH_0, ADDR_MAP_EVENT):
            score += 1000
        if to_int(ins["addr"]) >= look_addr:
            score += 500
        cands.append((score, ins))
    if not cands:
        return None, {}
    cands.sort(key=lambda t: t[0], reverse=True)
    table = cands[0][1]
    targets = [
        v
        for a in (table.get("args") or [])[2:]
        if (v := arg_int(a)) is not None and v >= 0x8000
    ]
    handlers = {i: tgt for i, tgt in enumerate(targets) if i > 0}
    return to_int(table["addr"]), handlers


def find_step_back_subroutines(insns: List[Dict[str, Any]], by_addr: Dict[int, int]) -> Set[int]:
    """Identify 4-way ON_GOTO 49229 subroutines that step the party back along X/Y."""
    subs: Set[int] = set()
    for i, ins in enumerate(insns):
        if ins["mnemonic"] == "ON_GOTO" and ins.get("args"):
            if ins["args"][0].get("addr") != ADDR_PARTY_FACING:
                continue
            targets = [arg_int(a) for a in ins["args"][2:]]
            # Check if the 4-way dispatch writes ADD/SUB 1 to party X (49227) or Y (49228)
            # AND is a step-back (N->Y+1 or E->X-1 or W->X+1)
            step_back_ops = 0
            for t in targets:
                if t in by_addr:
                    ti = by_addr[t]
                    if ti < len(insns):
                        op = insns[ti]
                        mn = op["mnemonic"]
                        args = op.get("args") or []
                        if mn in ("ADD", "SUB") and len(args) >= 3:
                            dst = args[2].get("addr")
                            if dst in (ADDR_PARTY_X, ADDR_PARTY_Y):
                                step_back_ops += 1
            if step_back_ops >= 3:
                # Distinguish step-back (N: ADD 1 Y) vs step-forward (N: SUB 1 Y)
                t0 = targets[0] if targets else None
                if t0 in by_addr:
                    op0 = insns[by_addr[t0]]
                    if op0["mnemonic"] == "ADD" and len(op0.get("args") or []) >= 3:
                        if op0["args"][2].get("addr") == ADDR_PARTY_Y:
                            subs.add(to_int(ins["addr"]))
    return subs


def trace_cfg(
    ecl_key: str,
    insns: List[Dict[str, Any]],
    by_addr: Dict[int, int],
    start_addr: int,
    main_table_addr: Optional[int],
    lines_by_id: Dict[str, str],
    step_back_subs: Set[int],
    max_ops: int = 500,
) -> Dict[str, Any]:
    """Walk reachable CFG from start_addr (following GOTO/GOSUB/ON_GOTO/ON_GOSUB)."""
    visited: Set[int] = set()
    stack: List[Tuple[int, Optional[int], Optional[int], Optional[int]]] = [(start_addr, None, None, None)]

    imm_targets: List[Tuple[int, int, Optional[int]]] = []
    rel_ops: List[Tuple[str, int, int]] = []  # (mnemonic, delta, dst_addr)
    var_restores: List[Tuple[int, int]] = []  # (src_addr, dst_addr)
    facing_checks: List[Tuple[int, bool]] = []  # (facing_val, is_exit_on_eq)
    texts: List[str] = []
    block_move = False
    has_load_ecl = False
    has_step_back_sub = False
    has_combat = False
    has_skill_check = False
    has_item_check = False
    has_input = False

    # Inspect linear entry preamble (up to first EXIT/CLEAR_EXIT/RETURN, max 10 ops) for facing guards
    if start_addr in by_addr:
        pi = by_addr[start_addr]
        for k in range(pi, min(pi + 10, len(insns))):
            pins = insns[k]
            pmn = pins["mnemonic"]
            pargs = pins.get("args") or []
            if pmn in ("EXIT", "CLEAR_EXIT", "RETURN") and k > pi + 2:
                # Stop after an unconditional exit outside an IF_* guard
                prev_mn = insns[k - 1]["mnemonic"]
                if prev_mn not in ("IF_EQ", "IF_NE", "IF_LT", "IF_GT", "IF_LE", "IF_GE"):
                    break
            if pmn in ("COMPARE", "AND_COMPARE"):
                for idx_a in range(0, len(pargs) - 1, 2):
                    a0, a1 = pargs[idx_a], pargs[idx_a + 1]
                    fval = None
                    if a0.get("addr") == ADDR_PARTY_FACING and "val" in a1:
                        fval = a1["val"]
                    elif a1.get("addr") == ADDR_PARTY_FACING and "val" in a0:
                        fval = a0["val"]
                    if isinstance(fval, int) and 0 <= fval <= 3:
                        exits_on_eq = False
                        if k + 2 < len(insns):
                            n1 = insns[k + 1]["mnemonic"]
                            n2 = insns[k + 2]["mnemonic"]
                            if n1 == "IF_EQ" and n2 in ("EXIT", "CLEAR_EXIT", "RETURN"):
                                exits_on_eq = True
                        facing_checks.append((fval, exits_on_eq))

    while stack and len(visited) < max_ops:
        addr, lx, ly, lf = stack.pop()
        if addr in visited or addr not in by_addr:
            continue
        i = by_addr[addr]

        while i < len(insns) and len(visited) < max_ops:
            ins = insns[i]
            ia = to_int(ins["addr"])
            if ia in visited:
                break
            visited.add(ia)
            mn = ins["mnemonic"]
            args = ins.get("args") or []

            if ia in step_back_subs:
                has_step_back_sub = True

            if mn == "COMBAT":
                has_combat = True
            elif mn == "LOAD_ECL":
                has_load_ecl = True
            elif mn in ("SKILL_CHECK", "SKILL_CHECK_QUIET"):
                has_skill_check = True
            elif mn in ("PARTY_HAS_ITEM", "TAKE_ITEM"):
                has_item_check = True
            elif mn in ("INPUT_STRING", "INPUT_NUMBER"):
                has_input = True
            elif mn in ("PRINT", "PRINT_CLEAR"):
                lid = f"{ecl_key}_{ia:04X}"
                t = lines_by_id.get(lid, "")
                if t:
                    texts.append(t)
            elif mn == "SAVE" and len(args) >= 2:
                src, dst = args[0], args[1]
                da = dst.get("addr")
                if da == ADDR_BLOCK_MOVE and src.get("val") == 255:
                    block_move = True
                elif da in (ADDR_PARTY_X, ADDR_PARTY_Y, ADDR_PARTY_FACING):
                    if "val" in src and isinstance(src["val"], int):
                        v = src["val"]
                        if da == ADDR_PARTY_X:
                            lx = v
                        elif da == ADDR_PARTY_Y:
                            ly = v
                        elif da == ADDR_PARTY_FACING and 0 <= v <= 3:
                            lf = v
                    elif isinstance(src.get("addr"), int):
                        var_restores.append((src["addr"], da))
            elif mn in ("ADD", "SUB") and len(args) >= 3:
                da = args[2].get("addr")
                delta = arg_int(args[0])
                if da in (ADDR_PARTY_X, ADDR_PARTY_Y) and isinstance(delta, int):
                    rel_ops.append((mn, delta, da))
            elif mn == "CALL" and args and arg_int(args[0]) == ADDR_REDRAW_CALL:
                if lx is not None and ly is not None:
                    imm_targets.append((lx, ly, lf))
                lx = ly = lf = None

            if mn in ("EXIT", "CLEAR_EXIT", "RETURN", "LOAD_ECL"):
                if lx is not None and ly is not None:
                    imm_targets.append((lx, ly, lf))
                break

            if mn in ("IF_EQ", "IF_NE", "IF_LT", "IF_GT", "IF_LE", "IF_GE"):
                if i + 2 < len(insns):
                    stack.append((to_int(insns[i + 2]["addr"]), lx, ly, lf))
                i += 1
                continue

            if mn == "GOTO" and args:
                if lx is not None and ly is not None:
                    imm_targets.append((lx, ly, lf))
                t = arg_int(args[0])
                if t in by_addr and t != main_table_addr:
                    stack.append((t, lx, ly, lf))
                break

            if mn == "GOSUB" and args:
                t = arg_int(args[0])
                if t in by_addr and t != main_table_addr:
                    stack.append((t, lx, ly, lf))
            elif mn in ("ON_GOTO", "ON_GOSUB") and len(args) >= 3:
                if ia != main_table_addr:
                    for aa in args[2:]:
                        t = arg_int(aa)
                        if t in by_addr and t != main_table_addr:
                            stack.append((t, lx, ly, lf))
                if mn == "ON_GOTO":
                    break

            i += 1

    # Deduplicate imm_targets while preserving order
    seen_t: Set[Tuple[int, int, Optional[int]]] = set()
    uniq_imm: List[Tuple[int, int, Optional[int]]] = []
    for item in imm_targets:
        if item not in seen_t:
            seen_t.add(item)
            uniq_imm.append(item)

    return {
        "imm_targets": uniq_imm,
        "rel_ops": rel_ops,
        "var_restores": var_restores,
        "facing_checks": facing_checks,
        "texts": texts,
        "full_text": " ".join(texts),
        "block_move": block_move,
        "has_load_ecl": has_load_ecl,
        "has_step_back_sub": has_step_back_sub,
        "has_combat": has_combat,
        "has_skill_check": has_skill_check,
        "has_item_check": has_item_check,
        "has_input": has_input,
    }


def extract_preinput_locks(
    ecl_key: str,
    insns: List[Dict[str, Any]],
    by_addr: Dict[int, int],
    pre_addr: int,
    look_addr: int,
    main_table_addr: Optional[int],
    lines_by_id: Dict[str, str],
    step_back_subs: Set[int],
) -> List[Dict[str, Any]]:
    """Extract directional door-block checks in preInput (AND_COMPARE/COMPARE on 49231/32633 + 49229)."""
    found: List[Dict[str, Any]] = []
    seen_ev: Dict[int, Set[int]] = {}

    # Check if ECL4_B66 uses ON_GOTO 32642 (preInput eventId dispatch)
    for i, ins in enumerate(insns):
        a = to_int(ins["addr"])
        if not (pre_addr <= a < look_addr):
            continue
        mn = ins["mnemonic"]
        args = ins.get("args") or []

        # Pattern 1: AND_COMPARE [49231|32633, evVal, 49229, dirVal]
        if mn == "AND_COMPARE" and len(args) == 4:
            ev_id: Optional[int] = None
            f_dir: Optional[int] = None
            for idx_p in (0, 2):
                p0, p1 = args[idx_p], args[idx_p + 1]
                if p0.get("addr") in (ADDR_MAP_EVENT, ADDR_SCRATCH_0) and isinstance(p1.get("val"), int):
                    ev_id = p1["val"] & 63
                elif p1.get("addr") in (ADDR_MAP_EVENT, ADDR_SCRATCH_0) and isinstance(p0.get("val"), int):
                    ev_id = p0["val"] & 63
                if p0.get("addr") == ADDR_PARTY_FACING and isinstance(p1.get("val"), int):
                    f_dir = p1["val"]
                elif p1.get("addr") == ADDR_PARTY_FACING and isinstance(p0.get("val"), int):
                    f_dir = p0["val"]

            if ev_id is not None and ev_id > 0 and f_dir is not None and 0 <= f_dir <= 3:
                # Determine target body address (handles IF_NE GOTO skip vs IF_EQ GOTO target)
                body_addr: Optional[int] = None
                if i + 2 < len(insns):
                    n1 = insns[i + 1]["mnemonic"]
                    n2 = insns[i + 2]
                    if n1 == "IF_EQ" and n2["mnemonic"] == "GOTO":
                        body_addr = arg_int(n2["args"][0])
                    elif n1 == "IF_NE" and n2["mnemonic"] in ("GOTO", "EXIT", "CLEAR_EXIT"):
                        if i + 3 < len(insns):
                            body_addr = to_int(insns[i + 3]["addr"])
                if body_addr is None or body_addr not in by_addr:
                    continue

                info = trace_cfg(
                    ecl_key, insns, by_addr, body_addr, main_table_addr, lines_by_id, step_back_subs, max_ops=120
                )
                txt = info["full_text"]
                # Skip sector-exit prompts (return to ship / leave base / enter tunnel),
                # while keeping genuine locked/denied security doors (even if an unlocked branch has LOAD_ECL).
                if re.search(r"\b(return to your ship|retreat into your ship|leave the village|want to leave|about to enter the core|leave the base|enter the tunnel)\b", txt, re.I):
                    continue
                if RE_LOCKED_DOOR.search(txt):
                    # Merge facings if same eventId checked multiple times
                    if ev_id in seen_ev:
                        seen_ev[ev_id].add(f_dir)
                    else:
                        seen_ev[ev_id] = {f_dir}
                        found.append({
                            "eventId": ev_id,
                            "facings": seen_ev[ev_id],
                            "info": info,
                        })

        # Pattern 2: COMPARE [32633|32642|49231, evVal] -> IF_EQ GOTO handler (e.g. ECL4_B66 Z30, ECL5_B82 Z22, ECL6_B98 Z23)
        elif mn == "COMPARE" and len(args) == 2:
            ev_id = None
            ev_regs = (ADDR_MAP_EVENT, ADDR_SCRATCH_0, 32642)
            if args[0].get("addr") in ev_regs and isinstance(args[1].get("val"), int):
                ev_id = args[1]["val"] & 63
            elif args[1].get("addr") in ev_regs and isinstance(args[0].get("val"), int):
                ev_id = args[0]["val"] & 63
            if ev_id is None or ev_id <= 0:
                continue
            body_addr = None
            if i + 2 < len(insns):
                n1 = insns[i + 1]["mnemonic"]
                n2 = insns[i + 2]
                if n1 == "IF_EQ" and n2["mnemonic"] == "GOTO":
                    body_addr = arg_int(n2["args"][0])
                elif n1 == "IF_NE" and n2["mnemonic"] == "GOTO" and i + 3 < len(insns):
                    body_addr = to_int(insns[i + 3]["addr"])
            if body_addr is None or body_addr not in by_addr:
                continue
            info = trace_cfg(
                ecl_key, insns, by_addr, body_addr, main_table_addr, lines_by_id, step_back_subs, max_ops=120
            )
            txt = info["full_text"]
            if re.search(r"\b(return to your ship|retreat into your ship|leave the village|want to leave|about to enter the core|main exit from the base)\b", txt, re.I):
                continue
            if (info["block_move"] or info["has_skill_check"]) and RE_LOCKED_DOOR.search(txt):
                # Extract facing checks inside the target body
                facings: Set[int] = set()
                for fv, exits_eq in info["facing_checks"]:
                    if exits_eq:
                        # e.g. COMPARE 49229, 0; IF_EQ; EXIT -> blocks opposite door direction (South=2)
                        facings.add((fv + 2) % 4)
                    else:
                        facings.add(fv)
                if ev_id not in seen_ev:
                    seen_ev[ev_id] = facings
                    found.append({
                        "eventId": ev_id,
                        "facings": seen_ev[ev_id],
                        "info": info,
                    })

        # Pattern 3: ON_GOTO [32642, count, ...] (ECL4_B66 preInput door lock table)
        elif mn == "ON_GOTO" and len(args) >= 6 and args[0].get("addr") == 32642:
            targets = [arg_int(x) for x in args[2:]]
            for idx_t, tgt in enumerate(targets):
                if idx_t <= 0 or tgt is None or tgt not in by_addr:
                    continue
                info = trace_cfg(
                    ecl_key, insns, by_addr, tgt, main_table_addr, lines_by_id, step_back_subs, max_ops=120
                )
                txt = info["full_text"]
                if (info["block_move"] or info["has_skill_check"]) and RE_LOCKED_DOOR.search(txt):
                    facings = {fv for fv, ex in info["facing_checks"] if not ex}
                    if idx_t not in seen_ev:
                        seen_ev[idx_t] = facings
                        found.append({
                            "eventId": idx_t,
                            "facings": seen_ev[idx_t],
                            "info": info,
                        })

    return found


def catalog_static_geo_doors(
    maps: Dict[str, Any]
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Catalog all static GEO asymmetric 1-way doors and barrier >= 2 locked doors."""
    one_way: List[Dict[str, Any]] = []
    locked: List[Dict[str, Any]] = []

    for ds_key, ds_obj in sorted(maps.items()):
        ds_num = int(ds_key.split("_")[1])
        for gid_s, geo in sorted(ds_obj["geoBlocks"].items(), key=lambda kv: int(kv[0])):
            gid = int(gid_s)
            ecl_key = SECTOR_BY_GEO.get((ds_num, gid), f"GEO_DS{ds_num}_B{gid}")
            w_dim = geo["width"]
            h_dim = geo["height"]
            for y in range(h_dim):
                for x in range(w_dim):
                    cell = geo["grid"][y][x]
                    for d in range(4):
                        wt = cell["walls"][d]
                        br = cell["barriers"][d]
                        nx, ny = x + DX[d], y + DY[d]
                        if not (0 <= nx < w_dim and 0 <= ny < h_dim):
                            if wt > 0 and br >= 2:
                                locked.append({
                                    "eclKey": ecl_key,
                                    "dataSet": ds_num,
                                    "geoId": gid,
                                    "x": x,
                                    "y": y,
                                    "dir": d,
                                    "wallType": wt,
                                    "barrier": br,
                                    "oppositeWallType": 0,
                                    "oppositeBarrier": 0,
                                    "eventId": cell["event"],
                                })
                            continue
                        opp = (d + 2) % 4
                        ncell = geo["grid"][ny][nx]
                        nwt = ncell["walls"][opp]
                        nbr = ncell["barriers"][opp]
                        # Genuine asymmetric 1-way door: walled door on side A (wt>0, br==1)
                        # whose opposite wall on side B is non-passable (nwt>0, nbr!=1).
                        if wt > 0 and br == 1 and nwt > 0 and nbr != 1:
                            one_way.append({
                                "eclKey": ecl_key,
                                "dataSet": ds_num,
                                "geoId": gid,
                                "x": x,
                                "y": y,
                                "dir": d,
                                "wallType": wt,
                                "barrier": br,
                                "oppositeWallType": nwt,
                                "oppositeBarrier": nbr,
                                "eventId": cell["event"],
                            })
                        if wt > 0 and br >= 2:
                            locked.append({
                                "eclKey": ecl_key,
                                "dataSet": ds_num,
                                "geoId": gid,
                                "x": x,
                                "y": y,
                                "dir": d,
                                "wallType": wt,
                                "barrier": br,
                                "oppositeWallType": nwt,
                                "oppositeBarrier": nbr,
                                "eventId": cell["event"],
                            })

    return one_way, locked


def build_spoiler_free_log(kind: str, unlock_method: Optional[str], seal_after_combat: bool) -> str:
    """Return a clean, non-spoiler tactical log message for the extracted mechanic."""
    if kind == "step_back_locked":
        if unlock_method == "key_item":
            return "Security bulkhead locked — authorization key, retinal scanner, or access code required."
        return "Reinforced bulkhead is locked or sealed — pick the lock or force entry."
    if kind == "step_back_forced":
        return "Hazard or security cordon forces the squad back to the previous square."
    if kind == "seal_door_one_way":
        if seal_after_combat:
            return "Battle damage fuses the entry bulkhead shut behind the squad — sealed from this side!"
        return "The bulkhead seals behind the squad — one-way passage!"
    return "Lift / transit shaft engages — relocating squad to connected deck coordinates."


def main() -> None:
    et = json.loads(EVENT_TREES_PATH.read_text(encoding="utf-8"))
    sec = json.loads(SECTOR_EVENTS_PATH.read_text(encoding="utf-8"))
    dl = json.loads(DIALOGUE_LINES_PATH.read_text(encoding="utf-8"))["lines"]
    maps = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    objectives = parse_sector_objectives()

    lines_by_id: Dict[str, str] = {l["id"]: (l.get("text") or "") for l in dl}

    static_one_way, static_locked = catalog_static_geo_doors(maps)

    all_rules: Dict[str, Dict[str, Dict[str, Any]]] = {}
    counts_by_kind: Dict[str, int] = {
        "step_back_locked": 0,
        "step_back_forced": 0,
        "seal_door_one_way": 0,
        "teleport": 0,
    }
    rejected_softlocks: List[str] = []

    for ecl_key, ds, gid in SECTORS:
        if ecl_key == "ECL6_B99":
            # Menu-based orbital spaceport with no dungeon door grid
            all_rules[ecl_key] = {}
            continue

        blk = et[ecl_key]
        insns = blk["instructions"]
        by_addr = {to_int(ins["addr"]): i for i, ins in enumerate(insns)}
        pre_addr = to_int(blk["entryPoints"]["preInput"])
        look_addr = to_int(blk["entryPoints"]["lookOrStep"])
        main_table_addr, table_handlers = find_main_event_table(insns, look_addr)
        step_back_subs = find_step_back_subroutines(insns, by_addr)

        sd = sec["sectors"][ecl_key]
        geo = maps[f"dataset_{ds}"]["geoBlocks"][str(gid)]
        start_pos = (sd["startX"], sd["startY"])
        start_facing = int(sd["startFacing"])
        obj_pos = objectives[ecl_key]

        # Map eventId -> list of GEO (x, y) cells
        ev_cells: Dict[int, List[Tuple[int, int]]] = {}
        for y in range(geo["height"]):
            for x in range(geo["width"]):
                ev = geo["grid"][y][x]["event"]
                if ev > 0:
                    ev_cells.setdefault(ev, []).append((x, y))

        base_reach = bfs_reachable(geo, start_pos)
        assert obj_pos in base_reach, f"Baseline BFS failed for {ecl_key}: {start_pos} -> {obj_pos}"

        candidates: Dict[int, Dict[str, Any]] = {}

        # ------------------------------------------------------------------
        # Pass 1: Extract preInput locked / sealed door checks (SAVE 255, 32457)
        # ------------------------------------------------------------------
        pre_locks = extract_preinput_locks(
            ecl_key, insns, by_addr, pre_addr, look_addr, main_table_addr, lines_by_id, step_back_subs
        )
        for pl in pre_locks:
            ev_id = pl["eventId"]
            cells = ev_cells.get(ev_id, [])
            if not cells:
                continue
            info = pl["info"]
            txt = info["full_text"]
            facings = sorted(pl["facings"])
            unlock_method = "key_item" if (info["has_item_check"] or RE_KEY_ITEM.search(txt)) else "pick_or_bash"
            rule: Dict[str, Any] = {
                "eclKey": ecl_key,
                "eventId": ev_id,
                "kind": "step_back_locked",
                "unlockMethod": unlock_method,
                "logMessage": build_spoiler_free_log("step_back_locked", unlock_method, False),
            }
            if facings:
                rule["onlyWhenFacing"] = facings
            candidates[ev_id] = rule

        # ------------------------------------------------------------------
        # Pass 2: Extract lookOrStep zone handlers (sector_events + ON_GOTO table)
        # ------------------------------------------------------------------
        sec_events = sd["events"]
        all_ev_ids = sorted(set(int(k) for k in sec_events.keys()) | set(table_handlers.keys()))

        for ev_id in all_ev_ids:
            cells = ev_cells.get(ev_id, [])
            if not cells:
                continue
            if str(ev_id) in sec_events:
                ha = to_int(sec_events[str(ev_id)]["handlerAddr"])
            else:
                ha = table_handlers.get(ev_id)
            if not ha or ha not in by_addr:
                continue

            info = trace_cfg(
                ecl_key, insns, by_addr, ha, main_table_addr, lines_by_id, step_back_subs
            )
            txt = info["full_text"]
            imm = info["imm_targets"]
            rel = info["rel_ops"]
            vres = info["var_restores"]

            # 2a. Seal Door 1-Way (e.g., ECL1_B16 Z13 battle-fused door, ECL2_B35 Z2 leaking airlock, ECL4_B66 Z22 alert seal)
            if RE_SEAL_DOOR.search(txt) and not info["has_step_back_sub"]:
                rule = {
                    "eclKey": ecl_key,
                    "eventId": ev_id,
                    "kind": "seal_door_one_way",
                    "sealAfterCombat": bool(info["has_combat"]),
                    "logMessage": build_spoiler_free_log("seal_door_one_way", None, bool(info["has_combat"])),
                }
                candidates[ev_id] = rule
                continue

            valid_imm = [
                (tx, ty, tf)
                for (tx, ty, tf) in imm
                if 0 <= tx < geo["width"] and 0 <= ty < geo["height"]
            ]

            # 2b. Forced Pushback (check adjacent pushback BEFORE teleport so guard-at-elevator pushbacks like ECL6_B98 Z6 classify as pushbacks!)
            is_adjacent_imm_push = False
            adj_target: Optional[Tuple[int, int, Optional[int]]] = None
            if valid_imm and RE_PUSHBACK.search(txt):
                for tx, ty, tf in valid_imm:
                    min_dist = min(abs(tx - cx) + abs(ty - cy) for cx, cy in cells)
                    if 1 <= min_dist <= 2:
                        is_adjacent_imm_push = True
                        adj_target = (tx, ty, tf)
                        break

            is_explicit_rel_push = (
                bool(rel)
                and len(rel) <= 3
                and RE_PUSHBACK.search(txt) is not None
                and not info["has_step_back_sub"]
            )
            is_prev_restore_push = (
                len(vres) >= 2
                and RE_PUSHBACK.search(txt) is not None
                and any(d == ADDR_PARTY_X for _, d in vres)
                and any(d == ADDR_PARTY_Y for _, d in vres)
            )

            if info["has_step_back_sub"] or is_explicit_rel_push or is_adjacent_imm_push or is_prev_restore_push:
                rule = {
                    "eclKey": ecl_key,
                    "eventId": ev_id,
                    "kind": "step_back_forced",
                    "logMessage": build_spoiler_free_log("step_back_forced", None, False),
                }
                if is_adjacent_imm_push and adj_target is not None:
                    # Only emit explicit targetX/Y if zone has 1 cell or all cells are near target
                    if len(cells) == 1:
                        rule["targetX"] = adj_target[0]
                        rule["targetY"] = adj_target[1]
                        if adj_target[2] is not None:
                            rule["targetFacing"] = adj_target[2]
                elif is_explicit_rel_push and len(cells) == 1 and len(rel) == 1:
                    cx, cy = cells[0]
                    mn_r, delta_r, dst_r = rel[0]
                    tx, ty = cx, cy
                    if dst_r == ADDR_PARTY_X:
                        tx = cx + delta_r if mn_r == "ADD" else cx - delta_r
                    elif dst_r == ADDR_PARTY_Y:
                        ty = cy + delta_r if mn_r == "ADD" else cy - delta_r
                    if 0 <= tx < geo["width"] and 0 <= ty < geo["height"]:
                        rule["targetX"] = tx
                        rule["targetY"] = ty
                candidates[ev_id] = rule
                continue

            # 2c. Teleport (explicit SAVE imm -> 49227 & 49228 jumping > 1 tile, e.g. lifts/ladders/stairs)
            if valid_imm and RE_TELEPORT.search(txt):
                # Must jump > 1 tile from at least one cell of the zone
                long_jumps = [
                    (tx, ty, tf)
                    for (tx, ty, tf) in valid_imm
                    if any(abs(tx - cx) + abs(ty - cy) > 1 for cx, cy in cells)
                ]
                if long_jumps:
                    # Prefer a destination from which the objective is reachable (avoiding 1-way floor traps),
                    # or for paired ladders (e.g. ECL5_B81 Z2->Z3), pick the primary target!
                    chosen = None
                    for tx, ty, tf in long_jumps:
                        if obj_pos in bfs_reachable(geo, (tx, ty)):
                            chosen = (tx, ty, tf)
                            break
                    if chosen is None:
                        chosen = long_jumps[0]
                    tx, ty, tf = chosen
                    rule = {
                        "eclKey": ecl_key,
                        "eventId": ev_id,
                        "kind": "teleport",
                        "targetX": tx,
                        "targetY": ty,
                        "logMessage": build_spoiler_free_log("teleport", None, False),
                    }
                    if tf is not None:
                        rule["targetFacing"] = tf
                    candidates[ev_id] = rule
                    continue

            # 2d. High-security locked door inside lookOrStep (e.g., ECL6_B98 Z18 retinal lock)
            if ev_id not in candidates and (info["block_move"] or RE_LOCKED_DOOR.search(txt)):
                if re.search(r"\b(high-security door|retinal identification|locked with|won't open|door is locked|door is impenetrably locked|electronically sealed)\b", txt, re.I):
                    unlock_method = "key_item" if (info["has_item_check"] or RE_KEY_ITEM.search(txt)) else "pick_or_bash"
                    rule = {
                        "eclKey": ecl_key,
                        "eventId": ev_id,
                        "kind": "step_back_locked",
                        "unlockMethod": unlock_method,
                        "logMessage": build_spoiler_free_log("step_back_locked", unlock_method, False),
                    }
                    candidates[ev_id] = rule

        # ------------------------------------------------------------------
        # Pass 3: CRITICAL ANTI-SOFTLOCK BFS VERIFICATION
        # ------------------------------------------------------------------
        # Build teleport graph for multi-floor pair verification (e.g. ECL5_B81 Z2 <-> Z3)
        tp_edges: Dict[Tuple[int, int], List[Tuple[int, int]]] = {}
        for ev_id, rule in candidates.items():
            if rule["kind"] == "teleport" and "targetX" in rule and "targetY" in rule:
                tgt = (rule["targetX"], rule["targetY"])
                for pos in ev_cells.get(ev_id, []):
                    tp_edges.setdefault(pos, []).append(tgt)

        verified_sector_rules: Dict[str, Dict[str, Any]] = {}
        combined_blocked_cells: Set[Tuple[int, int]] = set()
        combined_blocked_entries: Set[Tuple[int, int, int]] = set()
        combined_sealed_edges: Set[Tuple[int, int, int]] = set()

        for ev_id in sorted(candidates.keys()):
            rule = candidates[ev_id]
            kind = rule["kind"]
            cells = ev_cells.get(ev_id, [])
            facings: Optional[List[int]] = rule.get("onlyWhenFacing")

            # Invariant 1: NEVER place a blocking, pushback, or teleport rule on the sector objective square!
            if obj_pos in cells and kind in ("step_back_locked", "step_back_forced", "teleport"):
                rejected_softlocks.append(f"{ecl_key}:Z{ev_id} ({kind}) — overlaps objective {obj_pos}")
                continue

            # Invariant 2: NEVER immediately trap or bounce the start tile on initial facing!
            if start_pos in cells and kind in ("step_back_locked", "step_back_forced"):
                if not facings or start_facing in facings:
                    rejected_softlocks.append(f"{ecl_key}:Z{ev_id} ({kind}) — overlaps start {start_pos} facing {start_facing}")
                    continue

            if kind in ("step_back_locked", "step_back_forced"):
                test_cells = set(combined_blocked_cells)
                test_entries = set(combined_blocked_entries)
                if facings:
                    for pos in cells:
                        for f in facings:
                            test_entries.add((pos[0], pos[1], f))
                else:
                    test_cells.update(cells)

                reach = bfs_reachable(
                    geo,
                    start_pos,
                    blocked_cells=test_cells,
                    blocked_entries=test_entries,
                    blocked_edges=combined_sealed_edges,
                )
                if obj_pos not in reach:
                    rejected_softlocks.append(f"{ecl_key}:Z{ev_id} ({kind}) — blocks objective {obj_pos}")
                    continue

                combined_blocked_cells = test_cells
                combined_blocked_entries = test_entries
                verified_sector_rules[str(ev_id)] = rule
                counts_by_kind[kind] += 1

            elif kind == "seal_door_one_way":
                # Verify at least 1 doorway exists on the zone's cells AND sealing NEVER traps or blocks objective!
                doorways: List[Tuple[int, int, int]] = []
                for x, y in cells:
                    cell = geo["grid"][y][x]
                    for opp in range(4):
                        enter_dir = (opp + 2) % 4
                        if facings and enter_dir not in facings:
                            continue
                        if cell["walls"][opp] != 0 and cell["barriers"][opp] == 1:
                            doorways.append((x, y, opp))

                if not doorways:
                    rejected_softlocks.append(f"{ecl_key}:Z{ev_id} (seal_door_one_way) — no passable return doorway on GEO")
                    continue

                safe = True
                for x, y, opp in doorways:
                    # Must have at least 1 other passable exit from (x, y)
                    other_exits = [d for d in range(4) if d != opp and can_step(geo, x, y, d)]
                    if not other_exits:
                        safe = False
                        break
                    test_edges = set(combined_sealed_edges) | {(x, y, opp)}
                    # Objective must remain reachable from start
                    reach_start = bfs_reachable(
                        geo,
                        start_pos,
                        blocked_cells=combined_blocked_cells,
                        blocked_entries=combined_blocked_entries,
                        blocked_edges=test_edges,
                    )
                    if obj_pos not in reach_start:
                        safe = False
                        break
                    # Entering cell must NOT get trapped in a dead-end room:
                    # either objective is reachable from (x, y) after sealing,
                    # OR sealing does not shrink (x, y)'s reachable component at all!
                    reach_before = bfs_reachable(geo, (x, y))
                    reach_after = bfs_reachable(geo, (x, y), blocked_edges=test_edges)
                    if obj_pos not in reach_after and len(reach_after) < len(reach_before):
                        safe = False
                        break

                if not safe:
                    rejected_softlocks.append(f"{ecl_key}:Z{ev_id} (seal_door_one_way) — would trap room or block objective")
                    continue

                for edge in doorways:
                    combined_sealed_edges.add(edge)
                verified_sector_rules[str(ev_id)] = rule
                counts_by_kind[kind] += 1

            elif kind == "teleport":
                tx = rule["targetX"]
                ty = rule["targetY"]
                # If any zone cell is reachable from start, teleport destination MUST be able to reach objective
                # (either directly on GEO or via the sector's teleport network)!
                if any(c in base_reach for c in cells):
                    reach_from_tgt = bfs_reachable(geo, (tx, ty), teleports=tp_edges)
                    if obj_pos not in reach_from_tgt:
                        rejected_softlocks.append(
                            f"{ecl_key}:Z{ev_id} (teleport -> ({tx},{ty})) — cannot reach objective {obj_pos} from target"
                        )
                        continue
                verified_sector_rules[str(ev_id)] = rule
                counts_by_kind[kind] += 1

        # Final combined BFS check on the sector!
        final_reach = bfs_reachable(
            geo,
            start_pos,
            blocked_cells=combined_blocked_cells,
            blocked_entries=combined_blocked_entries,
            blocked_edges=combined_sealed_edges,
        )
        assert obj_pos in final_reach, f"Combined anti-softlock BFS failed on {ecl_key}!"

        all_rules[ecl_key] = verified_sector_rules

    payload = {
        "version": 1,
        "rules": all_rules,
        "staticOneWayCount": len(static_one_way),
        "staticLockedCount": len(static_locked),
        "staticOneWayDoors": static_one_way,
        "staticLockedDoors": static_locked,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

    total_rules = sum(len(r) for r in all_rules.values())
    print(f"Wrote {OUT_PATH}")
    print(f"Total verified ECL door rules: {total_rules}")
    print(f"  By kind: {counts_by_kind}")
    print(f"Static GEO catalog: oneWay={len(static_one_way)}, locked(barrier>=2)={len(static_locked)}")
    print(f"Anti-softlock BFS rejected {len(rejected_softlocks)} unsafe candidates:")
    for r in rejected_softlocks:
        print(f"  [REJECTED] {r}")
    print("Per-sector verified rules:")
    for ecl_key, _, _ in SECTORS:
        srules = all_rules.get(ecl_key, {})
        if not srules:
            continue
        summary = ", ".join(
            f"Z{zid}:{r['kind']}"
            + (f"(f={r['onlyWhenFacing']})" if "onlyWhenFacing" in r else "")
            + (f"(->({r['targetX']},{r['targetY']}))" if "targetX" in r else "")
            for zid, r in sorted(srules.items(), key=lambda kv: int(kv[0]))
        )
        print(f"  {ecl_key}: {summary}")


if __name__ == "__main__":
    main()
