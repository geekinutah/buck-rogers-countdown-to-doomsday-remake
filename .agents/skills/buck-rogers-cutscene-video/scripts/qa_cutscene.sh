#!/usr/bin/env bash
# Unified QA check for Buck Rogers cutscenes:
#   - Video/audio geometry (1280x720, yuv420p, h264, 24fps, faststart)
#   - Freeze detection (freezedetect=n=0.003:d=0.5)
#   - Loudness & speech-window dead-air detection (volumedetect + silencedetect)
#   - Edge peak/RMS check (first/last 200ms)
#   - Optional spoken transcription via mlx-whisper (with Swift fallback)
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "usage: qa_cutscene.sh <clip.mp4> [--spoken]" >&2
  exit 2
fi

clip=$1
shift
spoken=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --spoken) spoken=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

if [[ ! -s "$clip" ]]; then
  echo "missing clip: $clip" >&2
  exit 1
fi

script_dir=$(cd "$(dirname "$0")" && pwd)

echo "=== STREAM METADATA: $clip ==="
ffprobe -v error \
  -show_entries format=duration,size \
  -show_entries stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,sample_rate,channels \
  -of default=noprint_wrappers=1 "$clip"

echo ""
echo "=== FREEZE DETECT (d>=0.5s) ==="
freezes=$(ffmpeg -hide_banner -i "$clip" -vf "freezedetect=n=0.003:d=0.5" -f null - 2>&1 | grep -E "freeze_start|freeze_end|freeze_duration" || true)
if [[ -z "$freezes" ]]; then
  echo "OK: no freezes detected"
else
  echo "$freezes"
fi

has_audio=$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$clip" || true)
if [[ -n "$has_audio" ]]; then
  echo ""
  echo "=== LOUDNESS (volumedetect) ==="
  ffmpeg -hide_banner -i "$clip" -af "volumedetect" -f null - 2>&1 | grep -E "mean_volume|max_volume" || true

  echo ""
  echo "=== SILENCE WINDOWS (-45dB, >=0.3s) ==="
  ffmpeg -hide_banner -i "$clip" -af "silencedetect=noise=-45dB:d=0.3" -f null - 2>&1 | grep -E "silence_start|silence_end" || echo "none"

  echo ""
  echo "=== EDGE CHECK (first/last 200ms) ==="
  "$script_dir/check_edges.sh" "$clip"

  if [[ "$spoken" -eq 1 ]]; then
    echo ""
    echo "=== SPEECH TRANSCRIPTION ==="
    tmpwav=$(mktemp /tmp/qa_speech.XXXXXX.wav)
    trap 'rm -f "$tmpwav"' EXIT
    ffmpeg -y -v error -i "$clip" -ac 1 -ar 16000 "$tmpwav"
    if command -v uv >/dev/null 2>&1; then
      uv run --with mlx-whisper python3 - "$tmpwav" <<'PY' || swift "$script_dir/transcribe.swift" "$tmpwav"
import sys, mlx_whisper
res = mlx_whisper.transcribe(sys.argv[1], path_or_hf_repo="mlx-community/whisper-small.en-mlx")
print(res["text"].strip())
PY
    else
      swift "$script_dir/transcribe.swift" "$tmpwav"
    fi
  fi
else
  echo ""
  echo "=== AUDIO ==="
  echo "no audio stream (muted video)"
fi
