#!/usr/bin/env python3
"""
DAX binary extractor & rule/event-tree builder for Buck Rogers: Countdown to Doomsday.
Reads original DOS game files from game_data/unpacked/DOOMSDAY/ and writes structured
JSON outputs to data/parsed/ (no story text printed to stdout).
"""

import glob
import json
import os
import struct
from typing import Any, Dict, List, Optional, Tuple

GAME_DIR = "game_data/unpacked/DOOMSDAY"
OUT_DIR = "data/parsed"

# ---------------------------------------------------------------------------
# 1. DAX container + RLE decompression
# ---------------------------------------------------------------------------

def read_dax_archive(path: str) -> Dict[int, bytes]:
    with open(path, "rb") as f:
        data = f.read()
    if len(data) < 2:
        return {}
    dir_size = struct.unpack_from("<H", data, 0)[0]
    count = dir_size // 9
    data_base = 2 + dir_size
    entries: Dict[int, bytes] = {}
    for i in range(count):
        block_id, offset, raw_size, stored_size = struct.unpack_from("<BIHH", data, 2 + i * 9)
        if block_id in entries:
            continue  # first matching id wins
        pos = data_base + offset
        out = bytearray()
        while len(out) < raw_size and pos < len(data):
            c = data[pos]
            pos += 1
            if c <= 0x7E:
                n = c + 1
                out.extend(data[pos : pos + n])
                pos += n
            elif c >= 0x81:
                if pos >= len(data):
                    break
                val = data[pos]
                pos += 1
                out.extend(bytes([val]) * (256 - c))
            else:
                pass  # 0x7F or 0x80: no-op
        entries[block_id] = bytes(out[:raw_size])
    return entries


# ---------------------------------------------------------------------------
# 2. Constant tables (verified against TiCoKH gdconsts.pas & brctd-port)
# ---------------------------------------------------------------------------

ITEM_NAME_PARTS = [
    "",  # 1-indexed
    "Knife", "Mono", "Cutlass", "Sword", "D.R. X-bow", "Needle", "Gun",
    "Bolt", "Laser", "Pistol", "Rocket", "Microwave", "Rifle", "Heat",
    "Sonic Stunner", "Grenade", "Lnchr.", "Plasma Thrwr", "Martian",
    "Venusian", "Mercurian", "Lunarian", "Spacesuit", "Smartsuit",
    "Heavy Body", "Armor", "Battle armor", "w/fields", "Explosive", "Gas",
    "Stun", "Dazzle", "Chaff", "Aerosol Mist", "Demo Charge", "ECM package",
    "Protective", "Goggles", "Breathing Mask", "Rope", "Jetpack",
    "Poison Antidote", "Polearm", "mini",
]

WEAPON_CLASSES = {
    0: "Melee", 1: "Slug", 2: "Rocket", 3: "Laser", 4: "Microwave",
    5: "Heat", 6: "Sonic", 7: "Rocket Launcher", 8: "Grenade", 9: "Plasma",
}

ITEM_SLOTS = {
    0: "Weapon", 1: "Armor", 2: "Jetpack", 3: "Goggles",
    4: "Breathing Mask", 6: "Grenade Launcher", 7: "ECM", 8: "Misc",
}

RACE_NAMES = [
    "Monster", "Terran", "Martian", "Venusian", "Mercurian",
    "Tinker", "Desert Runner", "Lunarian", "Lowlander",
]

CAREER_NAMES = [
    "None", "Rocket Jock", "Medic", "Warrior", "Engineer", "Rogue", "Scout",
]

SHIP_TYPE_NAMES = [
    "", "Fighter", "Asterover", "Scout cruiser", "Lt freighter", "Hv freighter",
    "Md cruiser", "Lt transport", "Hv transport", "Hv cruiser", "Space liner", "Battler",
]

SHIP_SYSTEM_NAMES = [
    "Hull", "Sensors", "Control", "Life Support", "Fuel", "Engines",
]

SHIP_WEAPON_TABLE = [
    None,
    {"id": 1, "name": "Beam laser", "short": "Laser", "range": 6, "damage": 10, "targetBonus": 1, "reloadSize": 0, "infiniteAmmo": True},
    {"id": 2, "name": "Pumped laser", "short": "P-laser", "range": 4, "damage": 20, "targetBonus": 0, "reloadSize": 0, "infiniteAmmo": True},
    {"id": 3, "name": "Gyrocannon", "short": "Gyrocann", "range": 4, "damage": 10, "targetBonus": 1, "reloadSize": 50, "infiniteAmmo": False},
    {"id": 4, "name": "Missile mount", "short": "Missile", "range": 6, "damage": 40, "targetBonus": 0, "reloadSize": 4, "infiniteAmmo": False},
    {"id": 5, "name": "Heavy missile", "short": "Hv-missl", "range": 6, "damage": 60, "targetBonus": -1, "reloadSize": 4, "infiniteAmmo": False},
    {"id": 6, "name": "K-cannon", "short": "K-cannon", "range": 4, "damage": 100, "targetBonus": -3, "reloadSize": 6, "infiniteAmmo": False},
    {"id": 7, "name": "Light accel gun", "short": "acl-Cann", "range": 2, "damage": 20, "targetBonus": -1, "reloadSize": 15, "infiniteAmmo": False},
    {"id": 8, "name": "Heavy accel gun", "short": "hv-Accel", "range": 2, "damage": 30, "targetBonus": -2, "reloadSize": 10, "infiniteAmmo": False},
]

SKILL_DEFS = [
    # (id, name, isOffered, group)  groups: 6=TCH, 3=INT, 1=DEX, 5=CHA, 4=WIS
    (1, "Repair Electrical", 1, "TCH"), (2, "Repair Mechanical", 1, "TCH"),
    (3, "Repair Nuclear Engine", 1, "TCH"), (4, "Repair Life Support", 1, "TCH"),
    (5, "Repair Rocket Hull", 1, "TCH"), (6, "Jury Rig", 1, "TCH"),
    (7, "Bypass Security", 1, "TCH"), (8, "Open Lock", 1, "TCH"),
    (9, "Commo Operation", 1, "TCH"), (10, "Sensor Operation", 1, "TCH"),
    (11, "Demolitions", 1, "TCH"), (12, "Cook", 0, "TCH"),
    (13, "First Aid", 1, "TCH"), (14, "Repair Weapon", 1, "TCH"),
    (15, "Repair Computer", 0, "TCH"), (16, "Life Suspension Tech", 1, "TCH"),
    (17, "Treat Light Wounds", 1, "TCH"), (18, "Treat Serious Wounds", 1, "TCH"),
    (19, "Treat Critical Wounds", 1, "TCH"), (20, "Treat Poisoning", 1, "TCH"),
    (21, "Treat Stun/Paralysis", 1, "TCH"), (22, "Treat Disease", 1, "TCH"),
    (23, "Diagnose", 1, "TCH"), (24, "General Knowledge", 0, "INT"),
    (25, "Ship Lore", 0, "INT"), (26, "Composition", 0, "INT"),
    (27, "Mathematics", 1, "INT"), (28, "Physics", 0, "INT"),
    (29, "Geology", 0, "INT"), (30, "Planetology", 1, "INT"),
    (31, "Battle Tactics", 1, "INT"), (32, "Chemistry", 0, "INT"),
    (33, "Biology", 0, "INT"), (34, "Design Engineering", 0, "INT"),
    (35, "History", 0, "INT"), (36, "Astronomy", 1, "INT"),
    (37, "Botany", 0, "INT"), (38, "Literature", 0, "INT"),
    (39, "Economics", 0, "INT"), (40, "Metallurgy", 0, "INT"),
    (41, "Speak/Read Lang.", 0, "INT"), (42, "Law", 0, "INT"),
    (43, "Programming", 1, "INT"), (44, "Cryptography", 0, "INT"),
    (45, "Library Search", 1, "INT"), (46, "Astrogation", 1, "INT"),
    (47, "Navigation", 1, "INT"), (48, "Mimic", 0, "INT"),
    (49, "Memorize", 0, "INT"), (50, "Disguise", 1, "INT"),
    (51, "Pilot Rocket", 1, "DEX"), (52, "Pilot Fixed Wing", 1, "DEX"),
    (53, "Drive Ground Car", 1, "DEX"), (54, "Pilot Rotor Wing", 1, "DEX"),
    (55, "Drive Motorcycle", 0, "DEX"), (56, "Use Jetpack", 1, "DEX"),
    (57, "Pilot Ship/Sub", 0, "DEX"), (58, "Drive Hvy Grnd Vehc", 0, "DEX"),
    (59, "Drive Jetcar", 1, "DEX"), (60, "Animal Riding", 0, "DEX"),
    (61, "Hide in Shadows", 1, "DEX"), (62, "Move Silently", 1, "DEX"),
    (63, "Pick Pockets", 1, "DEX"), (64, "Acrobatics", 1, "DEX"),
    (65, "Climb", 1, "DEX"), (66, "Swimming", 0, "DEX"),
    (67, "Maneuver in 0G", 1, "DEX"), (68, "Play Instrument", 0, "DEX"),
    (69, "Paint/Draw", 0, "DEX"), (70, "Hypnosis", 0, "CHA"),
    (71, "Act", 1, "CHA"), (72, "Intimidate", 1, "CHA"),
    (73, "Leadership", 1, "CHA"), (74, "Befriend Animal", 1, "CHA"),
    (75, "Animal Training", 0, "CHA"), (76, "Fast Talk/Convince", 1, "CHA"),
    (77, "Singing", 1, "CHA"), (78, "Distract", 1, "CHA"),
    (79, "Etiquette", 1, "CHA"), (80, "Tracking", 1, "WIS"),
    (81, "Shadowing", 1, "WIS"), (82, "Read Lips", 0, "WIS"),
    (83, "Notice", 1, "WIS"), (84, "Planetary Survival", 1, "WIS"),
]

ECL_SOUND_COMMANDS = [
    0, 12, 9, 16, 7, 10, 11, 18, 14, 3, 4, 5, 6, 8, 13, 17, 16, 19, 19, 19, 20
]

ITEM_LIST_STARTS = [1, 17, 22, 26, 33, 37, 42, 46, 51, 61, 69, 73, 79, 83, 88, 92]
ITEM_LIST_COUNTS = [16, 5, 4, 7, 4, 5, 4, 5, 10, 8, 4, 6, 4, 5, 4, 38]
ITEM_LIST_ENTRIES = [
    1, 3, 4, 6, 7, 9, 10, 12, 14, 15, 20, 21, 28, 29, 30, 31, 2, 8, 11, 13, 16,
    22, 27, 29, 30, 2, 3, 4, 6, 8, 9, 13, 20, 21, 27, 31, 2, 8, 11, 13, 16, 20,
    26, 28, 29, 39, 42, 45, 47, 51, 26, 27, 30, 31, 35, 36, 37, 38, 92, 93, 1,
    2, 3, 4, 8, 19, 40, 41, 9, 13, 45, 48, 26, 34, 35, 36, 37, 38, 1, 3, 14, 16,
    20, 21, 22, 27, 30, 10, 11, 46, 50, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
    32, 33, 34, 35, 36, 37, 38,
]


def build_rules_json() -> Dict[str, Any]:
    shops = {}
    for idx in range(16):
        s = ITEM_LIST_STARTS[idx] - 1
        c = ITEM_LIST_COUNTS[idx]
        shops[str(idx + 1)] = ITEM_LIST_ENTRIES[s : s + c]

    return {
        "version": "1.0.0",
        "source": "Buck Rogers: Countdown to Doomsday (DOS v1.00 / TiCoKH / brctd-port)",
        "partySize": {"min": 1, "max": 6, "maxWithNpcs": 8},
        "races": [
            {"id": 1, "name": "Terran", "playable": True, "statAdjust": [0, 0, 1, 0, 1, 0, 0], "baseMove": 12, "allowedCareers": [1, 2, 3, 4, 5], "saveAdjust": [1, 0, 0, 0, 0, 0, 0, 0]},
            {"id": 2, "name": "Martian", "playable": True, "statAdjust": [-1, 1, -1, 0, -1, 1, 0], "baseMove": 12, "allowedCareers": [1, 2, 3, 4, 5], "saveAdjust": [-1, 0, 0, 0, 1, 1, -1, 1]},
            {"id": 3, "name": "Venusian", "playable": True, "statAdjust": [0, -1, 1, 0, 1, -1, 0], "baseMove": 12, "allowedCareers": [1, 2, 3, 4, 5], "saveAdjust": [1, 3, 0, 1, 1, -2, 3, -2]},
            {"id": 4, "name": "Mercurian", "playable": True, "statAdjust": [-1, 1, 1, 0, 0, 0, 0], "baseMove": 12, "allowedCareers": [1, 2, 3, 4, 5], "saveAdjust": [1, 0, 0, 0, 3, 1, 4, -3]},
            {"id": 5, "name": "Tinker", "playable": True, "statAdjust": [-2, 3, -2, 0, 0, 0, 3], "baseMove": 9, "allowedCareers": [2, 4], "saveAdjust": [0, -1, -3, -2, 0, 0, 0, 0]},
            {"id": 6, "name": "Desert Runner", "playable": True, "statAdjust": [2, 2, 1, 0, 0, -1, 0], "baseMove": 15, "allowedCareers": [1, 3, 4], "saveAdjust": [2, 0, 1, 1, 2, 2, -3, 4], "unarmedOverride": {"rolls": 1, "dice": 3, "bonus": 1}},
            {"id": 7, "name": "Lunarian", "playable": False, "statAdjust": [-2, 1, -1, 2, 0, 0, 0], "baseMove": 15, "allowedCareers": [1, 2, 3, 4, 5], "saveAdjust": [0, -1, 0, 0, 2, 2, -1, -1]},
            {"id": 8, "name": "Lowlander", "playable": False, "statAdjust": [3, 0, 1, 0, 0, -3, 1], "baseMove": 15, "allowedCareers": [3, 4], "saveAdjust": [2, 4, 2, 3, 1, -4, 6, -6]},
        ],
        "careers": [
            {"id": 1, "name": "Rocket Jock", "playable": True, "hitDie": 6, "statMins": [1, 13, 1, 11, 1, 12, 1], "baseCombatByLevel": [40, 40, 40, 41, 41, 42, 42, 43, 43, 44], "xpTable": [1250, 2500, 5000, 10000, 20000, 40000, 70000, 110000], "careerSkills": [83, 67, 56, 51, 52, 53, 54, 59], "bonusSkills": list(range(51, 60)), "startingIcons": {"male": 32, "female": 33}},
            {"id": 2, "name": "Medic", "playable": True, "hitDie": 6, "statMins": [1, 12, 1, 12, 12, 1, 1], "baseCombatByLevel": [40, 40, 40, 40, 42, 42, 42, 44, 44, 44], "xpTable": [1500, 3000, 6000, 12000, 24000, 48000, 96000, 192000], "careerSkills": [17, 18, 19, 23, 20, 21, 22, 16], "exclusiveSkills": list(range(16, 24)), "startingIcons": {"male": 0, "female": 1}},
            {"id": 3, "name": "Warrior", "playable": True, "hitDie": 10, "statMins": [10, 8, 10, 8, 1, 1, 1], "baseCombatByLevel": [40, 40, 41, 42, 43, 44, 45, 46, 47, 48], "xpTable": [2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000], "careerSkills": [83, 73, 31, 67, 56, 62, 11, 14], "weaponSpecialization": True, "startingIcons": {"male": 3, "female": 6}},
            {"id": 4, "name": "Engineer", "playable": True, "hitDie": 8, "statMins": [10, 1, 12, 8, 1, 1, 13], "baseCombatByLevel": [40, 40, 40, 40, 42, 42, 42, 44, 44, 44], "xpTable": [1250, 2500, 5000, 10000, 20000, 40000, 70000, 110000], "careerSkills": [83, 1, 2, 3, 4, 5, 6, 67], "startingIcons": {"male": 7, "female": 15}},
            {"id": 5, "name": "Rogue", "playable": True, "hitDie": 6, "statMins": [1, 13, 1, 8, 9, 13, 1], "baseCombatByLevel": [40, 40, 40, 41, 41, 42, 42, 43, 43, 44], "xpTable": [1250, 2500, 5000, 10000, 20000, 40000, 70000, 110000], "careerSkills": [83, 7, 8, 61, 62, 63, 65, 76], "bonusSkills": [7, 8, 61, 62, 63, 65, 75, 76, 82, 83], "startingIcons": {"male": 21, "female": 25}},
            {"id": 6, "name": "Scout", "playable": False, "hitDie": 6, "statMins": [1, 1, 8, 8, 9, 8, 1], "baseCombatByLevel": [40, 40, 41, 42, 43, 44, 45, 46, 47, 48], "xpTable": [2250, 4500, 9000, 18000, 36000, 75000, 150000, 300000], "careerSkills": [83, 60, 74, 62, 65, 80, 84, 30]},
        ],
        "baseSaves": [15, 14, 14, 13, 13, 16, 13, 13],
        "abilityTables": {
            "conLevelBonus": [-3, -2, -2, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 5, 6, 6],
            "dexArmorAdj": [-5, -5, -4, -3, -2, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 4, 4, 5, 5],
            "dexMissileAdj": [-6, -4, -3, -2, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 3, 3, 4, 4],
            "strToHitAdj": [-5, -4, -3, -2, -2, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 3, 4, 4],
            "strDamageAdj": [-4, -3, -2, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 4, 6, 8, 10],
            "weightAllowance": [2, 4, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 170, 220, 400, 600, 900, 1200],
        },
        "skills": [
            {"id": sid, "name": name, "offered": bool(off), "ability": grp}
            for sid, name, off, grp in SKILL_DEFS
        ],
        "skillPrerequisites": {
            "3": [{"skill": 2, "gt": 9}],
            "4": [{"skill": 1, "gt": 29}, {"skill": 2, "gt": 24}],
            "5": [{"skill": 2, "gt": 9}],
            "6": [{"skill": 1, "gt": 9}, {"skill": 2, "gt": 9}],
            "15": [{"skill": 1, "gt": 39}],
            "18": [{"skill": 17, "gt": 29}],
            "19": [{"skill": 18, "gt": 39}],
            "20": [{"skill": 23, "gt": 14}],
            "22": [{"skill": 23, "gt": 24}],
            "26": {"any": [{"skill": 77, "gt": 19}, {"skill": 68, "gt": 19}, {"skill": 38, "gt": 19}]},
            "43": [{"skill": 27, "gt": 9}],
            "46": [{"skill": 36, "gt": 19}, {"skill": 27, "gt": 24}],
            "47": [{"skill": 36, "gt": 14}, {"skill": 27, "gt": 24}],
            "75": [{"skill": 74, "gt": 19}],
            "84": [{"skill": 30, "gt": 9}],
        },
        "spaceCombat": {
            "systems": SHIP_SYSTEM_NAMES,
            "systemHitChances": [28, 9, 9, 13, 10, 18, 13],
            "repairSkills": [5, 1, 2, 4, None, 3, 14],
            "repairDice": [20, 4, 4, 8, 0, 12],
            "enemyXp": [300, 3000, 12600, 2500, 4600],
            "weapons": [w for w in SHIP_WEAPON_TABLE if w is not None],
        },
        "shops": shops,
        "eclSoundCommands": ECL_SOUND_COMMANDS,
    }


# ---------------------------------------------------------------------------
# 3. Items, Monsters, Ships parsers
# ---------------------------------------------------------------------------

def build_item_name(name_ids: Tuple[int, int, int]) -> str:
    parts = []
    for nid in reversed(name_ids):
        if 1 <= nid < len(ITEM_NAME_PARTS):
            parts.append(ITEM_NAME_PARTS[nid])
    return " ".join(parts).strip()


def parse_item_template(buf: bytes, off: int) -> Dict[str, Any]:
    item_type, n1, n2, n3, plus, save_b, flags, unid, weight, qty, value, sp1, sp2, sp3 = struct.unpack_from(
        "<BBBBbbBBHBHBBB", buf, off
    )
    return {
        "itemType": item_type,
        "name": build_item_name((n1, n2, n3)),
        "nameIds": [n1, n2, n3],
        "plus": plus,
        "saveBonus": save_b,
        "flags": flags,
        "readied": bool(flags & 0x80),
        "notTreasure": bool(flags & 0x40),
        "ammoClip": bool(flags & 0x20),
        "weight": weight,
        "quantity": qty,
        "value": value,
        "special": [sp1, sp2, sp3],
    }


def parse_items() -> Dict[str, Any]:
    with open(os.path.join(GAME_DIR, "ITEMS"), "rb") as f:
        raw_types = f.read()
    item_types = []
    for i in range(len(raw_types) // 9):
        slot, rof2, wcls, heavy, dcnt, dsides, dbonus, rng, cons = struct.unpack_from("<BBBBBBbBB", raw_types, i * 9)
        entry: Dict[str, Any] = {
            "id": i,
            "slot": slot,
            "slotName": ITEM_SLOTS.get(slot, f"Slot_{slot}"),
            "attacksPerTwoRounds": rof2,
            "weaponClassOrArmor": wcls,
            "isHeavy": bool(heavy),
            "diceCount": dcnt,
            "diceSides": dsides,
            "damageBonus": dbonus,
            "range": 1 if rng in (0, 255) else rng,
            "isConsumable": bool(cons),
        }
        if slot == 0:
            entry["weaponClassName"] = WEAPON_CLASSES.get(wcls, f"Class_{wcls}")
        elif slot == 1:
            entry["armorBonus"] = wcls - 50
        item_types.append(entry)

    item0_dax = read_dax_archive(os.path.join(GAME_DIR, "ITEM0.DAX"))
    tmpl_raw = item0_dax.get(1, b"")
    templates = []
    for i in range(len(tmpl_raw) // 16):
        t = parse_item_template(tmpl_raw, i * 16)
        t["id"] = i + 1
        templates.append(t)

    return {"itemTypes": item_types, "templates": templates}


def read_pascal_str(buf: bytes, off: int, max_len: int) -> str:
    n = min(buf[off], max_len)
    return buf[off + 1 : off + 1 + n].decode("latin1", errors="replace").strip()


def parse_monsters() -> List[Dict[str, Any]]:
    cha = read_dax_archive(os.path.join(GAME_DIR, "MON0CHA.DAX"))
    itm = read_dax_archive(os.path.join(GAME_DIR, "MON0ITM.DAX"))
    spc = read_dax_archive(os.path.join(GAME_DIR, "MON0SPC.DAX"))

    monsters = []
    for mid in sorted(cha.keys()):
        b = cha[mid]
        if len(b) < 259:
            continue
        name = read_pascal_str(b, 0x00, 15)
        abilities = list(b[0x10:0x17])
        saves = list(b[0x1E:0x26])
        gender, race, career, level = struct.unpack_from("<BBBb", b, 0x26)
        credits, xp = struct.unpack_from("<ii", b, 0x2B)
        base_combat = b[0x33]
        icon_dim = b[0x34] & 0x7F
        base_move = b[0x36]
        base_ac = struct.unpack_from("<b", b, 0x37)[0]
        scale1, scale2 = b[0x3B], b[0x3C]
        ur1, ur2, ud1, ud2 = b[0x3D], b[0x3E], b[0x3F], b[0x40]
        um1, um2 = struct.unpack_from("<bb", b, 0x41)
        hp_max = struct.unpack_from("<H", b, 0x45)[0]
        armor_flags = b[0x48]
        is_companion = bool(b[0x4C])
        skills = {str(k + 1): b[0x4D + k] for k in range(84) if b[0x4D + k] > 0}
        xp_award = struct.unpack_from("<H", b, 0xB2)[0]
        icon_id = b[0xB8]
        side = struct.unpack_from("<b", b, 0xD6)[0]
        hp_cur = struct.unpack_from("<H", b, 0xE3)[0]
        npc_byte = b[0xE7]

        gear = []
        if mid in itm:
            raw_i = itm[mid]
            for off in range(0, len(raw_i) - 61, 62):
                iname = read_pascal_str(raw_i, off, 40)
                t = parse_item_template(raw_i, off + 0x2E)
                if iname:
                    t["displayName"] = iname
                gear.append(t)

        effects = []
        if mid in spc:
            raw_s = spc[mid]
            for off in range(0, len(raw_s) - 8, 9):
                eid, dur, strength, on_rem = struct.unpack_from("<BHbB", raw_s, off)
                effects.append({"effectId": eid, "duration": dur, "strength": strength, "callsOnRemove": bool(on_rem)})

        monsters.append({
            "id": mid,
            "name": name,
            "race": race,
            "raceName": RACE_NAMES[race] if race < len(RACE_NAMES) else f"Race_{race}",
            "career": career,
            "careerName": CAREER_NAMES[career] if career < len(CAREER_NAMES) else f"Career_{career}",
            "level": level,
            "abilities": abilities,
            "saves": saves,
            "hpMax": hp_max,
            "hpCurrent": hp_cur,
            "baseCombat": base_combat,
            "baseAC": 60 - base_ac,
            "baseMove": base_move,
            "iconDim": icon_dim,
            "iconId": icon_id,
            "unarmed": [
                {"rof2": scale1, "rolls": ur1, "dice": ud1, "bonus": um1},
                {"rof2": scale2, "rolls": ur2, "dice": ud2, "bonus": um2},
            ],
            "armorFlags": armor_flags,
            "xpAward": xp_award,
            "credits": credits,
            "side": side,
            "isCompanion": is_companion,
            "npcByte": npc_byte,
            "skills": skills,
            "gear": gear,
            "effects": effects,
        })
    return monsters


def parse_ships() -> Dict[str, Any]:
    ships_dax = read_dax_archive(os.path.join(GAME_DIR, "SHIPS.DAX"))

    def decode_ship(bid: int, b: bytes) -> Dict[str, Any]:
        name = read_pascal_str(b, 0x00, 15)
        tonnage, length, width = struct.unpack_from("<hhh", b, 0x10)
        sys_cur = list(struct.unpack_from("<6h", b, 0x16))
        sys_max = list(struct.unpack_from("<6h", b, 0x22))
        cargo, crew = struct.unpack_from("<hh", b, 0x2E)
        ac, pilot_sk, rep_sk, gun_val, base_spd, react, man, stype, race = struct.unpack_from("<bBBBbBBBB", b, 0x32)
        weapons = []
        for slot in range(8):
            k, wmax, wcur, _pad, ammo, reloads = struct.unpack_from("<BBBBBB", b, 0x3C + slot * 6)
            wid = k & 0x7F
            if wid > 0:
                wdef = SHIP_WEAPON_TABLE[wid] if wid < len(SHIP_WEAPON_TABLE) else None
                weapons.append({
                    "slot": slot,
                    "mount": "crew" if (k & 0x80) else "pilot",
                    "weaponId": wid,
                    "weaponName": wdef["name"] if wdef else f"Weapon_{wid}",
                    "maxStatus": wmax,
                    "status": wcur,
                    "ammo": ammo,
                    "reloads": reloads,
                })
        return {
            "blockId": bid,
            "name": name,
            "shipType": stype,
            "shipTypeName": SHIP_TYPE_NAMES[stype] if stype < len(SHIP_TYPE_NAMES) else f"Type_{stype}",
            "race": race,
            "tonnage": tonnage,
            "length": length,
            "width": width,
            "cargo": cargo,
            "crew": crew,
            "armorClass": ac,
            "pilotSkill": pilot_sk,
            "repairSkill": rep_sk,
            "gunneryValue": gun_val,
            "baseSpeed": base_spd,
            "reaction": react,
            "maneuver": man,
            "systems": {
                SHIP_SYSTEM_NAMES[i]: {"current": sys_cur[i], "max": sys_max[i]}
                for i in range(6)
            },
            "weapons": weapons,
        }

    party_ship = decode_ship(50, ships_dax[50]) if 50 in ships_dax else None
    enemies = [decode_ship(bid, ships_dax[bid]) for bid in range(40, 45) if bid in ships_dax]
    return {"partyShip": party_ship, "enemyShips": enemies, "allBlockIds": sorted(ships_dax.keys())}


# ---------------------------------------------------------------------------
# 4. GEO & WALLDEF maps parser
# ---------------------------------------------------------------------------

def parse_maps() -> Dict[str, Any]:
    maps: Dict[str, Any] = {}
    for ds in range(1, 7):
        geo_path = os.path.join(GAME_DIR, f"GEO{ds}.DAX")
        wd_path = os.path.join(GAME_DIR, f"WALLDEF{ds}.DAX")
        geo_arch = read_dax_archive(geo_path) if os.path.exists(geo_path) else {}
        wd_arch = read_dax_archive(wd_path) if os.path.exists(wd_path) else {}

        ds_maps = {}
        for gid in sorted(geo_arch.keys()):
            raw = geo_arch[gid]
            if len(raw) < 1026:
                continue
            cells = []
            unique_events = set()
            door_count = 0
            for y in range(16):
                row = []
                for x in range(16):
                    idx = y * 16 + x
                    ne = raw[0x002 + idx]
                    sw = raw[0x102 + idx]
                    ev = raw[0x202 + idx]
                    bar = raw[0x302 + idx]
                    wN, wE = (ne >> 4) & 0xF, ne & 0xF
                    wS, wW = (sw >> 4) & 0xF, sw & 0xF
                    bN = bar & 0x3
                    bE = (bar >> 2) & 0x3
                    bS = (bar >> 4) & 0x3
                    bW = (bar >> 6) & 0x3
                    for w, b in ((wN, bN), (wE, bE), (wS, bS), (wW, bW)):
                        if w > 0 and b == 1:
                            door_count += 1
                    ev_id = ev & 0x7F
                    if ev_id > 0:
                        unique_events.add(ev_id)
                    row.append({
                        "walls": [wN, wE, wS, wW],
                        "barriers": [bN, bE, bS, bW],
                        "event": ev_id,
                        "altBackdrop": bool(ev & 0x80),
                    })
                cells.append(row)
            ds_maps[str(gid)] = {
                "dataSet": ds,
                "geoId": gid,
                "width": 16,
                "height": 16,
                "doorSides": door_count,
                "uniqueEventIds": sorted(unique_events),
                "grid": cells,
            }
        maps[f"dataset_{ds}"] = {
            "geoBlocks": ds_maps,
            "wallDefIds": sorted(wd_arch.keys()),
        }
    return maps


# ---------------------------------------------------------------------------
# 5. ECL Bytecode Disassembler & Structural Event Tree Extractor
# ---------------------------------------------------------------------------

OP_NAMES = {
    0x00: "EXIT", 0x01: "GOTO", 0x02: "GOSUB", 0x03: "COMPARE", 0x04: "ADD",
    0x05: "SUB", 0x06: "DIV", 0x07: "MUL", 0x08: "RANDOM", 0x09: "SAVE",
    0x0A: "SET_CHAR", 0x0B: "ADD_MONSTERS", 0x0C: "SPRITE_START", 0x0D: "SPRITE_ADVANCE",
    0x0E: "PICTURE", 0x0F: "INPUT_NUMBER", 0x10: "INPUT_STRING", 0x11: "PRINT",
    0x12: "PRINT_CLEAR", 0x13: "RETURN", 0x14: "AND_COMPARE", 0x15: "LIST_MENU",
    0x16: "IF_EQ", 0x17: "IF_NE", 0x18: "IF_LT", 0x19: "IF_GT", 0x1A: "IF_LE",
    0x1B: "IF_GE", 0x1C: "CLEAR_MONSTERS", 0x1D: "SET_SPEAKER", 0x1E: "PARTY_STAT",
    0x1F: "SPACE_COMBAT", 0x20: "LOAD_ECL", 0x21: "LOAD_GEO", 0x22: "SKILL_CHECK_QUIET",
    0x23: "SKILL_CHECK", 0x24: "COMBAT", 0x25: "ON_GOTO", 0x26: "ON_GOSUB",
    0x27: "TREASURE", 0x28: "ROB", 0x29: "WAIT", 0x2A: "LOAD_INDEXED",
    0x2B: "MENU", 0x2C: "YES_NO", 0x2D: "CALL", 0x2E: "DAMAGE",
    0x2F: "AND", 0x30: "OR", 0x31: "ACTION_MENU", 0x32: "PARTY_HAS_ITEM",
    0x33: "NEWLINE", 0x34: "PASS_TIME", 0x35: "STORE_INDEXED", 0x36: "ADD_NPC",
    0x37: "LOAD_WALLS", 0x38: "TEAM_MENU", 0x39: "PICK_CHARACTER", 0x3A: "DELAY",
    0x3B: "INVALID_3B", 0x3C: "INVALID_3C", 0x3D: "REDRAW", 0x3E: "REMOVE_CHAR",
    0x3F: "LOGBOOK", 0x40: "TAKE_ITEM", 0x41: "GIVE_XP", 0x42: "CLEAR_EXIT",
    0x43: "SOUND", 0x44: "NOP", 0x45: "WALL_DISTANCE", 0x46: "LOOP_SET",
    0x47: "LOOP_NEXT", 0x48: "STASH_ITEMS", 0x49: "SKILL_DAMAGE", 0x4A: "COMBAT_SOLO",
    0x4B: "SHOP", 0x4C: "SET_MODE",
}

K_ARGS = [
    0, 1, 1, 2, 3, 3, 3, 3, 2, 2, 1, 3, 4, 0, 1, 2,
    2, 1, 1, 0, 4, 3, 0, 0, 0, 0, 0, 0, 0, 2, 6, 4,
    1, 3, 3, 3, 0, 2, 2, 2, 3, 0, 3, 2, 0, 1, 5, 3,
    3, 2, 1, 0, 2, 3, 2, 3, 1, 1, 0, -1, -1, 0, 0, 2,
    2, 2, 0, 1, 0, 2, 2, 0, 1, 6, 0, 1, 2,
]

SKIP_ARGS_1 = {0x01, 0x02, 0x0A, 0x0E, 0x11, 0x12, 0x20, 0x2D, 0x32, 0x34, 0x36, 0x38, 0x39, 0x3C, 0x43, 0x48, 0x4B}
SKIP_ARGS_2 = {0x03, 0x08, 0x09, 0x0F, 0x10, 0x1F, 0x41, 0x40, 0x1D, 0x3F, 0x45, 0x46, 0x4C}
SKIP_ARGS_3 = {0x04, 0x05, 0x06, 0x07, 0x0B, 0x0C, 0x21, 0x28, 0x2A, 0x2F, 0x30, 0x35, 0x37, 0x3B, 0x22, 0x23}


def skip_args_count(op: int) -> int:
    if op in SKIP_ARGS_1: return 1
    if op in SKIP_ARGS_2: return 2
    if op in SKIP_ARGS_3: return 3
    if op == 0x14: return 4
    if op == 0x2E: return 5
    if op in (0x1E, 0x49): return 6
    return -1


def unpack_text(buf: bytes) -> str:
    out = []
    n = len(buf)
    for i in range(0, n, 3):
        g = min(3, n - i)
        b0 = buf[i]
        b1 = buf[i + 1] if g > 1 else 0
        b2 = buf[i + 2] if g > 2 else 0
        codes = [
            b0 >> 2,
            ((b0 & 3) << 4) | (b1 >> 4),
            ((b1 & 0xF) << 2) | (b2 >> 6),
            b2 & 0x3F,
        ]
        for k in range(g + 1):
            c = codes[k]
            if c:
                out.append(chr(c + 0x40 if c < 0x20 else c))
    return "".join(out)


def decode_operand(mem: bytes, base: int, pc: int) -> Tuple[Dict[str, Any], int]:
    t = mem[pc + 1 - base]
    lo = mem[pc + 2 - base]
    pc += 2
    op: Dict[str, Any] = {"type": t}
    if t == 0x00:
        op["kind"] = "imm8"
        op["val"] = lo
    elif t in (0x01, 0x02, 0x03, 0x05, 0x81):
        pc += 1
        hi = mem[pc - base]
        word = lo | (hi << 8)
        op["word"] = word
        if t == 0x02:
            op["kind"] = "imm16"
            op["val"] = word
        elif t == 0x81:
            op["kind"] = "str_var"
            op["addr"] = word
        else:
            op["kind"] = {0x01: "var8", 0x03: "var16", 0x05: "var32"}[t]
            op["addr"] = word
    elif t == 0x04:
        hi = mem[pc + 1 - base]
        b2 = mem[pc + 2 - base]
        b3 = mem[pc + 3 - base]
        pc += 3
        low = struct.unpack("<h", bytes([lo, hi]))[0]
        op["kind"] = "imm32"
        op["val"] = ((b3 << 24) + (b2 << 16) + low) & 0xFFFFFFFF
    elif t == 0x80:
        packed = mem[pc + 1 - base : pc + 1 - base + lo]
        pc += lo
        op["kind"] = "str_lit"
        op["text"] = unpack_text(packed)
    else:
        op["kind"] = "unknown"
        op["lo"] = lo
    return op, pc


def static_val(arg: Dict[str, Any]) -> Optional[int]:
    if arg["kind"] in ("imm8", "imm16", "imm32"):
        return arg["val"]
    if arg["kind"] == "str_var":
        return arg["addr"]
    return None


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


def parse_ecl_block(data_set: int, block_id: int, raw: bytes) -> Dict[str, Any]:
    base = 0x8000
    body = raw[2:]
    mem = bytearray(body)
    if len(mem) < 0x2401:
        mem.extend(bytes(0x2401 - len(mem)))
    limit = base + len(mem)

    # 5 entry points
    pc = base
    entries = []
    for _ in range(5):
        arg, pc = decode_operand(mem, base, pc)
        entries.append(arg.get("word", 0))
        pc += 1

    # Reachability traversal matching brctd-port Script::validate
    insns: Dict[int, Dict[str, Any]] = {}
    todo = list(entries)

    while todo:
        addr = todo.pop()
        if addr in insns or addr < base or addr >= limit:
            continue
        op = mem[addr - base]
        if op >= len(K_ARGS) or K_ARGS[op] < 0:
            insns[addr] = {"addr": addr, "op": op, "mnemonic": OP_NAMES.get(op, f"OP_{op:02X}"), "args": [], "size": 1}
            continue
        cur_pc = addr
        args = []
        ok = True
        try:
            for _ in range(K_ARGS[op]):
                a, cur_pc = decode_operand(mem, base, cur_pc)
                args.append(a)
            if op in (0x15, 0x25, 0x26, 0x27, 0x2B, 0x31):
                m = static_val(args[-1])
                if m is not None and (m & 0xFF) <= 63:
                    for _ in range(m & 0xFF):
                        a, cur_pc = decode_operand(mem, base, cur_pc)
                        args.append(a)
                else:
                    ok = False
        except IndexError:
            ok = False

        size = cur_pc + 1 - addr
        insns[addr] = {
            "addr": addr,
            "op": op,
            "mnemonic": OP_NAMES.get(op, f"OP_{op:02X}"),
            "args": args,
            "size": size,
        }
        if not ok:
            continue
        nxt = addr + size
        if op in (0x01, 0x02):
            v = args[0].get("word")
            if v is not None:
                todo.append(v)
        elif op in (0x25, 0x26):
            for a in args[2:]:
                v = a.get("word")
                if v is not None:
                    todo.append(v)
        if 0x16 <= op <= 0x1B:
            # Skip next instruction
            if nxt < limit:
                sn = skip_args_count(mem[nxt - base])
                if sn < 0:
                    skip_sz = 1
                else:
                    spc = nxt
                    try:
                        for _ in range(sn):
                            _, spc = decode_operand(mem, base, spc)
                        skip_sz = spc + 1 - nxt
                    except IndexError:
                        skip_sz = 1
                todo.append(nxt + skip_sz)
        q8 = (op == 0x49 and static_val(args[1]) == 0)
        if op not in (0x00, 0x01, 0x13, 0x20, 0x42) and not q8:
            todo.append(nxt)

    # Extract structural triggers (non-spoiler mechanics/asset hooks)
    pictures = []
    sprites = []
    logbooks = []
    combats = []
    monsters_spawned = []
    space_combats = []
    transitions = []
    geo_loads = []
    wall_loads = []
    shops = []
    npcs = []
    sounds = []
    skill_checks = []
    dataset_writes = []
    area_kind_writes = []
    planet_writes = []
    event_id_checks = []

    sorted_addrs = sorted(insns.keys())
    for idx, addr in enumerate(sorted_addrs):
        ins = insns[addr]
        op = ins["op"]
        args = ins["args"]

        if op == 0x0E and args:
            pid = static_val(args[0])
            arch, resolved_id = resolve_pic_archive(data_set, pid) if pid is not None else ("DYNAMIC", -1)
            pictures.append({"addr": f"0x{addr:04X}", "op": "PICTURE", "picId": pid, "archive": arch})
        elif op == 0x4C and len(args) >= 2:
            mode = static_val(args[0])
            pid = static_val(args[1])
            arch, _ = resolve_pic_archive(data_set, pid) if pid is not None else ("DYNAMIC", -1)
            pictures.append({"addr": f"0x{addr:04X}", "op": "SET_MODE", "mode": mode, "picId": pid, "archive": arch})
        elif op == 0x0C and len(args) >= 4:
            sprites.append({
                "addr": f"0x{addr:04X}",
                "spritId": static_val(args[0]),
                "maxDist": static_val(args[1]),
                "picId": static_val(args[2]),
                "approachMask": static_val(args[3]),
            })
        elif op == 0x3F and len(args) >= 2:
            logbooks.append({"addr": f"0x{addr:04X}", "entryNum": static_val(args[1])})
        elif op in (0x24, 0x4A):
            combats.append({"addr": f"0x{addr:04X}", "solo": op == 0x4A})
        elif op == 0x0B and len(args) >= 3:
            monsters_spawned.append({
                "addr": f"0x{addr:04X}",
                "monsterId": static_val(args[0]),
                "count": static_val(args[1]),
                "cpicId": static_val(args[2]),
            })
        elif op == 0x1F and len(args) >= 4:
            space_combats.append({
                "addr": f"0x{addr:04X}",
                "enemyShipType": static_val(args[0]),
                "pilotSkill": static_val(args[2]),
                "gunneryThac0": static_val(args[3]),
            })
        elif op == 0x20 and args:
            transitions.append({"addr": f"0x{addr:04X}", "targetEcl": static_val(args[0])})
        elif op == 0x21 and args:
            geo_loads.append({"addr": f"0x{addr:04X}", "geoId": static_val(args[0])})
        elif op == 0x37 and len(args) >= 3:
            wall_loads.append({"addr": f"0x{addr:04X}", "slots": [static_val(a) for a in args[:3]]})
        elif op == 0x4B and args:
            shops.append({"addr": f"0x{addr:04X}", "shopListId": static_val(args[0])})
        elif op == 0x36 and len(args) >= 2:
            npcs.append({"addr": f"0x{addr:04X}", "monsterId": static_val(args[0]), "moraleX2": static_val(args[1])})
        elif op == 0x43 and args:
            sidx = static_val(args[0])
            cmd = ECL_SOUND_COMMANDS[sidx] if (sidx is not None and 0 <= sidx < len(ECL_SOUND_COMMANDS)) else None
            sounds.append({"addr": f"0x{addr:04X}", "op": "SOUND", "eclSoundIdx": sidx, "soundCmd": cmd})
        elif op == 0x2D and args:
            raw_addr = static_val(args[0])
            if raw_addr is not None and ((raw_addr - 0x7FFF) & 0xFFFF) == 0x3204:
                sounds.append({"addr": f"0x{addr:04X}", "op": "CALL_SOUND_OR_MUSIC"})
        elif op in (0x22, 0x23, 0x49) and len(args) >= 3:
            skill_checks.append({
                "addr": f"0x{addr:04X}",
                "op": ins["mnemonic"],
                "skillId": static_val(args[0]),
                "scopeOrDst": static_val(args[1]),
                "diffOrDst": static_val(args[2]),
            })
        elif op == 0x09 and len(args) >= 2:
            dst_addr = args[1].get("addr")
            val = static_val(args[0])
            if dst_addr == 0x7F12:
                dataset_writes.append({"addr": f"0x{addr:04X}", "dataSet": val})
            elif dst_addr == 0x4BE6:
                area_kind_writes.append({"addr": f"0x{addr:04X}", "areaKind": val})
            elif dst_addr == 0x4BA5:
                planet_writes.append({"addr": f"0x{addr:04X}", "planet": val})
        elif op == 0x03 and len(args) >= 2:
            a0, a1 = args[0], args[1]
            if a0.get("addr") == 0xC04F and static_val(a1) is not None:
                event_id_checks.append({"addr": f"0x{addr:04X}", "mapEventId": static_val(a1)})
            elif a1.get("addr") == 0xC04F and static_val(a0) is not None:
                event_id_checks.append({"addr": f"0x{addr:04X}", "mapEventId": static_val(a0)})

    # Build runtime-ready instruction list (keep packed structure compact)
    instructions_out = [insns[a] for a in sorted_addrs]

    return {
        "dataSet": data_set,
        "blockId": block_id,
        "rawSize": len(raw),
        "entryPoints": {
            "preInput": f"0x{entries[0]:04X}",
            "lookOrStep": f"0x{entries[1]:04X}",
            "move": f"0x{entries[2]:04X}",
            "rest": f"0x{entries[3]:04X}",
            "init": f"0x{entries[4]:04X}",
        },
        "instructionCount": len(instructions_out),
        "triggers": {
            "geoLoads": geo_loads,
            "wallLoads": wall_loads,
            "areaKindWrites": area_kind_writes,
            "planetWrites": planet_writes,
            "datasetWrites": dataset_writes,
            "mapEventChecks": event_id_checks,
            "pictures": pictures,
            "sprites": sprites,
            "logbooks": logbooks,
            "combats": combats,
            "monstersSpawned": monsters_spawned,
            "spaceCombats": space_combats,
            "shops": shops,
            "npcs": npcs,
            "sounds": sounds,
            "skillChecks": skill_checks,
            "eclTransitions": transitions,
        },
        "instructions": instructions_out,
    }


def parse_all_ecls() -> Dict[str, Any]:
    blocks = {}
    summary = {}
    for ds in range(1, 7):
        path = os.path.join(GAME_DIR, f"ECL{ds}.DAX")
        if not os.path.exists(path):
            continue
        arch = read_dax_archive(path)
        for bid in sorted(arch.keys()):
            key = f"ECL{ds}_B{bid:02d}"
            parsed = parse_ecl_block(ds, bid, arch[bid])
            blocks[key] = parsed
            # Non-spoiler structural summary without instructions/dialogue
            summary[key] = {k: v for k, v in parsed.items() if k != "instructions"}
    return {"blocks": blocks, "summary": summary}


# ---------------------------------------------------------------------------
# 6. MUSIC.DAX Parser (GLBR OPL2 instruments + SLBR note streams)
# ---------------------------------------------------------------------------

def parse_music() -> Dict[str, Any]:
    arch = read_dax_archive(os.path.join(GAME_DIR, "MUSIC.DAX"))
    tracks = {}
    for bid in sorted(arch.keys()):
        if bid == 1:
            continue  # x86 music driver binary
        b = arch[bid]
        if len(b) < 0x1D0 or b[0:4] != b"GLBR":
            continue
        # Parse GLBR instruments
        n_parts = struct.unpack_from(">H", b, 0x0A)[0]
        part_sizes = [struct.unpack_from(">H", b, 0x0C + 2 * i)[0] for i in range(n_parts)]
        pos = 0x0C + 2 * n_parts
        instruments = []
        for sz in part_sizes:
            part = b[pos : pos + sz]
            pos += sz
            if len(part) >= 11:
                instruments.append({
                    "fixedChannel": part[1],
                    "modChar": part[2], "carChar": part[3],
                    "modLevel": part[4], "carLevel": part[5],
                    "modAD": part[6], "carAD": part[7],
                    "modSR": part[8], "carSR": part[9],
                    "feedbackAlg": part[10],
                })

        # Parse SLBR score starting at 0x1BC
        slbr = 0x1BC
        n_songs = b[slbr + 8]
        table_end = slbr + 0x0A + 2 * (n_songs + 1)
        song0_off = struct.unpack_from(">H", b, slbr + 0x0A)[0]
        song_base = table_end + song0_off
        tempo = struct.unpack_from(">H", b, song_base)[0]
        vel0 = b[song_base + 2]
        voices = b[song_base + 3]
        voice_offs = [struct.unpack_from(">H", b, song_base + 4 + 2 * i)[0] for i in range(min(voices, 5))]
        stream_base = song_base + 0x0E

        parsed_voices = []
        for v_idx, v_off in enumerate(voice_offs):
            p = stream_base + v_off
            events = []
            while p + 1 < len(b):
                cmd = b[p]
                arg = b[p + 1]
                p += 2
                if cmd == 0xFF:
                    break
                if cmd == 0x80:
                    events.append({"t": "rest", "d": arg})
                elif cmd < 0x80:
                    events.append({"t": "note", "n": cmd, "d": arg})
                elif cmd == 0x81:
                    events.append({"t": "prog", "v": arg})
                elif cmd == 0x84:
                    events.append({"t": "vel", "v": 0x7F})
            parsed_voices.append({"voice": v_idx, "eventCount": len(events), "events": events})

        tracks[f"MUSIC_{bid:02d}"] = {
            "blockId": bid,
            "tempo": tempo,
            "tickDiv": tempo // 84 if tempo >= 84 else 1,
            "initialVelocity": vel0,
            "voiceCount": voices,
            "instruments": instruments,
            "voices": parsed_voices,
        }
    return {"tracks": tracks}


# ---------------------------------------------------------------------------
# 7. Asset Inventory
# ---------------------------------------------------------------------------

def build_assets_index() -> Dict[str, Any]:
    index: Dict[str, Any] = {}
    for path in sorted(glob.glob(os.path.join(GAME_DIR, "*.DAX"))):
        fname = os.path.basename(path)
        arch = read_dax_archive(path)
        index[fname] = {
            "count": len(arch),
            "blocks": {str(bid): len(raw) for bid, raw in sorted(arch.items())},
        }
    return index


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    if not os.path.isdir(GAME_DIR):
        raise SystemExit(f"Missing game directory: {GAME_DIR}. Run 'npm run setup:game' first.")

    rules = build_rules_json()
    items = parse_items()
    monsters = parse_monsters()
    ships = parse_ships()
    maps = parse_maps()
    ecls = parse_all_ecls()
    music = parse_music()
    assets = build_assets_index()

    outputs = {
        "rules.json": rules,
        "items.json": items,
        "monsters.json": monsters,
        "ships.json": ships,
        "maps.json": maps,
        "event_trees.json": ecls["blocks"],
        "event_summary.json": ecls["summary"],
        "music.json": music,
        "assets_index.json": assets,
    }
    os.makedirs("public/data", exist_ok=True)
    for fname, obj in outputs.items():
        for target_dir in (OUT_DIR, "public/data"):
            with open(os.path.join(target_dir, fname), "w") as f:
                json.dump(obj, f, indent=2)

    print("=== DAX EXTRACTION COMPLETE (NON-SPOILER STRUCTURAL SUMMARY) ===")
    print(f"Rules: {len(rules['races'])} races, {len(rules['careers'])} careers, {len(rules['skills'])} skills, {len(rules['shops'])} shops")
    print(f"Items: {len(items['itemTypes'])} base types, {len(items['templates'])} templates")
    print(f"Monsters/NPCs: {len(monsters)} records")
    print(f"Ships: 1 party ship + {len(ships['enemyShips'])} enemy ship classes")
    total_geo = sum(len(v["geoBlocks"]) for v in maps.values())
    print(f"Maps: {total_geo} GEO blocks across 6 datasets")
    print(f"ECL Event Trees: {len(ecls['blocks'])} script blocks parsed")
    print(f"Music: {len(music['tracks'])} AdLib GLBR/SLBR tracks parsed")
    print(f"Archives indexed: {len(assets)} .DAX files")


if __name__ == "__main__":
    main()
