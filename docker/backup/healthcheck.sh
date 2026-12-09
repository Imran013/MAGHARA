#!/usr/bin/env bash
# Healthy when the newest successful dump is younger than 70 minutes (backup-recovery.md section 8).
set -Eeuo pipefail
f="${BACKUP_DIR:-/backups}/.last_success"
[ -f "$f" ] || { echo "no successful backup yet"; exit 1; }
age=$(( $(date -u +%s) - $(cat "$f") ))
if [ "$age" -gt 4200 ]; then echo "last successful dump is ${age}s old (> 4200s)"; exit 1; fi
