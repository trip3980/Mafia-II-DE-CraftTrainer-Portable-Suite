#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

mkdir -p "$SCRIPT_DIR/data" "$SCRIPT_DIR/backups"

if [[ -x "$SCRIPT_DIR/mafia2de-craft-trainer" ]]; then
  exec "$SCRIPT_DIR/mafia2de-craft-trainer" "$@"
fi

exec python3 "$SCRIPT_DIR/mafia2_trainer.py" "$@"
