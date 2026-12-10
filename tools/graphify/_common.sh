# Sourced by graphify.sh and graphify-mcp.sh. Resolves paths and builds the scrubbed environment (MG-066 C6).
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
REPO=$(cd "$HERE/../.." && pwd -P)
PY="$HERE/.venv/bin/python"
if [ ! -x "$PY" ]; then
  echo "graphify: venv missing; run tools/graphify/setup.sh first" >&2
  exit 3
fi
# Allowlist environment: nothing from the caller leaks in except these names. Provider keys, base URLs and
# cloud credentials are therefore dropped by construction (no per-variable unset list to go stale).
SAFE_ENV=(
  "HOME=$HOME" "PATH=$PATH" "LANG=${LANG:-C.UTF-8}" "TERM=${TERM:-dumb}" "TMPDIR=${TMPDIR:-/tmp}"
  "USER=${USER:-}" "LOGNAME=${LOGNAME:-}"
  "GRAPHIFY_OUT=$REPO/graphify-out"
  GRAPHIFY_BACKEND=none GRAPHIFY_NO_AUTO_REFRESH=1 GRAPHIFY_QUERY_LOG_DISABLE=1 GRAPHIFY_NO_CTA=1 GRAPHIFY_NO_TIPS=1
  GRAPHIFY_GOOGLE_WORKSPACE=0 PYTHONHASHSEED=0 PYTHONSAFEPATH=1 PYTHONNOUSERSITE=1 PYTHONDONTWRITEBYTECODE=1
  "GRAPHIFY_TOOLS_DIR=$HERE" "GRAPHIFY_REPO=$REPO"
)
cd "$REPO"
