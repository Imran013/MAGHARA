-- lock: CREATE TABLE/INDEX on brand-new empty tables only; no lock on existing relations.
-- duration: < 1 s.
-- safe-during-traffic: yes (additive; tables are new and unreferenced by running code).
-- rollback: forward-fix only (a later migration alters or removes; never edit this file once applied).
CREATE TABLE "idempotency_records" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"scope" text NOT NULL,
	"key" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"response_status" smallint,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_records_scope_key_uq" UNIQUE("scope","key"),
	CONSTRAINT "idempotency_records_request_hash_ck" CHECK (octet_length("idempotency_records"."request_hash") = 32),
	CONSTRAINT "idempotency_records_expires_ck" CHECK ("idempotency_records"."expires_at" > "idempotency_records"."created_at")
);
--> statement-breakpoint
CREATE TABLE "locales" (
	"code" text PRIMARY KEY NOT NULL,
	"is_default" boolean NOT NULL,
	"is_enabled" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locales_code_ck" CHECK ("locales"."code" ~ '^[a-z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "number_sequences" (
	"scope" text PRIMARY KEY NOT NULL,
	"last_value" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "number_sequences_last_value_ck" CHECK ("number_sequences"."last_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "rate_limits_pk" PRIMARY KEY("key","window_start"),
	CONSTRAINT "rate_limits_count_ck" CHECK ("rate_limits"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by_staff_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_settings_key_ck" CHECK ("store_settings"."key" ~ '^[a-z][a-z0-9_.]{1,80}$'),
	CONSTRAINT "store_settings_value_ck" CHECK (jsonb_typeof("store_settings"."value") <> 'null')
);
--> statement-breakpoint
CREATE INDEX "idempotency_records_expires_idx" ON "idempotency_records" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "locales_default_uq" ON "locales" USING btree ((true)) WHERE "locales"."is_default";--> statement-breakpoint
CREATE INDEX "rate_limits_window_idx" ON "rate_limits" USING btree ("window_start");