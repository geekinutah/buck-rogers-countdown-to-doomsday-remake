#!/usr/bin/env bash
# Synchronously trim dead air (optional), optionally pad head/tail when speech
# touches frame 0 or the last frame, isolate vocals via Demucs htdemucs,
# normalize loudness to consistent game speech levels, silence first/last 200 ms,
# and remux as standard 1280x720 yuv420p H.264 + 192k AAC with +faststart.
set -euo pipefail

usage() {
  cat >&2 <<EOF
usage: clean_spoken_audio.sh <in.mp4> <out.mp4> [options]
options:
  --workdir DIR          Keep intermediates in DIR
  --trim-start SEC       Trim leading seconds from BOTH video and audio
  --trim-end SEC         Trim output at timestamp SEC in source clip
  --pad-head SEC         Prepend SEC of held first frame (or --pad-head-image) + silence
  --pad-head-image FILE  Optional still image to prepend during --pad-head (e.g. closed-mouth start_16x9.jpg)
  --pad-tail SEC         Append SEC of held last frame + silence
  --no-loudnorm          Skip speech loudness normalization
  --no-demucs            Skip Demucs vocal separation (keep original audio track)
  --target-lufs NUM      Loudnorm integrated target LUFS (default: -18)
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
pad_head="0"
pad_head_img=""
pad_tail="0"
do_loudnorm=1
do_demucs=1
target_lufs="-18"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --workdir) work=$2; shift 2 ;;
    --trim-start) trim_start=$2; shift 2 ;;
    --trim-end) trim_end=$2; shift 2 ;;
    --pad-head) pad_head=$2; shift 2 ;;
    --pad-head-image) pad_head_img=$2; shift 2 ;;
    --pad-tail) pad_tail=$2; shift 2 ;;
    --no-loudnorm) do_loudnorm=0; shift ;;
    --no-demucs) do_demucs=0; shift ;;
    --target-lufs) target_lufs=$2; shift 2 ;;
    *)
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
  ffmpeg -y -v error -i "$src" ${ss_args[@]+"${ss_args[@]}"} ${to_args[@]+"${to_args[@]}"} \
    -c:v libx264 -pix_fmt yuv420p -color_range tv -r 24 -crf 17 \
    -c:a pcm_s16le -ar 48000 -ac 2 \
    "$working_video"
fi

# Extract and isolate vocals BEFORE padding so Demucs sees clean speech only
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

has_pad=$(python3 - <<PY
print(1 if (float("$pad_head") > 0 or float("$pad_tail") > 0) else 0)
PY
)

final_video="$working_video"
if [[ "$has_pad" -eq 1 ]]; then
  final_video="$work/padded.mp4"
  if [[ -n "$pad_head_img" ]] && python3 -c "import sys; sys.exit(0 if float('$pad_head') > 0 else 1)"; then
    ffmpeg -y -v error -loop 1 -t "$pad_head" -i "$pad_head_img" -i "$working_video" \
      -filter_complex "\
[0:v]scale=1280:720:in_range=full:out_range=tv:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p[vh];\
[1:v]scale=1280:720:out_range=tv:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p[vm];\
[vh][vm]concat=n=2:v=1:a=0,tpad=stop_duration=${pad_tail}:stop_mode=clone,format=yuv420p[v]" \
      -map "[v]" -c:v libx264 -pix_fmt yuv420p -color_range tv -r 24 -crf 17 -an "$final_video"
  else
    ffmpeg -y -v error -i "$working_video" \
      -vf "scale=1280:720:out_range=tv:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,tpad=start_duration=${pad_head}:start_mode=clone:stop_duration=${pad_tail}:stop_mode=clone,format=yuv420p" \
      -c:v libx264 -pix_fmt yuv420p -color_range tv -r 24 -crf 17 -an "$final_video"
  fi
fi

video_dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$final_video")
delay_ms=$(python3 - <<PY
print(int(round(float("$pad_head") * 1000)))
PY
)

# 230 ms hard silence at each end (buffers 21ms AAC priming so 0..200ms stays <= -60 dB),
# with 50 ms smooth fades just inside those gates.
fade_in_start=0.23
fade_in_dur=0.05
tail_gate=0.23
fade_out_dur=0.05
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

# Step A: optional loudness normalization in its own pass so loudnorm's lookahead
# buffer never shifts PTS for downstream delay/fade/gate filters.
norm_wav="$speech_wav"
if [[ "$do_loudnorm" -eq 1 ]]; then
  norm_wav="$work/norm.wav"
  ffmpeg -y -v error -i "$speech_wav" \
    -af "loudnorm=I=${target_lufs}:TP=-1.5:LRA=11" \
    -ac 2 -ar 48000 "$norm_wav"
fi

# Step B: apply exact head delay (if padded), pad/trim to video duration,
# apply smooth 50ms fades and 230ms hard silence gates at head/tail.
delay_filter=""
if (( delay_ms > 0 )); then
  delay_filter="adelay=${delay_ms}|${delay_ms},"
fi

ffmpeg -y -v error -i "$norm_wav" -af "\
${delay_filter}\
apad=whole_dur=${video_dur},\
atrim=0:${video_dur},\
asetpts=PTS-STARTPTS,\
afade=t=in:st=${fade_in_start}:d=${fade_in_dur},\
afade=t=out:st=${fade_out_start}:d=${fade_out_dur},\
volume=enable='lt(t,${fade_in_start})':volume=0,\
volume=enable='gte(t,${tail_start})':volume=0" \
  -ac 2 -ar 48000 "$work/clean.wav"

mkdir -p "$(dirname "$out")"
ffmpeg -y -v error -i "$final_video" -i "$work/clean.wav" \
  -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k \
  -shortest -movflags +faststart "$out"

echo "$out"
