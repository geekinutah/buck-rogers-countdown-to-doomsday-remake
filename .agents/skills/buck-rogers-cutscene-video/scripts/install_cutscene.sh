#!/usr/bin/env bash
# Copy an approved MP4 to public/hd_assets/cutscenes/ (and dist/ when present),
# validate geometry, and check manifest parity.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: install_cutscene.sh <approved.mp4> <public/hd_assets/cutscenes/NAME.mp4>" >&2
  exit 2
fi

src=$1
dest=$2

if [[ ! -s "$src" ]]; then
  echo "missing source: $src" >&2
  exit 1
fi
if [[ "$dest" != public/hd_assets/cutscenes/*.mp4 && "$dest" != */public/hd_assets/cutscenes/*.mp4 ]]; then
  echo "destination must be public/hd_assets/cutscenes/<game-filename>.mp4" >&2
  exit 2
fi

mkdir -p "$(dirname "$dest")"
cp -f "$src" "$dest"

base=$(basename "$dest")
if [[ -d dist/hd_assets/cutscenes ]]; then
  cp -f "$src" "dist/hd_assets/cutscenes/$base"
fi

echo "installed $dest"
shasum -a 256 "$src" "$dest"
ffprobe -v error \
  -show_entries format=duration,size \
  -show_entries stream=codec_type,codec_name,width,height,r_frame_rate \
  -of default=noprint_wrappers=1 "$dest"

if [[ -f cutscenes/manifest.json && -f public/data/cutscenes_manifest.json ]]; then
  if ! cmp -s cutscenes/manifest.json public/data/cutscenes_manifest.json; then
    echo "WARNING: cutscenes/manifest.json and public/data/cutscenes_manifest.json differ! Sync them before building." >&2
  fi
fi
