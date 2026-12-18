#!/usr/bin/env bash
# Run the engine and the interface in a normal browser, for quick UI work.
#   ./scripts/dev.sh   then open http://localhost:5173/?engine=8765&token=dev
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export LITTLESOUND_MODELS="${LITTLESOUND_MODELS:-$ROOT/build/models}"
(cd "$ROOT/engine" && python3 -m littlesound_engine --port 8765 --token dev) &
trap 'kill $!' EXIT
cd "$ROOT/app" && npm run dev
