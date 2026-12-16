-- lock: CREATE TRIGGER takes SHARE ROW EXCLUSIVE on payment_events (created empty by 0017, no readers yet); lock_timeout 5s.
-- duration: < 1 s.
-- safe-during-traffic: yes (nothing reads or writes payment_events before this release).
-- rollback: forward-fix only; the function is CREATE OR REPLACE-able, triggers and grants are changed by a new reviewed migration.
-- Notes: MG-176. payment_events is mostly append-only (schema.md section 3).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- Deny by default: any column outside the processing list, including ones added later, is frozen.
CREATE FUNCTION payment_events_guard_update() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_free text[] := ARRAY['processed_at','outcome','attempts','last_error'];
BEGIN
  IF (to_jsonb(NEW) - v_free) IS DISTINCT FROM (to_jsonb(OLD) - v_free) THEN
    RAISE EXCEPTION 'payment_events evidence columns are immutable'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER payment_events_guard_update BEFORE UPDATE ON payment_events
  FOR EACH ROW EXECUTE FUNCTION payment_events_guard_update();
--> statement-breakpoint
CREATE TRIGGER payment_events_forbid_delete BEFORE DELETE ON payment_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER payment_events_forbid_truncate BEFORE TRUNCATE ON payment_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION payment_events_guard_update() FROM PUBLIC;
--> statement-breakpoint
-- Column-level UPDATE is enough for SELECT ... FOR UPDATE SKIP LOCKED in the apply transaction.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON payment_events FROM mg_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE (processed_at, outcome, attempts, last_error) ON payment_events TO mg_app';
  END IF;
END
$$;
