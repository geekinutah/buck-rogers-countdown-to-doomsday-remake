#!/usr/bin/env python3
"""Slice the 6 generated 1988 Anime OVA NPC portrait, hologram, scene still,
and planetary overland map sheets into public/hd_assets/stills/<ARCHIVE>_<ID>.png.
"""
from __future__ import annotations

from pathlib import Path
from PIL import Image

BRAIN_DIR = Path("/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9")
SCRATCH_STILLS = BRAIN_DIR / "scratch" / "dax_stills"
OUT_DIR = Path("public/hd_assets/stills")

SHEETS_3X2: list[tuple[Path, list[str]]] = [
    (
        BRAIN_DIR / "ref_sheet_a_ova_grid_1798083300532.jpg",
        ["PIC1_66", "PIC3_58", "PIC4_59", "PIC4_94", "PIC5_60", "PIC5_61"],
    ),
    (
        BRAIN_DIR / "dax_sheet_b_ova_grid_1798083406766.jpg",
        ["PIC6_85", "PIC6_91", "PIC6_97", "PIC9_62", "PIC7_64", "PIC3_77"],
    ),
    (
        BRAIN_DIR / "dax_stills_sheet_c_clean_1798083328790.jpg",
        ["PIC1_65", "PIC2_68", "PIC2_70", "PIC2_71", "PIC2_73", "PIC2_95"],
    ),
    (
        BRAIN_DIR / "dax_stills_sheet_d_1798083330738.jpg",
        ["PIC3_75", "PIC3_76", "PIC4_79", "PIC4_80", "PIC4_81", "PIC5_35"],
    ),
    (
        BRAIN_DIR / "dax_stills_sheet_E_ova_1798083442382.jpg",
        ["PIC5_82", "PIC6_86", "PIC6_93", "PIC6_96", "PIC8_72", "PIC8_74"],
    ),
    (
        BRAIN_DIR / "bigpics_anime_grid_6panels_1798104596464.jpg",
        ["BIGPIC1_112", "BIGPIC1_120", "BIGPIC2_115", "BIGPIC3_116", "BIGPIC4_117", "BIGPIC6_119"],
    ),
]

SHEET_2X2 = (
    BRAIN_DIR / "dax_sheet_f_anime_grid_1798083432164.jpg",
    ["PIC8_92", "PIC7_105", "BIGPIC4_113", "BIGPIC5_114"],
)

# Fallback DOS upscales for the 6 widescreen cinematic BIGPICs (also covered by Flow cutscenes)
CINEMATIC_BIGPICS = [
    "BIGPIC1_112",
    "BIGPIC1_120",
    "BIGPIC2_115",
    "BIGPIC3_116",
    "BIGPIC4_117",
    "BIGPIC6_119",
]


def find_dark_line(gray: Image.Image, axis: str, approx: int, search_radius: int = 28) -> tuple[int, int]:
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
    thresh = min(40.0, best_val + 18.0)
    band = [pos for pos, val in means if val <= thresh and abs(pos - best_pos) <= 10]
    if not band:
        return best_pos - 2, best_pos + 2
    return min(band), max(band)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pad = 3

    for path, names in SHEETS_3X2:
        im = Image.open(path).convert("RGB")
        w, h = im.size
        gray = im.convert("L")
        vx1_a, vx1_b = find_dark_line(gray, "x", round(w / 3))
        vx2_a, vx2_b = find_dark_line(gray, "x", round(2 * w / 3))
        hy_a, hy_b = find_dark_line(gray, "y", round(h / 2))
        cols = [(pad, vx1_a - pad), (vx1_b + pad, vx2_a - pad), (vx2_b + pad, w - pad)]
        rows = [(pad, hy_a - pad), (hy_b + pad, h - pad)]
        idx = 0
        for y0, y1 in rows:
            for x0, x1 in cols:
                im.crop((x0, y0, x1, y1)).save(OUT_DIR / f"{names[idx]}.png", format="PNG", optimize=True)
                idx += 1
        print(f"Sliced 3x2 {path.name} -> {names}")

    # 2x2 Sheet F
    path2, names2 = SHEET_2X2
    im2 = Image.open(path2).convert("RGB")
    w2, h2 = im2.size
    gray2 = im2.convert("L")
    vx_a, vx_b = find_dark_line(gray2, "x", round(w2 / 2))
    hy_a, hy_b = find_dark_line(gray2, "y", round(h2 / 2))
    cols2 = [(pad, vx_a - pad), (vx_b + pad, w2 - pad)]
    rows2 = [(pad, hy_a - pad), (hy_b + pad, h2 - pad)]
    idx = 0
    for y0, y1 in rows2:
        for x0, x1 in cols2:
            im2.crop((x0, y0, x1, y1)).save(OUT_DIR / f"{names2[idx]}.png", format="PNG", optimize=True)
            idx += 1
    print(f"Sliced 2x2 {path2.name} -> {names2}")

    # Also copy the 6 cinematic BIGPIC DOS stills as clean fallback stills until their Flow MP4s are rendered
    for name in CINEMATIC_BIGPICS:
        src = SCRATCH_STILLS / f"{name}.png"
        dst = OUT_DIR / f"{name}.png"
        if src.exists() and not dst.exists():
            Image.open(src).save(dst, format="PNG", optimize=True)
            print(f"Copied fallback still {name}.png")

    print(f"Total stills in {OUT_DIR}: {len(list(OUT_DIR.glob('*.png')))}")


if __name__ == "__main__":
    main()
