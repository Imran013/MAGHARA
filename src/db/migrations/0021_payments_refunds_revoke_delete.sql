-- lock: REVOKE takes no table lock that blocks reads or writes; lock_timeout 5s.
-- duration: < 1 s.
-- safe-during-traffic: yes (the app never deletes refunds).
-- rollback: forward-fix only.
-- Notes: MG-177. Refund rows are money evidence; UPDATE stays for status changes.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE DELETE, TRUNCATE ON refunds FROM mg_app';
  END IF;
END
$$;
