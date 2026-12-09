-- lock: CREATE TABLE/INDEX/TRIGGER on brand-new empty tables take no lock on existing relations; the only existing table touched is store_settings (7 rows): ADD FOREIGN KEY ... NOT VALID takes SHARE ROW EXCLUSIVE briefly on store_settings and staff_users, VALIDATE takes SHARE UPDATE EXCLUSIVE only.
-- duration: < 1 s (all new tables are empty; store_settings has 7 rows; no table rewrite).
-- safe-during-traffic: yes (additive expand step; the FK is added NOT VALID then validated; M0 code does not use the new tables).
-- rollback: forward-fix only (never edit once applied); remove a mistake with a new migration. Seeded permissions/roles are idempotent reference data.
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"permission" text,
	"action" text NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"metadata" jsonb,
	"request_id" text,
	"ip" "inet",
	CONSTRAINT "audit_log_actor_type_ck" CHECK ("audit_log"."actor_type" IN ('staff','customer','system','provider')),
	CONSTRAINT "audit_log_actor_id_ck" CHECK ("audit_log"."actor_type" = 'system' OR "audit_log"."actor_type" = 'provider' OR "audit_log"."actor_id" IS NOT NULL OR "audit_log"."action" LIKE 'auth.%'),
	CONSTRAINT "audit_log_payload_size_ck" CHECK (octet_length("audit_log"."before"::text) <= 65536 AND octet_length("audit_log"."after"::text) <= 65536 AND octet_length("audit_log"."metadata"::text) <= 65536),
	CONSTRAINT "audit_log_request_id_ck" CHECK (char_length("audit_log"."request_id") <= 128),
	CONSTRAINT "audit_log_permission_ck" CHECK (char_length("audit_log"."permission") <= 60),
	CONSTRAINT "audit_log_entity_type_ck" CHECK (char_length("audit_log"."entity_type") <= 60),
	CONSTRAINT "audit_log_action_ck" CHECK (char_length("audit_log"."action") BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"customer_id" uuid,
	"staff_user_id" uuid,
	"target_email" "citext",
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_tokens_token_hash_uq" UNIQUE("token_hash"),
	CONSTRAINT "auth_tokens_purpose_ck" CHECK ("auth_tokens"."purpose" IN ('email_verify','password_reset','staff_invite','email_change')),
	CONSTRAINT "auth_tokens_token_hash_ck" CHECK (octet_length("auth_tokens"."token_hash") = 32),
	CONSTRAINT "auth_tokens_subject_ck" CHECK (num_nonnulls("auth_tokens"."customer_id", "auth_tokens"."staff_user_id") = 1),
	CONSTRAINT "auth_tokens_target_email_ck" CHECK (("auth_tokens"."purpose" = 'email_change') = ("auth_tokens"."target_email" IS NOT NULL)),
	CONSTRAINT "auth_tokens_staff_invite_ck" CHECK ("auth_tokens"."purpose" NOT IN ('staff_invite') OR "auth_tokens"."staff_user_id" IS NOT NULL),
	CONSTRAINT "auth_tokens_customer_purpose_ck" CHECK ("auth_tokens"."purpose" NOT IN ('email_verify','email_change') OR "auth_tokens"."customer_id" IS NOT NULL),
	CONSTRAINT "auth_tokens_expiry_ck" CHECK ("auth_tokens"."expires_at" > "auth_tokens"."created_at")
);
--> statement-breakpoint
CREATE TABLE "customer_addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"customer_id" uuid NOT NULL,
	"label" text,
	"recipient_name" text NOT NULL,
	"phone" text NOT NULL,
	"city" text NOT NULL,
	"district" text,
	"street_line" text NOT NULL,
	"building" text,
	"apartment" text,
	"notes" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_addresses_label_ck" CHECK (char_length("customer_addresses"."label") <= 60),
	CONSTRAINT "customer_addresses_recipient_name_ck" CHECK (char_length("customer_addresses"."recipient_name") BETWEEN 1 AND 120),
	CONSTRAINT "customer_addresses_phone_ck" CHECK ("customer_addresses"."phone" ~ '^\+[1-9][0-9]{7,14}$'),
	CONSTRAINT "customer_addresses_city_ck" CHECK (char_length("customer_addresses"."city") BETWEEN 1 AND 80),
	CONSTRAINT "customer_addresses_district_ck" CHECK (char_length("customer_addresses"."district") <= 80),
	CONSTRAINT "customer_addresses_street_line_ck" CHECK (char_length("customer_addresses"."street_line") BETWEEN 1 AND 200),
	CONSTRAINT "customer_addresses_building_ck" CHECK (char_length("customer_addresses"."building") <= 40),
	CONSTRAINT "customer_addresses_apartment_ck" CHECK (char_length("customer_addresses"."apartment") <= 40),
	CONSTRAINT "customer_addresses_notes_ck" CHECK (char_length("customer_addresses"."notes") <= 300)
);
--> statement-breakpoint
CREATE TABLE "customer_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"customer_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"ip_prefix" text,
	"user_agent_hash" "bytea",
	CONSTRAINT "customer_sessions_token_hash_uq" UNIQUE("token_hash"),
	CONSTRAINT "customer_sessions_token_hash_ck" CHECK (octet_length("customer_sessions"."token_hash") = 32),
	CONSTRAINT "customer_sessions_user_agent_hash_ck" CHECK ("customer_sessions"."user_agent_hash" IS NULL OR octet_length("customer_sessions"."user_agent_hash") = 32),
	CONSTRAINT "customer_sessions_ip_prefix_ck" CHECK (char_length("customer_sessions"."ip_prefix") <= 45),
	CONSTRAINT "customer_sessions_expiry_ck" CHECK ("customer_sessions"."expires_at" <= "customer_sessions"."absolute_expires_at")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email" "citext" NOT NULL,
	"password_hash" text,
	"full_name" text NOT NULL,
	"phone" text,
	"email_verified_at" timestamp with time zone,
	"marketing_consent" boolean DEFAULT false NOT NULL,
	"marketing_consent_at" timestamp with time zone,
	"terms_accepted_at" timestamp with time zone NOT NULL,
	"preferred_locale" text DEFAULT 'az' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_login_at" timestamp with time zone,
	"anonymised_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_email_uq" UNIQUE("email"),
	CONSTRAINT "customers_email_ck" CHECK (char_length("customers"."email") <= 254),
	CONSTRAINT "customers_full_name_ck" CHECK (char_length("customers"."full_name") BETWEEN 1 AND 120),
	CONSTRAINT "customers_phone_ck" CHECK ("customers"."phone" ~ '^\+[1-9][0-9]{7,14}$'),
	CONSTRAINT "customers_marketing_consent_ck" CHECK ("customers"."marketing_consent" = false OR "customers"."marketing_consent_at" IS NOT NULL),
	CONSTRAINT "customers_status_ck" CHECK ("customers"."status" IN ('active','disabled','anonymised')),
	CONSTRAINT "customers_anonymised_at_ck" CHECK (("customers"."status" = 'anonymised') = ("customers"."anonymised_at" IS NOT NULL)),
	CONSTRAINT "customers_password_hash_ck" CHECK (("customers"."status" = 'anonymised') = ("customers"."password_hash" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"code" text PRIMARY KEY NOT NULL,
	"description" text,
	CONSTRAINT "permissions_code_ck" CHECK ("permissions"."code" ~ '^[a-z]+\.[a-z]+$'),
	CONSTRAINT "permissions_description_ck" CHECK (char_length("permissions"."description") <= 300)
);
--> statement-breakpoint
CREATE TABLE "staff_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"staff_user_id" uuid NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_recovery_codes_staff_user_id_code_hash_uq" UNIQUE("staff_user_id","code_hash"),
	CONSTRAINT "staff_recovery_codes_code_hash_ck" CHECK (octet_length("staff_recovery_codes"."code_hash") = 32)
);
--> statement-breakpoint
CREATE TABLE "staff_role_permissions" (
	"role_id" uuid NOT NULL,
	"permission_code" text NOT NULL,
	CONSTRAINT "staff_role_permissions_pk" PRIMARY KEY("role_id","permission_code")
);
--> statement-breakpoint
CREATE TABLE "staff_roles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" "citext" NOT NULL,
	"description" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_owner" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_roles_name_uq" UNIQUE("name"),
	CONSTRAINT "staff_roles_name_ck" CHECK (char_length("staff_roles"."name") BETWEEN 1 AND 60),
	CONSTRAINT "staff_roles_description_ck" CHECK (char_length("staff_roles"."description") <= 300),
	CONSTRAINT "staff_roles_owner_system_ck" CHECK (NOT "staff_roles"."is_owner" OR "staff_roles"."is_system")
);
--> statement-breakpoint
CREATE TABLE "staff_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"staff_user_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"two_factor_verified_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"ip_prefix" text,
	"user_agent_hash" "bytea",
	CONSTRAINT "staff_sessions_token_hash_uq" UNIQUE("token_hash"),
	CONSTRAINT "staff_sessions_token_hash_ck" CHECK (octet_length("staff_sessions"."token_hash") = 32),
	CONSTRAINT "staff_sessions_user_agent_hash_ck" CHECK ("staff_sessions"."user_agent_hash" IS NULL OR octet_length("staff_sessions"."user_agent_hash") = 32),
	CONSTRAINT "staff_sessions_ip_prefix_ck" CHECK (char_length("staff_sessions"."ip_prefix") <= 45),
	CONSTRAINT "staff_sessions_expiry_ck" CHECK ("staff_sessions"."expires_at" <= "staff_sessions"."absolute_expires_at")
);
--> statement-breakpoint
CREATE TABLE "staff_users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email" "citext" NOT NULL,
	"password_hash" text,
	"full_name" text NOT NULL,
	"role_id" uuid NOT NULL,
	"status" text NOT NULL,
	"totp_secret_enc" "bytea",
	"totp_key_id" smallint,
	"totp_enabled_at" timestamp with time zone,
	"totp_last_used_step" bigint,
	"last_login_at" timestamp with time zone,
	"invited_by_staff_id" uuid,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_users_email_uq" UNIQUE("email"),
	CONSTRAINT "staff_users_email_ck" CHECK (char_length("staff_users"."email") <= 254),
	CONSTRAINT "staff_users_full_name_ck" CHECK (char_length("staff_users"."full_name") BETWEEN 1 AND 120),
	CONSTRAINT "staff_users_status_ck" CHECK ("staff_users"."status" IN ('invited','active','disabled')),
	CONSTRAINT "staff_users_password_hash_ck" CHECK ("staff_users"."status" = 'invited' OR "staff_users"."password_hash" IS NOT NULL),
	CONSTRAINT "staff_users_totp_key_ck" CHECK (("staff_users"."totp_secret_enc" IS NULL) = ("staff_users"."totp_key_id" IS NULL)),
	CONSTRAINT "staff_users_totp_enabled_ck" CHECK ("staff_users"."totp_enabled_at" IS NULL OR "staff_users"."totp_secret_enc" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_staff_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_preferred_locale_fk" FOREIGN KEY ("preferred_locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_recovery_codes" ADD CONSTRAINT "staff_recovery_codes_staff_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_role_permissions" ADD CONSTRAINT "staff_role_permissions_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."staff_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_role_permissions" ADD CONSTRAINT "staff_role_permissions_permission_code_fk" FOREIGN KEY ("permission_code") REFERENCES "public"."permissions"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD CONSTRAINT "staff_sessions_staff_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_users" ADD CONSTRAINT "staff_users_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."staff_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_users" ADD CONSTRAINT "staff_users_invited_by_staff_id_fk" FOREIGN KEY ("invited_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_at_idx" ON "audit_log" USING btree ("at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" USING btree ("actor_id","at" DESC) WHERE "audit_log"."actor_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id","at" DESC);--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action","at" DESC);--> statement-breakpoint
CREATE INDEX "auth_tokens_expires_idx" ON "auth_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_tokens_customer_idx" ON "auth_tokens" USING btree ("customer_id","purpose") WHERE "auth_tokens"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "auth_tokens_staff_idx" ON "auth_tokens" USING btree ("staff_user_id","purpose") WHERE "auth_tokens"."staff_user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_addresses_default_uq" ON "customer_addresses" USING btree ("customer_id") WHERE "customer_addresses"."is_default";--> statement-breakpoint
CREATE INDEX "customer_addresses_customer_idx" ON "customer_addresses" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_sessions_customer_idx" ON "customer_sessions" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_sessions_expires_idx" ON "customer_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "customers_created_idx" ON "customers" USING btree ("created_at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX "customers_phone_idx" ON "customers" USING btree ("phone") WHERE "customers"."phone" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "customers_name_trgm_idx" ON "customers" USING gin (lower("full_name") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "staff_role_permissions_permission_idx" ON "staff_role_permissions" USING btree ("permission_code");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_roles_owner_uq" ON "staff_roles" USING btree ((true)) WHERE "staff_roles"."is_owner";--> statement-breakpoint
CREATE INDEX "staff_sessions_staff_idx" ON "staff_sessions" USING btree ("staff_user_id");--> statement-breakpoint
CREATE INDEX "staff_sessions_expires_idx" ON "staff_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "staff_users_role_idx" ON "staff_users" USING btree ("role_id");--> statement-breakpoint
CREATE INDEX "staff_users_invited_by_idx" ON "staff_users" USING btree ("invited_by_staff_id") WHERE "staff_users"."invited_by_staff_id" IS NOT NULL;--> statement-breakpoint

ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_updated_by_staff_id_fk" FOREIGN KEY ("updated_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "store_settings" VALIDATE CONSTRAINT "store_settings_updated_by_staff_id_fk";--> statement-breakpoint
-- Optimistic concurrency / updated_at maintained by the database (schema.md section 0).
CREATE TRIGGER customers_bump_version BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER staff_roles_bump_version BEFORE UPDATE ON staff_roles
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER staff_users_bump_version BEFORE UPDATE ON staff_users
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER customer_addresses_set_updated_at BEFORE UPDATE ON customer_addresses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
-- At most 10 addresses per customer. The customer row lock serialises concurrent inserts for that customer;
-- FOR NO KEY UPDATE (not FOR UPDATE) so unrelated FK checks (sessions, tokens) are not blocked.
CREATE FUNCTION limit_addresses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM customers WHERE id = NEW.customer_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM customer_addresses WHERE customer_id = NEW.customer_id) >= 10 THEN
    RAISE EXCEPTION 'customer % already has the maximum of 10 addresses', NEW.customer_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER customer_addresses_limit BEFORE INSERT ON customer_addresses
  FOR EACH ROW EXECUTE FUNCTION limit_addresses();
--> statement-breakpoint
-- G-9 (ADR-018): the Owner role is immutable and has no permission rows; system roles cannot be deleted.
-- is_owner / is_system never change after insert (otherwise a system role could be demoted and then deleted), and
-- only the table owner (migrations) may insert a role with either flag: the runtime role cannot create undeletable roles.
CREATE FUNCTION guard_staff_roles() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (NEW.is_system OR NEW.is_owner)
       AND current_user::text IS DISTINCT FROM (SELECT pg_get_userbyid(relowner)::text FROM pg_class WHERE oid = TG_RELID) THEN
      RAISE EXCEPTION 'only the table owner may create system roles' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_system THEN
      RAISE EXCEPTION 'system role % cannot be deleted', OLD.name USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.is_owner IS DISTINCT FROM OLD.is_owner OR NEW.is_system IS DISTINCT FROM OLD.is_system THEN
    RAISE EXCEPTION 'is_owner and is_system of a role are immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.is_owner AND NEW.name::text IS DISTINCT FROM OLD.name::text THEN
    RAISE EXCEPTION 'the Owner role cannot be changed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER staff_roles_guard_upd BEFORE UPDATE ON staff_roles
  FOR EACH ROW EXECUTE FUNCTION guard_staff_roles();
--> statement-breakpoint
CREATE TRIGGER staff_roles_guard_ins BEFORE INSERT ON staff_roles
  FOR EACH ROW EXECUTE FUNCTION guard_staff_roles();
--> statement-breakpoint
CREATE TRIGGER staff_roles_guard_del BEFORE DELETE ON staff_roles
  FOR EACH ROW EXECUTE FUNCTION guard_staff_roles();
--> statement-breakpoint
CREATE FUNCTION guard_owner_permissions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND EXISTS (
    SELECT 1 FROM staff_roles WHERE id = NEW.role_id AND is_owner) THEN
    RAISE EXCEPTION 'the Owner role has no permission rows (resolved in code)' USING ERRCODE = '55000';
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND EXISTS (
    SELECT 1 FROM staff_roles WHERE id = OLD.role_id AND is_owner) THEN
    RAISE EXCEPTION 'the Owner role has no permission rows (resolved in code)' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER staff_role_permissions_guard_owner BEFORE INSERT OR UPDATE OR DELETE ON staff_role_permissions
  FOR EACH ROW EXECUTE FUNCTION guard_owner_permissions();
--> statement-breakpoint
-- Last-Owner guard: checked at commit (deferred), so swapping Owners inside one transaction is allowed.
-- Fires only when the changed row was an active Owner. The Owner role row is locked FOR NO KEY UPDATE first so
-- two concurrent transactions removing different Owners serialise; the check statement then runs on a fresh
-- READ COMMITTED snapshot and sees the other commit. REPEATABLE READ is refused: its transaction-wide snapshot
-- cannot see the other commit, so both removals would pass (SERIALIZABLE detects the conflict itself, SQLSTATE 40001).
CREATE FUNCTION staff_users_last_owner_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM staff_roles WHERE id = OLD.role_id AND is_owner) THEN
    RETURN NULL;
  END IF;
  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION 'removing an active Owner requires READ COMMITTED or SERIALIZABLE isolation' USING ERRCODE = '25000';
  END IF;
  PERFORM 1 FROM staff_roles WHERE is_owner FOR NO KEY UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM staff_users u JOIN staff_roles r ON r.id = u.role_id
    WHERE u.status = 'active' AND r.is_owner) THEN
    RAISE EXCEPTION 'at least one active Owner must remain' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER staff_users_last_owner_upd_ck AFTER UPDATE ON staff_users
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status = 'active' AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.role_id IS DISTINCT FROM OLD.role_id))
  EXECUTE FUNCTION staff_users_last_owner_check();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER staff_users_last_owner_del_ck AFTER DELETE ON staff_users
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status = 'active')
  EXECUTE FUNCTION staff_users_last_owner_check();
--> statement-breakpoint
-- audit_log is append-only for every role including the owner (schema.md section 3, layer 2). Retention path:
-- a reviewed migration that disables audit_log_forbid_mutation in one transaction (G-12).
CREATE TRIGGER audit_log_forbid_mutation BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_log_forbid_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
--> statement-breakpoint
-- Layer 1: privileges. audit_log SELECT, INSERT only; permissions is reference data written by migrations.
-- Default privileges would otherwise grant full DML, so REVOKE explicitly (grants.sql repeats this).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE ALL ON audit_log FROM PUBLIC';
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM mg_app';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON permissions FROM mg_app';
  END IF;
END
$$;
--> statement-breakpoint
-- Reference data (also required in production). NO staff accounts or credentials are seeded (ADR-018).
INSERT INTO permissions (code, description) VALUES
  ('catalog.read', 'View products, categories and attributes'),
  ('catalog.write', 'Create and edit catalog entities'),
  ('catalog.publish', 'Publish and unpublish catalog entities'),
  ('media.write', 'Upload and manage media assets'),
  ('inventory.read', 'View stock levels and movements'),
  ('inventory.adjust', 'Adjust stock'),
  ('boxes.write', 'Manage gift box compositions and packaging'),
  ('discovery.write', 'Manage discovery flows'),
  ('orders.read', 'View orders'),
  ('orders.update', 'Update order status and details'),
  ('orders.cancel', 'Cancel orders'),
  ('payments.read', 'View payments'),
  ('payments.refund', 'Issue refunds'),
  ('delivery.read', 'View delivery zones, methods and shipments'),
  ('delivery.write', 'Manage delivery configuration and shipments'),
  ('customers.read', 'View customers'),
  ('customers.write', 'Edit and disable customers'),
  ('customers.export', 'Export customer data'),
  ('promotions.read', 'View promotions and coupons'),
  ('promotions.write', 'Manage promotions and coupons'),
  ('content.write', 'Manage pages, homepage blocks and navigation'),
  ('settings.read', 'View store settings'),
  ('settings.write', 'Change store settings'),
  ('analytics.read', 'View analytics'),
  ('analytics.export', 'Export analytics data'),
  ('staff.read', 'View staff users and roles'),
  ('staff.manage', 'Invite, edit and disable staff; manage roles'),
  ('audit.read', 'View the audit log')
  ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
INSERT INTO staff_roles (name, description, is_system, is_owner) VALUES
  ('Owner', 'Full access; permissions are resolved in code and cannot be edited.', true, true),
  ('Manager', 'All permissions except staff management and settings changes.', true, false),
  ('Catalog editor', 'Catalog, media, gift boxes, discovery, inventory and content.', true, false),
  ('Order operator', 'Orders, payments (read), delivery and customer lookup.', true, false),
  ('Support', 'Read-only access to orders, payments, delivery and customers.', true, false)
  ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
INSERT INTO staff_role_permissions (role_id, permission_code)
  SELECT r.id, v.code FROM (VALUES
    ('Manager', 'catalog.read'),
    ('Manager', 'catalog.write'),
    ('Manager', 'catalog.publish'),
    ('Manager', 'media.write'),
    ('Manager', 'inventory.read'),
    ('Manager', 'inventory.adjust'),
    ('Manager', 'boxes.write'),
    ('Manager', 'discovery.write'),
    ('Manager', 'orders.read'),
    ('Manager', 'orders.update'),
    ('Manager', 'orders.cancel'),
    ('Manager', 'payments.read'),
    ('Manager', 'payments.refund'),
    ('Manager', 'delivery.read'),
    ('Manager', 'delivery.write'),
    ('Manager', 'customers.read'),
    ('Manager', 'customers.write'),
    ('Manager', 'customers.export'),
    ('Manager', 'promotions.read'),
    ('Manager', 'promotions.write'),
    ('Manager', 'content.write'),
    ('Manager', 'settings.read'),
    ('Manager', 'analytics.read'),
    ('Manager', 'analytics.export'),
    ('Manager', 'staff.read'),
    ('Manager', 'audit.read'),
    ('Catalog editor', 'catalog.read'),
    ('Catalog editor', 'catalog.write'),
    ('Catalog editor', 'catalog.publish'),
    ('Catalog editor', 'media.write'),
    ('Catalog editor', 'boxes.write'),
    ('Catalog editor', 'discovery.write'),
    ('Catalog editor', 'inventory.read'),
    ('Catalog editor', 'inventory.adjust'),
    ('Catalog editor', 'content.write'),
    ('Order operator', 'orders.read'),
    ('Order operator', 'orders.update'),
    ('Order operator', 'orders.cancel'),
    ('Order operator', 'payments.read'),
    ('Order operator', 'delivery.read'),
    ('Order operator', 'delivery.write'),
    ('Order operator', 'customers.read'),
    ('Order operator', 'inventory.read'),
    ('Support', 'orders.read'),
    ('Support', 'payments.read'),
    ('Support', 'delivery.read'),
    ('Support', 'customers.read')
  ) AS v (role_name, code)
  JOIN staff_roles r ON r.name = v.role_name
  ON CONFLICT (role_id, permission_code) DO NOTHING;
