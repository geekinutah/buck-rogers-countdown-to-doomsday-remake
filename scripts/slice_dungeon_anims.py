#!/usr/bin/env python3
"""Slice generated 1988 Anime OVA encounter close-ups and chroma-key transparent
corridor sprites into public/hd_assets/stills/ and public/hd_assets/corridor_sprites/.

Uses corner-seeded flood-fill on flat neon-magenta (#FF00FF) backgrounds plus
edge anti-aliasing / magenta despill so every OVA sprite has crisp ink contours
with zero purple haloing over the 3D corridor renderer.
"""
from __future__ import annotations

from collections import deque
from pathlib import Path
from PIL import Image

BRAIN_DIR = Path("/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9")
SCRATCH_SPR = BRAIN_DIR / "scratch" / "dungeon_anims" / "sprites"
OUT_STILLS = Path("public/hd_assets/stills")
OUT_SPRITES = Path("public/hd_assets/corridor_sprites")

NEW_PICS_SHEET = (
    BRAIN_DIR / "encounter_portraits_6grid_1798095582300.jpg",
    ["PIC1_32", "PIC2_67", "PIC5_83", "PIC5_84", "PIC6_87", "PIC1_32_action"],
)

# Update paths here if Sheet 2 / Sheet 3 are generated later
SPRITE_SHEETS: list[tuple[Path | None, list[str]]] = [
    (
        BRAIN_DIR / "dungeon_sprites_sheet_0_1798095582098.jpg",
        [f"SPR_{i:02d}" for i in range(0, 6)],
    ),
    (
        BRAIN_DIR / "dungeon_sprites_1_ova_grid_1798095581964.jpg",
        [f"SPR_{i:02d}" for i in range(6, 12)],
    ),
    (
        None,
        [f"SPR_{i:02d}" for i in range(12, 18)],
    ),
    (
        None,
        [f"SPR_{i:02d}" for i in range(18, 24)],
    ),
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


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    """Detect neon-magenta (#FF00FF) background & JPEG fringe pixels."""
    # Pure magenta has very high R and B, very low G
    magenta_score = min(r, b) - g
    return magenta_score > 75 and r > 130 and b > 130 and abs(r - b) < 95


def chroma_key_magenta(im_rgb: Image.Image) -> Image.Image:
    """Flood-fill remove outer neon-magenta background, despill 1px fringe, and crop tight."""
    im = im_rgb.convert("RGBA")
    w, h = im.size
    px = im.load()

    bg = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    # Seed from entire outer border
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b) and not bg[y][x]:
                bg[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b) and not bg[y][x]:
                bg[y][x] = True
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_magenta_bg(r, g, b):
                    bg[ny][nx] = True
                    q.append((nx, ny))

    # Also clear small enclosed magenta pockets (e.g., between legs/arms!) where strongly neon-magenta
    for y in range(h):
        for x in range(w):
            if not bg[y][x]:
                r, g, b, _ = px[x, y]
                if min(r, b) - g > 135 and r > 180 and b > 180 and abs(r - b) < 55:
                    bg[y][x] = True

    # Apply alpha + smooth 1px edge despill
    for y in range(h):
        for x in range(w):
            if bg[y][x]:
                px[x, y] = (0, 0, 0, 0)
            else:
                # Check if touching transparent pixel; if so, suppress any magenta JPEG ringing
                touches_bg = False
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and bg[ny][nx]:
                        touches_bg = True
                        break
                if touches_bg:
                    r, g, b, a = px[x, y]
                    mag = min(r, b) - g
                    if mag > 35:
                        # Blend down magenta spill into clean dark ink edge
                        px[x, y] = (max(0, r - mag), g, max(0, b - mag), 195 if mag > 65 else 240)

    bbox = im.getbbox()
    if bbox:
        pad = 6
        x0 = max(0, bbox[0] - pad)
        y0 = max(0, bbox[1] - pad)
        x1 = min(w, bbox[2] + pad)
        y1 = min(h, bbox[3] + pad)
        im = im.crop((x0, y0, x1, y1))
    return im


def clean_dos_fallback(src_path: Path) -> Image.Image:
    """Clean transparent cutout from DOS SPR_XX_close.png (where magenta #FF55FF was key)."""
    im = Image.open(src_path).convert("RGBA")
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r > 230 and g < 110 and b > 230:
                px[x, y] = (0, 0, 0, 0)
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    return im


def slice_3x2(path: Path) -> list[Image.Image]:
    im = Image.open(path).convert("RGB")
    w, h = im.size
    gray = im.convert("L")
    vx1_a, vx1_b = find_dark_line(gray, "x", round(w / 3))
    vx2_a, vx2_b = find_dark_line(gray, "x", round(2 * w / 3))
    hy_a, hy_b = find_dark_line(gray, "y", round(h / 2))
    pad = 4
    cols = [(pad, vx1_a - pad), (vx1_b + pad, vx2_a - pad), (vx2_b + pad, w - pad)]
    rows = [(pad, hy_a - pad), (hy_b + pad, h - pad)]
    cells: list[Image.Image] = []
    for y0, y1 in rows:
        for x0, x1 in cols:
            cells.append(im.crop((x0, y0, x1, y1)))
    return cells


def main() -> None:
    OUT_STILLS.mkdir(parents=True, exist_ok=True)
    OUT_SPRITES.mkdir(parents=True, exist_ok=True)

    # 1. Slice 5 new encounter PICs + PIC1_32_action
    p_path, p_names = NEW_PICS_SHEET
    if p_path.exists():
        for name, cell in zip(p_names, slice_3x2(p_path)):
            cell.save(OUT_STILLS / f"{name}.png", format="PNG", optimize=True)
        print(f"Sliced {len(p_names)} encounter PICs -> {p_names}")

    # 2. Slice + chroma-key OVA corridor sprites (with clean DOS fallback for any ungenerated sheet)
    ova_count = 0
    fb_count = 0
    for s_path, names in SPRITE_SHEETS:
        if s_path and s_path.exists():
            for name, cell in zip(names, slice_3x2(s_path)):
                cutout = chroma_key_magenta(cell)
                cutout.save(OUT_SPRITES / f"{name}.png", format="PNG", optimize=True)
                ova_count += 1
            print(f"Chroma-keyed OVA sprites from {s_path.name} -> {names}")
        else:
            for name in names:
                dst = OUT_SPRITES / f"{name}.png"
                src = SCRATCH_SPR / f"{name}_close.png"
                if src.exists():
                    clean_dos_fallback(src).save(dst, format="PNG", optimize=True)
                    fb_count += 1
            print(f"Exported clean DOS fallback cutouts for {names} (pending OVA sheet)")

    print(f"Corridor sprites ready: {ova_count} OVA + {fb_count} DOS fallback = {ova_count + fb_count}/24")


if __name__ == "__main__":
    main()
