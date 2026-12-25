#!/usr/bin/env python3
"""
Generates the 8-track 1988 Japanese Sci-Fi Anime OVA Original Soundtrack
for Buck Rogers: Countdown to Doomsday using Google's Lyria 4 API (v1beta).

Outputs 48 kHz stereo MP3 files to public/hd_assets/audio/<TRACK_ID>.mp3.
"""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "hd_assets" / "audio"
ENV_PATH = ROOT / ".env.local"
MODEL = "lyria-4"

TRACKS = [
    {
        "id": "OST_TITLE",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing, no choir lyrics. "
            "Heroic 1988 Japanese sci-fi anime OVA main title theme inspired by Macross Do You Remember Love and Gunbuster. "
            "Triumphant retro-futuristic space-opera orchestral brass fanfare opening into a soaring analog Jupiter-8 and DX7 synth lead melody, "
            "warm stereo strings, crisp 1980s gated electronic snare, and driving heroic octave synth bassline. "
            "Rich cinematic 1988 anime soundtrack production, uplifting, adventurous, clean seamless loop feel, around 2 minutes long, 118 BPM, D major."
        ),
    },
    {
        "id": "OST_SALVATION",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing, no spoken words. "
            "Warm 1988 Japanese anime orbital space station lounge theme inspired by Bubblegum Crisis and Outlaw Star city-pop synth-jazz. "
            "Lush Rhodes electric piano chords, silky analog Juno-106 pad swells, mellow fretless synth bass groove, subtle brushed electronic percussion, "
            "and gentle nostalgic FM bell counter-melodies. Cozy, classy retro-future refuge overlooking Earth from orbit, smooth loopable background music, "
            "around 2 minutes long, 94 BPM, F major 7."
        ),
    },
    {
        "id": "OST_SOLAR_CRUISE",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing. "
            "Sweeping 1988 sci-fi anime interplanetary space-flight theme blending Vangelis cosmic synthwave with Macross orbital cruising. "
            "Shimmering sequenced 16th-note analog arpeggios, expansive stereo string pads, noble French horn motif echoing across deep space, "
            "warm sub-bass pulse, and sparkling celestial chimes. Evokes vast wonder, exploration across planets and asteroids, clean loopable game soundtrack, "
            "around 2 minutes long, 104 BPM, A minor to C major."
        ),
    },
    {
        "id": "OST_EXPLORE",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing. "
            "Atmospheric 1988 Japanese sci-fi anime base-infiltration exploration theme. "
            "Cool, tense pulsing analog bass ostinato, mysterious glass-like FM synth chimes, sparse moody string pads, subtle radar-ping percussion, "
            "and restrained neo-noir suspense melodies mixed cleanly so spoken voiceover stays clear on top. "
            "Classic late-80s space-opera dungeon suspense, steady loopable groove, around 2 minutes long, 100 BPM, E minor."
        ),
    },
    {
        "id": "OST_COMBAT_GROUND",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing. "
            "High-energy 1988 Japanese sci-fi anime OVA tactical ground battle theme inspired by Bubblegum Crisis and Dirty Pair action scores. "
            "Driving syncopated 80s synth-rock bassline, punchy gated LinnDrum percussion, aggressive staccato orchestral brass stabs, "
            "bright electric guitar-synth lead riffs, and urgent tactical momentum. Thrilling, heroic retro anime combat loop, "
            "around 2 minutes long, 134 BPM, D minor."
        ),
    },
    {
        "id": "OST_COMBAT_SPACE",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing. "
            "Adrenaline-pumping 1988 anime starfighter dogfight and capital-ship space battle theme inspired by Macross Valkyrie combat and Gunbuster. "
            "Fast driving double-time analog synth bass, blazing 80s rock drums, soaring heroic brass fanfare stabs, rapid arpeggiated laser-synth runs, "
            "and dramatic soaring lead melody. Epic, urgent, cinematic 1988 space-opera action loop, around 2 minutes long, 146 BPM, C minor."
        ),
    },
    {
        "id": "OST_PLANET_OVERLAND",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing. "
            "Expansive 1988 anime planetary frontier trek theme inspired by Outlaw Star and classic space-western sci-fi adventures. "
            "Warm desert-horizon analog synth brass, rhythmic tribal-electronic frame drums and shakers, expressive acoustic-meets-synth plucked guitar motif, "
            "and sweeping atmospheric wind-swept pads. Adventurous, rugged frontier expedition across Mars canyons and Venus wilds, "
            "around 2 minutes long, 112 BPM, G minor."
        ),
    },
    {
        "id": "OST_VICTORY",
        "prompt": (
            "Instrumental only, strictly no vocals, no singing. "
            "Triumphant 1988 Japanese sci-fi anime OVA battle victory fanfare theme inspired by classic mecha and space-opera triumph cues. "
            "Immediate bold heroic brass fanfare opening, sparkling cascading DX7 synth arpeggios, celebratory 80s snare rolls, warm uplifting strings, "
            "and bright heroic resolution. Joyful, electric squad victory celebration, around 50 seconds long, 126 BPM, Bb major."
        ),
    },
]


def load_api_key() -> str:
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"].strip()
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("GEMINI_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("Missing GEMINI_API_KEY in environment or .env.local")


def generate_track(api_key: str, track_id: str, prompt: str) -> Path:
    out_path = OUT_DIR / f"{track_id}.mp3"
    if out_path.exists() and out_path.stat().st_size > 50_000:
        print(f"[SKIP] {track_id} already exists ({out_path.stat().st_size // 1024} KB)")
        return out_path

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent?key={api_key}"
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO", "TEXT"],
        },
    }
    body = json.dumps(payload).encode("utf-8")

    last_err = None
    for attempt in range(1, 4):
        try:
            print(f"[GEN] {track_id} (attempt {attempt}) via {MODEL}...", flush=True)
            req = urllib.request.Request(
                url,
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=240) as resp:
                data = json.loads(resp.read().decode("utf-8"))

            audio_bytes = None
            mime = None
            plan_text = []
            for cand in data.get("candidates", []):
                for part in cand.get("content", {}).get("parts", []):
                    if "text" in part and part["text"]:
                        plan_text.append(part["text"].strip())
                    inline = part.get("inlineData") or part.get("inline_data")
                    if inline and inline.get("data"):
                        audio_bytes = base64.b64decode(inline["data"])
                        mime = inline.get("mimeType") or inline.get("mime_type") or "audio/mpeg"

            if not audio_bytes:
                raise RuntimeError(f"No audio inlineData returned; keys={list(data.keys())}")

            OUT_DIR.mkdir(parents=True, exist_ok=True)
            if "wav" in (mime or "").lower():
                raw_wav = OUT_DIR / f"{track_id}.wav"
                raw_wav.write_bytes(audio_bytes)
                # Convert WAV to clean 192kbps stereo MP3 if ffmpeg is available
                ret = os.system(
                    f'ffmpeg -y -loglevel error -i "{raw_wav}" -codec:a libmp3lame -b:a 192k "{out_path}"'
                )
                if ret == 0 and out_path.exists():
                    raw_wav.unlink(missing_ok=True)
                else:
                    out_path.write_bytes(audio_bytes)
            else:
                out_path.write_bytes(audio_bytes)

            kb = out_path.stat().st_size // 1024
            print(f"[OK]  {track_id} -> {out_path.name} ({kb} KB, mime={mime})", flush=True)
            if plan_text:
                first_line = plan_text[0].splitlines()[0][:100]
                print(f"      plan: {first_line}", flush=True)
            return out_path
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="replace")[:300]
            last_err = f"HTTP {e.code}: {err_body}"
            print(f"[ERR] {track_id} attempt {attempt}: {last_err}", flush=True)
            time.sleep(attempt * 3)
        except Exception as e:
            last_err = str(e)
            print(f"[ERR] {track_id} attempt {attempt}: {last_err}", flush=True)
            time.sleep(attempt * 3)

    raise RuntimeError(f"Failed to generate {track_id}: {last_err}")


def main() -> None:
    api_key = load_api_key()
    only = set(sys.argv[1:]) if len(sys.argv) > 1 else None
    targets = [t for t in TRACKS if not only or t["id"] in only]
    print(f"=== LYRIA 4 OVA SOUNDTRACK GENERATOR ({len(targets)} tracks) ===", flush=True)
    for t in targets:
        generate_track(api_key, t["id"], t["prompt"])
    print("=== ALL REQUESTED OST TRACKS COMPLETE ===", flush=True)


if __name__ == "__main__":
    main()
