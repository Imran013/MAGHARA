-- lock: CREATE EXTENSION/DOMAIN/FUNCTION/SCHEMA take brief catalog locks only; no user tables exist yet.
-- duration: < 1 s.
-- safe-during-traffic: yes (additive; first migration of an empty database).
-- rollback: forward-fix only; extensions, domain and functions are never dropped while in use.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS citext;
--> statement-breakpoint
-- Money in integer qepik: non-negative, capped at 10 000 000 000 AZN (schema.md section 0).
CREATE DOMAIN money_minor AS bigint
  CONSTRAINT money_minor_range_ck CHECK (VALUE >= 0 AND VALUE <= 1000000000000);
--> statement-breakpoint
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- Optimistic concurrency: version is bumped by the database on every UPDATE.
CREATE FUNCTION bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;
--> statement-breakpoint
CREATE FUNCTION forbid_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;
--> statement-breakpoint
-- pg-boss manages its own tables inside this schema (ADR-008).
CREATE SCHEMA IF NOT EXISTS pgboss;
--> statement-breakpoint
-- Roles are created by the devops bootstrap; skipped where they do not exist (PGlite, local).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'GRANT USAGE, CREATE ON SCHEMA pgboss TO mg_app';
    EXECUTE 'GRANT USAGE ON SCHEMA public TO mg_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mg_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_readonly') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO mg_readonly';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO mg_readonly';
  END IF;
END
$$;
