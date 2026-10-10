#!/usr/bin/env bash
# Usage: test/render_fixtures.sh OUTDIR [extra query]   (run from the extension folder)
set -e
OUT=${1:?outdir}; EXTRA=${2:-}
mkdir -p "$OUT"
cd "$(dirname "$0")/.."
python3 -m http.server 8765 >/dev/null 2>&1 & SRV=$!
trap 'kill $SRV' EXIT
sleep 0.5
for fx in workout longtext toggles serif mono; do
  google-chrome --headless=new --no-sandbox --disable-gpu --no-pdf-header-footer --virtual-time-budget=5000 \
    --print-to-pdf="$OUT/$fx.pdf" "http://127.0.0.1:8765/test/render.html?fx=$fx$EXTRA" 2>/dev/null
  rm -f "$OUT/$fx"-*.png
  pdftoppm -r 50 -png "$OUT/$fx.pdf" "$OUT/$fx"
  echo "$fx: $(pdfinfo "$OUT/$fx.pdf" | awk '/^Pages/{print $2}') pages"
done
