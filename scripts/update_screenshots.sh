#!/usr/bin/env bash
# Regenerate docs/images from the pages in this repository.
# Requires Node.js, npm, and Google Chrome or Chromium.
# pngquant is optional; when it is on PATH the PNGs are recompressed in place.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/scripts"

if [[ -f package-lock.json ]]; then
  npm ci --no-fund --no-audit
else
  npm install --no-fund --no-audit
fi

cd "$ROOT"
node scripts/update_screenshots.mjs

if command -v pngquant >/dev/null 2>&1; then
  shopt -s nullglob
  for f in docs/images/*.png; do
    tmp="${f}.quant.png"
    # 98/99 mean "quality not reached" or "result was larger"; keep the original.
    if pngquant --quality=70-95 --speed 1 --skip-if-larger --output "$tmp" "$f"; then
      mv "$tmp" "$f"
    else
      rm -f "$tmp"
    fi
  done
else
  echo "pngquant not found; left the Chrome PNGs uncompressed." >&2
fi
