#!/usr/bin/env bash
# The gate: unit tests, vendor check, build, then every cart check on the
# Node host and in a headless browser.
#
#   scripts/test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "== unit tests (host target)"
cargo test -q -p wasmcart-macroquad
echo "== vendor/miniquad is upstream + patch"
scripts/vendor-miniquad.sh --check
echo "== build"
scripts/build.sh
echo "== carts on the Node host"
node scripts/check-carts.mjs
echo "== carts in a browser"
node scripts/check-browser.mjs
