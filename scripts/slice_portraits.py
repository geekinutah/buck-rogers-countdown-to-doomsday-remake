#!/usr/bin/env python3
"""Slice the 6 generated 3x2 1988 Anime OVA portrait sheets into 36 individual PNGs.

Detects the thin dark horizontal and vertical grid divider lines in each 3x2 sheet
so zero border artifacts remain on the cropped portrait edges, then exports crisp
square-ish 420x420 PNG portraits to public/hd_assets/portraits/portrait_00.png..35.png.
"""
from __future__ import annotations

import os
from pathlib import Path
from PIL import Image

BRAIN_DIR = Path("/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9")
OUT_DIR = Path("public/hd_assets/portraits")

SHEETS: list[tuple[int, Path]] = [
    (0, BRAIN_DIR / "icon_row_0_anime_portraits_1798081521245.jpg"),
    (1, BRAIN_DIR / "party_portraits_row1_1798081525191.jpg"),
    (2, BRAIN_DIR / "buck_rogers_portraits_row_2_1798081528097.jpg"),
    (3, BRAIN_DIR / "portrait_grid_row_3_1798081588592.jpg"),
    (4, BRAIN_DIR / "icon_row_4_anime_portraits_1798081528805.jpg"),
    (5, BRAIN_DIR / "icon_row_5_portraits_1798081556697.jpg"),
]


def find_dark_line(gray: Image.Image, axis: str, approx: int, search_radius: int = 28) -> tuple[int, int]:
    """Find the start and end (inclusive) of the dark divider band near `approx`."""
    w, h = gray.size
    px = gray.load()
    lo = max(0, approx - search_radius)
    hi = min((w if axis == "x" else h) - 1, approx + search_radius)

    means: list[tuple[int, float]] = []
    for pos in range(lo, hi + 1):
        if axis == "x":
            total = sum(px[pos, y] for y in range(0, h, 4))
            count = len(range(0, h, 4))
        else:
            total = sum(px[x, pos] for x in range(0, w, 4))
            count = len(range(0, w, 4))
        means.append((pos, total / count))

    best_pos, best_val = min(means, key=lambda t: t[1])
    # Expand across adjacent pixels that are still part of the dark divider (< best_val + 18 and < 35)
    thresh = min(40.0, best_val + 18.0)
    band = [pos for pos, val in means if val <= thresh and abs(pos - best_pos) <= 10]
    if not band:
        return best_pos - 2, best_pos + 2
    return min(band), max(band)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    for row_idx, path in SHEETS:
        if not path.exists():
            raise FileNotFoundError(f"Missing portrait sheet {row_idx}: {path}")
        im = Image.open(path).convert("RGB")
        w, h = im.size
        gray = im.convert("L")

        # Locate the two vertical dividers (around w/3 and 2w/3) and one horizontal divider (around h/2)
        vx1_a, vx1_b = find_dark_line(gray, "x", round(w / 3))
        vx2_a, vx2_b = find_dark_line(gray, "x", round(2 * w / 3))
        hy_a, hy_b = find_dark_line(gray, "y", round(h / 2))

        # Trim 3px inset inside each cell to avoid JPEG ringing around black dividers
        pad = 3
        col_bounds = [
            (pad, vx1_a - pad),
            (vx1_b + pad, vx2_a - pad),
            (vx2_b + pad, w - pad),
        ]
        row_bounds = [
            (pad, hy_a - pad),
            (hy_b + pad, h - pad),
        ]

        print(f"Sheet {row_idx} ({w}x{h}): vx1=({vx1_a}..{vx1_b}), vx2=({vx2_a}..{vx2_b}), hy=({hy_a}..{hy_b})")

        cell_idx = 0
        for y0, y1 in row_bounds:
            for x0, x1 in col_bounds:
                icon_id = row_idx * 6 + cell_idx
                cell_idx += 1
                crop = im.crop((x0, y0, x1, y1))
                # Preserve clean framing (cells are ~450x380, slightly landscape 1.18:1 -> fits portrait containers cleanly with object-cover)
                out_path = OUT_DIR / f"portrait_{icon_id:02d}.png"
                crop.save(out_path, format="PNG", optimize=True)

    count = len(list(OUT_DIR.glob("portrait_*.png")))
    print(f"Exported {count} individual OVA portraits to {OUT_DIR}/")


if __name__ == "__main__":
    main()
