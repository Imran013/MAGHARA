#!/usr/bin/env bash
# Backup scheduler (backup-recovery.md, ADR-012). Runs forever; handles SIGTERM.
#
#   hourly  at :00  pg_dump -Fc  -> $BACKUP_DIR/hourly/   (kept RETENTION_HOURLY_HOURS)
#   daily   03:00 UTC media archive FIRST, then dump -> $BACKUP_DIR/daily/ (kept RETENTION_DAILY_DAYS)
#   weekly  Sun 03:30 UTC  copy of the newest daily dump -> $BACKUP_DIR/weekly/ (kept RETENTION_WEEKLY_WEEKS)
#   a first dump runs at start so the health check and RPO clock begin immediately.
#
# Connection: PGHOST/PGDATABASE/PGUSER(mg_readonly)/PGPASSWORD from the environment (libpq).
# Never logs credentials. Every dump is verified (pg_restore --list, sha256, counts, size delta).
#
# IMPORTANT: `set -e` is NOT relied on. These functions are called in `||` / `if` / `$(...)`
# contexts where errexit is ignored, so every step is checked explicitly and the success marker
# (.last_success) is written only after the whole chain succeeded (docker/backup/test-failure.sh).
set -uo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/backups}"
MEDIA_DIR="${MEDIA_DIR:-/media}"
RETENTION_HOURLY_HOURS="${RETENTION_HOURLY_HOURS:-48}"
RETENTION_DAILY_DAYS="${RETENTION_DAILY_DAYS:-30}"
RETENTION_WEEKLY_WEEKS="${RETENTION_WEEKLY_WEEKS:-12}"
OFFSITE_ENABLED="${OFFSITE_ENABLED:-false}"
OFFSITE_HOOK="${OFFSITE_HOOK:-/opt/backup/offsite-hook.sh}"
STATUS_FILE="${BACKUP_DIR}/.last_success"

fsize() { stat -c %s "$1" 2>/dev/null || stat -f %z "$1"; }   # GNU (container) or BSD (local test)
sha256_of() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi; }
log() { printf '{"ts":"%s","service":"backup","level":"%s","msg":"%s"}\n' "$(date -u +%FT%TZ)" "$1" "$2" >&2; }

# Key tables whose row counts are recorded next to each dump (used by the restore drill).
# Missing tables (early milestones) are skipped, not errors. Counts are taken just before the
# dump, not inside its snapshot: small drift is possible on a busy database (drill tolerance noted
# in the runbook).
COUNT_TABLES=(products product_variants categories customers orders order_lines payments inventory_items staff_users audit_log)

capture_counts() { # $1 = output json path
  local out="$1" first=1 t n
  printf '{' >"$out" || return 1
  for t in "${COUNT_TABLES[@]}"; do
    if n=$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.\"${t}\"" 2>/dev/null); then
      [ "$first" = 1 ] || printf ',' >>"$out"
      printf '"%s":%s' "$t" "$n" >>"$out"
      first=0
    fi
  done
  printf '}\n' >>"$out" || return 1
}

dump_db() { # $1 = directory ; echoes the dump path on success, returns non-zero on ANY failure
  local dir="$1" stamp file prev prev_size size
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  file="${dir}/maghara-${stamp}.dump"
  prev="$(ls -1t "${dir}"/maghara-*.dump 2>/dev/null | head -n1)"

  capture_counts "${file}.counts.json" || { log error "capture_counts failed"; return 1; }
  if ! pg_dump --format=custom --compress=zstd:3 --no-owner --no-privileges --file="${file}.partial"; then
    log error "pg_dump failed"; rm -f "${file}.partial" "${file}.counts.json"; return 1
  fi
  # Structure must be readable before we accept the file.
  if ! pg_restore --list "${file}.partial" >/dev/null; then
    log error "pg_restore --list failed"; rm -f "${file}.partial" "${file}.counts.json"; return 1
  fi
  [ -s "${file}.partial" ] || { log error "empty dump"; rm -f "${file}.partial" "${file}.counts.json"; return 1; }
  mv "${file}.partial" "${file}" || return 1
  (cd "${dir}" && sha256_of "$(basename "${file}")" >"$(basename "${file}").sha256") || { log error "sha256 failed"; return 1; }

  size=$(fsize "${file}") || return 1
  if [ -n "${prev}" ] && [ -f "${prev}" ]; then
    prev_size=$(fsize "${prev}") || prev_size=0
    # warn when size differs more than 50 percent from the previous dump
    if [ "${prev_size}" -gt 0 ] && { [ $((size * 2)) -lt "${prev_size}" ] || [ "${size}" -gt $((prev_size * 3 / 2)) ]; }; then
      log warn "dump size changed by more than 50 percent (previous=${prev_size} now=${size})"
    fi
  fi
  log info "dump ok file=$(basename "${file}") bytes=${size}"
  echo "${file}"
}

# Encrypts $1 to $1.age when AGE_RECIPIENT is set; echoes the encrypted path. Non-zero on failure.
encrypt_file() {
  [ -n "${AGE_RECIPIENT:-}" ] || return 3
  age -r "${AGE_RECIPIENT}" -o "$1.age.partial" "$1" || { rm -f "$1.age.partial"; log error "age failed"; return 1; }
  [ -s "$1.age.partial" ] || { rm -f "$1.age.partial"; log error "age produced empty file"; return 1; }
  mv "$1.age.partial" "$1.age" || return 1
  (cd "$(dirname "$1")" && sha256_of "$(basename "$1").age" >"$(basename "$1").age.sha256") || return 1
  log info "encrypted $(basename "$1").age"
  echo "$1.age"
}

# Ships ONLY age-encrypted files. A configured off-host target without AGE_RECIPIENT is an error.
offsite() { # $1 = file
  [ "${OFFSITE_ENABLED}" = "true" ] || return 0
  case "$1" in
    *.age) ;;
    *) log error "offsite refused: $(basename "$1") is not age-encrypted"; return 1 ;;
  esac
  [ -x "${OFFSITE_HOOK}" ] || { log error "offsite hook missing or not executable"; return 1; }
  "${OFFSITE_HOOK}" "$1" || { log error "offsite hook failed for $(basename "$1")"; return 1; }
}

archive_media() {
  local stamp file
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  file="${BACKUP_DIR}/media/media-${stamp}.tar.zst"
  if ! tar -C "${MEDIA_DIR}" -cf - . | zstd -q -T2 -o "${file}.partial"; then
    log error "media archive failed"; rm -f "${file}.partial"; return 1
  fi
  # pipefail makes the pipeline status reflect tar OR zstd; still require a non-empty file.
  [ -s "${file}.partial" ] || { log error "media archive empty"; rm -f "${file}.partial"; return 1; }
  mv "${file}.partial" "${file}" || return 1
  log info "media archive ok file=$(basename "${file}")"
}

retention() {
  find "${BACKUP_DIR}/hourly" -type f -name 'maghara-*' -mmin +$((RETENTION_HOURLY_HOURS * 60)) -delete
  find "${BACKUP_DIR}/daily" -type f -name 'maghara-*' -mtime +"${RETENTION_DAILY_DAYS}" -delete
  find "${BACKUP_DIR}/media" -type f -name 'media-*' -mtime +"${RETENTION_DAILY_DAYS}" -delete
  find "${BACKUP_DIR}/weekly" -type f -name 'maghara-*' -mtime +$((RETENTION_WEEKLY_WEEKS * 7)) -delete
}

# Returns 0 only when the dump (and, if configured, its encrypted copy and the offsite copy) succeeded.
# The success marker (RPO clock) moves only after the dump itself is verified; a failed off-host
# copy is returned as an error but does not reset the local RPO evidence.
run_hourly() {
  local f e
  f="$(dump_db "${BACKUP_DIR}/hourly")" || return 1
  [ -s "${f}" ] || { log error "dump path empty or file missing"; return 1; }
  date -u +%s >"${STATUS_FILE}" || return 1
  if [ -n "${AGE_RECIPIENT:-}" ]; then
    e="$(encrypt_file "${f}")" || return 1
    offsite "${e}" || return 1
  elif [ "${OFFSITE_ENABLED}" = "true" ]; then
    log error "OFFSITE_ENABLED=true but AGE_RECIPIENT is empty: refusing to ship unencrypted backups"
    return 1
  fi
}

run_daily() {
  local f e
  archive_media || return 1                 # media BEFORE the dump (backup-recovery.md section 4)
  f="$(dump_db "${BACKUP_DIR}/daily")" || return 1
  [ -s "${f}" ] || { log error "daily dump missing"; return 1; }
  if [ -n "${AGE_RECIPIENT:-}" ]; then
    e="$(encrypt_file "${f}")" || return 1
    offsite "${e}" || return 1
  elif [ "${OFFSITE_ENABLED}" = "true" ]; then
    log error "OFFSITE_ENABLED=true but AGE_RECIPIENT is empty: refusing to ship unencrypted backups"
    return 1
  fi
}

run_weekly() {
  local newest
  newest="$(ls -1t "${BACKUP_DIR}"/daily/maghara-*.dump 2>/dev/null | head -n1)"
  [ -n "${newest}" ] || return 0
  cp -p "${newest}" "${newest}.sha256" "${BACKUP_DIR}/weekly/" || return 1
  log info "weekly copy ok file=$(basename "${newest}")"
}

main() {
  mkdir -p "${BACKUP_DIR}/hourly" "${BACKUP_DIR}/daily" "${BACKUP_DIR}/weekly" "${BACKUP_DIR}/media" || exit 1
  local stop=0 last_slot="" slot mm hh
  trap 'stop=1; log info "SIGTERM received, stopping after current step"' TERM INT

  # Wait for the database, then take the first dump immediately.
  for _ in $(seq 1 60); do pg_isready -q && break; sleep 2; done
  run_hourly || log error "initial dump failed"

  while [ "${stop}" = 0 ]; do
    sleep 20 &
    wait $! || true
    [ "${stop}" = 0 ] || break
    slot="$(date -u +%Y%m%dT%H)"
    mm="$(date -u +%M)"
    if [ "${mm}" = "00" ] && [ "${slot}" != "${last_slot}" ]; then
      last_slot="${slot}"
      run_hourly || log error "hourly backup failed"
      hh="$(date -u +%H)"
      if [ "${hh}" = "03" ]; then
        run_daily || log error "daily backup failed"
        if [ "$(date -u +%u)" = "7" ]; then run_weekly || log error "weekly copy failed"; fi
      fi
      retention || log warn "retention cleanup failed"
    fi
  done
  log info "backup runner stopped"
}

# Allow `source entrypoint.sh` from tests without starting the scheduler.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
