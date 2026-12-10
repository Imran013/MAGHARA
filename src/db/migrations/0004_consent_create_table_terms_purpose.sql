-- lock: CREATE TABLE/INDEX/TRIGGER on the brand-new empty consent_record take no lock on existing relations. On existing tables: ADD COLUMN terms_version (nullable, no default) is a catalog-only change (brief ACCESS EXCLUSIVE on customers); the three CHECKs are re-added NOT VALID (brief ACCESS EXCLUSIVE) then VALIDATEd (SHARE UPDATE EXCLUSIVE, concurrent reads and writes continue); the FK sits on the new empty table.
-- duration: < 1 s (consent_record is empty; customers and auth_tokens hold at most a few thousand rows in M1; no table rewrite).
-- safe-during-traffic: yes (expand only; the widened purpose CHECK accepts every existing value, the new column is nullable, and M1 code that does not know the new objects keeps working).
-- rollback: forward-fix only (never edit once applied). consent_record is append-only: a mistake is fixed by a new migration, never by editing or truncating rows. The auth_tokens purpose set is only widened.
-- Notes: the analytics/ops schemas, analytics.event and analytics.purge_expired() stay in the analytics migration (schema.md section 19); until then the owner-only DELETE path of consent_record_guard() is unused.
-- ADR-021 / schema.md section 19, MG-061 / MG-057 follow-ups.
CREATE TABLE "consent_record" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"customer_id" uuid,
	"visitor_id" uuid,
	"purpose" text NOT NULL,
	"granted" boolean NOT NULL,
	"notice_version" text NOT NULL,
	"source" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_id" text,
	CONSTRAINT "consent_record_subject_ck" CHECK (num_nonnulls("consent_record"."customer_id", "consent_record"."visitor_id") >= 1),
	CONSTRAINT "consent_record_purpose_ck" CHECK ("consent_record"."purpose" IN ('analytics','marketing_email')),
	CONSTRAINT "consent_record_marketing_customer_ck" CHECK ("consent_record"."purpose" <> 'marketing_email' OR "consent_record"."customer_id" IS NOT NULL),
	CONSTRAINT "consent_record_notice_version_ck" CHECK (char_length("consent_record"."notice_version") BETWEEN 1 AND 40),
	CONSTRAINT "consent_record_source_ck" CHECK ("consent_record"."source" IN ('banner','account_settings','checkout','admin_on_request'))
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "terms_version" text;--> statement-breakpoint
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_record_customer_idx" ON "consent_record" USING btree ("customer_id","purpose","recorded_at" DESC,"id" DESC) WHERE "consent_record"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "consent_record_visitor_idx" ON "consent_record" USING btree ("visitor_id","purpose","recorded_at" DESC,"id" DESC) WHERE "consent_record"."visitor_id" IS NOT NULL;
--> statement-breakpoint
-- customers.terms_version: version of the terms text accepted at registration. NULL for rows created before this migration.
-- NOT VALID then VALIDATE keeps the lock short. A NULL passes the CHECK.
ALTER TABLE "customers" ADD CONSTRAINT "customers_terms_version_ck" CHECK (char_length("customers"."terms_version") BETWEEN 1 AND 40) NOT VALID;
--> statement-breakpoint
ALTER TABLE "customers" VALIDATE CONSTRAINT "customers_terms_version_ck";
--> statement-breakpoint
-- auth_tokens purpose: add operator_password_reset (MG-057). Widening only; existing rows stay valid. Operator reset tokens
-- belong to a staff user, like staff_invite (auth_tokens_staff_invite_ck).
ALTER TABLE "auth_tokens" DROP CONSTRAINT "auth_tokens_purpose_ck";
--> statement-breakpoint
ALTER TABLE "auth_tokens" DROP CONSTRAINT "auth_tokens_staff_invite_ck";
--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_purpose_ck" CHECK ("auth_tokens"."purpose" IN ('email_verify','password_reset','staff_invite','email_change','operator_password_reset')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_staff_invite_ck" CHECK ("auth_tokens"."purpose" NOT IN ('staff_invite','operator_password_reset') OR "auth_tokens"."staff_user_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
ALTER TABLE "auth_tokens" VALIDATE CONSTRAINT "auth_tokens_purpose_ck";
--> statement-breakpoint
ALTER TABLE "auth_tokens" VALIDATE CONSTRAINT "auth_tokens_staff_invite_ck";
--> statement-breakpoint
-- consent_record guard (schema.md section 19, ADR-021). SECURITY INVOKER, pinned search_path, every object schema-qualified.
-- UPDATE always raises 55000. DELETE only when current_user owns the table (pg_class.relowner via TG_RELID) AND the
-- transaction-local flag mg.purge_ctx = 'consent_retention' (set by analytics.purge_expired()). The flag is not a
-- security boundary; grants (mg_app has no UPDATE/DELETE/TRUNCATE) plus the owner check are.
CREATE FUNCTION consent_record_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  allowed boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- current_setting(..., true) is NULL when unset: coalesce so the comparison is never NULL.
    allowed := pg_catalog.pg_get_userbyid((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID)) = current_user
      AND coalesce(pg_catalog.current_setting('mg.purge_ctx', true), '') = 'consent_retention';
    IF allowed THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'table % is append-only (delete only by the retention purge)', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;
--> statement-breakpoint
-- Trigger functions are only called by the trigger mechanism (EXECUTE is checked at CREATE TRIGGER, not at firing).
REVOKE EXECUTE ON FUNCTION consent_record_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER consent_record_guard BEFORE UPDATE OR DELETE ON consent_record
  FOR EACH ROW EXECUTE FUNCTION consent_record_guard();
--> statement-breakpoint
CREATE TRIGGER consent_record_forbid_truncate BEFORE TRUNCATE ON consent_record
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
--> statement-breakpoint
-- Server-set audit fields (MG-065). A caller must not choose recorded_at (it orders the "latest row wins" consent state and
-- drives expiry) or id (the tiebreak in the same ordering). BEFORE INSERT overwrites both from the server; a caller-supplied
-- value is ignored, not rejected. SECURITY INVOKER, pinned search_path, every object schema-qualified.
CREATE FUNCTION consent_record_set_server_fields() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  NEW.recorded_at := pg_catalog.now();
  NEW.id := pg_catalog.uuidv7();
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION consent_record_set_server_fields() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER consent_record_set_server_fields BEFORE INSERT ON consent_record
  FOR EACH ROW EXECUTE FUNCTION consent_record_set_server_fields();
--> statement-breakpoint
-- Close the PUBLIC EXECUTE hole on every earlier trigger function (new functions get PUBLIC EXECUTE by default). Trigger
-- functions are only invoked by the trigger mechanism, which checks EXECUTE at CREATE TRIGGER, not at firing.
REVOKE EXECUTE ON FUNCTION set_updated_at(), bump_version(), forbid_mutation(), forbid_truncate(), limit_addresses(),
  guard_staff_roles(), guard_owner_permissions(), staff_users_last_owner_check() FROM PUBLIC;
--> statement-breakpoint
-- Layer 1: privileges. mg_app INSERT, SELECT only (default privileges would otherwise grant full DML; grants.sql repeats this).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE ALL ON consent_record FROM PUBLIC';
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON consent_record FROM mg_app';
    EXECUTE 'GRANT SELECT, INSERT ON consent_record TO mg_app';
  END IF;
END
$$;
