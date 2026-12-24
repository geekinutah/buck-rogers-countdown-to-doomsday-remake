#!/usr/bin/env python3
"""
Resumable Gemini 3.8 Flash TTS batch synthesizer & multi-segment stitcher.

Reads:
  - data/parsed/dialogue_segments.json
  - data/parsed/voice_ids.json
  - .env.local (GEMINI_API_KEY; never printed or logged)

Writes:
  - public/hd_assets/voice/<line_id>.mp3 (or per-segment MP3s when a line has mixed filters!)
  - public/data/voice_manifest.json (indexes every synthesized line_id & its ordered playable
    audio clips + engine_filter so the frontend plays exact per-segment Web Audio FX with
    zero 404s on unsynthesized lines).

Note on multi-segment lines (e.g. NARRATOR framing + EARTH_ORIENTATION_HOLOGRAM quote):
  When segments of a line have DIFFERENT engine_filters (e.g., NARRATOR=null followed by
  HOLOGRAM='hologram_shimmer'), saving clean per-segment clips (or a clip list in
  voice_manifest.json) lets the Web Audio engine apply hologram/radio/logbook FX ONLY to
  the hologram/comms segment while keeping NARRATOR completely dry and cinematic!
  For lines where all segments share the same filter (e.g. NARRATOR + normal character),
  segments can either play seamlessly back-to-back or be stitched with a 150ms gap.
  Using a clean clip list per line_id in voice_manifest.json handles BOTH cases identically
  with zero distortion and exact per-segment Web Audio FX!
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import shutil
import struct
import subprocess
import threading
import time
import urllib.error
import urllib.request
import wave
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[1]
SEGMENTS_PATH = ROOT / "data" / "parsed" / "dialogue_segments.json"
VOICE_IDS_PATH = ROOT / "data" / "parsed" / "voice_ids.json"
VOICE_OUT_DIR = ROOT / "public" / "hd_assets" / "voice"
MANIFEST_OUT = ROOT / "public" / "data" / "voice_manifest.json"
SCRATCH_WAV = Path(
    "/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9/scratch/voice_wav_cache"
)
MODEL_NAME = "gemini-3.8-flash-tts"
SECTOR_EVENTS_PATH = ROOT / "public" / "data" / "sector_events.json"


class DailyQuotaExhausted(RuntimeError):
    """Raised when the API reports a daily RPD quota cap rather than transient RPM."""


def load_api_key() -> str:
    env_path = ROOT / ".env.local"
    if not env_path.exists():
        raise RuntimeError(".env.local not found")
    for raw in env_path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
        if "=" not in line:
            return line
    raise RuntimeError("GEMINI_API_KEY not found in .env.local")


def synth_call(
    api_key: str,
    voice_id: str,
    text: str,
    style: str,
    rate_lock: threading.Lock,
    next_slot: List[float],
    min_interval: List[float],
    retries: int = 8,
) -> Dict[str, Any]:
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
        # Global pacing lock so concurrent workers never burst past RPM
        with rate_lock:
            now = time.monotonic()
            wait_s = next_slot[0] - now
            if wait_s > 0:
                time.sleep(wait_s)
            next_slot[0] = time.monotonic() + min_interval[0]

        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            body = e.read().decode()
            if e.code == 429:
                quota_ids: List[str] = []
                retry_s = 15.0 + attempt * 10.0
                try:
                    err_j = json.loads(body)
                    for det in err_j.get("error", {}).get("details", []):
                        for v in det.get("violations", []):
                            qid = v.get("quotaId") or v.get("quotaMetric") or ""
                            if qid:
                                quota_ids.append(f"{qid}={v.get('quotaValue', '?')}")
                        rd = det.get("retryDelay")
                        if isinstance(rd, str) and rd.endswith("s"):
                            parsed_s = float(rd[:-1]) + 2.0
                            retry_s = min(65.0, max(retry_s, parsed_s))
                except Exception:
                    pass
                is_per_day = any("PerDay" in q or "RequestsPerDay" in q for q in quota_ids)
                if is_per_day:
                    raise DailyQuotaExhausted(f"HTTP 429 Daily Quota ({', '.join(quota_ids)}): {body[:500]}") from e
                if attempt < retries - 1:
                    with rate_lock:
                        min_interval[0] = min(15.0, min_interval[0] + 1.0)
                        next_slot[0] = max(next_slot[0], time.monotonic() + retry_s)
                    print(
                        f"  [429 backoff #{attempt + 1}] quotas={quota_ids or ['unknown']} pausing {retry_s:.1f}s (new spacing={min_interval[0]:.1f}s)",
                        flush=True,
                    )
                    time.sleep(retry_s)
                    continue
                raise RuntimeError(f"HTTP 429 ({quota_ids}): {body[:500]}") from e
            if e.code in (500, 502, 503, 504) and attempt < retries - 1:
                wait = 3.0 * (attempt + 1)
                print(f"  [retry {attempt + 1}] HTTP {e.code}, waiting {wait:.1f}s...", flush=True)
                time.sleep(wait)
                continue
            raise RuntimeError(f"HTTP {e.code}: {body[:400]}") from e
        except Exception:
            if attempt < retries - 1:
                time.sleep(3.0 * (attempt + 1))
                continue
            raise
    raise RuntimeError("Exhausted retries")


def write_wav(raw: bytes, mime: str, out_wav: Path) -> None:
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    if raw[:4] != b"RIFF" and ("l16" in mime.lower() or "pcm" in mime.lower() or mime == ""):
        with wave.open(str(out_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(24000)
            wf.writeframes(raw)
    else:
        out_wav.write_bytes(raw)


def wav_to_mp3(wav_path: Path, mp3_path: Path, has_ffmpeg: bool) -> str:
    mp3_path.parent.mkdir(parents=True, exist_ok=True)
    if has_ffmpeg:
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-codec:a", "libmp3lame", "-b:a", "64k", str(mp3_path)],
            check=True,
        )
        return f"/hd_assets/voice/{mp3_path.name}"
    dst = mp3_path.with_suffix(".wav")
    shutil.copy2(wav_path, dst)
    return f"/hd_assets/voice/{dst.name}"


def dp_slice_packed_wav(
    wav_path: Path, batch: List[Dict[str, Any]]
) -> Optional[List[Tuple[float, float]]]:
    """Align N packed text segments onto silence gaps in a single 24kHz PCM WAV via DP."""
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if nch != 1 or sw != 2 or not raw:
        return None

    n_samples = len(raw) // 2
    samples = struct.unpack(f"<{n_samples}h", raw)
    total_sec = n_samples / sr
    if len(batch) == 1:
        return [(0.0, total_sec)]

    frame_samples = sr // 50  # 20ms
    rms = [
        math.sqrt(sum(x * x for x in samples[i : i + frame_samples]) / frame_samples)
        for i in range(0, n_samples - frame_samples, frame_samples)
    ]
    speech_frames = [i for i, v in enumerate(rms) if v >= 240.0]
    if not speech_frames:
        return None
    t_start = max(0.0, (speech_frames[0] - 3) * 0.02)
    t_end = min(total_sec, (speech_frames[-1] + 5) * 0.02)

    silences: List[Tuple[float, float]] = []
    in_s = False
    s0 = 0
    for i, v in enumerate(rms):
        if v < 250.0 and not in_s:
            in_s = True
            s0 = i
        elif v >= 250.0 and in_s:
            in_s = False
            dur = (i - s0) * 0.02
            mid = ((s0 + i) / 2.0) * 0.02
            if dur >= 0.28 and t_start + 0.25 < mid < t_end - 0.25:
                silences.append((mid, dur))

    n = len(batch)
    if len(silences) < n - 1:
        # Relax threshold slightly if needed
        silences = []
        in_s = False
        s0 = 0
        for i, v in enumerate(rms):
            if v < 360.0 and not in_s:
                in_s = True
                s0 = i
            elif v >= 360.0 and in_s:
                in_s = False
                dur = (i - s0) * 0.02
                mid = ((s0 + i) / 2.0) * 0.02
                if dur >= 0.18 and t_start + 0.2 < mid < t_end - 0.2:
                    silences.append((mid, dur))
        if len(silences) < n - 1:
            return None

    pts = [(t_start, 2.0)] + silences + [(t_end, 2.0)]
    m = len(pts)

    weights = []
    for t in batch:
        txt = t["text"].strip()
        w = len(txt) + txt.count(".") * 6 + txt.count(",") * 3 + txt.count("!") * 6 + txt.count("?") * 6
        weights.append(max(5, w))
    w_sum = sum(weights)
    span = max(0.5, t_end - t_start)
    expected = [span * (w / w_sum) for w in weights]

    inf = 1e18
    dp = [[inf] * m for _ in range(n + 1)]
    prev = [[-1] * m for _ in range(n + 1)]
    dp[0][0] = 0.0

    for k in range(1, n + 1):
        exp_d = expected[k - 1]
        j_lo = k
        j_hi = m - 1 if k == n else m - (n - k) - 1
        for j in range(j_lo, j_hi + 1):
            if k == n and j != m - 1:
                continue
            t_j, gap_j = pts[j]
            gap_bonus = 0.0 if k == n else -2.5 * min(1.5, gap_j)
            for i in range(k - 1, j):
                if dp[k - 1][i] >= inf:
                    continue
                dur = t_j - pts[i][0]
                if dur < 0.28:
                    continue
                err = ((dur - exp_d) ** 2) / max(1.0, exp_d)
                cost = dp[k - 1][i] + err + gap_bonus
                if cost < dp[k][j]:
                    dp[k][j] = cost
                    prev[k][j] = i

    if dp[n][m - 1] >= inf:
        return None

    idxs = [m - 1]
    cur = m - 1
    for k in range(n, 0, -1):
        cur = prev[k][cur]
        if cur < 0:
            return None
        idxs.append(cur)
    idxs.reverse()

    slices: List[Tuple[float, float]] = []
    for k in range(n):
        t0 = pts[idxs[k]][0]
        t1 = pts[idxs[k + 1]][0]
        slices.append((t0, t1))
    return slices


def write_wav_slice(src_wav: Path, dst_wav: Path, t0: float, t1: float) -> None:
    dst_wav.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(src_wav), "rb") as wf:
        sr = wf.getframerate()
        nframes = wf.getnframes()
        f0 = max(0, int(t0 * sr))
        f1 = min(nframes, int(t1 * sr))
        wf.setpos(f0)
        chunk = wf.readframes(max(1, f1 - f0))
        params = wf.getparams()
    with wave.open(str(dst_wav), "wb") as out:
        out.setnchannels(params.nchannels)
        out.setsampwidth(params.sampwidth)
        out.setframerate(sr)
        out.writeframes(chunk)


def main() -> None:
    ap = argparse.ArgumentParser(description="Synthesize voiceover_tts segments via Gemini 3.8 Flash TTS")
    ap.add_argument("--only-ids", nargs="*", help="Specific line_ids to synthesize")
    ap.add_argument("--ecl", help="Synthesize all voiceover_tts lines in a specific ECL block (e.g. ECL1_B16)")
    ap.add_argument("--all", action="store_true", help="Synthesize all voiceover_tts lines across all sectors")
    ap.add_argument("--workers", type=int, default=2, help="Concurrent API workers (default 2)")
    ap.add_argument("--rpm", type=float, default=9.5, help="Max requests per minute (default 9.5)")
    ap.add_argument("--prioritize-active", action="store_true", help="Synthesize active sector_events lines first in Act 1->6 order")
    ap.add_argument("--pack", action="store_true", help="Pack multiple same-speaker segments per API call and slice via DP silence aligner")
    ap.add_argument("--pack-words", type=int, default=300, help="Target max words per packed API call (default 300)")
    ap.add_argument("--pack-max-segs", type=int, default=28, help="Max segments per packed API call (default 28)")
    ap.add_argument("--max-calls", type=int, default=0, help="Stop cleanly after N API calls (0 = unlimited)")
    ap.add_argument("--force", action="store_true", help="Re-synthesize even if MP3 already exists")
    args = ap.parse_args()

    if not (args.only_ids or args.ecl or args.all):
        ap.error("Specify --only-ids, --ecl, or --all")

    api_key = load_api_key()
    has_ffmpeg = shutil.which("ffmpeg") is not None
    ds = json.loads(SEGMENTS_PATH.read_text())
    voice_ids: Dict[str, Dict[str, Any]] = json.loads(VOICE_IDS_PATH.read_text())

    VOICE_OUT_DIR.mkdir(parents=True, exist_ok=True)
    SCRATCH_WAV.mkdir(parents=True, exist_ok=True)

    # Load existing manifest so partial/incremental runs preserve previously synthesized lines
    if MANIFEST_OUT.exists():
        manifest = json.loads(MANIFEST_OUT.read_text())
        lines_map: Dict[str, Any] = manifest.get("lines") or {}
    else:
        lines_map = {}

    only_set = set(args.only_ids or [])
    target_lines: List[Dict[str, Any]] = []
    for entry in ds["lines"]:
        if only_set and entry["line_id"] not in only_set:
            continue
        if args.ecl and entry["ecl"] != args.ecl:
            continue
        tts_segs = [s for s in entry["segments"] if s.get("delivery_mode") == "voiceover_tts"]
        if tts_segs:
            target_lines.append(entry)

    # Build flat list of segment synthesis tasks
    tasks: List[Dict[str, Any]] = []
    for entry in target_lines:
        lid = entry["line_id"]
        for seg in entry["segments"]:
            if seg.get("delivery_mode") != "voiceover_tts":
                continue
            spk = seg["speaker"]
            vrec = voice_ids.get(spk)
            if not vrec:
                raise RuntimeError(f"Missing voice_id for speaker {spk} (line {lid})")
            seg_idx = seg["seg_index"]
            mp3_name = f"{lid}_s{seg_idx}.mp3"
            tasks.append(
                {
                    "line_id": lid,
                    "seg_index": seg_idx,
                    "speaker": spk,
                    "voice_id": vrec["voice_id"],
                    "text": seg["tts_text"],
                    "style": seg.get("style") or "",
                    "engine_filter": seg.get("engine_filter"),
                    "role": seg.get("role"),
                    "mp3_path": VOICE_OUT_DIR / mp3_name,
                    "wav_path": SCRATCH_WAV / f"{lid}_s{seg_idx}.wav",
                }
            )

    if args.prioritize_active and SECTOR_EVENTS_PATH.exists():
        sec_order = [
            "ECL1_B16", "ECL1_B17", "ECL2_B32", "ECL2_B34", "ECL2_B35",
            "ECL3_B48", "ECL3_B49", "ECL3_B50", "ECL3_B52",
            "ECL4_B64", "ECL4_B65", "ECL4_B66", "ECL4_B67",
            "ECL5_B80", "ECL5_B81", "ECL5_B82",
            "ECL6_B99", "ECL6_B96", "ECL6_B97", "ECL6_B98",
        ]
        sec_rank = {k: i for i, k in enumerate(sec_order)}
        active_ids = set()
        se_data = json.loads(SECTOR_EVENTS_PATH.read_text()).get("sectors", {})
        for sec in se_data.values():
            for ev in (sec.get("events") or {}).values():
                active_ids.update(ev.get("lineIds") or [])
        tasks.sort(
            key=lambda t: (
                0 if t["line_id"] in active_ids else 1,
                sec_rank.get(t["line_id"].rsplit("_", 1)[0], 99),
                t["line_id"],
                t["seg_index"],
            )
        )

    print(f"Target lines: {len(target_lines)} | voiceover_tts segments: {len(tasks)} | workers={args.workers} | rpm={args.rpm}", flush=True)

    lock = threading.Lock()
    rate_lock = threading.Lock()
    stop_event = threading.Event()
    next_slot = [0.0]
    min_interval = [60.0 / max(1.0, args.rpm)]
    total_text_tok = 0
    total_audio_tok = 0
    synthesized = 0
    cached = 0
    errors: List[str] = []

    def save_manifest() -> int:
        for entry in target_lines:
            lid = entry["line_id"]
            clips = []
            ok = True
            for seg in entry["segments"]:
                if seg.get("delivery_mode") != "voiceover_tts":
                    continue
                seg_idx = seg["seg_index"]
                mp3_p = VOICE_OUT_DIR / f"{lid}_s{seg_idx}.mp3"
                wav_p = VOICE_OUT_DIR / f"{lid}_s{seg_idx}.wav"
                if mp3_p.exists():
                    url = f"/hd_assets/voice/{mp3_p.name}"
                elif wav_p.exists():
                    url = f"/hd_assets/voice/{wav_p.name}"
                else:
                    ok = False
                    break
                clips.append(
                    {
                        "seg_index": seg_idx,
                        "speaker": seg["speaker"],
                        "role": seg.get("role"),
                        "url": url,
                        "engine_filter": seg.get("engine_filter"),
                    }
                )
            if ok and clips:
                lines_map[lid] = {
                    "line_id": lid,
                    "ecl": entry["ecl"],
                    "pause_ms": entry.get("stitch_pause_ms", 150),
                    "clips": clips,
                }

        MANIFEST_OUT.parent.mkdir(parents=True, exist_ok=True)
        tmp = MANIFEST_OUT.with_suffix(".json.tmp")
        tmp.write_text(
            json.dumps(
                {
                    "schema_version": "1.0.0",
                    "model": MODEL_NAME,
                    "line_count": len(lines_map),
                    "lines": lines_map,
                },
                indent=2,
            )
            + "\n"
        )
        tmp.replace(MANIFEST_OUT)
        return len(lines_map)

    def run_seg(task: Dict[str, Any]) -> None:
        nonlocal total_text_tok, total_audio_tok, synthesized, cached
        if stop_event.is_set():
            return
        mp3_path: Path = task["mp3_path"]
        wav_path: Path = task["wav_path"]
        if not args.force and (mp3_path.exists() or mp3_path.with_suffix(".wav").exists()):
            with lock:
                cached += 1
            return
        resp = synth_call(api_key, task["voice_id"], task["text"], task["style"], rate_lock, next_slot, min_interval)
        usage = resp.get("usageMetadata") or {}
        for p in resp.get("candidates", [{}])[0].get("content", {}).get("parts", []):
            inline = p.get("inlineData") or p.get("inline_data")
            if inline and inline.get("data"):
                write_wav(
                    base64.b64decode(inline["data"]),
                    inline.get("mimeType") or inline.get("mime_type") or "",
                    wav_path,
                )
                break
        wav_to_mp3(wav_path, mp3_path, has_ffmpeg)
        with lock:
            synthesized += 1
            total_text_tok += usage.get("promptTokenCount", 0)
            total_audio_tok += usage.get("candidatesTokenCount", 0)
            done_n = synthesized + cached
            if done_n % 10 == 0 or synthesized <= 10:
                print(
                    f"  [{done_n}/{len(tasks)}] {task['line_id']}_s{task['seg_index']} "
                    f"({task['speaker']}, total_audio_tok={total_audio_tok}, errors={len(errors)}, spacing={min_interval[0]:.1f}s)",
                    flush=True,
                )
            if synthesized % 10 == 0:
                cnt = save_manifest()
                print(f"  [checkpoint] saved voice_manifest.json ({cnt} lines)", flush=True)

    if args.pack:
        # Filter out already-cached segments first
        pending: List[Dict[str, Any]] = []
        for t in tasks:
            if not args.force and (t["mp3_path"].exists() or t["mp3_path"].with_suffix(".wav").exists()):
                cached += 1
            else:
                pending.append(t)

        # Group pending tasks into same-speaker/same-style batches preserving priority order
        batches: List[List[Dict[str, Any]]] = []
        open_bins: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
        open_words: Dict[Tuple[str, str], int] = defaultdict(int)
        for t in pending:
            key = (t["speaker"], t["style"])
            wc = max(1, len(t["text"].split()))
            cur_bin = open_bins.get(key)
            if cur_bin is not None and (
                len(cur_bin) >= args.pack_max_segs or open_words[key] + wc > args.pack_words
            ):
                batches.append(cur_bin)
                cur_bin = None
                open_words[key] = 0
            if cur_bin is None:
                cur_bin = []
                open_bins[key] = cur_bin
                open_words[key] = 0
            cur_bin.append(t)
            open_words[key] += wc
        # Flush remaining open bins in priority order (largest/highest-priority first)
        for cur_bin in open_bins.values():
            if cur_bin:
                batches.append(cur_bin)

        print(
            f"PACKED MODE: cached={cached}, pending={len(pending)} segments -> {len(batches)} API batches "
            f"(max_words={args.pack_words}, max_segs={args.pack_max_segs})",
            flush=True,
        )
        calls_made = 0
        for b_idx, batch in enumerate(batches):
            if stop_event.is_set():
                break
            if args.max_calls > 0 and calls_made >= args.max_calls:
                print(f"Reached --max-calls={args.max_calls}, stopping cleanly.", flush=True)
                break
            spk = batch[0]["speaker"]
            vid = batch[0]["voice_id"]
            base_style = batch[0]["style"]
            joined = "\n\n\n".join(t["text"].strip() for t in batch)
            style = (
                (base_style + " " if base_style else "")
                + "Leave a clear 1.5-second silent pause between each separate paragraph."
            )
            calls_made += 1
            try:
                resp = synth_call(api_key, vid, joined, style, rate_lock, next_slot, min_interval)
            except DailyQuotaExhausted as exc:
                stop_event.set()
                errors.append(f"DAILY_QUOTA: {exc}")
                print(f"STOPPING CLEANLY — {exc}", flush=True)
                break
            except Exception as exc:
                errors.append(f"batch_{b_idx} ({spk}, {len(batch)} segs): {exc}")
                print(f"ERROR batch_{b_idx}: {exc}", flush=True)
                continue

            usage = resp.get("usageMetadata") or {}
            total_text_tok += usage.get("promptTokenCount", 0)
            total_audio_tok += usage.get("candidatesTokenCount", 0)
            packed_wav = SCRATCH_WAV / f"_packed_batch_{b_idx}_{spk.replace(' ', '_')}.wav"
            wrote = False
            for p in resp.get("candidates", [{}])[0].get("content", {}).get("parts", []):
                inline = p.get("inlineData") or p.get("inline_data")
                if inline and inline.get("data"):
                    write_wav(
                        base64.b64decode(inline["data"]),
                        inline.get("mimeType") or inline.get("mime_type") or "",
                        packed_wav,
                    )
                    wrote = True
                    break
            if not wrote:
                errors.append(f"batch_{b_idx}: no inline audio returned")
                continue

            slices = dp_slice_packed_wav(packed_wav, batch)
            if not slices or len(slices) != len(batch):
                errors.append(f"batch_{b_idx} ({spk}): DP align failed for {len(batch)} segs")
                print(f"  [WARN] batch_{b_idx} ({spk}, {len(batch)} segs): DP align failed — skipping commit", flush=True)
                continue

            for t, (t0, t1) in zip(batch, slices):
                write_wav_slice(packed_wav, t["wav_path"], t0, t1)
                wav_to_mp3(t["wav_path"], t["mp3_path"], has_ffmpeg)
                synthesized += 1

            cnt = save_manifest()
            print(
                f"  [batch {calls_made}/{len(batches)}] {spk}: +{len(batch)} clips "
                f"(synthesized={synthesized}, manifest_lines={cnt}, audio_tok={total_audio_tok})",
                flush=True,
            )

        final_cnt = save_manifest()
        print(
            f"\nDONE (PACKED): calls={calls_made}, synthesized={synthesized}, cached={cached}, "
            f"errors={len(errors)} | tokens(text={total_text_tok}, audio={total_audio_tok}) | manifest_lines={final_cnt}"
        )
        return

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {pool.submit(run_seg, t): t for t in tasks}
        for fut in as_completed(futs):
            t = futs[fut]
            try:
                fut.result()
            except DailyQuotaExhausted as exc:
                stop_event.set()
                with lock:
                    errors.append(f"DAILY_QUOTA: {exc}")
                print(f"STOPPING CLEANLY — {exc}", flush=True)
            except Exception as exc:
                with lock:
                    errors.append(f"{t['line_id']}_s{t['seg_index']}: {exc}")
                print(f"ERROR {t['line_id']}_s{t['seg_index']}: {exc}", flush=True)

    final_cnt = save_manifest()
    print(
        f"\nDONE: synthesized={synthesized}, cached={cached}, errors={len(errors)} | "
        f"tokens(text={total_text_tok}, audio={total_audio_tok}) | manifest_lines={final_cnt}"
    )


if __name__ == "__main__":
    main()
