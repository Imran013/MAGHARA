#!/usr/bin/env bash
# MG-066: the only supported entry point to graphify in this repo. Scrubbed env + deny-by-default guard (guard.py).
# Usage: tools/graphify/graphify.sh <subcommand> [args]   (see .claude/skills/graphify/SKILL.md)
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/_common.sh"
exec env -i "${SAFE_ENV[@]}" "$PY" -I "$HERE/guard.py" "$@"
