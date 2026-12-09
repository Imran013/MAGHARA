#!/usr/bin/env bash
# Off-host copy hook. Called as: offsite-hook.sh <file>
# PLACEHOLDER: no target is configured until the owner decides (Q-16: rclone/rsync target, bucket,
# or a second host). Replace the body (or bind-mount your own script over this path) with e.g.
#   rclone copyto "$1" "remote:maghara-backups/$(basename "$1")"
# The runner only calls this hook with age-encrypted *.age files (hourly and daily) and fails the
# backup when OFFSITE_ENABLED=true but AGE_RECIPIENT is empty.
# Exit non-zero on failure; the runner logs an error (alert: off-host copy age > 26 h).
set -Eeuo pipefail
printf '{"ts":"%s","service":"backup","level":"warn","msg":"offsite hook not configured; %s stays on the backup volume only"}\n' \
  "$(date -u +%FT%TZ)" "$(basename "${1:-unknown}")"
