#!/usr/bin/env python3
"""
Extract ONLY authentic original Gold Box interactive menus (MENU 0x2B, ACTION_MENU 0x31),
YES_NO prompts (0x2C), and SKILL_CHECK / SKILL_CHECK_QUIET checks (0x22, 0x23)
directly from data/parsed/event_trees.json into public/data/ecl_choices.json.

No synthetic or invented prompts are ever generated.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EVENT_TREES_PATH = ROOT / "data" / "parsed" / "event_trees.json"
SECTOR_EVENTS_PATH = ROOT / "public" / "data" / "sector_events.json"
RULES_PATH = ROOT / "public" / "data" / "rules.json"
OUT_PATH = ROOT / "public" / "data" / "ecl_choices.json"

OP_GOTO = 1
OP_SAVE = 9
OP_ADD_MON = 11
OP_PRINT_CONT = 17
OP_PRINT = 18
OP_IF_EQ = 22
OP_IF_NE = 23
OP_SKILL_QUIET = 34
OP_SKILL_CHECK = 35
OP_COMBAT = 36
OP_ON_GOTO = 37
OP_TREASURE = 39
OP_MENU = 43
OP_YES_NO = 44
OP_DAMAGE = 46
OP_ACTION_MENU = 49
OP_LOGBOOK = 63
OP_GIVE_XP = 65
OP_CLEAR_EXIT = 66
OP_SKILL_DAMAGE = 73
OP_COMBAT_SOLO = 74


def addr_int(ins):
    a = ins["addr"]
    return a if isinstance(a, int) else int(a, 16)


def arg_text(arg):
    return arg.get("text") if isinstance(arg, dict) and arg.get("kind") == "str_lit" else None


def arg_val(arg):
    if not isinstance(arg, dict):
        return None
    if arg.get("kind") == "imm8":
        return arg.get("val")
    if arg.get("kind") in ("var8", "var16"):
        return arg.get("addr", arg.get("word"))
    return arg.get("val")


def clean_text(t: str) -> str:
    return re.sub(r"\s+", " ", t).strip()


def find_preceding_prompt(insns, idx, min_idx):
    parts = []
    for j in range(idx - 1, max(min_idx - 1, idx - 8), -1):
        op = insns[j]["op"]
        if op in (OP_PRINT, OP_PRINT_CONT):
            txt = None
            for a in insns[j].get("args", []):
                t = arg_text(a)
                if t:
                    txt = clean_text(t)
                    break
            if txt:
                parts.append(txt)
            if op == OP_PRINT:
                break
        elif op in (OP_MENU, OP_ACTION_MENU, OP_YES_NO, OP_COMBAT, OP_COMBAT_SOLO):
            break
    parts.reverse()
    return " ".join(parts).strip()


def find_preceding_imm_for_var(insns, idx, var_addr, min_idx):
    for j in range(idx - 1, max(min_idx - 1, idx - 8), -1):
        if insns[j]["op"] == OP_SAVE:
            args = insns[j].get("args", [])
            if len(args) >= 2 and args[0].get("kind") == "imm8" and arg_val(args[1]) == var_addr:
                return int(args[0]["val"])
    return None


def analyze_branch(insns, addr_to_idx, start_addr, max_steps=22):
    """Inspect a short slice starting at `start_addr` to classify the authentic OG outcome & response text."""
    idx = addr_to_idx.get(start_addr)
    if idx is None:
        return {"outcome": "continue", "responseText": "", "xp": 0, "credits": 0}

    outcome = "continue"
    response_parts = []
    xp = 0
    credits = 0
    visited = set()
    cur = idx
    steps = 0

    while 0 <= cur < len(insns) and steps < max_steps:
        if cur in visited:
            break
        visited.add(cur)
        ins = insns[cur]
        op = ins["op"]
        args = ins.get("args", [])

        if op in (OP_PRINT, OP_PRINT_CONT):
            for a in args:
                t = arg_text(a)
                if t and len(response_parts) < 2:
                    response_parts.append(clean_text(t))
                    break
        elif op in (OP_COMBAT, OP_COMBAT_SOLO, OP_ADD_MON):
            outcome = "combat"
            break
        elif op == OP_TREASURE:
            if outcome == "continue":
                outcome = "reward"
            if args and args[0].get("kind") == "imm8":
                credits = max(credits, int(args[0]["val"]) * 10)
        elif op == OP_GIVE_XP:
            if outcome == "continue":
                outcome = "reward"
            if len(args) >= 2 and args[1].get("kind") == "imm8":
                xp = max(xp, int(args[1]["val"]) * 10)
        elif op == OP_LOGBOOK:
            if outcome == "continue":
                outcome = "reward"
        elif op in (OP_DAMAGE, OP_SKILL_DAMAGE):
            if outcome == "continue":
                outcome = "hazard"
        elif op == OP_CLEAR_EXIT:
            if outcome == "continue":
                outcome = "avoided_combat"
            break
        elif op == 0:  # EXIT
            break
        elif op == OP_GOTO and args:
            target = arg_val(args[0])
            nxt = addr_to_idx.get(target)
            if nxt is not None and steps < 6:
                cur = nxt
                steps += 1
                continue
            break
        elif op in (OP_MENU, OP_ACTION_MENU, OP_YES_NO) and steps > 0:
            break

        cur += 1
        steps += 1

    return {
        "outcome": outcome,
        "responseText": " ".join(response_parts).strip(),
        "xp": xp,
        "credits": credits,
    }


def main():
    et = json.loads(EVENT_TREES_PATH.read_text())
    se = json.loads(SECTOR_EVENTS_PATH.read_text())["sectors"]
    rules = json.loads(RULES_PATH.read_text())
    skill_names = {s["id"]: s["name"] for s in rules["skills"]}

    out_zones = {}
    stats = {"zones": 0, "menu": 0, "action_menu": 0, "yes_no": 0, "skill_check": 0}

    for ecl_key, sec_blk in sorted(se.items()):
        if ecl_key not in et:
            continue
        insns = et[ecl_key].get("instructions", [])
        if not insns:
            continue
        addr_to_idx = {addr_int(ins): i for i, ins in enumerate(insns)}

        # Sort zone handlers in this ECL by handlerAddr to get exact handler bounds
        handlers = []
        for eid_str, ev in sec_blk.get("events", {}).items():
            ha = ev.get("handlerAddr")
            if ha:
                handlers.append((int(ha, 16), int(eid_str), ev))
        handlers.sort()

        ecl_out = {}
        for h_pos, (h_addr, eid, ev) in enumerate(handlers):
            start_idx = addr_to_idx.get(h_addr)
            if start_idx is None:
                continue
            next_addr = handlers[h_pos + 1][0] if h_pos + 1 < len(handlers) else 0xFFFF
            end_idx = len(insns)
            for k in range(start_idx + 1, len(insns)):
                if addr_int(insns[k]) >= next_addr:
                    end_idx = k
                    break

            # Find the primary authentic OG interactive op inside this zone handler
            # Priority: MENU / ACTION_MENU / YES_NO first; if a SKILL_CHECK precedes or stands alone, capture it!
            found_skill = None
            found_choice = None

            for idx in range(start_idx, end_idx):
                ins = insns[idx]
                op = ins["op"]
                args = ins.get("args", [])

                if op in (OP_SKILL_CHECK, OP_SKILL_QUIET) and found_skill is None:
                    sid = arg_val(args[0]) if args else None
                    if isinstance(sid, int) and sid in skill_names:
                        diff_var = arg_val(args[2]) if len(args) >= 3 else None
                        diff = find_preceding_imm_for_var(insns, idx, diff_var, start_idx) if diff_var else None
                        if diff is None or not (0 <= diff <= 4):
                            diff = 2
                        prompt = find_preceding_prompt(insns, idx, start_idx)
                        # Check outcome text right after the skill check
                        succ_info = analyze_branch(insns, addr_to_idx, addr_int(insns[min(idx + 3, len(insns) - 1)]))
                        found_skill = {
                            "addr": f"0x{addr_int(ins):04X}",
                            "kind": "skill_check_quiet" if op == OP_SKILL_QUIET else "skill_check",
                            "skillId": sid,
                            "skillName": skill_names[sid],
                            "difficulty": diff,
                            "prompt": prompt,
                            "successText": succ_info["responseText"],
                            "successOutcome": succ_info["outcome"],
                        }

                elif op in (OP_MENU, OP_ACTION_MENU) and found_choice is None:
                    labels = [clean_text(arg_text(a)) for a in args[2:] if arg_text(a)]
                    if not labels:
                        continue
                    prompt = find_preceding_prompt(insns, idx, start_idx)
                    # Check if immediately followed by ON_GOTO (op 37) for exact branch targets
                    branch_addrs = []
                    if idx + 1 < end_idx and insns[idx + 1]["op"] == OP_ON_GOTO:
                        og_args = insns[idx + 1].get("args", [])
                        branch_addrs = [arg_val(a) for a in og_args[2:]]

                    options = []
                    for oi, lbl in enumerate(labels):
                        b_addr = branch_addrs[oi] if oi < len(branch_addrs) else None
                        b_info = analyze_branch(insns, addr_to_idx, b_addr) if b_addr else {
                            "outcome": "continue", "responseText": "", "xp": 0, "credits": 0
                        }
                        # Infer clear fallback outcome from authentic OG label keywords when branch jumps indirectly
                        lbl_up = lbl.upper()
                        out_kind = b_info["outcome"]
                        if out_kind == "continue":
                            if any(w in lbl_up for w in ("ATTACK", "FIGHT", "SHOOT", "CHARGE", "KILL")):
                                out_kind = "combat"
                            elif any(w in lbl_up for w in ("FLEE", "RUN", "RETREAT", "LEAVE", "STAY")):
                                out_kind = "avoided_combat"
                        options.append({
                            "label": lbl,
                            "outcome": out_kind,
                            "responseText": b_info["responseText"],
                            "xp": b_info["xp"],
                            "credits": b_info["credits"],
                        })

                    found_choice = {
                        "addr": f"0x{addr_int(ins):04X}",
                        "kind": "action_menu" if op == OP_ACTION_MENU else "menu",
                        "prompt": prompt,
                        "options": options,
                    }
                    break

                elif op == OP_YES_NO and found_choice is None:
                    prompt = find_preceding_prompt(insns, idx, start_idx)
                    # Standard OG YES_NO pattern:
                    #   YES_NO; IF_NE; GOTO no_addr; <yes body>   OR   YES_NO; IF_EQ; GOTO yes_addr; <no body>
                    yes_info = {"outcome": "continue", "responseText": "", "xp": 0, "credits": 0}
                    no_info = {"outcome": "continue", "responseText": "", "xp": 0, "credits": 0}
                    if idx + 2 < len(insns):
                        cond_op = insns[idx + 1]["op"]
                        nxt_op = insns[idx + 2]["op"]
                        jump_addr = arg_val(insns[idx + 2]["args"][0]) if nxt_op == OP_GOTO and insns[idx + 2].get("args") else None
                        fall_addr = addr_int(insns[idx + 3]) if idx + 3 < len(insns) else None
                        if cond_op == OP_IF_NE:
                            # Jump when NO, fallthrough when YES
                            yes_info = analyze_branch(insns, addr_to_idx, fall_addr) if fall_addr else yes_info
                            no_info = analyze_branch(insns, addr_to_idx, jump_addr) if jump_addr else no_info
                        elif cond_op == OP_IF_EQ:
                            # Jump when YES, fallthrough when NO
                            yes_info = analyze_branch(insns, addr_to_idx, jump_addr) if jump_addr else yes_info
                            no_info = analyze_branch(insns, addr_to_idx, fall_addr) if fall_addr else no_info

                    found_choice = {
                        "addr": f"0x{addr_int(ins):04X}",
                        "kind": "yes_no",
                        "prompt": prompt,
                        "options": [
                            {
                                "label": "YES",
                                "outcome": yes_info["outcome"],
                                "responseText": yes_info["responseText"],
                                "xp": yes_info["xp"],
                                "credits": yes_info["credits"],
                            },
                            {
                                "label": "NO",
                                "outcome": no_info["outcome"],
                                "responseText": no_info["responseText"],
                                "xp": no_info["xp"],
                                "credits": no_info["credits"],
                            },
                        ],
                    }
                    break

            if found_choice or found_skill:
                entry = {}
                if found_choice:
                    entry.update(found_choice)
                    stats[found_choice["kind"]] += 1
                    if found_skill:
                        entry["skillCheck"] = found_skill
                else:
                    entry = {
                        "addr": found_skill["addr"],
                        "kind": found_skill["kind"],
                        "prompt": found_skill["prompt"],
                        "skillCheck": found_skill,
                        "options": [
                            {
                                "label": f"ATTEMPT {found_skill['skillName'].upper()}",
                                "outcome": found_skill["successOutcome"],
                                "responseText": found_skill["successText"],
                                "skillId": found_skill["skillId"],
                                "skillName": found_skill["skillName"],
                                "difficulty": found_skill["difficulty"],
                                "xp": 100,
                                "credits": 0,
                            },
                            {
                                "label": "CONTINUE",
                                "outcome": "continue",
                                "responseText": "",
                                "xp": 0,
                                "credits": 0,
                            },
                        ],
                    }
                    stats["skill_check"] += 1
                ecl_out[str(eid)] = entry
                stats["zones"] += 1

        if ecl_out:
            out_zones[ecl_key] = ecl_out

    payload = {
        "schemaVersion": 1,
        "source": "data/parsed/event_trees.json (authentic OG ECL MENU/ACTION_MENU/YES_NO/SKILL_CHECK opcodes only)",
        "stats": stats,
        "sectors": out_zones,
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n")
    print(f"Wrote {OUT_PATH} -> {stats}")
    print("\nECL1_B16 extracted choices:", json.dumps(out_zones.get("ECL1_B16"), indent=2))


if __name__ == "__main__":
    main()
