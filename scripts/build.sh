#!/usr/bin/env bash
# Build every example (or the ones named) and pack each into dist/<name>.wasc.
#
#   scripts/build.sh            # all examples
#   scripts/build.sh starcatch  # one
#
# Needs cargo with the wasm32-unknown-unknown target, and Node with this
# repo's devDependencies installed (`npm install`) for wasmcart-pack.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ "$#" -gt 0 ]; then
  EXAMPLES=("$@")
else
  EXAMPLES=()
  for d in examples/*/; do EXAMPLES+=("$(basename "$d")"); done
fi

# One cargo run per example: building several together would unify their
# features (one example's `debug` would turn on in all of them).
for e in "${EXAMPLES[@]}"; do
  cargo build --release --target wasm32-unknown-unknown -p "$e"
done
node scripts/pack.mjs "${EXAMPLES[@]}"
