-- lock: CREATE TABLE and its FKs lock only the new (empty) table plus a brief SHARE ROW EXCLUSIVE on orders and staff_users; lock_timeout 5s.
-- duration: < 1 s (new table, no backfill).
-- safe-during-traffic: yes (additive; nothing reads or writes order_notes before the admin notes API ships).
-- rollback: forward-fix only (never edit once applied); a new reviewed migration is the only way to undo it.
-- Notes: MG-193. Staff-only internal notes, append-only (schema.md sections 3 and 12). The storefront never queries this table.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "order_notes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"staff_user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_notes_text_ck" CHECK (char_length("order_notes"."text") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "order_notes" ADD CONSTRAINT "order_notes_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_notes" ADD CONSTRAINT "order_notes_staff_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_notes_order_idx" ON "order_notes" USING btree ("order_id","created_at");
--> statement-breakpoint
CREATE TRIGGER order_notes_forbid_mutation BEFORE UPDATE OR DELETE ON order_notes
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER order_notes_forbid_truncate BEFORE TRUNCATE ON order_notes
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON order_notes FROM mg_app';
  END IF;
END
$$;
