#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Keep launcher assets separate from the standard frontend/dist build.
export AUTOMAT_UI_DIST="$PWD/target/local-ui"
npm --prefix frontend ci
npm --prefix frontend run build -- --outDir "$AUTOMAT_UI_DIST" --emptyOutDir

exec cargo run --locked --bin automat --features embed-ui -- "$@"
