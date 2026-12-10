-- lock: runs in one transaction, so the brief ACCESS EXCLUSIVE from DROP/ADD CONSTRAINT is held through VALIDATE (scan of a few thousand rows, < 1 s). The append-only trigger is not involved (no row is updated).
-- duration: < 1 s (consent_record holds at most a few thousand rows in M1; no table rewrite).
-- safe-during-traffic: yes (widening only; every existing value stays valid; code that does not send 'registration' keeps working).
-- rollback: forward-fix only (never edit once applied). consent_record is append-only: rows written with 'registration' must not be deleted, so narrowing the CHECK back is not a rollback path.
-- Notes: 'registration' = consent given in the registration form (MG-070 security LOW; the true context must be stored). schema.md section 19, MG-071.
ALTER TABLE "consent_record" DROP CONSTRAINT "consent_record_source_ck";--> statement-breakpoint
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_source_ck" CHECK ("consent_record"."source" IN ('banner','account_settings','checkout','admin_on_request','registration')) NOT VALID;--> statement-breakpoint
ALTER TABLE "consent_record" VALIDATE CONSTRAINT "consent_record_source_ck";
