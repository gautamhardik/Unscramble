#!/usr/bin/env bash
# Builds public/audio/soundtrack.wav: synth -> limiter -> stereo -> two-pass loudnorm (-14 LUFS) -> limiter.
# Usage: PYTHON=<python with stdlib> bash scripts/build-audio.sh
set -euo pipefail
cd "$(dirname "$0")/.."
A=public/audio
node scripts/gen-audio.mjs
ffmpeg -v error -y -i "$A/raw.wav" -af "alimiter=limit=0.5:attack=3:release=60:level=false" -ac 2 "$A/limited_st.wav"
"${PYTHON:-python}" -I scripts/loudnorm.py "$A/limited_st.wav" "$A/norm_st.wav"
ffmpeg -v error -y -i "$A/norm_st.wav" -af "alimiter=limit=0.83:attack=2:release=50:level=false" -ar 48000 "$A/soundtrack.wav"
ffmpeg -hide_banner -i "$A/soundtrack.wav" -af ebur128=peak=true -f null - 2>&1 | grep -E "^\s+(I:|Peak:)" | tail -2
