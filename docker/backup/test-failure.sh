#!/usr/bin/env bash
# Script-level test: a failing pg_dump / pg_restore / age / tar must NOT update the success marker
# and must make run_hourly / run_daily return non-zero; offsite must refuse unencrypted files.
# Needs only bash and coreutils (stubs shadow pg_dump, pg_restore, psql, age, zstd via PATH).
#   bash docker/backup/test-failure.sh
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/mgbk.XXXXXX")" || { echo "cannot create temp dir" >&2; exit 1; }; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/b/hourly" "$T/b/daily" "$T/b/weekly" "$T/b/media" "$T/media"
echo x >"$T/media/a.txt"
FAILS=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1" >&2; FAILS=$((FAILS + 1)); }

stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" >"$T/bin/$1"; chmod +x "$T/bin/$1"; }
stub psql 'exit 1'                         # no tables -> counts file "{}"
stub pg_restore 'exit 0'
stub zstd 'cat >"${@: -1}"'                # zstd -q -T2 -o <file>
stub age 'out=""; while [ $# -gt 0 ]; do [ "$1" = "-o" ] && out="$2"; shift; done; echo enc >"$out"'
stub offsite-ok 'exit 0'
export PATH="$T/bin:$PATH" BACKUP_DIR="$T/b" MEDIA_DIR="$T/media" AGE_RECIPIENT="" OFFSITE_ENABLED="false"
# shellcheck disable=SC1091
source "$HERE/entrypoint.sh"
STATUS_FILE="$T/b/.last_success"; rm -f "$STATUS_FILE"

# 1. pg_dump fails -> run_hourly fails, marker NOT written, no dump file left.
stub pg_dump 'exit 1'
if run_hourly 2>/dev/null; then bad "failed pg_dump reported success"; else ok "failed pg_dump returns non-zero"; fi
[ ! -e "$STATUS_FILE" ] && ok "failed pg_dump leaves no success marker" || bad "success marker written after failed pg_dump"
[ -z "$(ls "$T/b/hourly" | grep -v counts || true)" ] && ok "no partial dump left" || bad "partial dump left behind"

# 2. pg_dump writes an empty file -> failure.
stub pg_dump 'for a in "$@"; do case "$a" in --file=*) : >"${a#--file=}";; esac; done; exit 0'
if run_hourly 2>/dev/null; then bad "empty dump reported success"; else ok "empty dump rejected"; fi
[ ! -e "$STATUS_FILE" ] && ok "empty dump leaves no success marker" || bad "marker written for empty dump"

# 3. pg_restore --list fails -> failure.
stub pg_dump 'for a in "$@"; do case "$a" in --file=*) echo data >"${a#--file=}";; esac; done'
stub pg_restore 'exit 1'
if run_hourly 2>/dev/null; then bad "unreadable dump reported success"; else ok "unreadable dump rejected"; fi
[ ! -e "$STATUS_FILE" ] && ok "unreadable dump leaves no marker" || bad "marker written for unreadable dump"

# 4. Good dump -> success and marker written.
stub pg_restore 'exit 0'
if run_hourly 2>/dev/null; then ok "good dump succeeds"; else bad "good dump failed"; fi
[ -s "$STATUS_FILE" ] && ok "good dump writes marker" || bad "no marker after good dump"

# 5. age fails -> run_hourly fails (encrypted copy is part of the chain when AGE_RECIPIENT is set).
stub age 'exit 1'
AGE_RECIPIENT=age1test
if run_hourly 2>/dev/null; then bad "failed age reported success"; else ok "failed age returns non-zero"; fi
AGE_RECIPIENT=""

# 6. offsite refuses unencrypted files and refuses to run without AGE_RECIPIENT.
OFFSITE_ENABLED=true; OFFSITE_HOOK="$T/bin/offsite-ok"
if offsite "$T/b/x.dump" 2>/dev/null; then bad "offsite shipped an unencrypted file"; else ok "offsite refuses non-.age file"; fi
if offsite "$T/b/x.dump.age" 2>/dev/null; then ok "offsite accepts .age file"; else bad "offsite rejected .age file"; fi
stub pg_dump 'for a in "$@"; do case "$a" in --file=*) echo data >"${a#--file=}";; esac; done'
if run_hourly 2>/dev/null; then bad "offsite enabled without AGE_RECIPIENT succeeded"; else ok "offsite without AGE_RECIPIENT is an error"; fi
OFFSITE_ENABLED=false

# 7. media archive: failing tar/zstd -> failure.
stub zstd 'exit 1'
if archive_media 2>/dev/null; then bad "failed zstd reported success"; else ok "failed media archive returns non-zero"; fi

# 8. files are created private (umask 077).
stub zstd 'cat >"${@: -1}"'
archive_media 2>/dev/null
perm="$(stat -c %a "$T"/b/media/media-*.tar.zst 2>/dev/null || stat -f %Lp "$T"/b/media/media-*.tar.zst)"
[ "$perm" = "600" ] && ok "backup files are mode 600" || bad "backup file mode is $perm"

[ "$FAILS" = 0 ] && { echo "ALL PASSED"; exit 0; } || { echo "$FAILS FAILED" >&2; exit 1; }
