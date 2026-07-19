#!/usr/bin/env bash
# Bundles this machine's Homebrew ffmpeg/ffprobe (+ dylib deps) into
# src-tauri/binaries/ffmpeg-bin/, which `pnpm tauri build` embeds into the
# .app's Resources/ffmpeg-bin/ so the packaged app doesn't require the end
# user to have ffmpeg installed. Run this once before building a release,
# and again after `brew upgrade ffmpeg`.
#
# Requires: brew install ffmpeg dylibbundler
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../binaries/ffmpeg-bin"

FFMPEG_SRC="$(command -v ffmpeg)"
FFPROBE_SRC="$(command -v ffprobe)"

if [ -z "$FFMPEG_SRC" ] || [ -z "$FFPROBE_SRC" ]; then
  echo "ffmpeg/ffprobe not found on PATH. Install with: brew install ffmpeg" >&2
  exit 1
fi
if ! command -v dylibbundler >/dev/null; then
  echo "dylibbundler not found. Install with: brew install dylibbundler" >&2
  exit 1
fi

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"
cp "$FFMPEG_SRC" "$OUT_DIR/ffmpeg"
cp "$FFPROBE_SRC" "$OUT_DIR/ffprobe"
chmod +w "$OUT_DIR/ffmpeg" "$OUT_DIR/ffprobe"

cd "$OUT_DIR"
dylibbundler -od -b -x ./ffmpeg  -d ./libs -p @executable_path/libs/ -of
dylibbundler -cd -b -x ./ffprobe -d ./libs -p @executable_path/libs/ -of

echo "Bundled $(du -sh "$OUT_DIR" | cut -f1) into $OUT_DIR"
