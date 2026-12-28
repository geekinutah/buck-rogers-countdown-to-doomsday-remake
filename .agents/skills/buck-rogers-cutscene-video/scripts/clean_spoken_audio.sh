#!/usr/bin/env bash
# Synchronously trim dead air (optional), isolate vocals via Demucs htdemucs,
# normalize loudness to consistent game speech levels, silence first/last 200 ms,
# and remux with +faststart.
set -euo pipefail

usage() {
  cat >&2 <<EOF
usage: clean_spoken_audio.sh <in.mp4> <out.mp4> [options]
options:
  --workdir DIR        Keep intermediates in DIR
  --trim-start SEC     Trim leading seconds from BOTH video and audio (default: 0)
  --trim-end SEC       Trim output at timestamp SEC in source clip (default: full duration)
  --no-loudnorm        Skip speech loudness normalization
  --no-demucs          Skip Demucs vocal separation (keep original audio track, only trim/norm/gate)
  --target-lufs NUM    Loudnorm integrated target LUFS (default: -18)
EOF
  exit 2
}

if [[ $# -lt 2 ]]; then
  usage
fi

src=$1
out=$2
shift 2

work=""
trim_start=""
trim_end=""
do_loudnorm=1
do_demucs=1
target_lufs="-18"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --workdir) work=$2; shift 2 ;;
    --trim-start) trim_start=$2; shift 2 ;;
    --trim-end) trim_end=$2; shift 2 ;;
    --no-loudnorm) do_loudnorm=0; shift ;;
    --no-demucs) do_demucs=0; shift ;;
    --target-lufs) target_lufs=$2; shift 2 ;;
    *)
      # Backwards compatibility: optional 3rd positional arg was workdir
      if [[ -z "$work" && "$1" != --* ]]; then
        work=$1
        shift
      else
        echo "unknown arg: $1" >&2
        usage
      fi
      ;;
  esac
done

if [[ ! -s "$src" ]]; then
  echo "missing source: $src" >&2
  exit 1
fi

if [[ -z "$work" ]]; then
  work=$(mktemp -d /tmp/cutscene-clean.XXXXXX)
fi
mkdir -p "$work"

working_video="$src"
if [[ -n "$trim_start" || -n "$trim_end" ]]; then
  ss_args=()
  to_args=()
  [[ -n "$trim_start" ]] && ss_args=(-ss "$trim_start")
  [[ -n "$trim_end" ]] && to_args=(-to "$trim_end")
  working_video="$work/trimmed.mp4"
  ffmpeg -y -v error -i "$src" "${ss_args[@]}" "${to_args[@]}" \
    -c:v libx264 -pix_fmt yuv420p -r 24 -crf 17 \
    -c:a pcm_s16le -ar 48000 -ac 2 \
    "$working_video"
fi

video_dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$working_video")
ffmpeg -y -v error -i "$working_video" -vn -ac 2 -ar 44100 "$work/source.wav"

speech_wav="$work/source.wav"
if [[ "$do_demucs" -eq 1 ]]; then
  uvx --python 3.12 --with numpy --with demucs demucs \
    --two-stems=vocals -n htdemucs -o "$work/separated" "$work/source.wav"
  speech_wav="$work/separated/htdemucs/source/vocals.wav"
  if [[ ! -s "$speech_wav" ]]; then
    echo "demucs did not write $speech_wav" >&2
    exit 1
  fi
fi

# 200 ms hard silence at each end, with 60 ms fades just inside those gates.
fade_in_start=0.20
fade_in_dur=0.06
tail_gate=0.20
fade_out_dur=0.06
fade_out_start=$(python3 - <<PY
dur = float("$video_dur")
print(f"{max(0.0, dur - $tail_gate - $fade_out_dur):.6f}")
PY
)
tail_start=$(python3 - <<PY
dur = float("$video_dur")
print(f"{max(0.0, dur - $tail_gate):.6f}")
PY
)

norm_filter=""
if [[ "$do_loudnorm" -eq 1 ]]; then
  norm_filter="loudnorm=I=${target_lufs}:TP=-1.5:LRA=11,"
fi

ffmpeg -y -v error -i "$speech_wav" -af "\
${norm_filter}\
apad=whole_dur=${video_dur},\
atrim=0:${video_dur},\
afade=t=in:st=${fade_in_start}:d=${fade_in_dur},\
afade=t=out:st=${fade_out_start}:d=${fade_out_dur},\
volume=enable='lt(t,${fade_in_start})':volume=0,\
volume=enable='gte(t,${tail_start})':volume=0" \
  -ac 2 -ar 48000 "$work/clean.wav"

mkdir -p "$(dirname "$out")"
ffmpeg -y -v error -i "$working_video" -i "$work/clean.wav" \
  -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k \
  -shortest -movflags +faststart "$out"

echo "$out"
