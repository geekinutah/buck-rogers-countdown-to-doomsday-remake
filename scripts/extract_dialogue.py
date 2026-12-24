#!/usr/bin/env python3
"""
Extract ECL dialogue, infer speakers, and list picture/voice beats.

Reads data/parsed/event_trees.json, monsters.json, and maps.json. Writes
structured JSON under data/parsed/. Prints counts only; no story text goes
to stdout.

Picture state follows ECL control flow from each entry vector. A picture
loaded in one handler does not carry across EXIT or CLEAR_EXIT into the
next handler.
"""

from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[1]
TREES = ROOT / "data" / "parsed" / "event_trees.json"
MONSTERS = ROOT / "data" / "parsed" / "monsters.json"
MAPS = ROOT / "data" / "parsed" / "maps.json"
MANIFEST = ROOT / "cutscenes" / "manifest.json"
OUT_LINES = ROOT / "data" / "parsed" / "dialogue_lines.json"
OUT_SPEAKERS = ROOT / "data" / "parsed" / "speakers.json"
OUT_BEATS = ROOT / "data" / "parsed" / "cutscene_beats.json"

SCHEMA_VERSION = "1.1.0"
RELATED_FILES = {
    "dialogue_lines": "data/parsed/dialogue_lines.json",
    "speakers": "data/parsed/speakers.json",
    "cutscene_beats": "data/parsed/cutscene_beats.json",
    "event_trees": "data/parsed/event_trees.json",
    "maps": "data/parsed/maps.json",
    "monsters": "data/parsed/monsters.json",
    "manifest": "cutscenes/manifest.json",
    "extractor": "scripts/extract_dialogue.py",
}
JOIN_KEYS = {
    "line_id": (
        "dialogue_lines.lines[].id equals speakers.speakers[].line_ids[] "
        "and cutscene_beats.beats[].line_ids[] and "
        "cutscene_beats.picture_sequences[].line_ids[] and "
        "cutscene_beats.picture_loads[].line_ids[] and "
        "cutscene_beats.picture_loads[].conditional_line_ids[]"
    ),
    "speaker": "dialogue_lines.lines[].speaker equals speakers.speakers[].speaker",
    "picture_key": (
        "dialogue_lines.lines[].picture.key is the still shown on every reaching path. "
        "dialogue_lines.lines[].picture_keys[] lists every still that can be showing, "
        "including paths where the picture is only sometimes present. "
        "Those keys join to cutscene_beats.beats[].picture_key, "
        "cutscene_beats.picture_sequences[].picture_key, and "
        "cutscene_beats.picture_loads[].picture_key"
    ),
    "picture_load_id": (
        "dialogue_lines.lines[].picture_load_id equals "
        "cutscene_beats.picture_loads[].id"
    ),
    "ecl_addr": (
        "dialogue_lines.lines[].ecl plus addr locate the PRINT, PRINT_CLEAR, "
        "or LOGBOOK instruction in event_trees.json"
    ),
    "map_event": (
        "cutscene_beats.picture_loads[].map_events[] plus geo_id locate "
        "squares in maps.json dataset_<n>.geoBlocks[<geo_id>].grid"
    ),
}
ENTRY_NAMES = ("init", "preInput", "lookOrStep", "move", "rest")
MAP_EVENT_ADDR = 0xC04F
FACING_ADDR = 0xC04D
STOP_OPS = {"EXIT", "CLEAR_EXIT", "LOAD_ECL"}
IF_OPS = {"IF_EQ", "IF_NE", "IF_LT", "IF_GT", "IF_LE", "IF_GE"}

# Proper-name cast that can appear as speakers. Generic troop labels stay roles.
CAST_NAMES = [
    "CARLTON TURABIAN",
    "COMMANDER TURABIAN",
    "WILMA DEERING",
    "COLONEL WILMA DEERING",
    "BUCK ROGERS",
    "BEOWULF SAN",
    "JASON BRAGA",
    "CARLOS RIOJA",
    "TURABIAN",
    "WILMA",
    "BUCK",
    "TALON",
    "TUSKON",
    "LEANDER",
    "ZANE",
    "ATHA",
    "MILO PHILLIPS JR",
    "COMMANDER GILBERT",
    "GILBERT",
    "JUSTIN ROBENO",
    "CAPTAIN ROGERS",
    "SUN KING",
    "MARAT",
]

NAME_CANON = {
    "COMMANDER TURABIAN": "CARLTON TURABIAN",
    "TURABIAN": "CARLTON TURABIAN",
    "COLONEL WILMA DEERING": "WILMA DEERING",
    "WILMA": "WILMA DEERING",
    "BUCK": "BUCK ROGERS",
    "CAPTAIN ROGERS": "BUCK ROGERS",
    "GILBERT": "COMMANDER GILBERT",
}

SPEECH_VERBS = (
    "SAYS",
    "SAID",
    "SPEAKS",
    "SPEAKING",
    "WHISPERS",
    "WHISPERED",
    "SHOUTS",
    "SHOUTED",
    "ASKS",
    "ASKED",
    "REPLIES",
    "REPLIED",
    "INTONES",
    "INTONED",
    "CALLS",
    "CALLED",
    "MUTTERS",
    "CONTINUES",
    "ANSWERS",
    "ANSWERED",
)

HOLOGRAM_PICS = {
    ("PIC7.DAX", 64),
    ("PIC8.DAX", 72),
    ("PIC8.DAX", 74),
    ("PIC8.DAX", 92),
}

# Confirmed by on-picture self-identification, or by repeated named attribution
# on the same portrait. Shared comms PIC7#64 is intentionally unbound.
CONFIRMED_PORTRAITS = {
    "PIC9.DAX#62": "BUCK ROGERS",
    "PIC1.DAX#66": "CARLTON TURABIAN",
    "PIC6.DAX#91": "WILMA DEERING",
    "PIC4.DAX#59": "TUSKON",
    "PIC4.DAX#94": "ATHA",
    "PIC3.DAX#77": "TALON",
    "PIC3.DAX#58": "TALON",
    "PIC5.DAX#60": "LEANDER",
    "PIC5.DAX#61": "LEANDER",
    "PIC6.DAX#85": "MARAT",
    "PIC6.DAX#97": "SUN KING",
}

FACE_PORTRAITS = set(CONFIRMED_PORTRAITS)


def resolve_pic_archive(data_set: int, pic_id: int) -> Tuple[str, int]:
    if pic_id == 255:
        return ("CLEAR", 255)
    if pic_id >= 112:
        return (f"BIGPIC{data_set}.DAX", pic_id)
    if pic_id in (64, 105):
        return ("PIC7.DAX", pic_id)
    if pic_id in (72, 74, 92):
        return ("PIC8.DAX", pic_id)
    if pic_id == 62:
        return ("PIC9.DAX", pic_id)
    return (f"PIC{data_set}.DAX", pic_id)


def pic_key(archive: Optional[str], pic_id: Optional[int]) -> Optional[str]:
    if not archive or pic_id is None or archive == "CLEAR" or pic_id == 255:
        return None
    return f"{archive}#{pic_id}"


def imm(arg: Dict[str, Any]) -> Optional[int]:
    if arg.get("kind") in ("imm8", "imm16", "imm32"):
        return arg.get("val")
    return None


def line_text(insn: Dict[str, Any]) -> Tuple[Optional[str], str]:
    args = insn.get("args") or []
    if not args:
        return None, "empty"
    arg = args[0]
    if arg.get("kind") == "str_lit":
        return arg.get("text") or "", "literal"
    return None, arg.get("kind") or "unknown"


def canon_name(name: str) -> str:
    name = re.sub(r"\s+", " ", name.strip(" .,;:!'\"")).upper()
    return NAME_CANON.get(name, name)


def load_role_names() -> List[str]:
    monsters = json.loads(MONSTERS.read_text())
    names = []
    for monster in monsters:
        name = (monster.get("name") or "").strip().upper()
        if name:
            names.append(name)
    # Longest first so multi-word names win.
    return sorted(set(names), key=len, reverse=True)


def find_cast_mentions(text: str) -> List[str]:
    upper = text.upper()
    found = []
    for name in CAST_NAMES:
        if re.search(rf"\b{re.escape(name)}\b", upper):
            canon = canon_name(name)
            if canon not in found:
                found.append(canon)
    return found


def self_identified_name(text: str) -> Optional[str]:
    upper = text.upper()
    patterns = [
        r"\bI AM ([A-Z][A-Z .'-]{1,40}?)(?:[,.]| AND |$)",
        r"\bI'M ([A-Z][A-Z .'-]{1,40}?)(?:[,.]| AND |$)",
        r"\bMY NAME IS ([A-Z][A-Z .'-]{1,40}?)(?:[,.]|$)",
    ]
    for pat in patterns:
        match = re.search(pat, upper)
        if not match:
            continue
        raw = match.group(1).strip(" .,;:!'\"")
        # Reject non-name continuations.
        if raw.split()[0] in {"SURE", "ANXIOUS", "YOUR", "THE", "A", "AN", "NOT", "HERE"}:
            continue
        for name in CAST_NAMES:
            if raw.startswith(name) or name.startswith(raw):
                return canon_name(name)
        # Only accept a self-ID when it matches the known cast list.
        # Loose "I AM ..." / "I'M ..." matches otherwise catch ordinary speech.
    return None


def attributed_speaker(text: str) -> Optional[str]:
    upper = text.upper()
    mentions = find_cast_mentions(upper)
    verb_alt = "|".join(SPEECH_VERBS)
    for name in CAST_NAMES:
        if re.search(rf"\b{re.escape(name)}\b.{{0,40}}\b(?:{verb_alt})\b", upper):
            return canon_name(name)
        if re.search(rf"\b(?:{verb_alt})\b.{{0,20}}\b{re.escape(name)}\b", upper):
            return canon_name(name)
    if mentions and re.search(rf"\b(?:{verb_alt})\b", upper):
        return mentions[0]
    if re.search(r"\b(A VOICE|THE VOICE|HOLOGRAM)\b", upper) and (
        "'" in text or '"' in text or "INTONES" in upper or "SPEAKS" in upper
    ):
        return "HOLOGRAM"
    return None


def has_quote(text: str) -> bool:
    return "'" in text or '"' in text


def picture_kind(archive: Optional[str], pic_id: Optional[int], mode: Optional[int]) -> str:
    if not archive or archive == "CLEAR" or pic_id in (None, 255):
        return "none"
    if archive.startswith("BIGPIC") or (mode == 1 and pic_id is not None and pic_id >= 112):
        return "bigpic"
    key = pic_key(archive, pic_id)
    if (archive, pic_id) in HOLOGRAM_PICS:
        return "hologram"
    if key in FACE_PORTRAITS:
        return "portrait"
    if archive == "PIC7.DAX":
        return "shared_pic"
    return "scene_still"


def infer_speaker(
    text: str,
    picture: Optional[Dict[str, Any]],
    portrait_names: Dict[str, str],
) -> Dict[str, Any]:
    named = self_identified_name(text) or attributed_speaker(text)
    key = None
    kind = "none"
    if picture:
        key = pic_key(picture.get("archive"), picture.get("pic_id"))
        kind = picture.get("kind") or "none"

    if named:
        return {
            "speaker": named,
            "voice": "character" if named != "HOLOGRAM" else "hologram",
            "confidence": "high",
            "evidence": "self_id_or_attribution",
        }

    if has_quote(text) and key and key in portrait_names:
        return {
            "speaker": portrait_names[key],
            "voice": "character",
            "confidence": "medium",
            "evidence": "portrait_bound_quote",
        }

    if kind == "hologram" and (has_quote(text) or "HOLOGRAM" in text.upper() or "VOICE" in text.upper()):
        return {
            "speaker": "HOLOGRAM",
            "voice": "hologram",
            "confidence": "medium",
            "evidence": "hologram_picture",
        }

    if has_quote(text) and key and kind == "portrait":
        return {
            "speaker": f"PORTRAIT_{key}",
            "voice": "character",
            "confidence": "low",
            "evidence": "unbound_portrait_quote",
        }

    if has_quote(text):
        return {
            "speaker": "UNATTRIBUTED_QUOTE",
            "voice": "character",
            "confidence": "low",
            "evidence": "quote_without_portrait",
        }

    return {
        "speaker": "NARRATOR",
        "voice": "narrator",
        "confidence": "high",
        "evidence": "unquoted_narration",
    }


def current_picture_record(
    archive: Optional[str],
    pic_id: Optional[int],
    mode: Optional[int],
) -> Optional[Dict[str, Any]]:
    if not archive or archive == "CLEAR" or pic_id in (None, 255):
        return None
    return {
        "archive": archive,
        "pic_id": pic_id,
        "mode": mode,
        "kind": picture_kind(archive, pic_id, mode),
        "key": pic_key(archive, pic_id),
    }


def arg_word(arg: Dict[str, Any]) -> Optional[int]:
    if arg.get("word") is not None:
        return arg.get("word")
    return imm(arg)


def arg_mem(arg: Dict[str, Any]) -> Optional[int]:
    if arg.get("kind") in ("var8", "var16", "var32", "str_var"):
        return arg.get("addr")
    return None


def hex_addr(addr: Optional[int]) -> Optional[str]:
    if addr is None:
        return None
    return f"0x{addr:04X}"


def insn_map(block: Dict[str, Any]) -> Dict[int, Dict[str, Any]]:
    return {insn["addr"]: insn for insn in block.get("instructions") or []}


def next_addr(insn: Dict[str, Any]) -> int:
    return insn["addr"] + insn["size"]


def skip_target(insns: Dict[int, Dict[str, Any]], insn: Dict[str, Any]) -> int:
    nxt = next_addr(insn)
    skipped = insns.get(nxt)
    if not skipped:
        return nxt + 1
    return nxt + skipped["size"]


def entry_addrs(block: Dict[str, Any]) -> List[Tuple[str, int]]:
    entries = block.get("entryPoints") or {}
    out = []
    for name in ENTRY_NAMES:
        raw = entries.get(name)
        if not raw:
            continue
        out.append((name, int(raw, 16)))
    return out


def apply_picture_op(
    insn: Dict[str, Any],
    data_set: int,
    archive: Optional[str],
    pic_id: Optional[int],
    mode: Optional[int],
) -> Tuple[Optional[str], Optional[int], Optional[int], bool]:
    mnemonic = insn.get("mnemonic")
    args = insn.get("args") or []
    changed = False
    if mnemonic == "SET_MODE" and len(args) >= 2:
        mode = imm(args[0])
        pid = imm(args[1])
        if pid is None:
            archive, pic_id = "DYNAMIC", None
        else:
            archive, pic_id = resolve_pic_archive(data_set, pid)
        changed = True
    elif mnemonic == "PICTURE" and args:
        pid = imm(args[0])
        if pid is None:
            archive, pic_id = "DYNAMIC", None
        else:
            archive, pic_id = resolve_pic_archive(data_set, pid)
        changed = True
    return archive, pic_id, mode, changed


def picture_token(
    archive: Optional[str],
    pic_id: Optional[int],
    mode: Optional[int],
    load_addr: Optional[int],
) -> Tuple[Optional[str], Optional[int], Optional[int], Optional[int]]:
    return (archive, pic_id, mode, load_addr)


def walk_picture_states(
    block: Dict[str, Any],
) -> Dict[int, List[Dict[str, Any]]]:
    """Reach each instruction from every entry, tracking picture state."""
    data_set = block["dataSet"]
    insns = insn_map(block)
    hits: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
    seen_hits: Dict[int, set] = defaultdict(set)

    for entry_name, start in entry_addrs(block):
        stack = [
            (
                start,
                None,
                None,
                None,
                None,
                None,
                tuple(),
            )
        ]
        visited = set()
        steps = 0
        while stack and steps < 200000:
            steps += 1
            addr, archive, pic_id, mode, sprite_id, load_addr, calls = stack.pop()
            key = (addr, archive, pic_id, mode, sprite_id, load_addr, calls)
            if key in visited or addr not in insns:
                continue
            visited.add(key)
            insn = insns[addr]
            mnemonic = insn.get("mnemonic")
            args = insn.get("args") or []
            archive, pic_id, mode, changed = apply_picture_op(
                insn, data_set, archive, pic_id, mode
            )
            if changed:
                load_addr = addr
            if mnemonic == "SPRITE_START" and args:
                sprite_id = imm(args[0])

            hit_key = (entry_name, archive, pic_id, mode, sprite_id, load_addr)
            if hit_key not in seen_hits[addr]:
                seen_hits[addr].add(hit_key)
                hits[addr].append(
                    {
                        "entry": entry_name,
                        "archive": archive,
                        "pic_id": pic_id,
                        "mode": mode,
                        "sprite_id": sprite_id,
                        "load_addr": load_addr,
                    }
                )

            nxt = next_addr(insn)
            if mnemonic in STOP_OPS:
                continue
            if mnemonic == "RETURN":
                if calls:
                    stack.append(
                        (calls[-1], archive, pic_id, mode, sprite_id, load_addr, calls[:-1])
                    )
                continue
            if mnemonic == "GOTO" and args:
                target = arg_word(args[0])
                if target is not None:
                    stack.append(
                        (target, archive, pic_id, mode, sprite_id, load_addr, calls)
                    )
                continue
            if mnemonic == "GOSUB" and args:
                target = arg_word(args[0])
                if target is not None and len(calls) < 8 and nxt not in calls:
                    stack.append(
                        (
                            target,
                            archive,
                            pic_id,
                            mode,
                            sprite_id,
                            load_addr,
                            calls + (nxt,),
                        )
                    )
                continue
            if mnemonic in ("ON_GOTO", "ON_GOSUB") and len(args) >= 2:
                for target_arg in args[2:]:
                    target = arg_word(target_arg)
                    if target is None:
                        continue
                    if mnemonic == "ON_GOSUB" and (len(calls) >= 8 or nxt in calls):
                        continue
                    next_calls = calls + (nxt,) if mnemonic == "ON_GOSUB" else calls
                    stack.append(
                        (target, archive, pic_id, mode, sprite_id, load_addr, next_calls)
                    )
                stack.append((nxt, archive, pic_id, mode, sprite_id, load_addr, calls))
                continue
            if mnemonic in IF_OPS:
                stack.append((nxt, archive, pic_id, mode, sprite_id, load_addr, calls))
                stack.append(
                    (
                        skip_target(insns, insn),
                        archive,
                        pic_id,
                        mode,
                        sprite_id,
                        load_addr,
                        calls,
                    )
                )
                continue
            stack.append((nxt, archive, pic_id, mode, sprite_id, load_addr, calls))
    return hits


def geo_squares(maps: Dict[str, Any], data_set: int, geo_id: Optional[int], event_id: int) -> List[Dict[str, int]]:
    if geo_id is None:
        return []
    block = ((maps.get(f"dataset_{data_set}") or {}).get("geoBlocks") or {}).get(str(geo_id))
    if not block:
        return []
    squares = []
    for y, row in enumerate(block.get("grid") or []):
        for x, cell in enumerate(row):
            if (cell.get("event") or 0) & 63 == event_id:
                squares.append({"x": x, "y": y})
    return squares


def block_geo_id(block: Dict[str, Any]) -> Optional[int]:
    loads = (block.get("triggers") or {}).get("geoLoads") or []
    ids = [item.get("geoId") for item in loads if item.get("geoId") not in (None, 127)]
    if ids:
        return ids[0]
    return block.get("blockId")


def written_addrs(insn: Dict[str, Any]) -> List[int]:
    mnemonic = insn.get("mnemonic")
    args = insn.get("args") or []
    dests: List[Optional[int]] = []
    if mnemonic == "SAVE" and len(args) >= 2:
        dests.append(arg_mem(args[1]))
    elif mnemonic in {"AND", "OR", "ADD", "SUB", "MUL", "DIV"} and len(args) >= 3:
        dests.append(arg_mem(args[2]))
    elif mnemonic in {"RANDOM", "INPUT_NUMBER", "INPUT_STRING"} and len(args) >= 2:
        dests.append(arg_mem(args[1]))
    elif mnemonic in {"MENU", "ACTION_MENU", "LIST_MENU", "YES_NO"} and args:
        dests.append(arg_mem(args[0]))
    elif mnemonic == "LOAD_INDEXED" and len(args) >= 3:
        dests.append(arg_mem(args[2]))
    return [addr for addr in dests if addr is not None]


def detect_one_shot(insns: Dict[int, Dict[str, Any]], load_addr: int) -> Optional[Dict[str, Any]]:
    prior = [insns[addr] for addr in sorted(insns) if load_addr - 24 <= addr < load_addr]
    flag_addr = None
    mask = None
    for insn in prior:
        args = insn.get("args") or []
        if insn.get("mnemonic") == "AND" and len(args) >= 3:
            flag_addr = arg_mem(args[0])
            mask = imm(args[1])
        if insn.get("mnemonic") == "OR" and len(args) >= 3 and flag_addr is not None:
            if arg_mem(args[0]) == flag_addr and imm(args[1]) == mask and arg_mem(args[2]) == flag_addr:
                return {"flag_addr": hex_addr(flag_addr), "mask": mask}
    return None


def analyze_picture_loads(
    ecl_key: str,
    block: Dict[str, Any],
    maps: Dict[str, Any],
    line_ids_by_load: Dict[int, List[str]],
) -> List[Dict[str, Any]]:
    data_set = block["dataSet"]
    insns = insn_map(block)
    geo_id = block_geo_id(block)
    loads: Dict[int, Dict[str, Any]] = {}

    for entry_name, start in entry_addrs(block):
        # state: addr, calls, event_vars, event_id, facing, last_compare
        stack = [(start, tuple(), set(), None, None, None)]
        visited = set()
        steps = 0
        while stack and steps < 200000:
            steps += 1
            addr, calls, event_vars, event_id, facing, last_cmp = stack.pop()
            frozen_vars = tuple(sorted(event_vars))
            key = (addr, calls, frozen_vars, event_id, facing, last_cmp)
            if key in visited or addr not in insns:
                continue
            visited.add(key)
            insn = insns[addr]
            mnemonic = insn.get("mnemonic")
            args = insn.get("args") or []
            nxt = next_addr(insn)

            masked_event_write = False
            if mnemonic == "AND" and len(args) >= 3:
                src = arg_mem(args[0])
                mask = imm(args[1])
                dst = arg_mem(args[2])
                if src == MAP_EVENT_ADDR and mask == 63 and dst is not None:
                    event_vars = set(event_vars)
                    event_vars.add(dst)
                    masked_event_write = True
            if not masked_event_write:
                overwritten = [addr for addr in written_addrs(insn) if addr in event_vars]
                if overwritten:
                    event_vars = set(event_vars)
                    for addr in overwritten:
                        event_vars.discard(addr)

            if mnemonic in ("PICTURE", "SET_MODE"):
                archive, pic_id, mode, _ = apply_picture_op(insn, data_set, None, None, None)
                picture = current_picture_record(archive, pic_id, mode)
                record = loads.setdefault(
                    addr,
                    {
                        "id": f"PICLOAD_{ecl_key}_{addr:04X}",
                        "ecl": ecl_key,
                        "addr": hex_addr(addr),
                        "op": mnemonic,
                        "picture_key": None if picture is None else picture.get("key"),
                        "picture_kind": "none" if picture is None else picture.get("kind"),
                        "entry_vectors": [],
                        "map_events": [],
                        "map_event_exclusive": False,
                        "facing": [],
                        "facing_exclusive": False,
                        "_event_paths": 0,
                        "_open_event_paths": 0,
                        "_facing_paths": 0,
                        "_open_facing_paths": 0,
                        "geo_id": geo_id,
                        "squares": [],
                        "one_shot": detect_one_shot(insns, addr),
                        "line_ids": list(line_ids_by_load.get(addr) or []),
                    },
                )
                if entry_name not in record["entry_vectors"]:
                    record["entry_vectors"].append(entry_name)
                if event_id is None:
                    record["_open_event_paths"] += 1
                else:
                    record["_event_paths"] += 1
                    if event_id not in record["map_events"]:
                        record["map_events"].append(event_id)
                if facing is None:
                    record["_open_facing_paths"] += 1
                else:
                    record["_facing_paths"] += 1
                    if facing not in record["facing"]:
                        record["facing"].append(facing)

            if mnemonic == "COMPARE" and len(args) >= 2:
                left_mem, right_mem = arg_mem(args[0]), arg_mem(args[1])
                left_imm, right_imm = imm(args[0]), imm(args[1])
                last_cmp = None
                if left_mem in event_vars or left_mem == MAP_EVENT_ADDR:
                    if right_imm is not None:
                        last_cmp = ("event", right_imm)
                elif right_mem in event_vars or right_mem == MAP_EVENT_ADDR:
                    if left_imm is not None:
                        last_cmp = ("event", left_imm)
                elif left_mem == FACING_ADDR and right_imm is not None:
                    last_cmp = ("facing", right_imm)
                elif right_mem == FACING_ADDR and left_imm is not None:
                    last_cmp = ("facing", left_imm)
            elif mnemonic == "AND_COMPARE" and len(args) >= 4:
                last_cmp = (
                    "and",
                    arg_mem(args[0]),
                    imm(args[0]),
                    arg_mem(args[1]),
                    imm(args[1]),
                    arg_mem(args[2]),
                    imm(args[2]),
                    arg_mem(args[3]),
                    imm(args[3]),
                )

            def push(
                target: Optional[int],
                next_event: Optional[int],
                next_facing: Optional[int],
                next_calls: Tuple[int, ...] = calls,
                next_cmp: Any = None,
            ) -> None:
                if target is None:
                    return
                stack.append((target, next_calls, event_vars, next_event, next_facing, next_cmp))

            if mnemonic in STOP_OPS:
                continue
            if mnemonic == "RETURN":
                if calls:
                    push(calls[-1], event_id, facing, calls[:-1])
                continue
            if mnemonic == "GOTO" and args:
                push(arg_word(args[0]), event_id, facing)
                continue
            if mnemonic == "GOSUB" and args:
                if len(calls) < 8 and nxt not in calls:
                    push(arg_word(args[0]), event_id, facing, calls + (nxt,))
                continue
            if mnemonic in ("ON_GOTO", "ON_GOSUB") and len(args) >= 2:
                index_mem = arg_mem(args[0])
                targets = args[2:]
                if mnemonic == "ON_GOSUB" and (len(calls) >= 8 or nxt in calls):
                    push(nxt, event_id, facing)
                    continue
                next_calls = calls + (nxt,) if mnemonic == "ON_GOSUB" else calls
                if index_mem in event_vars or index_mem == MAP_EVENT_ADDR:
                    for index, target_arg in enumerate(targets):
                        push(arg_word(target_arg), index, facing, next_calls)
                else:
                    for target_arg in targets:
                        push(arg_word(target_arg), event_id, facing, next_calls)
                push(nxt, event_id, facing)
                continue
            if mnemonic in IF_OPS:
                true_event, false_event = event_id, event_id
                true_facing, false_facing = facing, facing
                if last_cmp and last_cmp[0] == "event":
                    value = last_cmp[1]
                    if mnemonic == "IF_EQ":
                        true_event, false_event = value, event_id
                    elif mnemonic == "IF_NE":
                        true_event, false_event = event_id, value
                elif last_cmp and last_cmp[0] == "facing":
                    value = last_cmp[1]
                    if mnemonic == "IF_EQ":
                        true_facing, false_facing = value, facing
                    elif mnemonic == "IF_NE":
                        true_facing, false_facing = facing, value
                elif last_cmp and last_cmp[0] == "and" and mnemonic in ("IF_EQ", "IF_NE"):
                    event_val = None
                    face_val = None
                    pairs = (
                        (last_cmp[1], last_cmp[2], last_cmp[3], last_cmp[4]),
                        (last_cmp[5], last_cmp[6], last_cmp[7], last_cmp[8]),
                    )
                    for left_mem, left_imm, right_mem, right_imm in pairs:
                        mem = left_mem or right_mem
                        imm_val = right_imm if left_mem is not None else left_imm
                        if mem in event_vars or mem == MAP_EVENT_ADDR:
                            event_val = imm_val
                        if mem == FACING_ADDR:
                            face_val = imm_val
                    if mnemonic == "IF_EQ":
                        if event_val is not None:
                            true_event = event_val
                        if face_val is not None:
                            true_facing = face_val
                    elif mnemonic == "IF_NE":
                        if event_val is not None:
                            false_event = event_val
                        if face_val is not None:
                            false_facing = face_val
                push(nxt, true_event, true_facing)
                push(skip_target(insns, insn), false_event, false_facing)
                continue
            carry_cmp = last_cmp if mnemonic in ("COMPARE", "AND_COMPARE") else None
            push(nxt, event_id, facing, calls, carry_cmp)

    records = []
    for addr in sorted(loads):
        record = loads[addr]
        record["map_events"] = sorted(record["map_events"])
        record["facing"] = sorted(record["facing"])
        record["map_event_exclusive"] = record["_event_paths"] > 0 and record["_open_event_paths"] == 0
        record["facing_exclusive"] = record["_facing_paths"] > 0 and record["_open_facing_paths"] == 0
        if not record["map_event_exclusive"]:
            record["map_events"] = []
        if not record["facing_exclusive"]:
            record["facing"] = []
        squares = []
        seen = set()
        for event_id in record["map_events"]:
            for square in geo_squares(maps, data_set, geo_id, event_id):
                key = (square["x"], square["y"])
                if key not in seen:
                    seen.add(key)
                    squares.append(square)
        record["squares"] = squares
        for private in ("_event_paths", "_open_event_paths", "_facing_paths", "_open_facing_paths"):
            record.pop(private, None)
        records.append(record)
    return records


def relationship_header() -> Dict[str, Any]:
    return {
        "related_files": RELATED_FILES,
        "join_keys": JOIN_KEYS,
    }


def extract() -> None:
    trees = json.loads(TREES.read_text())
    maps = json.loads(MAPS.read_text())
    manifest = json.loads(MANIFEST.read_text())
    role_names = load_role_names()

    raw_lines: List[Dict[str, Any]] = []
    picture_line_keys: Dict[str, List[int]] = defaultdict(list)
    picture_loads: List[Dict[str, Any]] = []

    for ecl_key in sorted(trees):
        block = trees[ecl_key]
        instructions = sorted(block.get("instructions") or [], key=lambda item: item["addr"])
        hits = walk_picture_states(block)

        for insn in instructions:
            mnemonic = insn.get("mnemonic")
            addr = insn["addr"]
            if mnemonic not in ("PRINT", "PRINT_CLEAR", "LOGBOOK"):
                continue

            states = hits.get(addr) or []
            picture_keys = []
            load_ids = []
            entries = []
            sprite_ids = []
            shown = []
            picture = None
            for state in states:
                candidate = current_picture_record(state["archive"], state["pic_id"], state["mode"])
                key = None if candidate is None else candidate.get("key")
                shown.append(key)
                if key and key not in picture_keys:
                    picture_keys.append(key)
                if state.get("load_addr") is not None and candidate is not None:
                    load_id = f"PICLOAD_{ecl_key}_{state['load_addr']:04X}"
                    if load_id not in load_ids:
                        load_ids.append(load_id)
                if state["entry"] not in entries:
                    entries.append(state["entry"])
                if state.get("sprite_id") is not None and state.get("sprite_id") not in sprite_ids:
                    sprite_ids.append(state["sprite_id"])
                if picture is None and candidate is not None:
                    picture = candidate
            unique_shown = []
            for key in shown:
                if key not in unique_shown:
                    unique_shown.append(key)
            # Keep a picture only when every reaching path shows the same still.
            if len(unique_shown) != 1 or unique_shown[0] is None:
                picture = None
            text, text_kind = line_text(insn)
            record = {
                "id": f"{ecl_key}_{addr:04X}",
                "ecl": ecl_key,
                "addr": f"0x{addr:04X}",
                "op": mnemonic,
                "text_kind": text_kind,
                "text": text,
                "picture": picture,
                "picture_keys": picture_keys,
                "picture_load_id": None if picture is None or len(load_ids) != 1 else load_ids[0],
                "picture_load_ids": load_ids,
                "entry_vectors": entries,
                "sprite_id": sprite_ids[0] if len(sprite_ids) == 1 else None,
                "word_count": len((text or "").split()),
            }
            raw_lines.append(record)
            if picture and picture.get("key") and text:
                picture_line_keys[picture["key"]].append(len(raw_lines) - 1)

        picture_loads.extend(
            analyze_picture_loads(ecl_key, block, maps, {})
        )

    # Bind face portraits from self-id / attribution only. Shared comms stay unbound.
    portrait_names: Dict[str, str] = dict(CONFIRMED_PORTRAITS)
    portrait_votes: Dict[str, Counter] = defaultdict(Counter)
    for key, indexes in picture_line_keys.items():
        if key not in FACE_PORTRAITS:
            continue
        for idx in indexes:
            text = raw_lines[idx].get("text") or ""
            named = self_identified_name(text) or attributed_speaker(text)
            if named and named != "HOLOGRAM":
                portrait_votes[key][named] += 1
    for key, votes in portrait_votes.items():
        if votes and key not in portrait_names:
            portrait_names[key] = votes.most_common(1)[0][0]

    for record in raw_lines:
        text = record.get("text")
        if record["op"] == "LOGBOOK":
            inferred = {
                "speaker": "LOGBOOK",
                "voice": "logbook",
                "confidence": "high",
                "evidence": "logbook_op",
            }
        elif not text:
            inferred = {
                "speaker": "DYNAMIC_OR_EMPTY",
                "voice": "unknown",
                "confidence": "low",
                "evidence": record["text_kind"],
            }
        else:
            inferred = infer_speaker(text, record.get("picture"), portrait_names)
        record.update(inferred)

    # Second pass: unpictured quotes often follow a narrator attribution line.
    for idx, record in enumerate(raw_lines):
        if record.get("speaker") != "UNATTRIBUTED_QUOTE":
            continue
        for back in range(1, 4):
            if idx - back < 0:
                break
            prev = raw_lines[idx - back]
            if prev["ecl"] != record["ecl"]:
                break
            prev_text = prev.get("text") or ""
            named = attributed_speaker(prev_text)
            if not named and prev.get("voice") == "character":
                named = prev.get("speaker")
            if named and named not in {"UNATTRIBUTED_QUOTE", "NARRATOR", "HOLOGRAM", "DYNAMIC_OR_EMPTY"}:
                record["speaker"] = named
                record["voice"] = "character"
                record["confidence"] = "medium"
                record["evidence"] = "nearby_attribution"
                break

    lines: List[Dict[str, Any]] = []
    speaker_counts: Counter = Counter()
    voice_counts: Counter = Counter()
    for record in raw_lines:
        speaker_counts[record["speaker"]] += 1
        voice_counts[record["voice"]] += 1
        lines.append(record)

    # Beats: contiguous runs split on picture change or speaker/voice change.
    beats: List[Dict[str, Any]] = []
    current: Optional[Dict[str, Any]] = None

    def close_beat() -> None:
        nonlocal current
        if current is None:
            return
        current["line_count"] = len(current["line_ids"])
        current["word_count"] = sum(
            next(line["word_count"] for line in lines if line["id"] == lid)
            for lid in current["line_ids"]
        )
        beats.append(current)
        current = None

    for line in lines:
        if line["op"] == "LOGBOOK":
            continue
        picture = line.get("picture") or {}
        picture_key = picture.get("key")
        speaker = line["speaker"]
        voice = line["voice"]
        start_new = (
            current is None
            or current["ecl"] != line["ecl"]
            or current.get("picture_key") != picture_key
            or current.get("speaker") != speaker
            or current.get("voice") != voice
        )
        if start_new:
            close_beat()
            kind = picture.get("kind") or "none"
            cinematic = kind in {"bigpic", "portrait", "scene_still", "hologram", "shared_pic"}
            current = {
                "id": f"BEAT_{line['ecl']}_{line['addr'][2:]}",
                "ecl": line["ecl"],
                "start_addr": line["addr"],
                "end_addr": line["addr"],
                "picture_key": picture_key,
                "picture_kind": kind,
                "speaker": speaker,
                "voice": voice,
                "cutscene_candidate": cinematic,
                "line_ids": [],
            }
        current["end_addr"] = line["addr"]
        current["line_ids"].append(line["id"])
    close_beat()

    manifest_index = []
    for entry in manifest.get("cutscenes") or []:
        trigger = entry.get("trigger") or {}
        manifest_index.append(
            {
                "id": entry.get("id"),
                "ecl": trigger.get("ecl"),
                "addr": trigger.get("addr"),
                "dax_asset": trigger.get("dax_asset"),
            }
        )

    speakers = []
    by_speaker: Dict[str, List[str]] = defaultdict(list)
    for line in lines:
        by_speaker[line["speaker"]].append(line["id"])
    for speaker, ids in sorted(by_speaker.items(), key=lambda item: (-len(item[1]), item[0])):
        voices = Counter(line["voice"] for line in lines if line["speaker"] == speaker)
        speakers.append(
            {
                "speaker": speaker,
                "line_count": len(ids),
                "voices": dict(voices),
                "line_ids": ids,
            }
        )

    candidates = [beat for beat in beats if beat["cutscene_candidate"]]

    # Picture sequences: one entry each time the displayed picture changes.
    sequences: List[Dict[str, Any]] = []
    seq: Optional[Dict[str, Any]] = None
    for line in lines:
        if line["op"] == "LOGBOOK":
            continue
        picture = line.get("picture") or {}
        picture_key = picture.get("key")
        if (
            seq is None
            or seq["ecl"] != line["ecl"]
            or seq.get("picture_key") != picture_key
        ):
            if seq is not None:
                sequences.append(seq)
            seq = {
                "id": f"PICSEQ_{line['ecl']}_{line['addr'][2:]}",
                "ecl": line["ecl"],
                "start_addr": line["addr"],
                "end_addr": line["addr"],
                "picture_key": picture_key,
                "picture_kind": picture.get("kind") or "none",
                "speakers": [],
                "voices": [],
                "line_ids": [],
                "cutscene_candidate": (picture.get("kind") or "none")
                in {"bigpic", "portrait", "scene_still", "hologram", "shared_pic"},
            }
        seq["end_addr"] = line["addr"]
        seq["line_ids"].append(line["id"])
        if line["speaker"] not in seq["speakers"]:
            seq["speakers"].append(line["speaker"])
        if line["voice"] not in seq["voices"]:
            seq["voices"].append(line["voice"])
    if seq is not None:
        sequences.append(seq)
    for item in sequences:
        item["line_count"] = len(item["line_ids"])
        item["speaker_change_count"] = max(0, len(item["speakers"]) - 1)
    picture_changes = 0
    voice_changes = 0
    prev = None
    for beat in beats:
        if prev and prev["ecl"] == beat["ecl"]:
            if prev.get("picture_key") != beat.get("picture_key"):
                picture_changes += 1
            if prev.get("voice") != beat.get("voice") or prev.get("speaker") != beat.get("speaker"):
                voice_changes += 1
        prev = beat

    lines_by_load: Dict[str, List[str]] = defaultdict(list)
    conditional_by_load: Dict[str, List[str]] = defaultdict(list)
    for line in lines:
        for load_id in line.get("picture_load_ids") or []:
            if line.get("picture"):
                if line["id"] not in lines_by_load[load_id]:
                    lines_by_load[load_id].append(line["id"])
            elif line["id"] not in conditional_by_load[load_id]:
                conditional_by_load[load_id].append(line["id"])
    for load in picture_loads:
        load["line_ids"] = lines_by_load.get(load["id"], [])
        load["conditional_line_ids"] = conditional_by_load.get(load["id"], [])

    unbound = []
    for key in sorted(FACE_PORTRAITS):
        if key in portrait_names:
            continue
        unbound.append(
            {
                "picture_key": key,
                "load_ids": [item["id"] for item in picture_loads if item.get("picture_key") == key],
                "line_ids": [
                    line["id"]
                    for line in lines
                    if (line.get("picture") or {}).get("key") == key
                ],
            }
        )

    header = relationship_header()
    OUT_LINES.write_text(
        json.dumps(
            {
                "schema_version": SCHEMA_VERSION,
                **header,
                "notes": [
                    "Each line id joins to speakers.json and cutscene_beats.json.",
                    "picture is the picture loaded on the ECL control-flow path that reaches the line.",
                    "picture is null when reaching paths disagree; picture_keys then lists every picture seen.",
                    "conditional_line_ids on a picture load are lines that can show that still on some paths only.",
                    "A picture does not carry across EXIT or CLEAR_EXIT into a later handler.",
                    "picture_load_id joins to cutscene_beats.picture_loads[].id.",
                ],
                "line_count": len(lines),
                "lines": lines,
            },
            indent=2,
        )
        + "\n"
    )
    OUT_SPEAKERS.write_text(
        json.dumps(
            {
                "schema_version": SCHEMA_VERSION,
                **header,
                "notes": [
                    "SET_SPEAKER opcode 0x1D is unused by shipped scripts.",
                    "Speakers are inferred from self-identification, attribution, portrait binding, and quote/narration shape.",
                    "PORTRAIT_* speakers are quoted lines under an unbound picture.",
                    "line_ids join to dialogue_lines.lines[].id.",
                    "portrait_bindings keys are picture keys used by dialogue_lines and cutscene_beats.",
                ],
                "portrait_bindings": portrait_names,
                "unbound_face_portraits": unbound,
                "speaker_count": len(speakers),
                "speakers": speakers,
            },
            indent=2,
        )
        + "\n"
    )
    OUT_BEATS.write_text(
        json.dumps(
            {
                "schema_version": SCHEMA_VERSION,
                **header,
                "notes": [
                    "Beats group dialogue_lines in address order and split on picture or speaker/voice change.",
                    "Picture tags come from ECL control flow, not from a linear address walk.",
                    "Each ECL entry vector starts with no picture loaded by that invocation.",
                    "In dungeon mode the adventure loop frees the picture on the next turn before lookOrStep.",
                    "picture_loads records the PICTURE or SET_MODE that changes the displayed still, plus map-event squares when the path is gated on the current square event.",
                    "picture_loads[].line_ids are lines that always show that still; conditional_line_ids can show it on some paths only.",
                    "lookOrStep dispatch that ANDs 0xC04F with 63 and ON_GOTOs is a map-event table even when event_trees mapEventChecks is empty.",
                    "cutscene_candidate marks beats that show a picture, hologram, or bigpic.",
                    "line_ids join to dialogue_lines.lines[].id.",
                ],
                "beat_count": len(beats),
                "cutscene_candidate_count": len(candidates),
                "picture_change_count": picture_changes,
                "voice_change_count": voice_changes,
                "manifest_entries": manifest_index,
                "picture_load_count": len(picture_loads),
                "picture_loads": picture_loads,
                "unbound_face_portraits": unbound,
                "picture_sequence_count": len(sequences),
                "picture_sequence_candidates": sum(1 for item in sequences if item["cutscene_candidate"]),
                "picture_sequences": sequences,
                "beats": beats,
            },
            indent=2,
        )
        + "\n"
    )

    print(f"lines {len(lines)}")
    print(f"literal_lines {sum(1 for line in lines if line['text_kind']=='literal' and line.get('text'))}")
    print(f"dynamic_or_empty {sum(1 for line in lines if line['speaker']=='DYNAMIC_OR_EMPTY')}")
    print(f"speakers {len(speakers)}")
    print(f"voice_counts {dict(voice_counts)}")
    print(f"narrator_lines {speaker_counts.get('NARRATOR', 0)}")
    print(f"portrait_bindings {len(portrait_names)}")
    print(f"beats {len(beats)}")
    print(f"cutscene_candidates {len(candidates)}")
    print(f"picture_changes {picture_changes}")
    print(f"voice_changes {voice_changes}")
    print(f"picture_loads {len(picture_loads)}")
    print(f"picture_sequences {len(sequences)}")
    print(f"picture_sequence_candidates {sum(1 for item in sequences if item['cutscene_candidate'])}")
    print(f"manifest_entries {len(manifest_index)}")
    print(f"role_name_catalog {len(role_names)}")
    print("top_speakers")
    for speaker, count in speaker_counts.most_common(20):
        print(f"  {speaker} {count}")
    print("wrote", OUT_LINES)
    print("wrote", OUT_SPEAKERS)
    print("wrote", OUT_BEATS)


if __name__ == "__main__":
    extract()
