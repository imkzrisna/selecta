#!/usr/bin/env bash
# Semua cek otomatis. Berhenti di kegagalan pertama.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "1/3 build TypeScript"; npm run build --silent
echo "2/3 tes frontend";     npm test --silent
echo "3/3 tes Rust";         (cd src-tauri && cargo test --quiet)
echo "SEMUA LOLOS"
