#!/usr/bin/env bash
# MG-066 C8: create the repo-local venv from the hash-locked requirements. Network only for the PyPI download.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
command -v uv >/dev/null || { echo "setup: uv is required" >&2; exit 1; }
rm -rf "$HERE/.venv"
uv venv --python 3.12 "$HERE/.venv"
uv pip install --python "$HERE/.venv/bin/python" --require-hashes --only-binary :all: --no-deps -r "$HERE/requirements.lock"
"$HERE/.venv/bin/python" -I -c "import importlib.metadata as m; print('graphifyy', m.version('graphifyy'))"
echo "optional (semantic pass): install gitleaks 8.30.1 into tools/graphify/bin/ (see README.md)"
