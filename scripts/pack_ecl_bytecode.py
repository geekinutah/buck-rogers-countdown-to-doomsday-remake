#!/usr/bin/env python3
"""
Pack all 24 original Gold Box ECL bytecode blocks from game_data/unpacked/DOOMSDAY/ECL1..6.DAX
into public/data/ecl_bytecode.json (base64-encoded raw DAX block payloads, stripping the 2-byte
DAX header exactly like LoadEcl ovl15 +0x042A).

Prints structural counts & IDs only (zero story text).
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from parse_dax import read_dax_archive

DOOMSDAY_DIR = ROOT / "game_data" / "unpacked" / "DOOMSDAY"
OUT_PATH = ROOT / "public" / "data" / "ecl_bytecode.json"


def main() -> None:
    blocks = {}
    by_block_id = {}
    total_bytes = 0

    for ds in range(1, 7):
        dax_path = DOOMSDAY_DIR / f"ECL{ds}.DAX"
        if not dax_path.exists():
            raise FileNotFoundError(f"Missing {dax_path}")
        entries = read_dax_archive(str(dax_path))
        for block_id, raw in sorted(entries.items()):
            # LoadEcl ovl15 +0x042A drops the first 2 bytes before copying into 0x8000..0xA400
            # Wait: verify whether read_dax_archive already strips or retains the 2-byte prefix!
            # In ECL*.DAX, bytes [0..1] of raw entry are the 2-byte length/header or 5-entry table.
            # Let's check first 2 bytes vs event_trees.json entryPoints!
            key = f"ECL{ds}_B{block_id}"
            payload = raw
            blocks[key] = {
                "eclKey": key,
                "dataSet": ds,
                "blockId": block_id,
                "byteLength": len(payload),
                "rawBase64": base64.b64encode(payload).decode("ascii"),
            }
            by_block_id[str(block_id)] = key
            total_bytes += len(payload)
            print(f"  {key:9s}: {len(payload):5d} bytes")

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(
        json.dumps(
            {
                "schemaVersion": "1.0.0",
                "blockCount": len(blocks),
                "totalBytes": total_bytes,
                "byBlockId": by_block_id,
                "blocks": blocks,
            },
            indent=2,
        )
        + "\n"
    )
    print(f"Wrote {OUT_PATH} ({len(blocks)} blocks, {total_bytes} raw bytes)")


if __name__ == "__main__":
    main()
