#!/usr/bin/env bash
# Role bootstrap for MAGHARA (ADR-015). Idempotent.
#
# Runs in two places with the same code (no drift):
#   * the postgres image entrypoint on first initialisation of an empty data directory
#     (/docker-entrypoint-initdb.d, local socket, superuser from the image)
#   * CI / restore drill, where PGHOST/PGUSER/PGPASSWORD select the target server
#
# Roles (least privilege; table-level grants live in reviewed migrations and
# scripts/db/grants.sql, NOT here):
#   mg_owner     LOGIN, owns the database and the public schema; used only by the migrate job
#   mg_app       LOGIN, runtime DML; no DDL, no CREATE on any schema
#   mg_readonly  LOGIN, SELECT only (backups, reporting); no writes
#   mg_analytics (ADR-021) LOGIN only when MG_ANALYTICS_PASSWORD is set, otherwise NOLOGIN; scoped to
#                schema `analytics` by reviewed migrations/grants (the DBA owns those), CONNECTION LIMIT 2
#
# Passwords come from the environment (never committed, never logged):
#   MG_OWNER_PASSWORD, MG_APP_PASSWORD, MG_READONLY_PASSWORD, MG_ANALYTICS_PASSWORD (optional)
# Use hex/alphanumeric passwords (they are embedded in DATABASE_URL values).
set -Eeuo pipefail

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${MG_OWNER_PASSWORD:?MG_OWNER_PASSWORD is required}"
: "${MG_APP_PASSWORD:?MG_APP_PASSWORD is required}"
: "${MG_READONLY_PASSWORD:?MG_READONLY_PASSWORD is required}"
# Optional: an empty value is the same as unset (mg_analytics stays NOLOGIN, no password).
if [ -z "${MG_ANALYTICS_PASSWORD:-}" ]; then unset MG_ANALYTICS_PASSWORD; fi

# Passwords are read inside psql with \getenv (never on the command line, never interpolated by
# the shell). Statement logging is disabled for this session (superuser-only settings) so ALTER ROLE
# ... PASSWORD cannot reach the server log, not even as an error statement or a slow query.
psql -v ON_ERROR_STOP=1 --no-psqlrc \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v dbname="$POSTGRES_DB" <<'SQL'
SET log_statement = 'none';
SET log_min_duration_statement = -1;
SET log_min_error_statement = panic;
SET password_encryption = 'scram-sha-256';
\getenv owner_pw MG_OWNER_PASSWORD
\getenv app_pw MG_APP_PASSWORD
\getenv ro_pw MG_READONLY_PASSWORD
\getenv an_pw MG_ANALYTICS_PASSWORD

SELECT format('CREATE ROLE mg_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_owner') \gexec
SELECT format('CREATE ROLE mg_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') \gexec
SELECT format('CREATE ROLE mg_readonly LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_readonly') \gexec
SELECT format('CREATE ROLE mg_analytics NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_analytics') \gexec

-- (re)apply passwords so rotation = change env + re-run this script
SELECT format('ALTER ROLE mg_owner PASSWORD %L', :'owner_pw') \gexec
SELECT format('ALTER ROLE mg_app PASSWORD %L', :'app_pw') \gexec
SELECT format('ALTER ROLE mg_readonly PASSWORD %L', :'ro_pw') \gexec
\if :{?an_pw}
SELECT format('ALTER ROLE mg_analytics LOGIN PASSWORD %L', :'an_pw') \gexec
\else
ALTER ROLE mg_analytics NOLOGIN;
\endif

-- Safety nets against runaway queries; the app may tighten per session.
ALTER ROLE mg_app SET statement_timeout = '5s';
ALTER ROLE mg_app SET lock_timeout = '5s';
ALTER ROLE mg_app SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE mg_readonly SET default_transaction_read_only = on;
ALTER ROLE mg_readonly SET statement_timeout = '15min';
ALTER ROLE mg_analytics CONNECTION LIMIT 2;
ALTER ROLE mg_analytics SET statement_timeout = '60s';
ALTER ROLE mg_analytics SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE mg_analytics SET default_transaction_read_only = on;

-- Database: owned by mg_owner; nobody connects unless granted.
SELECT format('ALTER DATABASE %I OWNER TO mg_owner', :'dbname') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'dbname') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO mg_owner, mg_app, mg_readonly, mg_analytics', :'dbname') \gexec
-- mg_owner needs CREATE on the database to install the trusted extensions (pg_trgm, citext).
SELECT format('GRANT CREATE, TEMPORARY ON DATABASE %I TO mg_owner', :'dbname') \gexec

-- public schema: owned by mg_owner; runtime roles can use but never create.
ALTER SCHEMA public OWNER TO mg_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO mg_app, mg_readonly;
GRANT ALL ON SCHEMA public TO mg_owner;
SQL

echo "roles bootstrap complete (mg_owner, mg_app, mg_readonly, mg_analytics)"
