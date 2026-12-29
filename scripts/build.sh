#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
cd "$ROOT"

BLOOD_REQUIRED="0.0.26"
WASM_SHA256="83afa5ff74ca31c5771d37c2a82e0b2ef9df9e61662c2b7765a72f559ecc47af"

if ! command -v blood >/dev/null 2>&1; then
  if [ -x "$HOME/.blood/bin/blood" ]; then
    PATH="$HOME/.blood/bin:$PATH"
    export PATH
  else
    echo "blood compiler not found. Install Blood ${BLOOD_REQUIRED} from https://github.com/anomalyco/blood" >&2
    exit 1
  fi
fi

BLOOD_VERSION=$(blood --version)
case "$BLOOD_VERSION" in
  blood\ ${BLOOD_REQUIRED}*) ;;
  *)
    echo "Blood ${BLOOD_REQUIRED} is required to reproduce public/fluid.wasm." >&2
    echo "Found: ${BLOOD_VERSION}" >&2
    exit 1
    ;;
esac

if ! command -v clang >/dev/null 2>&1; then
  echo "clang not found. Install clang and lld (wasm-ld)." >&2
  exit 1
fi
if ! command -v wasm-ld >/dev/null 2>&1; then
  echo "wasm-ld not found. Install lld." >&2
  exit 1
fi

mkdir -p "$ROOT/web" "$ROOT/public" "$ROOT/dist"
blood build fluid.main --target wasm32-unknown-unknown --emit cdylib --opt z -o "$ROOT/web/fluid.wasm"

cp "$ROOT/web/index.html" "$ROOT/web/style.css" "$ROOT/web/app.js" "$ROOT/web/fluid.wasm" "$ROOT/public/"
cp "$ROOT/web/index.html" "$ROOT/web/style.css" "$ROOT/web/app.js" "$ROOT/web/fluid.wasm" "$ROOT/dist/"

BYTES=$(wc -c < "$ROOT/web/fluid.wasm" | tr -d ' ')
KB=$(awk -v b="$BYTES" 'BEGIN { printf "%.1f", b / 1024 }')
printf '%s\n' "$BYTES" > "$ROOT/public/wasm-bytes.txt"
printf '%s\n' "$BYTES" > "$ROOT/dist/wasm-bytes.txt"

HASH=""
if command -v sha256sum >/dev/null 2>&1; then
  HASH=$(sha256sum "$ROOT/web/fluid.wasm" | awk '{ print $1 }')
elif command -v shasum >/dev/null 2>&1; then
  HASH=$(shasum -a 256 "$ROOT/web/fluid.wasm" | awk '{ print $1 }')
fi

echo "built web/fluid.wasm (${KB} KB, ${BYTES} bytes) with ${BLOOD_VERSION}"
if [ -n "$HASH" ]; then
  echo "sha256 ${HASH}"
  if [ "$HASH" = "$WASM_SHA256" ]; then
    echo "matches the committed Blood ${BLOOD_REQUIRED} module"
  else
    echo "differs from the committed module (${WASM_SHA256}); expected after source changes"
  fi
fi
