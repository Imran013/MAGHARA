-- grants.sql (MG-033). Idempotent; applied by `npm run db:grants` / `psql -f` as mg_owner after migrations and
-- after every restore; asserted by tests/integration/db/grants.pg.test.ts (real PostgreSQL only).
-- Roles: mg_owner (DDL/migrations), mg_app (runtime), mg_readonly (backup/verify), mg_analytics (ADR-021 read-only).
-- Roles and passwords are created by the devops bootstrap from secrets, never here. Run as mg_owner.
-- Sections for tables of later milestones are no-ops until those tables exist (to_regclass guards).
-- Sources: schema.md section 15, ADR-020 (pgboss), ADR-021 (ops/analytics), threat-model G-10.

-- 1. Database and public schema -------------------------------------------------------------
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO mg_app, mg_readonly;
GRANT USAGE ON SCHEMA drizzle TO mg_app, mg_readonly;
GRANT SELECT ON drizzle.__drizzle_migrations TO mg_app, mg_readonly;

-- 2. mg_app: DML on ordinary tables, no DDL, no TRUNCATE ------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mg_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mg_app;
ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mg_app;
ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO mg_app;
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM mg_app;

-- 3. Reference tables: written only by migrations ---------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['permissions','status_transitions','locales']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON %I FROM mg_app', t);
    END IF;
  END LOOP;
END $$;

-- 4. Append-only tables: SELECT, INSERT only (schema.md section 3); audit_log exists since M1 (MG-049) -----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['audit_log','inventory_movements','order_status_events','order_notes','consent_record']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON %I FROM PUBLIC', t);
      EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON %I FROM mg_app', t);
      EXECUTE format('GRANT SELECT, INSERT ON %I TO mg_app', t);
    END IF;
  END LOOP;
END $$;

-- payment_events is mostly append-only (MG-176): no DELETE, UPDATE only of the processing columns.
DO $$ BEGIN
  IF to_regclass('public.payment_events') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON payment_events FROM PUBLIC';
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON payment_events FROM mg_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE (processed_at, outcome, attempts, last_error) ON payment_events TO mg_app';
  END IF;
END $$;

-- refunds are money evidence (MG-177): no DELETE.
DO $$ BEGIN
  IF to_regclass('public.refunds') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON refunds FROM PUBLIC';
    EXECUTE 'REVOKE DELETE, TRUNCATE ON refunds FROM mg_app';
  END IF;
END $$;

-- 5. pgboss (G-10, ADR-020): owned by mg_owner, no CREATE for the runtime ---------------------
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'pgboss') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA pgboss FROM PUBLIC';
    EXECUTE 'GRANT USAGE ON SCHEMA pgboss TO mg_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO mg_app';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pgboss TO mg_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA pgboss GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mg_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA pgboss GRANT USAGE, SELECT ON SEQUENCES TO mg_app';
    EXECUTE 'REVOKE CREATE ON SCHEMA pgboss FROM mg_app';
  END IF;
END $$;

-- 6. ops schema (ADR-021 store A): app is INSERT-only, cannot read or rewrite history ---------
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'ops') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA ops FROM PUBLIC';
    EXECUTE 'GRANT USAGE ON SCHEMA ops TO mg_app';
    EXECUTE 'GRANT INSERT ON ALL TABLES IN SCHEMA ops TO mg_app';
    EXECUTE 'GRANT USAGE ON ALL SEQUENCES IN SCHEMA ops TO mg_app';  -- identity column, no SELECT on the table
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA ops GRANT INSERT ON TABLES TO mg_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA ops GRANT USAGE ON SEQUENCES TO mg_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA ops REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ops FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ops TO mg_app';  -- purge_app_log, alert_counts (definer, owner mg_owner)
  END IF;
END $$;

-- 7. analytics schema (ADR-021 store B) -------------------------------------------------------
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'analytics') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA analytics FROM PUBLIC';
    EXECUTE 'GRANT USAGE ON SCHEMA analytics TO mg_app';
    EXECUTE 'GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA analytics TO mg_app';  -- SELECT: admin funnel aggregates only (SEC-81)
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA analytics GRANT SELECT, INSERT ON TABLES TO mg_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA analytics REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA analytics FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA analytics TO mg_app';  -- purge_expired, erase_subject, erase_visitor
    -- mg_analytics: SELECT on analytics tables only. No public/ops/pgboss, no EXECUTE on definer functions.
    EXECUTE 'GRANT USAGE ON SCHEMA analytics TO mg_analytics';
    EXECUTE 'GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO mg_analytics';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA analytics GRANT SELECT ON TABLES TO mg_analytics';
    EXECUTE 'REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA analytics FROM mg_analytics';
  END IF;
END $$;
-- Role-level settings (ALTER ROLE ... SET, CONNECTION LIMIT) are owned by the devops bootstrap
-- (docker/postgres/init/01-roles.sh, superuser): mg_owner has no CREATEROLE, so they are not repeated here.
REVOKE ALL ON SCHEMA public FROM mg_analytics;
-- mg_analytics must not see the pseudonym map or the cached subject id (public schema is closed to it above).

-- 8. mg_readonly: backup/verification role, SELECT everywhere ----------------------------------
GRANT SELECT ON ALL TABLES IN SCHEMA public TO mg_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA public GRANT SELECT ON TABLES TO mg_readonly;
DO $$ DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['ops','analytics','pgboss'] LOOP
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = s) THEN
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO mg_readonly', s);
      EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO mg_readonly', s);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner IN SCHEMA %I GRANT SELECT ON TABLES TO mg_readonly', s);
    END IF;
  END LOOP;
END $$;

-- 9. Role-level guards (statement/lock/idle timeouts) live in the bootstrap script, see section 7 note.
-- No schema in any role's default search_path except public: ops/analytics/pgboss are always qualified.
