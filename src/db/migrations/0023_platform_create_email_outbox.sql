-- lock: CREATE TABLE and its FKs lock only the new (empty) table plus a brief SHARE ROW EXCLUSIVE on orders and locales; lock_timeout 5s.
-- duration: < 1 s (new table, no backfill).
-- safe-during-traffic: yes (additive; nothing reads or writes email_outbox before the S7.7 worker ships).
-- rollback: forward-fix only (never edit once applied); a new reviewed migration is the only way to undo it.
-- Notes: MG-202. Transactional email queue. mg_app keeps default DML (worker updates status/attempts); to_email is nullable for erasure.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "email_outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"template" text NOT NULL,
	"order_id" uuid NOT NULL,
	"to_email" text,
	"locale" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "email_outbox_dedupe_key_uq" UNIQUE("dedupe_key"),
	CONSTRAINT "email_outbox_template_ck" CHECK ("email_outbox"."template" IN ('order_received','payment_confirmed','payment_failed','order_shipped','order_delivered','order_cancelled','order_refunded')),
	CONSTRAINT "email_outbox_status_ck" CHECK ("email_outbox"."status" IN ('pending','sent','failed')),
	CONSTRAINT "email_outbox_to_email_ck" CHECK ("email_outbox"."to_email" IS NULL OR char_length("email_outbox"."to_email") <= 254),
	CONSTRAINT "email_outbox_pending_to_email_ck" CHECK ("email_outbox"."status" <> 'pending' OR "email_outbox"."to_email" IS NOT NULL),
	CONSTRAINT "email_outbox_attempts_ck" CHECK ("email_outbox"."attempts" >= 0),
	CONSTRAINT "email_outbox_last_error_code_ck" CHECK ("email_outbox"."last_error_code" IS NULL OR char_length("email_outbox"."last_error_code") BETWEEN 1 AND 60)
);
--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_outbox_pending_idx" ON "email_outbox" USING btree ("status","next_attempt_at") WHERE "email_outbox"."status" = 'pending';
