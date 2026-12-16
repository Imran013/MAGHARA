-- lock: new empty tables and indexes lock nothing existing; ADD FOREIGN KEY takes SHARE ROW EXCLUSIVE on payments, orders, staff_users until commit (reads continue, writes wait for milliseconds); lock_timeout 5s.
-- duration: < 1 s (new empty tables, no scan).
-- safe-during-traffic: yes (additive expand step; the previous app version does not touch these objects).
-- rollback: forward-fix only (never edit once applied). Redeploy the previous app; the new tables stay unused.
-- Notes: MG-176 (M6 payment_events and refunds). Triggers and grants are in 0018.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"payment_id" uuid,
	"provider" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"type" text NOT NULL,
	"amount_minor" "money_minor",
	"currency" char(3),
	"occurred_at" timestamp with time zone,
	"payload_redacted" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"outcome" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	CONSTRAINT "payment_events_provider_event_uq" UNIQUE("provider","provider_event_id"),
	CONSTRAINT "payment_events_provider_event_id_ck" CHECK (char_length("payment_events"."provider_event_id") BETWEEN 1 AND 200),
	CONSTRAINT "payment_events_type_ck" CHECK ("payment_events"."type" IN ('authorized','paid','failed','cancelled','refunded','status_query')),
	CONSTRAINT "payment_events_payload_ck" CHECK (octet_length("payment_events"."payload_redacted"::text) <= 65536),
	CONSTRAINT "payment_events_outcome_ck" CHECK ("payment_events"."outcome" IN ('applied','duplicate_state','stale','amount_mismatch','unknown_payment','late_success','error')),
	CONSTRAINT "payment_events_processed_ck" CHECK (("payment_events"."processed_at" IS NULL) = ("payment_events"."outcome" IS NULL)),
	CONSTRAINT "payment_events_attempts_ck" CHECK ("payment_events"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"payment_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"amount_minor" "money_minor" NOT NULL,
	"reason" text NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"staff_user_id" uuid NOT NULL,
	"provider_ref" text,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "refunds_idempotency_key_uq" UNIQUE("idempotency_key"),
	CONSTRAINT "refunds_amount_ck" CHECK ("refunds"."amount_minor" > 0),
	CONSTRAINT "refunds_reason_ck" CHECK (char_length("refunds"."reason") <= 300),
	CONSTRAINT "refunds_mode_ck" CHECK ("refunds"."mode" IN ('provider','manual')),
	CONSTRAINT "refunds_status_ck" CHECK ("refunds"."status" IN ('pending','succeeded','failed'))
);
--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_staff_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_events_unprocessed_idx" ON "payment_events" USING btree ("received_at") WHERE "payment_events"."processed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "payment_events_payment_idx" ON "payment_events" USING btree ("payment_id","received_at");--> statement-breakpoint
CREATE INDEX "refunds_payment_idx" ON "refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("order_id");