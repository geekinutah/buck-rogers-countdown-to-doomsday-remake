#!/usr/bin/env python3
"""
Whisper-verified Gemini 3.8 Flash TTS repair pipeline.
- Synthesizes solo-priority clips 1-by-1 (Chicag-ORG, Hewer dot doss, Ur-sadder, coords, abbreviations, speaker fixes).
- Synthesizes bulk DP-bleed repair clips in small same-ECL/same-speaker micro-batches (<=4 clips, <=55 words),
  slices them using mlx-whisper word_timestamps forced alignment against the exact expected words,
  and AUTOMATICALLY falls back to 1-by-1 synthesis for any clip whose verified slice has sim < 0.85.
- Saves progress incrementally so it is 100% resumable and never commits a bad slice.
"""
from __future__ import annotations

import base64
import difflib
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import wave
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import mlx_whisper
import numpy as np
from mlx_whisper.audio import load_audio

ROOT = Path("/Users/mwilson/git/buck-rogers-countdown-to-doomsday-remake")
SEG_PATH = ROOT / "data" / "parsed" / "dialogue_segments.json"
VOICE_IDS_PATH = ROOT / "data" / "parsed" / "voice_ids.json"
VOICE_OUT_DIR = ROOT / "public" / "hd_assets" / "voice"
MANIFEST_OUT = ROOT / "public" / "data" / "voice_manifest.json"
SCRATCH = Path("/Users/mwilson/.gemini/antigravity/brain/b3c2408d-6071-45af-9b9a-af2a03dd2306/scratch")
WORK_DIR = SCRATCH / "tts_repair_work"
DONE_PATH = SCRATCH / "tts_repair_done.json"
MODEL_NAME = "gemini-3.8-flash-tts"
WHISPER_MODEL = "mlx-community/whisper-small.en-mlx"

NUM_MAP = {
    "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six",
    "7": "seven", "8": "eight", "9": "nine", "10": "ten", "11": "eleven", "12": "twelve",
    "13": "thirteen", "14": "fourteen", "15": "fifteen", "16": "sixteen", "17": "seventeen",
    "18": "eighteen", "19": "nineteen", "20": "twenty", "25": "twenty five", "30": "thirty",
    "40": "forty", "50": "fifty", "60": "sixty", "70": "seventy", "80": "eighty", "90": "ninety",
    "100": "hundred", "1500": "fifteen hundred", "300": "three hundred",
}


def load_api_key() -> str:
    for raw in (ROOT / ".env.local").read_text().splitlines():
        line = raw.strip()
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("GEMINI_API_KEY not found in .env.local")


def clean_norm(s: str) -> List[str]:
    s = re.sub(r"['’]", "", s.lower())
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    out: List[str] = []
    for t in s.split():
        out.extend(NUM_MAP.get(t, t).split())
    return out


class RateLimiter:
    def __init__(self, rpm: float = 12.0):
        self.min_interval = 60.0 / max(1.0, rpm)
        self.next_slot = 0.0

    def wait(self) -> None:
        now = time.monotonic()
        if self.next_slot > now:
            time.sleep(self.next_slot - now)
        self.next_slot = time.monotonic() + self.min_interval


def synth_call(api_key: str, voice_id: str, text: str, style: str, rl: RateLimiter, retries: int = 6) -> bytes:
    part: Dict[str, Any] = {"text": text}
    if style:
        part["speechMetadata"] = {"style": style}
    payload = {
        "contents": [{"role": "user", "parts": [part]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"voice": voice_id}},
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL_NAME}:generateContent"
    data = json.dumps(payload).encode()
    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}

    for attempt in range(retries):
        rl.wait()
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                res = json.loads(resp.read().decode())
            for p in res.get("candidates", [{}])[0].get("content", {}).get("parts", []):
                inl = p.get("inlineData") or p.get("inline_data")
                if inl and inl.get("data"):
                    return base64.b64decode(inl["data"])
            raise RuntimeError("No inline audio returned")
        except urllib.error.HTTPError as e:
            body = e.read().decode()
            if e.code == 429:
                if "PerDay" in body or "RequestsPerDay" in body:
                    raise RuntimeError(f"DAILY_QUOTA: {body[:300]}") from e
                retry_s = 15.0 + attempt * 10.0
                m = re.search(r'"retryDelay":\s*"([\d.]+)s"', body)
                if m:
                    retry_s = min(65.0, max(retry_s, float(m.group(1)) + 2.0))
                rl.min_interval = min(12.0, rl.min_interval + 1.0)
                print(f"  [429 backoff #{attempt+1}] sleeping {retry_s:.1f}s (spacing={rl.min_interval:.1f}s)", flush=True)
                time.sleep(retry_s)
                continue
            if e.code in (500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(3.0 * (attempt + 1))
                continue
            raise RuntimeError(f"HTTP {e.code}: {body[:300]}") from e
        except Exception:
            if attempt < retries - 1:
                time.sleep(3.0 * (attempt + 1))
                continue
            raise
    raise RuntimeError("Exhausted retries")


def write_pcm_wav(raw: bytes, out_wav: Path) -> float:
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    if raw[:4] == b"RIFF":
        out_wav.write_bytes(raw)
        with wave.open(str(out_wav), "rb") as wf:
            return wf.getnframes() / wf.getframerate()
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(raw)
    return (len(raw) // 2) / 24000.0


def slice_wav_to_mp3(src_wav: Path, dst_mp3: Path, t0: Optional[float] = None, t1: Optional[float] = None) -> None:
    dst_mp3.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(src_wav)]
    if t0 is not None and t1 is not None:
        cmd += ["-ss", f"{max(0.0, t0):.3f}", "-to", f"{t1:.3f}"]
    cmd += ["-codec:a", "libmp3lame", "-b:a", "64k", str(dst_mp3)]
    subprocess.run(cmd, check=True)


def verify_mp3(mp3_path: Path, ref_text: str) -> Tuple[float, str]:
    audio = load_audio(str(mp3_path))
    tr = mlx_whisper.transcribe(
        audio, path_or_hf_repo=WHISPER_MODEL, language="en", condition_on_previous_text=False, verbose=False
    )
    hyp = (tr.get("text") or "").strip()
    rw = clean_norm(ref_text)
    hw = clean_norm(hyp)
    sim = difflib.SequenceMatcher(None, rw, hw).ratio() if (rw or hw) else 1.0
    return sim, hyp


def align_packed_wav_with_whisper(wav_path: Path, batch: List[Dict[str, Any]], total_dur: float) -> Optional[List[Tuple[float, float]]]:
    """Use Whisper word timestamps + SequenceMatcher against exact batch word spans to slice accurately."""
    audio = load_audio(str(wav_path))
    tr = mlx_whisper.transcribe(
        audio,
        path_or_hf_repo=WHISPER_MODEL,
        language="en",
        word_timestamps=True,
        condition_on_previous_text=False,
        verbose=False,
    )
    words: List[Dict[str, Any]] = []
    for seg in tr.get("segments") or []:
        for w in seg.get("words") or []:
            toks = clean_norm(w.get("word") or "")
            if not toks:
                continue
            t0 = float(w.get("start", 0.0))
            t1 = float(w.get("end", t0))
            for tok in toks:
                words.append({"w": tok, "start": t0, "end": t1})
    if not words:
        return None

    # Build concatenated expected words with per-clip start/end indices
    ref_all: List[str] = []
    clip_spans: List[Tuple[int, int]] = []
    for item in batch:
        rw = clean_norm(item["tts_text"])
        s_idx = len(ref_all)
        ref_all.extend(rw)
        clip_spans.append((s_idx, len(ref_all)))
    hyp_all = [w["w"] for w in words]

    # Map each ref_all index -> aligned hyp_all index via matching blocks
    sm = difflib.SequenceMatcher(None, ref_all, hyp_all, autojunk=False)
    ref_to_hyp: Dict[int, int] = {}
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            ref_to_hyp[blk.a + k] = blk.b + k

    # Find word range in hyp_all for each clip
    clip_h_ranges: List[Tuple[int, int]] = []
    prev_end_h = -1
    for c_i, (rs, re_) in enumerate(clip_spans):
        if rs == re_:
            return None
        matched_hs = [ref_to_hyp[r_i] for r_i in range(rs, re_) if r_i in ref_to_hyp]
        if not matched_hs:
            return None
        # Require at least 65% of clip words matched in alignment
        if len(matched_hs) / max(1, (re_ - rs)) < 0.65:
            return None
        h_start = min(matched_hs)
        h_end = max(matched_hs)
        # Include 1-2 unmatched leading/trailing words if missing at edge
        lead_miss = min(rs_i for rs_i in range(rs, re_) if rs_i in ref_to_hyp) - rs
        tail_miss = (re_ - 1) - max(rs_i for rs_i in range(rs, re_) if rs_i in ref_to_hyp)
        h_start = max(prev_end_h + 1, h_start - lead_miss)
        h_end = min(len(words) - 1, h_end + tail_miss)
        if h_start <= prev_end_h or h_start > h_end:
            return None
        clip_h_ranges.append((h_start, h_end))
        prev_end_h = h_end

    # Convert word ranges to timestamps placing cut points at midpoint of inter-clip silences
    slices: List[Tuple[float, float]] = []
    for c_i, (hs, he) in enumerate(clip_h_ranges):
        if c_i == 0:
            t0 = max(0.0, words[hs]["start"] - 0.15)
        else:
            prev_he = clip_h_ranges[c_i - 1][1]
            gap_prev_end = words[prev_he]["end"]
            gap_cur_start = words[hs]["start"]
            if gap_cur_start - gap_prev_end < 0.12:
                return None  # Too close; don't risk bleed, fall back to solo
            t0 = (gap_prev_end + gap_cur_start) / 2.0

        if c_i == len(clip_h_ranges) - 1:
            t1 = min(total_dur, words[he]["end"] + 0.20)
        else:
            next_hs = clip_h_ranges[c_i + 1][0]
            gap_cur_end = words[he]["end"]
            gap_next_start = words[next_hs]["start"]
            if gap_next_start - gap_cur_end < 0.12:
                return None
            t1 = (gap_cur_end + gap_next_start) / 2.0

        if t1 - t0 < 0.25:
            return None
        slices.append((t0, t1))

    return slices


def update_manifest(ds: Dict[str, Any]) -> int:
    if MANIFEST_OUT.exists():
        manifest = json.loads(MANIFEST_OUT.read_text())
        lines_map = manifest.get("lines") or {}
    else:
        lines_map = {}

    for entry in ds["lines"]:
        lid = entry["line_id"]
        clips = []
        ok = True
        for seg in entry["segments"]:
            if seg.get("delivery_mode") != "voiceover_tts":
                continue
            cid = f"{lid}_s{seg['seg_index']}"
            mp3_p = VOICE_OUT_DIR / f"{cid}.mp3"
            if not mp3_p.exists():
                ok = False
                break
            clips.append({
                "seg_index": seg["seg_index"],
                "speaker": seg["speaker"],
                "role": seg.get("role"),
                "url": f"/hd_assets/voice/{mp3_p.name}",
                "engine_filter": seg.get("engine_filter"),
            })
        if ok and clips:
            lines_map[lid] = {
                "line_id": lid,
                "ecl": entry["ecl"],
                "pause_ms": entry.get("stitch_pause_ms", 150),
                "clips": clips,
            }

    tmp = MANIFEST_OUT.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({
        "schema_version": "1.0.0",
        "model": MODEL_NAME,
        "line_count": len(lines_map),
        "lines": lines_map,
    }, indent=2) + "\n")
    tmp.replace(MANIFEST_OUT)
    return len(lines_map)


def main() -> None:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    api_key = load_api_key()
    ds = json.loads(SEG_PATH.read_text())
    vids = json.loads(VOICE_IDS_PATH.read_text())
    queue = json.loads((SCRATCH / "tts_repair_queue.json").read_text())
    audit = json.loads((SCRATCH / "tts_audit_results.json").read_text())
    audit_sim = {r["clip_id"]: r["sim"] for r in audit["results"]}

    done_map: Dict[str, Any] = json.loads(DONE_PATH.read_text()) if DONE_PATH.exists() else {}

    # Build lookup of all voiceover_tts segments
    seg_lookup: Dict[str, Dict[str, Any]] = {}
    for line in ds["lines"]:
        for s in line["segments"]:
            if s.get("delivery_mode") != "voiceover_tts":
                continue
            cid = f"{line['line_id']}_s{s['seg_index']}"
            seg_lookup[cid] = {
                "clip_id": cid,
                "line_id": line["line_id"],
                "ecl": line["ecl"],
                "seg_index": s["seg_index"],
                "speaker": s["speaker"],
                "voice_id": vids[s["speaker"]]["voice_id"],
                "tts_text": s["tts_text"],
                "style": s.get("style") or "",
            }

    # Filter repair queue: keep ALL flagged clips + any genuinely changed phonetic/speaker/expansion clips
    # (skip capitalization-only diffs that already passed audit with sim >= 0.90)
    flagged_set = {x["clip_id"] for x in json.loads((SCRATCH / "tts_flagged_clips.json").read_text())["flagged"]}
    phonetic_markers = (
        "Chicag-ORG", "Hewer dot doss", "dot doss", "Ur-sadder", "ur-sadder",
        "DNA", "ECG", "Life support", "Ram heavy", "long-range scanner", "Northeast corner",
        "account:", "credits", "Credits", "Bar and Grill", "D-L-sat", "français", "Français",
        "Êtes-vous", "übermensch", "Übermensch", "ad astra", "formidable", "Aaah", "Argh",
        "twenty, fifteen", "fifty, forty-two", "Pas?",
    )
    speaker_fix_lids = {
        "ECL5_B81_947A", "ECL5_B81_94A6", "ECL5_B81_95C6", "ECL5_B81_95DE",
        "ECL5_B81_9606", "ECL5_B82_96D6", "ECL6_B97_8972", "ECL6_B97_8999",
    }

    solo_tasks: List[Dict[str, Any]] = []
    pack_tasks: List[Dict[str, Any]] = []

    for cid in queue["all_ids"]:
        if cid in done_map or cid not in seg_lookup:
            continue
        item = seg_lookup[cid]
        t = item["tts_text"]
        is_phonetic = any(m in t for m in phonetic_markers) or item["line_id"] in speaker_fix_lids or bool(item["style"])
        is_flagged = cid in flagged_set
        if not is_flagged and not is_phonetic and audit_sim.get(cid, 0.0) >= 0.90:
            continue
        # Solo if phonetic/special style, non-NARRATOR short clip, or <= 3 words
        if is_phonetic or len(t.split()) <= 3:
            solo_tasks.append(item)
        else:
            pack_tasks.append(item)

    print(f"Repair queue ready: solo={len(solo_tasks)}, micro-pack={len(pack_tasks)}, already_done={len(done_map)}", flush=True)
    rl = RateLimiter(rpm=14.0)
    calls = 0
    fallback_solo: List[Dict[str, Any]] = []

    def do_solo(item: Dict[str, Any]) -> bool:
        nonlocal calls
        cid = item["clip_id"]
        wav_p = WORK_DIR / f"{cid}.wav"
        mp3_p = VOICE_OUT_DIR / f"{cid}.mp3"
        try:
            calls += 1
            raw = synth_call(api_key, item["voice_id"], item["tts_text"], item["style"], rl)
            write_pcm_wav(raw, wav_p)
            slice_wav_to_mp3(wav_p, mp3_p)
            sim, hyp = verify_mp3(mp3_p, item["tts_text"])
            # Retry once if low sim on >= 4-word line
            if sim < 0.72 and len(clean_norm(item["tts_text"])) >= 4:
                calls += 1
                raw2 = synth_call(api_key, item["voice_id"], item["tts_text"], item["style"], rl)
                wav_p2 = WORK_DIR / f"{cid}_r2.wav"
                mp3_p2 = WORK_DIR / f"{cid}_r2.mp3"
                write_pcm_wav(raw2, wav_p2)
                slice_wav_to_mp3(wav_p2, mp3_p2)
                sim2, hyp2 = verify_mp3(mp3_p2, item["tts_text"])
                if sim2 > sim:
                    slice_wav_to_mp3(wav_p2, mp3_p)
                    sim, hyp = sim2, hyp2
            done_map[cid] = {"mode": "solo", "sim": round(sim, 3), "hyp": hyp}
            return True
        except RuntimeError as e:
            if "DAILY_QUOTA" in str(e):
                raise
            print(f"  [ERR solo] {cid}: {e}", flush=True)
            return False

    try:
        # Phase 1: Priority solo clips first!
        print(f"\n=== PHASE 1: {len(solo_tasks)} PRIORITY SOLO CLIPS ===", flush=True)
        for idx, item in enumerate(solo_tasks, 1):
            ok = do_solo(item)
            if idx % 10 == 0 or idx == len(solo_tasks):
                DONE_PATH.write_text(json.dumps(done_map, indent=2))
                update_manifest(ds)
                print(f"  [solo {idx}/{len(solo_tasks)}] calls={calls} last={item['clip_id']} sim={done_map.get(item['clip_id'],{}).get('sim')}", flush=True)

        # Phase 2: Micro-pack (<=4 clips, <=55 words, same ECL + same speaker + same style) with Whisper alignment!
        groups = defaultdict(list)
        for item in pack_tasks:
            groups[(item["ecl"], item["speaker"], item["style"])].append(item)

        batches: List[List[Dict[str, Any]]] = []
        for _, grp in sorted(groups.items()):
            cur: List[Dict[str, Any]] = []
            wc = 0
            for item in grp:
                w = max(1, len(item["tts_text"].split()))
                if cur and (len(cur) >= 4 or wc + w > 55):
                    batches.append(cur)
                    cur = []
                    wc = 0
                cur.append(item)
                wc += w
            if cur:
                batches.append(cur)

        print(f"\n=== PHASE 2: {len(pack_tasks)} CLIPS IN {len(batches)} WHISPER-VERIFIED MICRO-BATCHES ===", flush=True)
        for b_idx, batch in enumerate(batches, 1):
            if len(batch) == 1:
                do_solo(batch[0])
                continue
            spk = batch[0]["speaker"]
            vid = batch[0]["voice_id"]
            base_style = batch[0]["style"]
            joined = "\n\n\n".join(x["tts_text"].strip() for x in batch)
            style = (base_style + " " if base_style else "") + "Leave a clear 1.5-second silent pause between each separate paragraph."
            calls += 1
            try:
                raw = synth_call(api_key, vid, joined, style, rl)
            except RuntimeError as e:
                if "DAILY_QUOTA" in str(e):
                    raise
                print(f"  [ERR batch {b_idx}] {e} -> queuing {len(batch)} for solo", flush=True)
                fallback_solo.extend(batch)
                continue

            wav_p = WORK_DIR / f"_mpack_{b_idx}.wav"
            dur = write_pcm_wav(raw, wav_p)
            slices = align_packed_wav_with_whisper(wav_p, batch, dur)
            if not slices:
                print(f"  [mpack {b_idx}/{len(batches)}] align rejected ({spk}, {len(batch)} segs) -> solo fallback", flush=True)
                fallback_solo.extend(batch)
                continue

            # Slice each clip and verify individually with Whisper!
            passed = 0
            for item, (t0, t1) in zip(batch, slices):
                cid = item["clip_id"]
                tmp_mp3 = WORK_DIR / f"{cid}_cand.mp3"
                slice_wav_to_mp3(wav_p, tmp_mp3, t0, t1)
                sim, hyp = verify_mp3(tmp_mp3, item["tts_text"])
                if sim >= 0.85:
                    slice_wav_to_mp3(wav_p, VOICE_OUT_DIR / f"{cid}.mp3", t0, t1)
                    done_map[cid] = {"mode": "mpack", "sim": round(sim, 3), "hyp": hyp}
                    passed += 1
                else:
                    fallback_solo.append(item)

            if b_idx % 10 == 0 or b_idx == len(batches):
                DONE_PATH.write_text(json.dumps(done_map, indent=2))
                update_manifest(ds)
                print(
                    f"  [mpack {b_idx}/{len(batches)}] calls={calls} passed_batch={passed}/{len(batch)} "
                    f"total_done={len(done_map)} fallback_q={len(fallback_solo)}",
                    flush=True,
                )

        # Phase 3: Solo fallback for any rejected micro-pack slices!
        if fallback_solo:
            print(f"\n=== PHASE 3: {len(fallback_solo)} SOLO FALLBACK CLIPS ===", flush=True)
            for idx, item in enumerate(fallback_solo, 1):
                if item["clip_id"] in done_map:
                    continue
                do_solo(item)
                if idx % 10 == 0 or idx == len(fallback_solo):
                    DONE_PATH.write_text(json.dumps(done_map, indent=2))
                    update_manifest(ds)
                    print(f"  [fallback {idx}/{len(fallback_solo)}] calls={calls} total_done={len(done_map)}", flush=True)

    except RuntimeError as e:
        print(f"STOPPED EARLY: {e}", flush=True)
    finally:
        DONE_PATH.write_text(json.dumps(done_map, indent=2))
        cnt = update_manifest(ds)
        print(f"CHECKPOINT SAVED: total_done={len(done_map)}, calls={calls}, manifest_lines={cnt}", flush=True)


if __name__ == "__main__":
    main()
