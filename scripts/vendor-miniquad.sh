#!/usr/bin/env bash
# Re-create vendor/miniquad from the upstream crate plus patches/miniquad-<v>.patch.
#
#   scripts/vendor-miniquad.sh            # the version the patch names
#   scripts/vendor-miniquad.sh --check    # verify vendor/ is upstream + patch
#
# To move to a new miniquad: fetch it (cargo fetch with the new version in a
# scratch crate), apply the old patch to a copy with `patch -p1`, fix any
# rejects, regenerate the patch with `git diff --no-index`, and rename it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PATCH="$(ls "$ROOT"/patches/miniquad-*.patch | tail -1)"
VERSION="$(basename "$PATCH" .patch)"; VERSION="${VERSION#miniquad-}"

SRC=""
for reg in "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/; do
  [ -d "$reg/miniquad-$VERSION" ] && SRC="$reg/miniquad-$VERSION"
done
if [ -z "$SRC" ]; then
  echo "miniquad $VERSION is not in the cargo registry cache; run cargo fetch in a crate that depends on miniquad = \"=$VERSION\"" >&2
  exit 1
fi

WORK="$ROOT/target/vendor-miniquad"
rm -rf "$WORK"; mkdir -p "$WORK"
cp -r "$SRC" "$WORK/miniquad"
rm -f "$WORK/miniquad/.cargo-ok" "$WORK/miniquad/.cargo_vcs_info.json" "$WORK/miniquad/Cargo.lock"
(cd "$WORK/miniquad" && patch -p1 --quiet --batch --forward < "$PATCH")

if [ "${1:-}" = "--check" ]; then
  if diff -r "$WORK/miniquad" "$ROOT/vendor/miniquad" > /dev/null; then
    echo "vendor/miniquad = miniquad $VERSION + $(basename "$PATCH")"
  else
    echo "vendor/miniquad differs from miniquad $VERSION + $(basename "$PATCH"):" >&2
    diff -r "$WORK/miniquad" "$ROOT/vendor/miniquad" | head -40 >&2
    exit 1
  fi
else
  rm -rf "$ROOT/vendor/miniquad"
  mv "$WORK/miniquad" "$ROOT/vendor/miniquad"
  echo "vendored miniquad $VERSION + $(basename "$PATCH")"
fi
rm -rf "$WORK"
