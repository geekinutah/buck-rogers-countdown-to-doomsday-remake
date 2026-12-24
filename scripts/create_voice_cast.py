#!/usr/bin/env python3
"""
Create all 33 remaining custom voices via Gemini Voices API (v1beta/voices)
using data/parsed/voice_cast.json, lock SCOT.DOS to voice_3tolbdq9i0vf, and
synthesize 1 authentic in-game audition line per active speaker (34 total).

- Reads GEMINI_API_KEY from .env.local (never logs or prints key).
- Idempotent & resumable: persists voice IDs to data/parsed/voice_ids.json after
  every single voice creation so interruptions never create duplicate voices.
- Transcodes audio to crisp 64kbps MP3 in public/hd_assets/voice_auditions/
  (or falls back to WAV if ffmpeg is unavailable) and emits
  public/data/voice_audition_catalog.json for /audition.html.
"""
from __future__ import annotations

import base64
import json
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.request
import wave
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parents[1]
CAST_PATH = ROOT / "data" / "parsed" / "voice_cast.json"
SEGMENTS_PATH = ROOT / "data" / "parsed" / "dialogue_segments.json"
VOICE_IDS_PATH = ROOT / "data" / "parsed" / "voice_ids.json"
AUDITION_DIR = ROOT / "public" / "hd_assets" / "voice_auditions"
CATALOG_OUT = ROOT / "public" / "data" / "voice_audition_catalog.json"
SCRATCH_WAV = Path(
    "/Users/mwilson/.gemini/antigravity/brain/3f5b13ee-5af9-40a5-a7ca-1425d68ec9b9/scratch/voice_auditions_wav"
)

MODEL_NAME = "gemini-3.8-flash-tts"

# Map every active cast speaker to their best 1988 Anime OVA portrait or thematic artwork
SPEAKER_PORTRAITS: Dict[str, str] = {
    "NARRATOR": "/hd_assets/title_cast_collage.jpg",
    "LOGBOOK": "/hd_assets/stills/PIC2_95.png",
    "CARLTON TURABIAN": "/hd_assets/stills/PIC1_66.png",
    "WILMA DEERING": "/hd_assets/stills/PIC6_91.png",
    "BUCK ROGERS": "/hd_assets/stills/PIC9_62.png",
    "SCOT.DOS": "/hd_assets/stills/PIC7_64.png",
    "EARTH_ORIENTATION_HOLOGRAM": "/hd_assets/stills/PIC8_72.png",
    "TALON": "/hd_assets/stills/PIC3_58.png",
    "TUSKON": "/hd_assets/stills/PIC4_59.png",
    "ATHA": "/hd_assets/stills/PIC4_94.png",
    "LEANDER": "/hd_assets/stills/PIC5_60.png",
    "LANDON": "/hd_assets/stills/PIC5_61.png",
    "SUN KING": "/hd_assets/stills/PIC6_97.png",
    "MARAT": "/hd_assets/stills/PIC6_85.png",
    "MILO PHILLIPS JR": "/hd_assets/portraits/portrait_17.png",
    "JIM": "/hd_assets/portraits/portrait_30.png",
    "COMMANDER GILBERT": "/hd_assets/stills/PIC1_32.png",
    "JUSTIN ROBENO": "/hd_assets/portraits/portrait_07.png",
    "JACKSON DUPARE": "/hd_assets/portraits/portrait_10.png",
    "GARRITY": "/hd_assets/portraits/portrait_13.png",
    "MERCURIAN NEO OFFICER": "/hd_assets/portraits/portrait_26.png",
    "RAM_INTERCOM": "/hd_assets/stills/PIC6_86.png",
    "RAM_SECURITY_ROBOT": "/hd_assets/corridor_sprites/SPR_06.png",
    "SHIP_COMPUTER": "/hd_assets/stills/PIC2_95.png",
    "MARIPOSA_PARROT": "/hd_assets/stills/PIC6_96.png",
    "TERRAN_NEO": "/hd_assets/portraits/portrait_32.png",
    "TERRAN_RAM": "/hd_assets/corridor_sprites/SPR_00.png",
    "DESERT_RUNNER": "/hd_assets/portraits/portrait_16.png",
    "LOWLANDER": "/hd_assets/stills/PIC5_82.png",
    "VENUSIAN_OFFWORLD": "/hd_assets/portraits/portrait_22.png",
    "MERCURIAN": "/hd_assets/stills/PIC6_96.png",
    "PIRATE_CREW": "/hd_assets/corridor_sprites/SPR_03.png",
    "PORT_PATRON": "/hd_assets/portraits/portrait_12.png",
    "CHILD_CIVILIAN": "/hd_assets/portraits/portrait_17.png",
}


def load_api_key() -> str:
    env_path = ROOT / ".env.local"
    if not env_path.exists():
        raise RuntimeError(".env.local not found in project root")
    for raw in env_path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
        if "=" not in line:
            return line
    raise RuntimeError("GEMINI_API_KEY not found in .env.local")


def safe_slug(speaker: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", speaker.lower()).strip("_")


def api_json(url: str, api_key: str, payload: Optional[Dict[str, Any]] = None, retries: int = 4) -> Dict[str, Any]:
    headers = {"x-goog-api-key": api_key}
    data = None
    method = "GET"
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
        method = "POST"

    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            body = e.read().decode()[:400]
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = 2.0 * (attempt + 1)
                print(f"  [retry {attempt + 1}] HTTP {e.code}, waiting {wait:.1f}s...")
                time.sleep(wait)
                continue
            raise RuntimeError(f"HTTP {e.code} on {url}: {body}") from e
        except Exception as e:
            if attempt < retries - 1:
                time.sleep(2.0 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"Exhausted retries on {url}")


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


def to_mp3(wav_path: Path, mp3_path: Path, has_ffmpeg: bool) -> str:
    mp3_path.parent.mkdir(parents=True, exist_ok=True)
    if has_ffmpeg:
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-codec:a", "libmp3lame", "-b:a", "64k", str(mp3_path)],
            check=True,
        )
        return f"/hd_assets/voice_auditions/{mp3_path.name}"
    # Fallback: serve WAV directly if ffmpeg absent
    dst_wav = mp3_path.with_suffix(".wav")
    shutil.copy2(wav_path, dst_wav)
    return f"/hd_assets/voice_auditions/{dst_wav.name}"


def main() -> None:
    api_key = load_api_key()
    has_ffmpeg = shutil.which("ffmpeg") is not None
    print(f"ffmpeg available: {has_ffmpeg}")

    vc = json.loads(CAST_PATH.read_text())
    ds = json.loads(SEGMENTS_PATH.read_text())
    audition_lines: Dict[str, Dict[str, Any]] = ds.get("audition_lines") or {}
    seg_counts: Dict[str, int] = ds.get("speaker_segment_counts") or {}

    if VOICE_IDS_PATH.exists():
        voice_ids: Dict[str, Dict[str, Any]] = json.loads(VOICE_IDS_PATH.read_text())
    else:
        voice_ids = {}

    AUDITION_DIR.mkdir(parents=True, exist_ok=True)
    SCRATCH_WAV.mkdir(parents=True, exist_ok=True)

    active_cast = [
        c
        for c in vc["cast"]
        if c.get("create_voice") or c.get("voice_id")
    ]
    print(f"Active cast voices to ensure: {len(active_cast)}")

    total_audio_tokens = 0
    total_text_tokens = 0
    lock = threading.Lock()
    catalog_by_idx: Dict[int, Dict[str, Any]] = {}
    errors: List[str] = []

    def process_one(idx: int, entry: Dict[str, Any]) -> None:
        nonlocal total_audio_tokens, total_text_tokens
        spk = entry["speaker"]
        slug = safe_slug(spk)
        sample_wav = SCRATCH_WAV / f"{slug}_sample.wav"
        sample_mp3 = AUDITION_DIR / f"{slug}_sample.mp3"
        line_wav = SCRATCH_WAV / f"{slug}_line.wav"
        line_mp3 = AUDITION_DIR / f"{slug}_line.mp3"

        with lock:
            rec = voice_ids.get(spk)
        if not rec:
            if entry.get("voice_id"):
                vid = entry["voice_id"]
                meta = api_json(f"https://generativelanguage.googleapis.com/v1beta/voices/{vid}", api_key)
                sa = meta.get("sampleAudio") or meta.get("sample_audio")
                if isinstance(sa, dict) and sa.get("data"):
                    write_wav(base64.b64decode(sa["data"]), sa.get("mimeType") or sa.get("mime_type") or "", sample_wav)
                rec = {
                    "voice_id": vid,
                    "display_name": meta.get("display_name") or entry["display_name"],
                    "model": meta.get("model") or f"models/{MODEL_NAME}",
                    "language_code": entry.get("language_code", "en-US"),
                    "source": "precreated",
                }
                with lock:
                    voice_ids[spk] = rec
                    VOICE_IDS_PATH.write_text(json.dumps(voice_ids, indent=2) + "\n")
                print(f"[{idx:02d}/{len(active_cast)}] LOCKED existing {spk} -> {vid}", flush=True)
            else:
                payload = {
                    "store": True,
                    "voice": {
                        "model": MODEL_NAME,
                        "type": "prompted",
                        "display_name": f"BRCTD {entry['display_name']}"[:60],
                        "language_code": entry.get("language_code", "en-US"),
                        "prompted": {"input": entry["voice_description"]},
                    },
                }
                created = api_json("https://generativelanguage.googleapis.com/v1beta/voices", api_key, payload)
                vid = created["id"]
                sa = created.get("sampleAudio") or created.get("sample_audio")
                if isinstance(sa, dict) and sa.get("data"):
                    write_wav(base64.b64decode(sa["data"]), sa.get("mimeType") or sa.get("mime_type") or "", sample_wav)
                rec = {
                    "voice_id": vid,
                    "display_name": entry["display_name"],
                    "model": created.get("model") or f"models/{MODEL_NAME}",
                    "language_code": entry.get("language_code", "en-US"),
                    "source": "created_via_api",
                }
                with lock:
                    voice_ids[spk] = rec
                    VOICE_IDS_PATH.write_text(json.dumps(voice_ids, indent=2) + "\n")
                print(f"[{idx:02d}/{len(active_cast)}] CREATED {spk} -> {vid}", flush=True)

        vid = rec["voice_id"]
        sample_url = None
        if sample_mp3.exists():
            sample_url = f"/hd_assets/voice_auditions/{sample_mp3.name}"
        elif sample_wav.exists():
            sample_url = to_mp3(sample_wav, sample_mp3, has_ffmpeg)

        aud = audition_lines.get(spk)
        if spk == "LOGBOOK":
            aud_text = "Log entry fourteen. Orbital station telemetry recovered from damaged flight recorder."
            aud_style = ""
            aud_line_id = aud["line_id"] if aud else "LOGBOOK_SAMPLE"
        elif aud:
            aud_text = aud["tts_text"]
            aud_style = aud.get("style") or ""
            aud_line_id = aud["line_id"]
        else:
            aud_text = "All squad systems nominal. Standing by for orbital deployment orders."
            aud_style = ""
            aud_line_id = f"{slug.upper()}_SAMPLE"

        if not line_mp3.exists() and not line_mp3.with_suffix(".wav").exists():
            part: Dict[str, Any] = {"text": aud_text}
            if aud_style:
                part["speechMetadata"] = {"style": aud_style}
            synth_payload = {
                "contents": [{"role": "user", "parts": [part]}],
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": {"voiceConfig": {"voice": vid}},
                },
            }
            resp = api_json(
                f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL_NAME}:generateContent",
                api_key,
                synth_payload,
            )
            usage = resp.get("usageMetadata") or {}
            with lock:
                total_text_tokens += usage.get("promptTokenCount", 0)
                total_audio_tokens += usage.get("candidatesTokenCount", 0)
            for p in resp.get("candidates", [{}])[0].get("content", {}).get("parts", []):
                inline = p.get("inlineData") or p.get("inline_data")
                if inline and inline.get("data"):
                    write_wav(
                        base64.b64decode(inline["data"]),
                        inline.get("mimeType") or inline.get("mime_type") or "",
                        line_wav,
                    )
                    break
            line_url = to_mp3(line_wav, line_mp3, has_ffmpeg)
            print(f"[{idx:02d}/{len(active_cast)}] AUDITION {spk} ({aud_line_id}, audio_tok={usage.get('candidatesTokenCount', 0)})", flush=True)
        else:
            line_url = (
                f"/hd_assets/voice_auditions/{line_mp3.name}"
                if line_mp3.exists()
                else f"/hd_assets/voice_auditions/{line_mp3.with_suffix('.wav').name}"
            )

        with lock:
            catalog_by_idx[idx] = {
                "speaker": spk,
                "display_name": entry["display_name"],
                "voice_id": vid,
                "language_code": entry.get("language_code", "en-US"),
                "voice_description": entry["voice_description"],
                "engine_filter": entry.get("engine_filter") or (
                    "robot_vocoder" if spk in ("RAM_SECURITY_ROBOT", "SHIP_COMPUTER") else None
                ),
                "segment_count": seg_counts.get(spk, 0),
                "portrait_url": SPEAKER_PORTRAITS.get(spk, "/hd_assets/title_cast_collage.jpg"),
                "audition_line_id": aud_line_id,
                "audition_text": aud_text,
                "audition_style": aud_style,
                "line_audio_url": line_url,
                "sample_audio_url": sample_url,
                "in_speakers_json": bool(entry.get("in_speakers_json")),
            }

    with ThreadPoolExecutor(max_workers=3) as pool:
        futs = {pool.submit(process_one, i, e): e["speaker"] for i, e in enumerate(active_cast, start=1)}
        for fut in as_completed(futs):
            spk = futs[fut]
            try:
                fut.result()
            except Exception as exc:
                errors.append(f"{spk}: {exc}")
                print(f"ERROR on {spk}: {exc}", flush=True)

    catalog_entries = [catalog_by_idx[i] for i in sorted(catalog_by_idx)]
    CATALOG_OUT.parent.mkdir(parents=True, exist_ok=True)
    CATALOG_OUT.write_text(
        json.dumps(
            {
                "schema_version": "1.0.0",
                "model": MODEL_NAME,
                "voice_count": len(catalog_entries),
                "voices": catalog_entries,
            },
            indent=2,
        )
        + "\n"
    )
    print(f"\nDONE! {len(catalog_entries)}/{len(active_cast)} voices ready (errors={len(errors)}).")
    if errors:
        for e in errors:
            print("  FAIL:", e)
    print(f"Audition synthesis tokens this run: text={total_text_tokens}, audio={total_audio_tokens}")
    print(f"Wrote {VOICE_IDS_PATH} and {CATALOG_OUT}")


if __name__ == "__main__":
    main()
