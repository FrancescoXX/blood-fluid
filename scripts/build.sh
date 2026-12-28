#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
cd "$ROOT"

if ! command -v blood >/dev/null 2>&1; then
  if [ -x "$HOME/.blood/bin/blood" ]; then
    PATH="$HOME/.blood/bin:$PATH"
    export PATH
  else
    echo "blood compiler not found. Install with: curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh" >&2
    exit 1
  fi
fi

mkdir -p "$ROOT/public" "$ROOT/dist"
blood build fluid.main --target wasm32-unknown-unknown --emit cdylib --opt z -o "$ROOT/public/fluid.wasm"

cp "$ROOT/web/index.html" "$ROOT/web/style.css" "$ROOT/web/app.js" "$ROOT/public/"
cp "$ROOT/public/index.html" "$ROOT/public/style.css" "$ROOT/public/app.js" "$ROOT/public/fluid.wasm" "$ROOT/dist/"

BYTES=$(wc -c < "$ROOT/public/fluid.wasm" | tr -d ' ')
KB=$(awk -v b="$BYTES" 'BEGIN { printf "%.1f", b / 1024 }')
printf '%s\n' "$BYTES" > "$ROOT/public/wasm-bytes.txt"
printf '%s\n' "$BYTES" > "$ROOT/dist/wasm-bytes.txt"
echo "built public/fluid.wasm (${KB} KB, ${BYTES} bytes) with $(blood --version)"
