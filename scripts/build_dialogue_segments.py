#!/usr/bin/env python3
"""
Split data/parsed/dialogue_lines.json into clean, stitch-ready TTS segments:
  data/parsed/dialogue_segments.json

Rules:
- Resolves each line's speaker via voice_cast.json line_speakers and skips skip_line_ids.
- For character lines containing third-person narrator prose outside quotation marks
  (e.g. "COLONEL WILMA DEERING WHISPERS, '...'"), splits cleanly into ordered segments:
    - Outside prose -> speaker = "NARRATOR", style = ""
    - Quoted speech -> speaker = resolved character, style = line_styles[line_id] (or default_style)
- Handles DOS single-quote dialogue ('...') accurately without breaking on contractions
  (WE'RE, DON'T, IT'S, PILOTS', etc.) or unclosed split-line quotes across consecutive PRINT ops.
- Normalizes ALL-CAPS DOS text into clean sentence-case `tts_text` (preserving sci-fi
  acronyms like NEO, RAM, HQ, DOS, EVA, ID) while retaining `raw_text` verbatim.
- Tags each segment with `delivery_mode`:
    - "voiceover_tts": synthesize via Gemini 3.8 Flash TTS and stitch into line audio
    - "flow_lip_sync": spoken on-camera in a Google Flow video cutscene (skip in TTS batch)
- Selects 1 clean, representative in-game audition quote per active cast voice.

Prints counts and diagnostics only (no story text printed to stdout).
"""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[1]
LINES_PATH = ROOT / "data" / "parsed" / "dialogue_lines.json"
CAST_PATH = ROOT / "data" / "parsed" / "voice_cast.json"
OUT_PATH = ROOT / "data" / "parsed" / "dialogue_segments.json"

# Lines spoken directly on-camera in Google Flow lip-synced video scenes (excluded from TTS batch).
# Option A: 1 flagship lip-synced spoken intro/briefing Flow cutscene per major speaking NPC (9 total).
# Narrator framing, repeat/branching dialogues, SCOT.DOS comms, and voiceovers over loops remain "voiceover_tts".
FLOW_LIP_SYNC_RULES: List[Dict[str, Any]] = [
    {
        "cutscene_id": "CS_ECL1_B16_OFFICER_BRIEFING",
        "ecl": "ECL1_B16",
        "picture_key": "PIC1.DAX#66",
        "speaker": "CARLTON TURABIAN",
        "line_ids": ["ECL1_B16_82FD", "ECL1_B16_8397", "ECL1_B16_842A"],
        "reason": "Flagship on-camera lip-synced opening officer briefing generated in Google Flow",
    },
    {
        "cutscene_id": "CS_ECL6_WILMA_BRIEFING",
        "ecl": "ECL6_B99",
        "picture_key": "PIC6.DAX#91",
        "speaker": "WILMA DEERING",
        "line_ids": ["ECL6_B99_94E4", "ECL6_B99_951B"],
        "reason": "Flagship on-camera lip-synced Wilma Deering introduction generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_BUCK_INTRO",
        "ecl": "ECL3_B50",
        "picture_key": "PIC9.DAX#62",
        "speaker": "BUCK ROGERS",
        "line_ids": ["ECL3_B50_8A64", "ECL3_B50_8A88", "ECL3_B50_8AA4", "ECL3_B50_8B0B"],
        "reason": "Flagship on-camera lip-synced Buck Rogers tactical briefing generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_TALON_INTRO",
        "ecl": "ECL3_B50",
        "picture_key": "PIC3.DAX#58",
        "speaker": "TALON",
        "line_ids": ["ECL3_B50_9B86"],
        "reason": "Flagship on-camera lip-synced Talon encounter speech generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_TUSKON_INTRO",
        "ecl": "ECL4_B64",
        "picture_key": "PIC4.DAX#59",
        "speaker": "TUSKON",
        "line_ids": ["ECL4_B64_8543", "ECL4_B64_8598", "ECL4_B64_85C4"],
        "reason": "Flagship on-camera lip-synced Tuskon monologue generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_ATHA_INTRO",
        "ecl": "ECL4_B64",
        "picture_key": "PIC4.DAX#94",
        "speaker": "ATHA",
        "line_ids": ["ECL4_B64_85E4", "ECL4_B64_8629"],
        "reason": "Flagship on-camera lip-synced Atha introduction generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_LEANDER_INTRO",
        "ecl": "ECL5_B80",
        "picture_key": "PIC5.DAX#60",
        "speaker": "LEANDER",
        "line_ids": ["ECL5_B80_9778", "ECL5_B80_979F", "ECL5_B80_97CF", "ECL5_B80_97FB"],
        "reason": "Flagship on-camera lip-synced Leander introduction generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_MARAT_GREETING",
        "ecl": "ECL6_B96",
        "picture_key": "PIC6.DAX#85",
        "speaker": "MARAT",
        "line_ids": ["ECL6_B96_8796"],
        "reason": "Flagship on-camera lip-synced Marat bazaar greeting generated in Google Flow",
    },
    {
        "cutscene_id": "CS_NPC_SUN_KING_INTRO",
        "ecl": "ECL6_B97",
        "picture_key": "PIC6.DAX#97",
        "speaker": "SUN KING",
        "line_ids": ["ECL6_B97_87FB", "ECL6_B97_8828"],
        "reason": "Flagship on-camera lip-synced Sun King royal audience greeting generated in Google Flow",
    },
]

# Only pure narrator/logbook skip quote-splitting; holograms, intercoms, robots, and ship
# computers often have narrator framing prose outside quotes ("THE HOLOGRAM INTONES, '...'")
WHOLE_LINE_SPEAKERS = {
    "NARRATOR",
    "LOGBOOK",
}

KEEP_UPPER = {
    "HQ",
    "DOS",
    "EVA",
    "ID",
    "OK",
    "PA",
    "TV",
    "AI",
    "I",
    "SCOT.DOS",
    "HUER.DOS",
    "HOLZERHEIN.DOS",
    "SOS",
    "EMP",
    "XO",
    "CO",
    "II",
    "III",
    "IV",
    "XXV",
}

PROPER_TITLE = {
    "MR",
    "MS",
    "MRS",
    "DR",
    "JR",
    "SR",
    "NEO",
    "RAM",
    "BUCK",
    "ROGERS",
    "WILMA",
    "DEERING",
    "CARLTON",
    "TURABIAN",
    "TALON",
    "TUSKON",
    "ATHA",
    "LEANDER",
    "ZANE",
    "LANDON",
    "MARAT",
    "MILO",
    "PHILLIPS",
    "JIM",
    "GILBERT",
    "JUSTIN",
    "ROBENO",
    "JACKSON",
    "DUPARE",
    "GARRITY",
    "EARTH",
    "MARS",
    "VENUS",
    "MERCURY",
    "LUNA",
    "CHICAGORG",
    "SALVATION",
    "MARIPOSA",
    "TERRAN",
    "TERRANS",
    "MARTIAN",
    "MARTIANS",
    "VENUSIAN",
    "VENUSIANS",
    "MERCURIAN",
    "MERCURIANS",
    "LOWLANDER",
    "LOWLANDERS",
    "DESERT",
    "RUNNER",
    "RUNNERS",
    "TINKER",
    "TINKERS",
    "GENNIE",
    "GENNIES",
    "SUN",
    "KING",
    "COLONEL",
    "COMMANDER",
    "CAPTAIN",
    "GENERAL",
    "DOCTOR",
    "MONSIEUR",
    "MADAME",
    "FRENCH",
    "HOLST",
    "JOPLIN",
    "PLAZA",
}


def normalize_for_tts(raw: str) -> str:
    """Convert 1990 ALL-CAPS DOS strings into clean natural sentence-case for TTS
    so the model doesn't shout or spell words as acronyms."""
    s = re.sub(r"\s+", " ", raw).strip()
    if not s:
        return ""

    # Lowercase then restore sentence starts, acronyms, and proper nouns
    lowered = s.lower()

    def fix_word(m: re.Match[str]) -> str:
        w = m.group(0)
        up = w.upper()
        if up in KEEP_UPPER:
            return up
        if up in PROPER_TITLE:
            return up.capitalize()
        # Contractions starting with I'
        if up.startswith("I'"):
            return "I'" + w[2:].lower()
        return w

    out = re.sub(r"[A-Za-z]+(?:['.][A-Za-z]+)*", fix_word, lowered)

    # Capitalize first alphabetic character of the string and after sentence-ending punctuation
    chars = list(out)
    cap_next = True
    for i, ch in enumerate(chars):
        if cap_next and ch.isalpha():
            chars[i] = ch.upper()
            cap_next = False
        elif ch in ".!?":
            cap_next = True
    return "".join(chars)


def find_quote_spans(
    text: str, starts_in_quote: bool = False
) -> Tuple[List[Tuple[int, int, int, int]], bool]:
    """Return (spans, ends_in_open_quote) where each span is
    (outer_start, outer_end, inner_start, inner_end). Handles DOS single quotes
    including leading/trailing ellipses ('..., ...'), nested inner quotes
    ('WOOP-WOOP'), trailing line-end openers ("SCOT SPEAKS, '"), and contractions
    (WE'RE, DON'T, TALON'S, 'EM) without corrupting splits."""
    if '"' in text:
        spans = []
        for m in re.finditer(r'"([^"]+)"', text):
            spans.append((m.start(), m.end(), m.start(1), m.end(1)))
        if spans:
            return spans, False

    # If the line explicitly starts with an opening quote, it begins a fresh quote (not a continuation)
    if text.startswith("'"):
        starts_in_quote = False

    n = len(text)
    quote_positions: List[Tuple[int, str]] = []
    for i, ch in enumerate(text):
        if ch != "'":
            continue
        prev_ch = text[i - 1] if i > 0 else " "
        next_ch = text[i + 1] if i + 1 < n else " "
        # Contraction/possessive inside a word (WE'RE, DON'T, TALON'S)
        if prev_ch.isalnum() and next_ch.isalnum():
            continue
        # Slang contraction 'EM (as in "LOOK 'EM STRAIGHT")
        if not prev_ch.isalnum() and text[i : i + 3].upper() == "'EM" and (i + 3 >= n or not text[i + 3].isalnum()):
            continue
        # Line-ending opening quote right before a PRINT_VAR or next PRINT (e.g. "SCOT SPEAKS, '")
        if i == n - 1 and not prev_ch.isalnum() and prev_ch not in ".!?":
            quote_positions.append((i, "open"))
            continue
        # Opening quote: preceded by start/space/punct (not alnum), followed by alnum or ellipsis
        if not prev_ch.isalnum() and (next_ch.isalnum() or next_ch == "."):
            quote_positions.append((i, "open"))
        # Closing quote: preceded by alnum or sentence punct (.!?,;:-), followed by end/space/punct
        elif (prev_ch.isalnum() or prev_ch in ".!?,;:-") and not next_ch.isalnum():
            quote_positions.append((i, "close"))

    # Handle nested single quotes inside an outer single-quoted line
    # e.g. "'IF A SCOUT CRUISER MAKES A 'WOOP-WOOP' SOUND ON YOUR SCANNER, IT'S...'"
    if len(quote_positions) >= 4 and quote_positions[0][1] == "open" and quote_positions[-1][1] == "close":
        # If inner pairs have open-then-close inside an already-open outer quote, keep outer quote whole
        depth = 0
        nested = False
        for pos, kind in quote_positions:
            if kind == "open":
                depth += 1
                if depth >= 2:
                    nested = True
            else:
                depth = max(0, depth - 1)
        if nested:
            # Collapse inner nested pairs, keeping outermost quotes intact
            collapsed: List[Tuple[int, str]] = []
            depth = 0
            for pos, kind in quote_positions:
                if kind == "open":
                    if depth == 0:
                        collapsed.append((pos, "open"))
                    depth += 1
                else:
                    depth -= 1
                    if depth <= 0:
                        collapsed.append((pos, "close"))
                        depth = 0
            quote_positions = collapsed

    spans: List[Tuple[int, int, int, int]] = []
    open_idx: Optional[int] = 0 if starts_in_quote else None
    for pos, kind in quote_positions:
        if kind == "open":
            if open_idx is None:
                open_idx = pos
        elif kind == "close":
            if open_idx is not None:
                inner_s = open_idx if (starts_in_quote and open_idx == 0 and text[0] != "'") else open_idx + 1
                spans.append((open_idx, pos + 1, inner_s, pos))
                open_idx = None
                starts_in_quote = False
            elif pos > 2 and text[pos - 1] in ".!?,":
                # Closing quote at end of a split continuation fragment (e.g. "ONLY.' A RED LIGHT...")
                spans.append((0, pos + 1, 0, pos))

    ends_open = False
    if open_idx is not None:
        inner_s = open_idx if (starts_in_quote and open_idx == 0 and text[0] != "'") else open_idx + 1
        if inner_s < n:
            spans.append((open_idx, n, inner_s, n))
        else:
            # Trailing opener at very end of line ("SCOT SPEAKS, '"): record empty span to split off prose & set ends_open
            spans.append((open_idx, n, n, n))
        ends_open = True

    return spans, ends_open


# Unquoted direct-address portrait greetings that really are spoken by the character
DIRECT_UNQUOTED_SPEECH_IDS = {
    "ECL6_B96_8796",  # MARAT bazaar greeting under PIC6.DAX#85
}


def is_speakable_text(text: str) -> bool:
    """Reject punctuation-only fragments like '.', '!', or ".'" from TTS synthesis."""
    return bool(re.search(r"[A-Za-z0-9]{2,}|^[AI0-9]$", text.strip()))


def split_line_into_segments(
    line: Dict[str, Any],
    speaker: str,
    line_style: str,
    default_style: str,
    starts_in_quote: bool = False,
) -> Tuple[List[Dict[str, Any]], bool]:
    raw = (line.get("text") or "").strip()
    if not raw or not is_speakable_text(raw):
        return [], False

    if speaker in WHOLE_LINE_SPEAKERS:
        return [
            {
                "seg_index": 0,
                "speaker": speaker,
                "role": "narration" if speaker == "NARRATOR" else "system",
                "raw_text": raw,
                "tts_text": normalize_for_tts(raw),
                "style": line_style or default_style,
            }
        ], False

    spans, ends_open = find_quote_spans(raw, starts_in_quote=starts_in_quote)
    if not spans:
        # Unquoted line under a character bucket: only keep as character speech if
        # explicitly whitelisted (direct portrait greeting); otherwise it is NARRATOR prose!
        if line["id"] in DIRECT_UNQUOTED_SPEECH_IDS:
            return [
                {
                    "seg_index": 0,
                    "speaker": speaker,
                    "role": "speech",
                    "raw_text": raw,
                    "tts_text": normalize_for_tts(raw),
                    "style": line_style or default_style,
                }
            ], False
        return [
            {
                "seg_index": 0,
                "speaker": "NARRATOR",
                "role": "narration",
                "raw_text": raw,
                "tts_text": normalize_for_tts(raw),
                "style": "",
            }
        ], False

    segs: List[Dict[str, Any]] = []
    pos = 0
    for outer_s, outer_e, inner_s, inner_e in spans:
        pre = raw[pos:outer_s].strip().rstrip("'").strip()
        if pre and is_speakable_text(pre):
            segs.append(
                {
                    "seg_index": len(segs),
                    "speaker": "NARRATOR",
                    "role": "framing_narration",
                    "raw_text": pre,
                    "tts_text": normalize_for_tts(pre),
                    "style": "",
                }
            )
        quoted = raw[inner_s:inner_e].strip().strip("'").strip()
        if quoted and is_speakable_text(quoted):
            segs.append(
                {
                    "seg_index": len(segs),
                    "speaker": speaker,
                    "role": "speech",
                    "raw_text": quoted,
                    "tts_text": normalize_for_tts(quoted),
                    "style": line_style or default_style,
                }
            )
        pos = outer_e

    tail = raw[pos:].strip().rstrip("'").strip()
    if tail and is_speakable_text(tail):
        segs.append(
            {
                "seg_index": len(segs),
                "speaker": "NARRATOR",
                "role": "framing_narration",
                "raw_text": tail,
                "tts_text": normalize_for_tts(tail),
                "style": "",
            }
        )

    return segs, ends_open


def match_flow_lip_sync(line: Dict[str, Any], seg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if seg["role"] != "speech":
        return None
    pic_key = (line.get("picture") or {}).get("key")
    pic_keys = line.get("picture_keys") or []
    lid = line.get("id")
    for rule in FLOW_LIP_SYNC_RULES:
        if line.get("ecl") != rule["ecl"]:
            continue
        if seg["speaker"] != rule["speaker"]:
            continue
        allowed_ids = rule.get("line_ids")
        if allowed_ids is not None and lid not in allowed_ids:
            continue
        if rule["picture_key"] and (pic_key == rule["picture_key"] or rule["picture_key"] in pic_keys):
            return rule
    return None


def main() -> None:
    dl = json.loads(LINES_PATH.read_text())
    vc = json.loads(CAST_PATH.read_text())

    line_speakers: Dict[str, str] = vc.get("line_speakers") or {}
    line_styles: Dict[str, str] = vc.get("line_styles") or {}
    skip_ids = set(vc.get("skip_line_ids") or [])
    cast_by_sp = {c["speaker"]: c for c in vc.get("cast") or []}

    entries: List[Dict[str, Any]] = []
    mode_counts: Counter = Counter()
    speaker_seg_counts: Counter = Counter()
    split_line_count = 0
    audition_candidates: Dict[str, List[Tuple[int, Dict[str, Any]]]] = defaultdict(list)

    open_quote_ecl: Optional[str] = None
    open_quote_speaker: Optional[str] = None
    open_quote_addr: Optional[int] = None
    reassigned_to_narrator = 0

    NARRATION_START_RE = re.compile(
        r"^(AS YOU |YOU (ENTER|SEE|FIND|HEAR|OPEN|STEP|WALK|ARE IN)|HE (BACKS|TURNS|STEPS|SAYS|SHOUTS|WHISPERS|LAUGHS)|SHE (TURNS|STEPS|SAYS|SHOUTS|WHISPERS)|THE (DOOR|ROOM|ALARM|COMPUTER|TIMER|SPEAKER)|A (VOICE|SPEAKER|HOLOGRAM))",
        re.I,
    )

    for line in dl["lines"]:
        lid = line["id"]
        addr_int = int(line["addr"], 16)
        if lid in skip_ids:
            open_quote_ecl = None
            open_quote_speaker = None
            open_quote_addr = None
            continue
        raw = (line.get("text") or "").strip()
        if not raw:
            continue
        spk = line_speakers.get(lid, line["speaker"])
        cast_entry = cast_by_sp.get(spk)
        if not cast_entry:
            open_quote_ecl = None
            open_quote_speaker = None
            open_quote_addr = None
            continue
        if not cast_entry.get("create_voice") and not cast_entry.get("voice_id"):
            open_quote_ecl = None
            open_quote_speaker = None
            open_quote_addr = None
            continue

        # Carry open quote across consecutive lines ONLY when immediately adjacent in bytecode
        # (<= 110 bytes apart, not PRINT_CLEAR, not starting fresh narration or fresh quote)
        addr_close = open_quote_addr is not None and 0 < (addr_int - open_quote_addr) <= 110
        continues_quote = (
            open_quote_ecl == line["ecl"]
            and open_quote_speaker == spk
            and addr_close
            and line.get("op") != "PRINT_CLEAR"
            and spk not in WHOLE_LINE_SPEAKERS
            and not raw.startswith("'")
            and not NARRATION_START_RE.match(raw)
        )
        segs, ends_open = split_line_into_segments(
            line,
            spk,
            line_styles.get(lid, ""),
            cast_entry.get("default_style", ""),
            starts_in_quote=continues_quote,
        )
        if ends_open:
            open_quote_ecl = line["ecl"]
            open_quote_speaker = spk
            open_quote_addr = addr_int
        else:
            open_quote_ecl = None
            open_quote_speaker = None
            open_quote_addr = None

        if not segs:
            continue
        if len(segs) == 1 and segs[0]["speaker"] == "NARRATOR" and spk != "NARRATOR":
            reassigned_to_narrator += 1
        if len(segs) > 1 or (len(segs) == 1 and segs[0]["speaker"] != spk):
            split_line_count += 1

        for seg in segs:
            rule = match_flow_lip_sync(line, seg)
            if rule:
                seg["delivery_mode"] = "flow_lip_sync"
                seg["flow_cutscene_id"] = rule["cutscene_id"]
                seg["flow_reason"] = rule["reason"]
            else:
                seg["delivery_mode"] = "voiceover_tts"
            seg["engine_filter"] = (cast_by_sp.get(seg["speaker"]) or {}).get("engine_filter")
            seg["word_count"] = len(seg["tts_text"].split())
            mode_counts[seg["delivery_mode"]] += 1
            speaker_seg_counts[seg["speaker"]] += 1

            # Score clean audition candidates (prefer 8..28 word standalone sentences; allow shorter for LOGBOOK)
            wc = seg["word_count"]
            if wc >= 1:
                dist_from_ideal = abs(wc - 16) + (40 if wc < 4 else 0)
                bonus = 0 if seg["role"] in ("speech", "system", "narration") else 50
                audition_candidates[seg["speaker"]].append(
                    (
                        dist_from_ideal + bonus,
                        {
                            "line_id": lid,
                            "ecl": line["ecl"],
                            "picture_key": (line.get("picture") or {}).get("key"),
                            "speaker": seg["speaker"],
                            "tts_text": seg["tts_text"],
                            "style": seg["style"],
                            "word_count": wc,
                        },
                    )
                )

        entries.append(
            {
                "line_id": lid,
                "ecl": line["ecl"],
                "addr": line["addr"],
                "picture_key": (line.get("picture") or {}).get("key"),
                "primary_speaker": spk,
                "raw_text": raw,
                "output_audio": f"/hd_assets/voice/{lid}.mp3",
                "stitch_pause_ms": 150,
                "segments": segs,
            }
        )

    # Pick the single best in-game audition line per active speaker
    audition_lines: Dict[str, Dict[str, Any]] = {}
    for spk, cands in sorted(audition_candidates.items()):
        cands.sort(key=lambda t: t[0])
        audition_lines[spk] = cands[0][1]

    out = {
        "schema_version": "1.0.0",
        "notes": [
            "Generated by scripts/build_dialogue_segments.py from dialogue_lines.json and voice_cast.json.",
            "Mixed narrator+character lines are split at quote boundaries so NARRATOR always reads 3rd-person framing prose.",
            "Segments tagged delivery_mode='flow_lip_sync' are skipped during TTS batch synthesis because Flow generates synced video+speech.",
            "Segments tagged delivery_mode='voiceover_tts' are synthesized and stitched in seg_index order with stitch_pause_ms gaps.",
        ],
        "flow_lip_sync_rules": FLOW_LIP_SYNC_RULES,
        "summary": {
            "total_lines": len(entries),
            "split_lines": split_line_count,
            "unquoted_reassigned_to_narrator": reassigned_to_narrator,
            "total_segments": sum(mode_counts.values()),
            "voiceover_tts_segments": mode_counts["voiceover_tts"],
            "flow_lip_sync_segments": mode_counts["flow_lip_sync"],
            "active_speakers": len(speaker_seg_counts),
            "tts_word_count": sum(
                seg["word_count"]
                for e in entries
                for seg in e["segments"]
                if seg["delivery_mode"] == "voiceover_tts"
            ),
        },
        "speaker_segment_counts": dict(speaker_seg_counts.most_common()),
        "audition_lines": audition_lines,
        "lines": entries,
    }

    OUT_PATH.write_text(json.dumps(out, indent=2) + "\n")
    print("SUMMARY:", json.dumps(out["summary"], indent=2))
    print(f"Audition lines selected: {len(audition_lines)} speakers")
    print(f"Wrote {OUT_PATH}")


if __name__ == "__main__":
    main()
