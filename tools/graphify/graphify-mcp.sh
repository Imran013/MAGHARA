#!/usr/bin/env bash
# MG-066 C4: MCP stdio server over the repo graph. No HTTP transport, graph path pinned, scrubbed env.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/_common.sh"
if [ ! -f "$REPO/graphify-out/graph.json" ]; then
  echo "graphify-mcp: graphify-out/graph.json missing; run tools/graphify/graphify.sh build" >&2
  exit 1
fi
exec env -i "${SAFE_ENV[@]}" "$PY" -P -m graphify.serve --transport stdio --graph "$REPO/graphify-out/graph.json"
