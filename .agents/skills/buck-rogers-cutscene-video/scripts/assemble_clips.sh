#!/usr/bin/env bash
# Concatenate clips in order at 1280x720 24fps H.264 / 192k AAC with +faststart.
# Re-encodes because gflow video assemble needs PyAV.
set -euo pipefail

if [[ $# -lt 3 ]]; then
  echo "usage: assemble_clips.sh <out.mp4> <clip1.mp4> <clip2.mp4> [clipN.mp4...]" >&2
  exit 2
fi

out=$1
shift
n=$#

inputs=()
filter=""
i=0
for clip in "$@"; do
  inputs+=(-i "$clip")
  filter+="[${i}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=24,format=yuv420p[v${i}];"
  i=$((i + 1))
done
for ((j = 0; j < n; j++)); do
  filter+="[v${j}][${j}:a]"
done
filter+="concat=n=${n}:v=1:a=1[v][a]"

mkdir -p "$(dirname "$out")"
ffmpeg -y -v error "${inputs[@]}" -filter_complex "$filter" \
  -map "[v]" -map "[a]" -c:v libx264 -pix_fmt yuv420p -r 24 -crf 18 \
  -c:a aac -b:a 192k -movflags +faststart "$out"
echo "$out"
