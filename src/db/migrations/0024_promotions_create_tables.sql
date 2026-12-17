-- lock: new tables are private; ADD FOREIGN KEY on orders and carts takes SHARE ROW EXCLUSIVE and scans the table once to validate (promotion_id/coupon_id are all NULL today); lock_timeout 5s.
-- duration: < 1 s at pre-launch volumes; the validation scan is linear in orders/carts rows.
-- safe-during-traffic: yes at current size (additive; no reader or writer uses the new FKs before M8 services ship).
-- rollback: forward-fix only (never edit once applied); a new reviewed migration drops the FKs then the tables. Restore: tables are empty at apply time, so a backup restore loses no promotion data.
-- Notes: MG-206. M8 promotions, targets, coupons, redemptions; adds deferred FKs. Default privileges give mg_app DML; mg_analytics gets nothing (no code values).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"code" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"usage_limit_total" integer,
	"usage_limit_per_customer" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_uq" UNIQUE("code"),
	CONSTRAINT "coupons_code_ck" CHECK ("coupons"."code" = upper(btrim("coupons"."code")) AND "coupons"."code" ~ '^[A-Z0-9_-]{3,40}$'),
	CONSTRAINT "coupons_status_ck" CHECK ("coupons"."status" IN ('active','disabled')),
	CONSTRAINT "coupons_usage_limit_total_ck" CHECK ("coupons"."usage_limit_total" IS NULL OR "coupons"."usage_limit_total" > 0),
	CONSTRAINT "coupons_usage_limit_per_customer_ck" CHECK ("coupons"."usage_limit_per_customer" IS NULL OR "coupons"."usage_limit_per_customer" > 0)
);
--> statement-breakpoint
CREATE TABLE "promotion_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"coupon_id" uuid,
	"order_id" uuid NOT NULL,
	"customer_id" uuid,
	"state" text DEFAULT 'reserved' NOT NULL,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"counted_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	CONSTRAINT "promotion_redemptions_order_id_uq" UNIQUE("order_id"),
	CONSTRAINT "promotion_redemptions_state_ck" CHECK ("promotion_redemptions"."state" IN ('reserved','counted','released')),
	CONSTRAINT "promotion_redemptions_state_ts_ck" CHECK (("promotion_redemptions"."state" <> 'counted' OR "promotion_redemptions"."counted_at" IS NOT NULL)
        AND ("promotion_redemptions"."state" <> 'released' OR "promotion_redemptions"."released_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "promotion_targets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotion_targets_one_target_ck" CHECK (("promotion_targets"."product_id" IS NOT NULL) <> ("promotion_targets"."category_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "promotions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"value" integer,
	"min_order_minor" "money_minor" DEFAULT 0 NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_automatic" boolean DEFAULT false NOT NULL,
	"usage_limit_total" integer,
	"usage_limit_per_customer" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_staff_id" uuid,
	"updated_by_staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotions_name_ck" CHECK (char_length("promotions"."name") BETWEEN 1 AND 120),
	CONSTRAINT "promotions_kind_ck" CHECK ("promotions"."kind" IN ('order_percent','order_fixed','product_percent','product_fixed','free_delivery')),
	CONSTRAINT "promotions_status_ck" CHECK ("promotions"."status" IN ('draft','active','archived')),
	CONSTRAINT "promotions_value_ck" CHECK (coalesce(
        ("promotions"."kind" IN ('order_percent','product_percent') AND "promotions"."value" BETWEEN 1 AND 10000)
        OR ("promotions"."kind" IN ('order_fixed','product_fixed') AND "promotions"."value" > 0)
        OR ("promotions"."kind" = 'free_delivery' AND "promotions"."value" IS NULL), false)),
	CONSTRAINT "promotions_period_ck" CHECK ("promotions"."ends_at" IS NULL OR "promotions"."ends_at" > "promotions"."starts_at"),
	CONSTRAINT "promotions_usage_limit_total_ck" CHECK ("promotions"."usage_limit_total" IS NULL OR "promotions"."usage_limit_total" > 0),
	CONSTRAINT "promotions_usage_limit_per_customer_ck" CHECK ("promotions"."usage_limit_per_customer" IS NULL OR "promotions"."usage_limit_per_customer" > 0)
);
--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_promotion_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_promotion_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_coupon_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_redemptions" ADD CONSTRAINT "promotion_redemptions_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_promotion_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_created_by_staff_id_fk" FOREIGN KEY ("created_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_updated_by_staff_id_fk" FOREIGN KEY ("updated_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coupons_promotion_id_idx" ON "coupons" USING btree ("promotion_id");--> statement-breakpoint
CREATE INDEX "promotion_redemptions_promotion_state_idx" ON "promotion_redemptions" USING btree ("promotion_id","state");--> statement-breakpoint
CREATE INDEX "promotion_redemptions_customer_idx" ON "promotion_redemptions" USING btree ("promotion_id","customer_id") WHERE "promotion_redemptions"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "promotion_redemptions_coupon_idx" ON "promotion_redemptions" USING btree ("coupon_id","state") WHERE "promotion_redemptions"."coupon_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_product_uq" ON "promotion_targets" USING btree ("promotion_id","product_id") WHERE "promotion_targets"."product_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_category_uq" ON "promotion_targets" USING btree ("promotion_id","category_id") WHERE "promotion_targets"."category_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "promotion_targets_product_idx" ON "promotion_targets" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "promotion_targets_category_idx" ON "promotion_targets" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "promotions_automatic_active_idx" ON "promotions" USING btree ("starts_at") WHERE "promotions"."status" = 'active' AND "promotions"."is_automatic";--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE restrict ON UPDATE no action;