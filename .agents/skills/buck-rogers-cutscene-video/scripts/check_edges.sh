#!/usr/bin/env bash
# Print peak/RMS for the first and last 200 ms of a clip's audio.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: check_edges.sh <video-or-audio>" >&2
  exit 2
fi

src=$1
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$src")

measure() {
  local label=$1
  shift
  echo "== $label =="
  ffmpeg -hide_banner "$@" -af astats=metadata=1:reset=0 -f null - 2>&1 \
    | awk '/Peak level dB|RMS level dB/ {print}'
}

measure head -i "$src" -t 0.2
# sseof is reliable for audio windows even when last-frame image extract fails.
measure tail -sseof -0.2 -i "$src"
echo "duration=$dur"
