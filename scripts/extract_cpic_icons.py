#!/usr/bin/env python3
"""
Extracts all authentic monster & NPC isometric combat sprites (Ready + Action frames)
from original CPIC1.DAX .. CPIC6.DAX archives into public/hd_assets/cpic/ as crisp
transparent RGBA pixel-art PNGs with 1px dark ink outline, plus public/data/cpic_manifest.json.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from scripts.extract_icons import decode_icon, make_isometric_sprite_rgba, write_rgba_png
from scripts.parse_dax import read_dax_archive

GAME_DIR = ROOT / "game_data" / "unpacked" / "DOOMSDAY"
OUT_DIR = ROOT / "public" / "hd_assets" / "cpic"
MANIFEST_PATH = ROOT / "public" / "data" / "cpic_manifest.json"
EVENT_TREES_PATH = ROOT / "public" / "data" / "event_trees.json"


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    available: dict[str, dict[str, object]] = {}
    total_sprites = 0

    for ds in range(1, 7):
        dax_path = GAME_DIR / f"CPIC{ds}.DAX"
        if not dax_path.exists():
            print(f"  [warn] Missing {dax_path}")
            continue
        entries = read_dax_archive(str(dax_path))
        base_ids = sorted(bid for bid in entries.keys() if bid < 0x80)
        count_ds = 0
        for bid in base_ids:
            raw_ready = entries.get(bid)
            if not raw_ready or len(raw_ready) < 16:
                continue
            w, h, px, pal = decode_icon(raw_ready)
            if w <= 0 or h <= 0 or len(px) < w * h:
                continue
            ow, oh, rgba_ready = make_isometric_sprite_rgba(w, h, px, pal)
            ready_name = f"cpic_{ds}_{bid:03d}_ready.png"
            write_rgba_png(str(OUT_DIR / ready_name), ow, oh, rgba_ready)

            has_action = False
            raw_act = entries.get(bid + 0x80)
            if raw_act and len(raw_act) >= 16:
                aw, ah, apx, apal = decode_icon(raw_act)
                if aw > 0 and ah > 0 and len(apx) >= aw * ah:
                    aow, aoh, rgba_act = make_isometric_sprite_rgba(aw, ah, apx, apal)
                    act_name = f"cpic_{ds}_{bid:03d}_action.png"
                    write_rgba_png(str(OUT_DIR / act_name), aow, aoh, rgba_act)
                    has_action = True

            key = f"{ds}_{bid}"
            available[key] = {
                "dataSet": ds,
                "picId": bid,
                "width": ow,
                "height": oh,
                "ready": f"/hd_assets/cpic/{ready_name}",
                "action": f"/hd_assets/cpic/cpic_{ds}_{bid:03d}_action.png" if has_action else f"/hd_assets/cpic/{ready_name}",
            }
            count_ds += 1
            total_sprites += 1
        print(f"  CPIC{ds}.DAX -> extracted {count_ds} combat icons (ids: {base_ids[:12]}{'...' if len(base_ids)>12 else ''})")

    # Build authentic default monsterId -> cpic key map from all ADD_MONSTERS (0x0B) calls in event_trees.json
    monster_default_cpic: dict[str, str] = {}
    if EVENT_TREES_PATH.exists():
        et = json.loads(EVENT_TREES_PATH.read_text())
        blocks = et.get("blocks", et)
        for bkey, blk in blocks.items():
            if not isinstance(blk, dict) or not isinstance(blk.get("instructions"), list):
                continue
            ds = int(blk.get("dataSet", 1))
            for ins in blk["instructions"]:
                if ins.get("mnemonic") == "ADD_MONSTERS":
                    args = ins.get("args") or []
                    if len(args) >= 3 and args[0].get("kind") == "imm8" and args[2].get("kind") == "imm8":
                        mid = int(args[0]["val"])
                        pid = int(args[2]["val"])
                        ck = f"{ds}_{pid}"
                        if ck in available and str(mid) not in monster_default_cpic:
                            monster_default_cpic[str(mid)] = ck
                elif ins.get("mnemonic") == "ADD_NPC":
                    args = ins.get("args") or []
                    if len(args) >= 1 and args[0].get("kind") == "imm8":
                        mid = int(args[0]["val"])
                        ck = f"{ds}_{mid}"
                        if ck in available and str(mid) not in monster_default_cpic:
                            monster_default_cpic[str(mid)] = ck

    # Also match monsterId == picId across datasets as fallback when ADD_MONSTERS used dynamic vars
    for key in sorted(available.keys()):
        ds_s, pid_s = key.split("_")
        if pid_s not in monster_default_cpic:
            monster_default_cpic[pid_s] = key

    manifest = {
        "entries": available,
        "monsterDefaultCpic": monster_default_cpic,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2))
    print(f"Done! Extracted {total_sprites} unique CPIC combat sprites -> {MANIFEST_PATH} ({len(monster_default_cpic)} monster defaults)")


if __name__ == "__main__":
    main()
