#!/usr/bin/env python3
"""Decode all 40 unique PIC*.DAX and BIGPIC*.DAX stills referenced by ECL scripts.

Uses the exact DAX RLE decompression from scripts/parse_dax.py and the VGA
generic / animated picture decoders from reference/brctd-port/src/core/image.cpp.
Writes crisp upscaled PNGs and labeled contact sheets to the scratch folder so
they can be visually audited and passed as inspiration to Nano Banana.
"""
from __future__ import annotations

import json
import struct
from pathlib import Path
from PIL import Image, ImageDraw

from scripts.parse_dax import read_dax_archive

ROOT = Path(__file__).resolve().parents[1]
GAME_DIR = ROOT / "game_data" / "unpacked" / "DOOMSDAY"
BEATS_JSON = ROOT / "data" / "parsed" / "cutscene_beats.json"
OUT_DIR = Path("/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9/scratch/dax_stills")

# Standard 16-color EGA/VGA base palette (0..15)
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


def decode_pic_or_bigpic(archive: str, raw: bytes) -> Image.Image:
    pal = [(0, 0, 0)] * 256
    for i, rgb in enumerate(EGA16):
        pal[i] = rgb

    if archive.startswith("PIC"):
        # Animated picture (88x88)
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
        p += 2
        sizes = []
        for _ in range(nframes):
            sz = struct.unpack_from("<H", raw, p)[0]
            sizes.append(sz)
            p += 3
        frames = []
        for sz in sizes:
            frames.append(unpack_frame(raw[p : p + sz]))
            p += sz
        px = frames[base_idx]
    else:
        # Generic BIGPIC image
        height = raw[0]
        width = raw[1] * 8
        first = raw[8]
        count = raw[9] + 1
        p = 10
        for i in range(count):
            r, g, b = raw[p + 3 * i], raw[p + 3 * i + 1], raw[p + 3 * i + 2]
            pal[first + i] = (scale6(r), scale6(g), scale6(b))
        p += 3 * count + (count // 2)
        p += 32 if (first == 0x20 and count == 0x70) else 4
        px = raw[p : p + width * height]

    im = Image.new("RGB", (width, height))
    im.putdata([pal[b] for b in px])
    return im


def make_contact_sheet(items: list[tuple[str, Image.Image]], cols: int, cell_w: int, cell_h: int) -> Image.Image:
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (12, 18, 30))
    draw = ImageDraw.Draw(sheet)
    for idx, (label, im) in enumerate(items):
        r, c = divmod(idx, cols)
        x0, y0 = c * cell_w, r * cell_h
        # Fit inside cell leaving 20px footer for label
        avail_w = cell_w - 12
        avail_h = cell_h - 26
        scale = min(avail_w / im.width, avail_h / im.height)
        if scale >= 1:
            scale = max(1, int(scale))
            nw, nh = im.width * scale, im.height * scale
        else:
            nw, nh = int(im.width * scale), int(im.height * scale)
        resized = im.resize((nw, nh), Image.NEAREST)
        sheet.paste(resized, (x0 + (cell_w - nw) // 2, y0 + 6 + (avail_h - nh) // 2))
        draw.text((x0 + 8, y0 + cell_h - 18), label, fill=(245, 200, 90))
    return sheet


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    beats = json.loads(BEATS_JSON.read_text())

    by_kind: dict[str, set[str]] = {}
    for pl in beats["picture_loads"]:
        pk = pl.get("picture_key")
        kd = pl.get("picture_kind")
        if pk and kd and kd != "none":
            by_kind.setdefault(kd, set()).add(pk)

    cache: dict[str, dict[int, bytes]] = {}
    decoded: dict[str, tuple[str, Image.Image]] = {}

    for kd, pks in sorted(by_kind.items()):
        kind_items: list[tuple[str, Image.Image]] = []
        for pk in sorted(pks):
            archive, id_str = pk.split("#")
            pic_id = int(id_str)
            if archive not in cache:
                cache[archive] = read_dax_archive(GAME_DIR / archive)
            raw = cache[archive].get(pic_id)
            if raw is None:
                print(f"MISSING in archive: {pk}")
                continue
            im = decode_pic_or_bigpic(archive, raw)
            safe_name = pk.replace(".DAX#", "_")
            # Save 3x nearest upscale for 88x88 PICs, 2x for BIGPICs
            mult = 3 if im.width <= 120 else 2
            im.resize((im.width * mult, im.height * mult), Image.NEAREST).save(OUT_DIR / f"{safe_name}.png")
            decoded[pk] = (kd, im)
            kind_items.append((pk, im))

        if kind_items:
            if kd == "bigpic":
                sheet = make_contact_sheet(kind_items, cols=2, cell_w=340, cell_h=240)
            else:
                sheet = make_contact_sheet(kind_items, cols=4, cell_w=200, cell_h=210)
            sheet.save(OUT_DIR / f"sheet_{kd}.png")
            print(f"{kd:12s}: decoded {len(kind_items)} stills -> sheet_{kd}.png")

    print(f"Total decoded: {len(decoded)} stills in {OUT_DIR}")


if __name__ == "__main__":
    main()
