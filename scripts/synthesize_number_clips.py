#!/usr/bin/env python3
"""Synthesize crisp 1-word Narrator TTS clips for dynamic numbers (0..20, 30..90, 100, 1000)."""
from __future__ import annotations

import base64
import json
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOICE_OUT_DIR = ROOT / "public" / "hd_assets" / "voice"
VOICE_IDS_PATH = ROOT / "data" / "parsed" / "voice_ids.json"
MODEL_NAME = "gemini-3.8-flash-tts"

NUMBERS = [
    (0, "Zero."),
    (1, "One."),
    (2, "Two."),
    (3, "Three."),
    (4, "Four."),
    (5, "Five."),
    (6, "Six."),
    (7, "Seven."),
    (8, "Eight."),
    (9, "Nine."),
    (10, "Ten."),
    (11, "Eleven."),
    (12, "Twelve."),
    (13, "Thirteen."),
    (14, "Fourteen."),
    (15, "Fifteen."),
    (16, "Sixteen."),
    (17, "Seventeen."),
    (18, "Eighteen."),
    (19, "Nineteen."),
    (20, "Twenty."),
    (30, "Thirty."),
    (40, "Forty."),
    (50, "Fifty."),
    (60, "Sixty."),
    (70, "Seventy."),
    (80, "Eighty."),
    (90, "Ninety."),
    (100, "Hundred."),
    (1000, "Thousand."),
]


def load_api_key() -> str:
    for raw in (ROOT / ".env.local").read_text().splitlines():
        line = raw.strip()
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("GEMINI_API_KEY not found in .env.local")


def synth_one(api_key: str, voice_id: str, text: str) -> bytes:
    payload = {
        "contents": [{"role": "user", "parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"voice": voice_id}},
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL_NAME}:generateContent"
    data = json.dumps(payload).encode()
    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
    for attempt in range(6):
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
                wait_s = 12.0 + attempt * 8.0
                print(f"  [429] sleeping {wait_s:.0f}s...", flush=True)
                time.sleep(wait_s)
                continue
            if e.code in (500, 502, 503, 504) and attempt < 5:
                time.sleep(3.0 * (attempt + 1))
                continue
            raise RuntimeError(f"HTTP {e.code}: {body[:250]}") from e
    raise RuntimeError("Exhausted retries")


def write_trimmed_mp3(raw: bytes, dst_mp3: Path) -> float:
    with tempfile.TemporaryDirectory() as td:
        wav_path = Path(td) / "in.wav"
        if raw[:4] == b"RIFF":
            wav_path.write_bytes(raw)
        else:
            with wave.open(str(wav_path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(24000)
                wf.writeframes(raw)
        # Trim leading/trailing silence cleanly so stitched numbers flow naturally
        af = (
            "silenceremove=start_periods=1:start_silence=0.02:start_threshold=-42dB:detection=peak,"
            "areverse,"
            "silenceremove=start_periods=1:start_silence=0.03:start_threshold=-42dB:detection=peak,"
            "areverse"
        )
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(wav_path), "-af", af, "-codec:a", "libmp3lame", "-b:a", "64k", str(dst_mp3)],
            check=True,
        )
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(dst_mp3)]
    ).decode().strip()
    return float(out or 0.0)


def main() -> None:
    api_key = load_api_key()
    voice_ids = json.loads(VOICE_IDS_PATH.read_text())
    narrator_voice = voice_ids["NARRATOR"]["voice_id"]
    VOICE_OUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Synthesizing {len(NUMBERS)} Narrator number clips with {narrator_voice}...", flush=True)
    for num, spoken in NUMBERS:
        dst = VOICE_OUT_DIR / f"NUM_{num}.mp3"
        if dst.exists() and dst.stat().st_size > 1200:
            print(f"  [skip] {dst.name}", flush=True)
            continue
        raw = synth_one(api_key, narrator_voice, spoken)
        dur = write_trimmed_mp3(raw, dst)
        print(f"  [ok] {dst.name:14s} ({spoken:10s}) -> {dur:.2f}s ({dst.stat().st_size} bytes)", flush=True)
        time.sleep(0.8)
    print("All number clips ready!", flush=True)


if __name__ == "__main__":
    main()
