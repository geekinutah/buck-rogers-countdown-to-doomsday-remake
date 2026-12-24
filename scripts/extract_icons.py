#!/usr/bin/env python3
"""
Extracts all 36 character icons (Ready + Action = 72 24x24 sprites) from CHARS.DAX
into public/hd_assets/icons/ as crisp RGBA pixel-art PNGs (transparent background +
subtle 1px dark outline so sprites pop cleanly on dark isometric combat tiles),
plus row reference sheets for Nano Banana 3 portrait generation.
"""

import json
import os
import struct
import zlib
from scripts.parse_dax import read_dax_archive

GAME_DIR = "game_data/unpacked/DOOMSDAY"
OUT_ICON_DIR = "public/hd_assets/icons"
SCRATCH_DIR = "/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9/scratch/icon_rows"

DEFAULT_PAL = [
    (0x00, 0x00, 0x00), (0x00, 0x00, 0xAA), (0x00, 0xAA, 0x00), (0x00, 0xAA, 0xAA),
    (0xAA, 0x00, 0x00), (0xAA, 0x00, 0xAA), (0xAA, 0x55, 0x00), (0xAA, 0xAA, 0xAA),
    (0x55, 0x55, 0x55), (0x55, 0x55, 0xFF), (0x55, 0xFF, 0x55), (0x55, 0xFF, 0xFF),
    (0xFF, 0x55, 0x55), (0xFF, 0x55, 0xFF), (0xFF, 0xFF, 0x55), (0xFF, 0xFF, 0xFF),
] + [(0, 0, 0)] * 240


def decode_icon(raw: bytes):
    h, w8 = raw[0], raw[1]
    w = w8 * 8
    p_first, p_count = raw[8], raw[9] + 1
    pos = 10
    pal = list(DEFAULT_PAL)
    for i in range(p_count):
        r, g, b = raw[pos], raw[pos + 1], raw[pos + 2]
        pos += 3
        pal[(p_first + i) & 0xFF] = (min(255, r * 4), min(255, g * 4), min(255, b * 4))
    pos += p_count // 2
    pos += 32 if (p_first == 0x20 and p_count == 0x70) else 4
    px = raw[pos : pos + w * h]
    return w, h, px, pal


def write_rgba_png(path: str, w: int, h: int, rgba: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + rgba[y * w * 4 : (y + 1) * w * 4] for y in range(h))
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def make_isometric_sprite_rgba(w: int, h: int, px: bytes, pal):
    """
    Produces a crisp 26x26 RGBA pixel-art sprite (1px padding for dark ink outline
    around opaque pixels so classic 1990 VGA sprites pop sharply on isometric grids).
    Color key 8 is transparent in CHARS.DAX (icons.cpp).
    """
    ow, oh = w + 2, h + 2
    grid = [[None for _ in range(ow)] for _ in range(oh)]
    for y in range(h):
        for x in range(w):
            ci = px[y * w + x]
            if ci != 8:
                r, g, b = pal[ci]
                grid[y + 1][x + 1] = (r, g, b, 255)

    # Add crisp 1px dark-indigo pixel outline around transparent neighbors
    out = bytearray(ow * oh * 4)
    for y in range(oh):
        for x in range(ow):
            val = grid[y][x]
            if val is None:
                has_opaque_neighbor = False
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < oh and 0 <= nx < ow and grid[ny][nx] is not None:
                        has_opaque_neighbor = True
                        break
                val = (9, 13, 24, 215) if has_opaque_neighbor else (0, 0, 0, 0)
            idx = (y * ow + x) * 4
            out[idx : idx + 4] = bytes(val)
    return ow, oh, bytes(out)


# Metadata cataloging every one of the 36 OG CHARS.DAX icons (verified visually!)
ICON_CATALOG = [
    {"id": 0, "label": "Visor Trooper", "defaultRace": 1, "gender": "male", "archetype": "Terran male armored visor medic/trooper in olive-red gear with pistol"},
    {"id": 1, "label": "Blonde Officer", "defaultRace": 1, "gender": "female", "archetype": "Terran female blonde hair officer in cyan-violet NEO flight suit with pistol"},
    {"id": 2, "label": "Redhead Specialist", "defaultRace": 2, "gender": "female", "archetype": "Martian female auburn-red ponytail specialist in cyan-blue flight tunic with pistol"},
    {"id": 3, "label": "Heavy Gunner", "defaultRace": 1, "gender": "male", "archetype": "Terran male blonde headband heavy warrior carrying blue rocket launcher"},
    {"id": 4, "label": "Rifle Scout", "defaultRace": 3, "gender": "female", "archetype": "Venusian female dark-haired scout in gold-crimson field vest with laser rifle"},
    {"id": 5, "label": "Cap Infantry", "defaultRace": 1, "gender": "male", "archetype": "Terran male green-capped infantry trooper in white-cyan armor with rifle"},
    {"id": 6, "label": "Heavy Valkyrie", "defaultRace": 1, "gender": "female", "archetype": "Terran female blonde warrior in bright green-cyan armor carrying rocket launcher"},
    {"id": 7, "label": "Veteran Engineer", "defaultRace": 4, "gender": "male", "archetype": "Mercurian veteran male silver-haired engineer in red-green utility suit with pistol"},
    {"id": 8, "label": "Headband Marksman", "defaultRace": 2, "gender": "female", "archetype": "Martian female blonde headband sharpshooter in cyan-purple combat suit with rifle"},
    {"id": 9, "label": "Armored Striker", "defaultRace": 4, "gender": "male", "archetype": "Mercurian male orange-visor armored striker in crimson-blue battle suit with rifle"},
    {"id": 10, "label": "Field Operative", "defaultRace": 2, "gender": "male", "archetype": "Martian male brown-haired operative in white-red tactical vest with pistol"},
    {"id": 11, "label": "Tactical Commando", "defaultRace": 3, "gender": "female", "archetype": "Venusian female headband commando in cyan-magenta suit with pistol"},
    {"id": 12, "label": "Spiky Punk Gunner", "defaultRace": 2, "gender": "male", "archetype": "Martian spiky-blonde 80s cyberpunk gunner in yellow-blue jacket with rifle"},
    {"id": 13, "label": "Red-Beret Trooper", "defaultRace": 3, "gender": "male", "archetype": "Venusian male red-beret trooper in magenta-bronze field jacket with heavy rifle"},
    {"id": 14, "label": "Short-Cut Agent", "defaultRace": 4, "gender": "female", "archetype": "Mercurian female short-cropped blonde agent in magenta-teal suit with sidearm"},
    {"id": 15, "label": "Tech Specialist", "defaultRace": 4, "gender": "female", "archetype": "Mercurian female dark-ponytail engineer in yellow-amber tech vest with rifle"},
    {"id": 16, "label": "Desert X-Bowman", "defaultRace": 6, "gender": "male", "archetype": "Martian Desert Runner gennie warrior with bronze-ochre skin, pointed ears, green shoulder wrap, amber goggles, carrying Martian D.R. crossbow"},
    {"id": 17, "label": "Tinker Tech", "defaultRace": 5, "gender": "male", "archetype": "Diminutive Tinker gennie technician with large expressive eyes, pale silver-blue complexion, oversized tool harness and visor goggles, holding compact sidearm"},
    {"id": 18, "label": "Blonde Brawler", "defaultRace": 1, "gender": "male", "archetype": "Terran male blonde close-quarters brawler in white-cyan flight shirt and blue trousers"},
    {"id": 19, "label": "Agile Fighter", "defaultRace": 2, "gender": "female", "archetype": "Martian female red-haired martial artist in neon-lime tactical jacket"},
    {"id": 20, "label": "Kickboxer", "defaultRace": 3, "gender": "male", "archetype": "Venusian male dark-haired athletic martial artist in emerald-and-cobalt jumpsuit"},
    {"id": 21, "label": "Blade Rogue", "defaultRace": 2, "gender": "male", "archetype": "Martian male red-haired charismatic rogue in magenta-violet coat with throwing blades"},
    {"id": 22, "label": "Twin-Blade Assassin", "defaultRace": 3, "gender": "male", "archetype": "Venusian male dark-haired dual-wielder in white-cyan uniform holding twin plasma daggers"},
    {"id": 23, "label": "Desert Blademaster", "defaultRace": 6, "gender": "male", "archetype": "Martian Desert Runner gennie blademaster with weathered bronze skin, gill markings, green-gold chitin armor wielding a glowing mono-sword"},
    {"id": 24, "label": "Desert Brawler", "defaultRace": 6, "gender": "female", "archetype": "Martian Desert Runner female gennie scout-brawler with bronze-ochre skin, pointed ears, blue-crimson desert wrap, fierce stance"},
    {"id": 25, "label": "Mono-Knife Rogue", "defaultRace": 1, "gender": "female", "archetype": "Terran female short-blonde rogue in green-bronze scout vest brandishing a mono-blade"},
    {"id": 26, "label": "Energy Duelist", "defaultRace": 3, "gender": "female", "archetype": "Venusian female dark-haired duelist in white-gold tunic wielding a glowing blue mono-sword"},
    {"id": 27, "label": "Cyber Knight", "defaultRace": 4, "gender": "male", "archetype": "Mercurian armored space-knight in full cobalt-and-white visor helmet wielding a glowing emerald energy blade"},
    {"id": 28, "label": "Twin-Blade Rogue", "defaultRace": 2, "gender": "female", "archetype": "Martian female brunette rogue in magenta-and-teal suit wielding twin glowing cyan blades"},
    {"id": 29, "label": "Acrobat Striker", "defaultRace": 1, "gender": "female", "archetype": "Terran female blonde ponytail acrobat in sky-blue and gold flight suit"},
    {"id": 30, "label": "Tinker Bladesmith", "defaultRace": 5, "gender": "female", "archetype": "Diminutive female Tinker gennie engineer with huge luminous eyes, slender delicate features, silver-violet flight gear and brass magnifier visor wielding a bright plasma cutter blade"},
    {"id": 31, "label": "Desert Rocketeer", "defaultRace": 6, "gender": "male", "archetype": "Martian Desert Runner heavy gennie veteran with scarred bronze skin, sand-draped armor, amber goggles, carrying massive blue rocket launcher"},
    {"id": 32, "label": "Rocket Jock Alpha", "defaultRace": 1, "gender": "male", "archetype": "Terran male auburn-haired Rocket Jock pilot in retro clear bubble space helmet, cyan-blue NEO pressure suit with gold collar ring, holding laser pistol"},
    {"id": 33, "label": "Rocket Jock Nova", "defaultRace": 1, "gender": "female", "archetype": "Terran female dark-haired Rocket Jock pilot in retro clear bubble space helmet, cyan-cobalt flight suit, holding laser rifle"},
    {"id": 34, "label": "Star Pilot Valkyrie", "defaultRace": 2, "gender": "female", "archetype": "Martian female blonde starfighter pilot in retro clear bubble space helmet, crisp white-and-cyan NEO flight suit with gold trim, holding laser pistol"},
    {"id": 35, "label": "Orbital Ace", "defaultRace": 4, "gender": "male", "archetype": "Mercurian male red-haired orbital ace pilot in retro clear bubble space helmet, crisp white-and-cobalt EVA suit, holding laser carbine"},
]


def main() -> None:
    os.makedirs(OUT_ICON_DIR, exist_ok=True)
    os.makedirs(SCRATCH_DIR, exist_ok=True)
    chars = read_dax_archive(os.path.join(GAME_DIR, "CHARS.DAX"))

    # 1. Extract all 72 individual transparent RGBA pixel sprites
    for idx in range(36):
        for suffix, bid in (("ready", idx), ("action", 0x80 + idx)):
            w, h, px, pal = decode_icon(chars[bid])
            ow, oh, rgba = make_isometric_sprite_rgba(w, h, px, pal)
            write_rgba_png(os.path.join(OUT_ICON_DIR, f"icon_{idx:02d}_{suffix}.png"), ow, oh, rgba)

    # 2. Save icon catalog JSON into public/data/
    os.makedirs("public/data", exist_ok=True)
    with open("public/data/icons_catalog.json", "w") as f:
        json.dump(ICON_CATALOG, f, indent=2)

    # 3. Build 6 magnified 3x2 row reference sheets (6 icons per row) for Nano Banana 3 portrait batches
    scale = 6
    cell_w, cell_h = 24 * scale + 24, 24 * scale + 24
    for row_idx in range(6):
        W, H = 3 * cell_w, 2 * cell_h
        buf = bytearray(W * H * 4)
        for p in range(0, len(buf), 4):
            buf[p : p + 4] = bytes((18, 24, 38, 255))
        for local in range(6):
            icon_id = row_idx * 6 + local
            r, c = divmod(local, 3)
            ox, oy = c * cell_w + 12, r * cell_h + 12
            w, h, px, pal = decode_icon(chars[icon_id])
            for y in range(h):
                for x in range(w):
                    ci = px[y * w + x]
                    rgb = (24, 34, 54, 255) if ci == 8 else (*pal[ci], 255)
                    for sy in range(scale):
                        for sx in range(scale):
                            dst = ((oy + y * scale + sy) * W + (ox + x * scale + sx)) * 4
                            buf[dst : dst + 4] = bytes(rgb)
        write_rgba_png(os.path.join(SCRATCH_DIR, f"icon_row_{row_idx}.png"), W, H, bytes(buf))

    print(f"Extracted 72 transparent pixel sprites to {OUT_ICON_DIR}/ + 6 reference sheets to {SCRATCH_DIR}/")


if __name__ == "__main__":
    main()
