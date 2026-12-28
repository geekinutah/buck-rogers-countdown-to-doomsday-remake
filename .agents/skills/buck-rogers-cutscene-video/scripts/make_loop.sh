#!/usr/bin/env bash
# Build a seamless crossfade loop from a continuous non-end-frame Flow clip.
# Strips audio (-an) and outputs 1280x720 24fps H.264 +faststart.
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 ]]; then
  echo "usage: make_loop.sh <raw_continuous.mp4> <out_loop.mp4> [overlap_sec=1.0]" >&2
  exit 2
fi

src=$1
out=$2
overlap=${3:-1.0}

if [[ ! -s "$src" ]]; then
  echo "missing source: $src" >&2
  exit 1
fi

dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$src")
read -r trim_end tail_start body_end < <(python3 - <<PY
d = float("$dur")
ov = float("$overlap")
# Leave a tiny 0.2s safety margin at the tail in case the last frames settle
usable = max(ov * 2.5, d - 0.2)
trim_end = min(d, usable)
tail_start = trim_end - ov
body_end = tail_start
print(f"{trim_end:.3f} {tail_start:.3f} {body_end:.3f}")
PY
)

mkdir -p "$(dirname "$out")"
ffmpeg -y -v error -i "$src" -filter_complex "\
[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=24,format=yuv420p,split=3[v1][v2][v3];\
[v1]trim=start=${tail_start}:end=${trim_end},setpts=PTS-STARTPTS[tail];\
[v2]trim=start=0:end=${overlap},setpts=PTS-STARTPTS[head];\
[tail][head]xfade=transition=fade:duration=${overlap}:offset=0[seam];\
[v3]trim=start=${overlap}:end=${body_end},setpts=PTS-STARTPTS[body];\
[seam][body]concat=n=2:v=1:a=0[v]" \
  -map "[v]" -c:v libx264 -pix_fmt yuv420p -r 24 -crf 18 -an -movflags +faststart "$out"

echo "wrote seamless loop: $out (source=${dur}s overlap=${overlap}s)"
