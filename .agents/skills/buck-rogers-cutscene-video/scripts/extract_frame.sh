#!/usr/bin/env bash
# Extract one exact video frame. Use "last" or "first", or a 0-based index.
# ffmpeg -sseof has written empty last frames on this machine; index selection works.
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: extract_frame.sh <video.mp4> <first|last|INDEX> <out.png>" >&2
  exit 2
fi

video=$1
which=$2
out=$3

frames=$(ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=nb_read_frames -of csv=p=0 "$video")
if [[ -z "$frames" || "$frames" == "N/A" ]]; then
  frames=$(ffprobe -v error -select_streams v:0 -show_entries stream=nb_frames -of csv=p=0 "$video")
fi
if [[ -z "$frames" || "$frames" == "N/A" || "$frames" -lt 1 ]]; then
  echo "could not count frames in $video" >&2
  exit 1
fi

case "$which" in
  first) index=0 ;;
  last) index=$((frames - 1)) ;;
  *)
    if [[ ! "$which" =~ ^[0-9]+$ ]]; then
      echo "frame selector must be first, last, or a 0-based index" >&2
      exit 2
    fi
    index=$which
    ;;
esac

if (( index < 0 || index >= frames )); then
  echo "frame $index is outside 0..$((frames - 1))" >&2
  exit 1
fi

mkdir -p "$(dirname "$out")"
ffmpeg -y -v error -i "$video" -vf "select=eq(n\\,${index})" -frames:v 1 -update 1 "$out"
if [[ ! -s "$out" ]]; then
  echo "wrote an empty frame: $out" >&2
  exit 1
fi
echo "$out frame=$index/$frames"
