#!/usr/bin/env python3
"""
Extract all original DOS dungeon encounter animations per OG_DUNGEON_ANIMATIONS.md:

1. Decodes all 35 SPRIT{1..6}.DAX blocks (3 distance cels: frame 2=far, 1=mid, 0=close)
   with proper XOR-delta decoding against base frame and color 0 <-> 0x0D swap
   (sprite_view) so color 0 is transparent. Computes perceptual/exact hashes so
   identical corridor figures across datasets share a single canonical OVA sprite ID.
2. Decodes ALL frames (properly XORed against base) + loop_start + delays (tenths of sec)
   for all 12 multi-frame PIC*.DAX animations (including the 4 SPRITE_START close-ups
   PIC1#32, PIC2#67, PIC5#83, PIC5#84 and dynamic PIC6#87).
3. Parses all 167 SPRITE_START + 44 SPRITE_ADVANCE + DELAY encounter flows from
   data/parsed/event_trees.json and maps.json into data/parsed/dungeon_encounters.json
   and data/parsed/pic_animations.json (counts/IDs only; no story text printed).
"""
from __future__ import annotations

import hashlib
import json
import struct
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from PIL import Image, ImageDraw

from scripts.parse_dax import read_dax_archive

ROOT = Path(__file__).resolve().parents[1]
GAME_DIR = ROOT / "game_data" / "unpacked" / "DOOMSDAY"
TREES_JSON = ROOT / "data" / "parsed" / "event_trees.json"
MAPS_JSON = ROOT / "data" / "parsed" / "maps.json"
OUT_ENCOUNTERS = ROOT / "data" / "parsed" / "dungeon_encounters.json"
OUT_PIC_ANIMS = ROOT / "data" / "parsed" / "pic_animations.json"
PUBLIC_OG_FRAMES = ROOT / "public" / "hd_assets" / "og_anim_frames"
SCRATCH_DIR = Path(
    "/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9/scratch/dungeon_anims"
)

EGA16 = [
    (0, 0, 0),
    (0, 0, 170),
    (0, 170, 0),
    (0, 170, 170),
    (170, 0, 0),
    (170, 0, 170),
    (170, 85, 0),
    (170, 170, 170),
    (85, 85, 85),
    (85, 85, 255),
    (85, 255, 85),
    (85, 255, 255),
    (255, 85, 85),
    (255, 85, 255),
    (255, 255, 85),
    (255, 255, 255),
]

SPRIT_BLOCKS: Dict[int, List[int]] = {
    1: [32],
    2: [11, 26, 30],
    3: [7, 13, 14, 17, 18, 19, 28, 30, 31, 32],
    4: [0, 4, 5, 6, 16, 24, 30, 32],
    5: [1, 22, 28, 30, 33, 34, 35, 36],
    6: [7, 24, 28, 30, 32],
}

MULTIFRAME_PICS: List[Tuple[str, int]] = [
    ("PIC1.DAX", 32),
    ("PIC1.DAX", 65),
    ("PIC2.DAX", 67),
    ("PIC2.DAX", 68),
    ("PIC3.DAX", 58),
    ("PIC3.DAX", 76),
    ("PIC3.DAX", 77),
    ("PIC5.DAX", 83),
    ("PIC5.DAX", 84),
    ("PIC6.DAX", 86),
    ("PIC6.DAX", 87),
    ("PIC6.DAX", 93),
]

ENTRY_NAMES = ("init", "preInput", "lookOrStep", "move", "rest")
MAP_EVENT_ADDR = 0xC04F
FACING_ADDR = 0xC04D
STOP_OPS = {"EXIT", "CLEAR_EXIT", "LOAD_ECL"}
IF_OPS = {"IF_EQ", "IF_NE", "IF_LT", "IF_GT", "IF_LE", "IF_GE"}


def scale6(v: int) -> int:
    return (v << 2) | (v >> 4)


def unpack_frame(src: bytes) -> bytes:
    out = bytearray()
    i = 0
    n = len(src)
    while i < n:
        c = src[i]
        if c < 0x80:
            out.extend(src[i + 1 : i + 2 + c])
            i += c + 2
        else:
            out.extend([src[i + 1]] * (0x101 - c))
            i += 2
    return bytes(out)


def decode_anim_full(raw: bytes, is_sprite: bool = False) -> Dict[str, Any]:
    """Decode all XOR-delta frames of a PIC*.DAX or SPRIT*.DAX animated record."""
    pal = [(0, 0, 0)] * 256
    for i, rgb in enumerate(EGA16):
        pal[i] = rgb

    height, w_bytes, _x, _y = struct.unpack_from("<HHHH", raw, 0)
    width = w_bytes * 8
    nframes = min(raw[8], 8) + 1
    first = raw[9]
    count = raw[10]
    p = 11
    for i in range(count):
        r, g, b = raw[p + 3 * i], raw[p + 3 * i + 1], raw[p + 3 * i + 2]
        pal[first + i] = (scale6(r), scale6(g), scale6(b))
    p += 3 * count + (count // 2) + 4
    base_idx = raw[p]
    loop_start = raw[p + 1]
    p += 2

    sizes: List[int] = []
    delays: List[int] = []
    for _ in range(nframes):
        sz = struct.unpack_from("<H", raw, p)[0]
        delays.append(raw[p + 2])
        sizes.append(sz)
        p += 3

    plain: List[bytes] = []
    for sz in sizes:
        plain.append(unpack_frame(raw[p : p + sz]))
        p += sz

    base = plain[base_idx]
    frames_idx: List[bytes] = []
    for k, buf in enumerate(plain):
        if k != base_idx:
            buf = bytes(a ^ b for a, b in zip(buf, base))
        if is_sprite:
            # sprite_view: swap 0 and 0x0D so color 0 is transparent
            buf = bytes(0x0D if v == 0 else (0 if v == 0x0D else v) for v in buf)
        frames_idx.append(buf)

    images: List[Image.Image] = []
    for buf in frames_idx:
        if is_sprite:
            im = Image.new("RGBA", (width, height))
            im.putdata([(0, 0, 0, 0) if b == 0 else (*pal[b], 255) for b in buf])
        else:
            im = Image.new("RGB", (width, height))
            im.putdata([pal[b] for b in buf])
        images.append(im)

    return {
        "width": width,
        "height": height,
        "nframes": nframes,
        "base": base_idx,
        "loop_start": loop_start,
        "delays": delays,
        "frames_idx": frames_idx,
        "images": images,
    }


def resolve_pic_key(data_set: int, pic_id: Optional[int]) -> Optional[str]:
    if pic_id is None or pic_id == 255:
        return None
    if pic_id >= 112:
        return f"BIGPIC{data_set}.DAX#{pic_id}"
    if pic_id in (64, 105):
        return f"PIC7.DAX#{pic_id}"
    if pic_id in (72, 74, 92):
        return f"PIC8.DAX#{pic_id}"
    if pic_id == 62:
        return "PIC9.DAX#62"
    return f"PIC{data_set}.DAX#{pic_id}"


def imm(arg: Dict[str, Any]) -> Optional[int]:
    if arg.get("kind") in ("imm8", "imm16", "imm32"):
        return arg.get("val")
    return None


def arg_word(arg: Dict[str, Any]) -> Optional[int]:
    if arg.get("word") is not None:
        return arg.get("word")
    return imm(arg)


def arg_mem(arg: Dict[str, Any]) -> Optional[int]:
    if arg.get("kind") in ("var8", "var16", "var32", "str_var"):
        return arg.get("addr")
    return None


def block_geo_id(block: Dict[str, Any]) -> Optional[int]:
    loads = (block.get("triggers") or {}).get("geoLoads") or []
    ids = [item.get("geoId") for item in loads if item.get("geoId") not in (None, 127)]
    if ids:
        return ids[0]
    return block.get("blockId")


def geo_squares(maps: Dict[str, Any], data_set: int, geo_id: Optional[int], event_id: int) -> List[Dict[str, int]]:
    if geo_id is None:
        return []
    block = ((maps.get(f"dataset_{data_set}") or {}).get("geoBlocks") or {}).get(str(geo_id))
    if not block:
        return []
    squares = []
    for y, row in enumerate(block.get("grid") or []):
        for x, cell in enumerate(row):
            if ((cell.get("event") or 0) & 63) == event_id:
                squares.append({"x": x, "y": y})
    return squares


def written_addrs(insn: Dict[str, Any]) -> List[int]:
    m = insn.get("mnemonic")
    args = insn.get("args") or []
    dests: List[Optional[int]] = []
    if m == "SAVE" and len(args) >= 2:
        dests.append(arg_mem(args[1]))
    elif m in {"AND", "OR", "ADD", "SUB", "MUL", "DIV"} and len(args) >= 3:
        dests.append(arg_mem(args[2]))
    elif m in {"RANDOM", "INPUT_NUMBER", "INPUT_STRING"} and len(args) >= 2:
        dests.append(arg_mem(args[1]))
    elif m in {"MENU", "ACTION_MENU", "LIST_MENU", "YES_NO"} and args:
        dests.append(arg_mem(args[0]))
    elif m == "LOAD_INDEXED" and len(args) >= 3:
        dests.append(arg_mem(args[2]))
    return [a for a in dests if a is not None]


def trace_advances_after(insns: Dict[int, Dict[str, Any]], start_addr: int) -> Tuple[int, int]:
    """Count max SPRITE_ADVANCE steps and DELAY ops reachable after a SPRITE_START
    before another SPRITE_START, EXIT/CLEAR_EXIT/LOAD_ECL, or COMBAT."""
    start_insn = insns.get(start_addr)
    if not start_insn:
        return 0, 0
    first_next = start_insn["addr"] + start_insn["size"]
    best_adv = 0
    best_delay = 0
    stack: List[Tuple[int, int, int, Tuple[int, ...]]] = [(first_next, 0, 0, ())]
    seen = set()
    steps = 0
    while stack and steps < 20000:
        steps += 1
        addr, adv, dly, calls = stack.pop()
        if (addr, adv, len(calls)) in seen or addr not in insns:
            continue
        seen.add((addr, adv, len(calls)))
        insn = insns[addr]
        m = insn.get("mnemonic")
        args = insn.get("args") or []
        nxt = addr + insn["size"]

        if m == "SPRITE_START" or m in STOP_OPS or m in {"COMBAT", "SOLO_COMBAT"}:
            if adv > best_adv or (adv == best_adv and dly > best_delay):
                best_adv, best_delay = adv, dly
            continue
        if m == "SPRITE_ADVANCE":
            adv += 1
            if adv > best_adv or (adv == best_adv and dly > best_delay):
                best_adv, best_delay = adv, dly
        elif m == "DELAY":
            dly += 1

        if m == "RETURN":
            if calls:
                stack.append((calls[-1], adv, dly, calls[:-1]))
            continue
        if m == "GOTO" and args:
            t = arg_word(args[0])
            if t is not None:
                stack.append((t, adv, dly, calls))
            continue
        if m == "GOSUB" and args:
            t = arg_word(args[0])
            if t is not None and len(calls) < 6 and nxt not in calls:
                stack.append((t, adv, dly, calls + (nxt,)))
            continue
        if m in ("ON_GOTO", "ON_GOSUB") and len(args) >= 2:
            nc = calls + (nxt,) if m == "ON_GOSUB" and len(calls) < 6 and nxt not in calls else calls
            for ta in args[2:]:
                t = arg_word(ta)
                if t is not None:
                    stack.append((t, adv, dly, nc))
            stack.append((nxt, adv, dly, calls))
            continue
        if m in IF_OPS:
            skipped = insns.get(nxt)
            skip_t = (nxt + skipped["size"]) if skipped else nxt + 1
            stack.append((nxt, adv, dly, calls))
            stack.append((skip_t, adv, dly, calls))
            continue
        stack.append((nxt, adv, dly, calls))
    return best_adv, best_delay


def extract_sprite_starts(
    trees: Dict[str, Any], maps: Dict[str, Any], sprite_canon: Dict[str, str]
) -> List[Dict[str, Any]]:
    records: List[Dict[str, Any]] = []
    for ecl_key in sorted(trees):
        block = trees[ecl_key]
        data_set = block["dataSet"]
        geo_id = block_geo_id(block)
        insns = {i["addr"]: i for i in block.get("instructions") or []}
        entries = block.get("entryPoints") or {}
        found: Dict[int, Dict[str, Any]] = {}

        for entry_name in ENTRY_NAMES:
            raw_start = entries.get(entry_name)
            if not raw_start:
                continue
            start = int(raw_start, 16)
            stack = [(start, tuple(), set(), None, None, None)]
            visited = set()
            steps = 0
            while stack and steps < 180000:
                steps += 1
                addr, calls, event_vars, event_id, facing, last_cmp = stack.pop()
                key = (addr, calls, tuple(sorted(event_vars)), event_id, facing, last_cmp)
                if key in visited or addr not in insns:
                    continue
                visited.add(key)
                insn = insns[addr]
                m = insn.get("mnemonic")
                args = insn.get("args") or []
                nxt = addr + insn["size"]

                masked = False
                if m == "AND" and len(args) >= 3:
                    if arg_mem(args[0]) == MAP_EVENT_ADDR and imm(args[1]) == 63:
                        dst = arg_mem(args[2])
                        if dst is not None:
                            event_vars = set(event_vars) | {dst}
                            masked = True
                if not masked:
                    ow = [a for a in written_addrs(insn) if a in event_vars]
                    if ow:
                        event_vars = set(event_vars) - set(ow)

                if m == "SPRITE_START":
                    sp_id = imm(args[0]) if len(args) > 0 else None
                    max_dist = imm(args[1]) if len(args) > 1 else None
                    pic_id = imm(args[2]) if len(args) > 2 else None
                    approach_mask = imm(args[3]) if len(args) > 3 else None
                    sprite_key = f"SPRIT{data_set}.DAX#{sp_id}" if sp_id is not None else None
                    closeup_pic = resolve_pic_key(data_set, pic_id)
                    adv_steps, delay_ops = trace_advances_after(insns, addr)

                    rec = found.setdefault(
                        addr,
                        {
                            "id": f"SPR_{ecl_key}_{addr:04X}",
                            "ecl": ecl_key,
                            "data_set": data_set,
                            "geo_id": geo_id,
                            "addr": f"0x{addr:04X}",
                            "sprite_id": sp_id,
                            "sprite_key": sprite_key,
                            "canonical_sprite": sprite_canon.get(sprite_key or "", None),
                            "max_dist": max_dist,
                            "closeup_pic_id": pic_id,
                            "closeup_pic_key": closeup_pic,
                            "approach_mask": approach_mask,
                            "advance_steps": adv_steps,
                            "delay_ops": delay_ops,
                            "entry_vectors": [],
                            "map_events": [],
                            "facing": [],
                            "_ev_paths": 0,
                            "_open_ev_paths": 0,
                            "_fc_paths": 0,
                            "_open_fc_paths": 0,
                        },
                    )
                    if entry_name not in rec["entry_vectors"]:
                        rec["entry_vectors"].append(entry_name)
                    if event_id is None:
                        rec["_open_ev_paths"] += 1
                    else:
                        rec["_ev_paths"] += 1
                        if event_id not in rec["map_events"]:
                            rec["map_events"].append(event_id)
                    if facing is None:
                        rec["_open_fc_paths"] += 1
                    else:
                        rec["_fc_paths"] += 1
                        if facing not in rec["facing"]:
                            rec["facing"].append(facing)

                if m == "COMPARE" and len(args) >= 2:
                    lm, rm = arg_mem(args[0]), arg_mem(args[1])
                    li, ri = imm(args[0]), imm(args[1])
                    last_cmp = None
                    if (lm in event_vars or lm == MAP_EVENT_ADDR) and ri is not None:
                        last_cmp = ("event", ri)
                    elif (rm in event_vars or rm == MAP_EVENT_ADDR) and li is not None:
                        last_cmp = ("event", li)
                    elif lm == FACING_ADDR and ri is not None:
                        last_cmp = ("facing", ri)
                    elif rm == FACING_ADDR and li is not None:
                        last_cmp = ("facing", li)
                elif m == "AND_COMPARE" and len(args) >= 4:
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

                def push(t: Optional[int], ev: Optional[int], fc: Optional[int], c=calls, cmp=None):
                    if t is not None:
                        stack.append((t, c, event_vars, ev, fc, cmp))

                if m in STOP_OPS:
                    continue
                if m == "RETURN":
                    if calls:
                        push(calls[-1], event_id, facing, calls[:-1])
                    continue
                if m == "GOTO" and args:
                    push(arg_word(args[0]), event_id, facing)
                    continue
                if m == "GOSUB" and args:
                    if len(calls) < 8 and nxt not in calls:
                        push(arg_word(args[0]), event_id, facing, calls + (nxt,))
                    continue
                if m in ("ON_GOTO", "ON_GOSUB") and len(args) >= 2:
                    idx_mem = arg_mem(args[0])
                    targets = args[2:]
                    if m == "ON_GOSUB" and (len(calls) >= 8 or nxt in calls):
                        push(nxt, event_id, facing)
                        continue
                    nc = calls + (nxt,) if m == "ON_GOSUB" else calls
                    if idx_mem in event_vars or idx_mem == MAP_EVENT_ADDR:
                        for i, ta in enumerate(targets):
                            push(arg_word(ta), i, facing, nc)
                    else:
                        for ta in targets:
                            push(arg_word(ta), event_id, facing, nc)
                    push(nxt, event_id, facing)
                    continue
                if m in IF_OPS:
                    te, fe = event_id, event_id
                    tf, ff = facing, facing
                    if last_cmp and last_cmp[0] == "event":
                        v = last_cmp[1]
                        if m == "IF_EQ":
                            te = v
                        elif m == "IF_NE":
                            fe = v
                    elif last_cmp and last_cmp[0] == "facing":
                        v = last_cmp[1]
                        if m == "IF_EQ":
                            tf = v
                        elif m == "IF_NE":
                            ff = v
                    elif last_cmp and last_cmp[0] == "and" and m in ("IF_EQ", "IF_NE"):
                        ev_v = fc_v = None
                        for lm, li, rm, ri in (
                            (last_cmp[1], last_cmp[2], last_cmp[3], last_cmp[4]),
                            (last_cmp[5], last_cmp[6], last_cmp[7], last_cmp[8]),
                        ):
                            mem = lm or rm
                            iv = ri if lm is not None else li
                            if mem in event_vars or mem == MAP_EVENT_ADDR:
                                ev_v = iv
                            if mem == FACING_ADDR:
                                fc_v = iv
                        if m == "IF_EQ":
                            if ev_v is not None:
                                te = ev_v
                            if fc_v is not None:
                                tf = fc_v
                        else:
                            if ev_v is not None:
                                fe = ev_v
                            if fc_v is not None:
                                ff = fc_v
                    skipped = insns.get(nxt)
                    skip_t = (nxt + skipped["size"]) if skipped else nxt + 1
                    push(nxt, te, tf)
                    push(skip_t, fe, ff)
                    continue
                push(nxt, event_id, facing, calls, last_cmp if m in ("COMPARE", "AND_COMPARE") else None)

        for addr in sorted(found):
            rec = found[addr]
            rec["map_events"] = sorted(rec["map_events"])
            rec["facing"] = sorted(rec["facing"])
            ev_excl = rec["_ev_paths"] > 0 and rec["_open_ev_paths"] == 0
            fc_excl = rec["_fc_paths"] > 0 and rec["_open_fc_paths"] == 0
            if not ev_excl:
                rec["map_events"] = []
            if not fc_excl:
                rec["facing"] = []
            squares = []
            seen_sq = set()
            for eid in rec["map_events"]:
                for sq in geo_squares(maps, data_set, geo_id, eid):
                    if (sq["x"], sq["y"]) not in seen_sq:
                        seen_sq.add((sq["x"], sq["y"]))
                        squares.append(sq)
            rec["squares"] = squares
            for priv in ("_ev_paths", "_open_ev_paths", "_fc_paths", "_open_fc_paths"):
                rec.pop(priv, None)
            records.append(rec)
    return records


def main() -> None:
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
    (SCRATCH_DIR / "sprites").mkdir(exist_ok=True)
    (SCRATCH_DIR / "pics").mkdir(exist_ok=True)
    PUBLIC_OG_FRAMES.mkdir(parents=True, exist_ok=True)

    # 1. Decode all 35 SPRIT blocks and group identical pixel art
    hash_to_canon: Dict[str, str] = {}
    canon_info: Dict[str, Dict[str, Any]] = {}
    sprite_to_canon: Dict[str, str] = {}

    for ds, ids in sorted(SPRIT_BLOCKS.items()):
        arc_name = f"SPRIT{ds}.DAX"
        arc = read_dax_archive(GAME_DIR / arc_name)
        for sid in ids:
            raw = arc.get(sid)
            if raw is None:
                print(f"MISSING {arc_name}#{sid}")
                continue
            dec = decode_anim_full(raw, is_sprite=True)
            # Hash close-up cel (frame 0) RGBA bytes for deduplication across datasets
            close_im: Image.Image = dec["images"][0]
            h = hashlib.sha256(close_im.tobytes()).hexdigest()[:12]
            skey = f"{arc_name}#{sid}"
            if h not in hash_to_canon:
                cid = f"SPR_{len(hash_to_canon):02d}"
                hash_to_canon[h] = cid
                canon_info[cid] = {
                    "id": cid,
                    "primary_key": skey,
                    "aliases": [skey],
                    "width": dec["width"],
                    "height": dec["height"],
                    "frames": dec["nframes"],
                    "image": close_im,
                }
                # Save 3x upscaled close cel + 3-cel strip in scratch
                close_im.resize((264, 264), Image.NEAREST).save(SCRATCH_DIR / "sprites" / f"{cid}_close.png")
                strip = Image.new("RGBA", (88 * 3, 88), (18, 22, 36, 255))
                for idx, cel in enumerate([dec["images"][2], dec["images"][1], dec["images"][0]]):
                    strip.alpha_composite(cel, (idx * 88, 0))
                strip.resize((88 * 6, 88 * 2), Image.NEAREST).save(SCRATCH_DIR / "sprites" / f"{cid}_cels.png")
            else:
                cid = hash_to_canon[h]
                canon_info[cid]["aliases"].append(skey)
            sprite_to_canon[skey] = cid

    # Build contact sheet of all unique canonical SPRIT close-up cels
    unique_list = list(canon_info.values())
    cols = 5
    rows = (len(unique_list) + cols - 1) // cols
    cell = 200
    sp_sheet = Image.new("RGB", (cols * cell, rows * (cell + 24)), (16, 20, 34))
    draw = ImageDraw.Draw(sp_sheet)
    for i, info in enumerate(unique_list):
        r, c = divmod(i, cols)
        x0, y0 = c * cell, r * (cell + 24)
        bg = Image.new("RGBA", (176, 176), (26, 32, 52, 255))
        bg.alpha_composite(info["image"].resize((176, 176), Image.NEAREST))
        sp_sheet.paste(bg.convert("RGB"), (x0 + 12, y0 + 8))
        draw.text((x0 + 10, y0 + 190), f"{info['id']} ({info['primary_key']})", fill=(245, 205, 95))
    sp_sheet.save(SCRATCH_DIR / "sheet_unique_sprites.png")

    # 2. Decode ALL frames of all 12 multi-frame PICs
    pic_cache: Dict[str, Dict[int, bytes]] = {}
    pic_anims: Dict[str, Any] = {}
    new5_items: List[Tuple[str, Image.Image]] = []

    for arc_name, pid in MULTIFRAME_PICS:
        if arc_name not in pic_cache:
            pic_cache[arc_name] = read_dax_archive(GAME_DIR / arc_name)
        raw = pic_cache[arc_name].get(pid)
        if raw is None:
            print(f"MISSING {arc_name}#{pid}")
            continue
        dec = decode_anim_full(raw, is_sprite=False)
        pkey = f"{arc_name}#{pid}"
        safe = pkey.replace(".DAX#", "_")
        frame_urls: List[str] = []
        strip = Image.new("RGB", (88 * dec["nframes"], 88), (0, 0, 0))
        for fi, fim in enumerate(dec["images"]):
            strip.paste(fim, (fi * 88, 0))
            out_f = PUBLIC_OG_FRAMES / f"{safe}_f{fi}.png"
            fim.resize((264, 264), Image.NEAREST).save(out_f)
            frame_urls.append(f"/hd_assets/og_anim_frames/{safe}_f{fi}.png")
        strip.resize((88 * 2 * dec["nframes"], 176), Image.NEAREST).save(SCRATCH_DIR / "pics" / f"{safe}_strip.png")
        pic_anims[pkey] = {
            "picture_key": pkey,
            "safe_id": safe,
            "frame_count": dec["nframes"],
            "base": dec["base"],
            "loop_start": dec["loop_start"],
            "delays_ds": dec["delays"],
            "og_frame_urls": frame_urls,
        }
        if safe in {"PIC1_32", "PIC2_67", "PIC5_83", "PIC5_84", "PIC6_87"}:
            # Use frame 0 (first shown close-up frame) + base frame reference
            new5_items.append((safe, dec["images"][dec["base"]]))

    # Build a 3x2 reference grid for the 5 newly discovered PICs (+ PIC3_58 action frame for slot 6!)
    ref_new5 = Image.new("RGB", (3 * 264, 2 * 264), (0, 0, 0))
    for i, (safe, im) in enumerate(new5_items):
        r, c = divmod(i, 3)
        ref_new5.paste(im.resize((264, 264), Image.NEAREST), (c * 264, r * 264))
    # Slot 6: PIC1_32 peak action frame (frame 3) or PIC6_87? Let's put PIC1_32 alt frame for visual comparison
    ref_new5.save(SCRATCH_DIR / "ref_new5_pics.png")

    # Also build a combined contact sheet of all 12 multi-frame PIC strips
    max_w = max(88 * 2 * v["frame_count"] for v in pic_anims.values())
    all_strips = Image.new("RGB", (max_w + 180, len(pic_anims) * 188), (14, 18, 30))
    sdraw = ImageDraw.Draw(all_strips)
    for row_i, (pkey, meta) in enumerate(pic_anims.items()):
        st = Image.open(SCRATCH_DIR / "pics" / f"{meta['safe_id']}_strip.png")
        all_strips.paste(st, (170, row_i * 188 + 6))
        sdraw.text((8, row_i * 188 + 60), f"{pkey}\n{meta['frame_count']}f loop={meta['loop_start']}\nd={meta['delays_ds']}", fill=(245, 205, 95))
    all_strips.save(SCRATCH_DIR / "sheet_12_multiframe_pics.png")

    # 3. Extract all 167 SPRITE_START / SPRITE_ADVANCE scripts
    trees = json.loads(TREES_JSON.read_text())
    maps = json.loads(MAPS_JSON.read_text())
    encounters = extract_sprite_starts(trees, maps, sprite_to_canon)

    canonical_meta = [
        {
            "id": v["id"],
            "primary_key": v["primary_key"],
            "aliases": v["aliases"],
            "ova_sprite_url": f"/hd_assets/corridor_sprites/{v['id']}.png",
        }
        for v in unique_list
    ]

    OUT_ENCOUNTERS.write_text(
        json.dumps(
            {
                "schema_version": "1.0.0",
                "total_sprit_blocks": len(sprite_to_canon),
                "unique_canonical_sprites": len(canonical_meta),
                "sprite_to_canonical": sprite_to_canon,
                "canonical_sprites": canonical_meta,
                "encounter_count": len(encounters),
                "approach_encounter_count": sum(1 for e in encounters if e["advance_steps"] > 0),
                "encounters": encounters,
            },
            indent=2,
        )
        + "\n"
    )
    OUT_PIC_ANIMS.write_text(
        json.dumps(
            {
                "schema_version": "1.0.0",
                "multiframe_count": len(pic_anims),
                "animations": pic_anims,
            },
            indent=2,
        )
        + "\n"
    )

    print(f"SPRIT blocks decoded: {len(sprite_to_canon)} -> {len(canonical_meta)} unique canonical figures")
    for c in canonical_meta:
        print(f"  {c['id']}: {c['aliases']}")
    print(f"Multi-frame PICs decoded: {len(pic_anims)}")
    print(f"ECL SPRITE_START records: {len(encounters)} (with SPRITE_ADVANCE: {sum(1 for e in encounters if e['advance_steps'] > 0)})")


if __name__ == "__main__":
    main()
