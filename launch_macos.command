#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

xattr -dr com.apple.quarantine "$SCRIPT_DIR" 2>/dev/null || true
mkdir -p "$SCRIPT_DIR/data" "$SCRIPT_DIR/backups"

if [[ -x "$SCRIPT_DIR/mafia2de-craft-trainer" ]]; then
  exec "$SCRIPT_DIR/mafia2de-craft-trainer" "$@"
fi

exec python3 "$SCRIPT_DIR/mafia2_trainer.py" "$@"
