-- lock: CREATE TABLE/INDEX on new empty tables lock nothing existing; ADD FOREIGN KEY takes SHARE ROW EXCLUSIVE on referenced tables (catalog, identity, inventory, locales) until commit, blocking their writes for milliseconds; lock_timeout 5s.
-- duration: < 1 s (new empty tables; the two inventory_movements FKs are NOT VALID, so no scan).
-- safe-during-traffic: yes (additive expand step; the previous app version does not touch these objects).
-- rollback: forward-fix only (never edit once applied). Redeploy the previous app; the new tables stay unused.
-- Notes: MG-169 (M5 cart, delivery, orders, reservations, payments, order access tokens).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "stock_reservations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"inventory_item_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "stock_reservations_order_item_uq" UNIQUE("order_id","inventory_item_id"),
	CONSTRAINT "stock_reservations_quantity_ck" CHECK ("stock_reservations"."quantity" BETWEEN 1 AND 10000),
	CONSTRAINT "stock_reservations_status_ck" CHECK ("stock_reservations"."status" IN ('active','converted','released')),
	CONSTRAINT "stock_reservations_resolved_ck" CHECK (("stock_reservations"."status" = 'active') = ("stock_reservations"."resolved_at" IS NULL)),
	CONSTRAINT "stock_reservations_expires_ck" CHECK ("stock_reservations"."expires_at" > "stock_reservations"."created_at")
);
--> statement-breakpoint
CREATE TABLE "delivery_method_translations" (
	"method_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"lead_time" text,
	CONSTRAINT "delivery_method_translations_pk" PRIMARY KEY("method_id","locale"),
	CONSTRAINT "delivery_method_translations_name_ck" CHECK (char_length("delivery_method_translations"."name") BETWEEN 1 AND 120),
	CONSTRAINT "delivery_method_translations_description_ck" CHECK (char_length("delivery_method_translations"."description") <= 1000),
	CONSTRAINT "delivery_method_translations_lead_time_ck" CHECK (char_length("delivery_method_translations"."lead_time") <= 120)
);
--> statement-breakpoint
CREATE TABLE "delivery_methods" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code" "citext" NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_methods_code_uq" UNIQUE("code"),
	CONSTRAINT "delivery_methods_id_type_uq" UNIQUE("id","type"),
	CONSTRAINT "delivery_methods_code_ck" CHECK (char_length("delivery_methods"."code") BETWEEN 1 AND 40),
	CONSTRAINT "delivery_methods_type_ck" CHECK ("delivery_methods"."type" IN ('courier','pickup')),
	CONSTRAINT "delivery_methods_status_ck" CHECK ("delivery_methods"."status" IN ('active','inactive'))
);
--> statement-breakpoint
CREATE TABLE "delivery_rates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"method_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"price_minor" "money_minor" NOT NULL,
	"free_over_minor" "money_minor",
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_rates_method_zone_uq" UNIQUE("method_id","zone_id")
);
--> statement-breakpoint
CREATE TABLE "delivery_zone_areas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"zone_id" uuid NOT NULL,
	"city" text NOT NULL,
	"district" text,
	CONSTRAINT "delivery_zone_areas_city_district_uq" UNIQUE NULLS NOT DISTINCT("city","district"),
	CONSTRAINT "delivery_zone_areas_city_ck" CHECK (char_length("delivery_zone_areas"."city") BETWEEN 1 AND 80),
	CONSTRAINT "delivery_zone_areas_district_ck" CHECK (char_length("delivery_zone_areas"."district") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "delivery_zone_translations" (
	"zone_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "delivery_zone_translations_pk" PRIMARY KEY("zone_id","locale"),
	CONSTRAINT "delivery_zone_translations_name_ck" CHECK (char_length("delivery_zone_translations"."name") BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "delivery_zones" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_zones_status_ck" CHECK ("delivery_zones"."status" IN ('active','inactive'))
);
--> statement-breakpoint
CREATE TABLE "pickup_point_translations" (
	"pickup_point_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"hours" text,
	CONSTRAINT "pickup_point_translations_pk" PRIMARY KEY("pickup_point_id","locale"),
	CONSTRAINT "pickup_point_translations_name_ck" CHECK (char_length("pickup_point_translations"."name") BETWEEN 1 AND 120),
	CONSTRAINT "pickup_point_translations_address_ck" CHECK (char_length("pickup_point_translations"."address") <= 300),
	CONSTRAINT "pickup_point_translations_hours_ck" CHECK (char_length("pickup_point_translations"."hours") <= 200),
	CONSTRAINT "pickup_point_translations_az_address_ck" CHECK ("pickup_point_translations"."locale" <> 'az' OR "pickup_point_translations"."address" IS NOT NULL),
	CONSTRAINT "pickup_point_translations_az_hours_ck" CHECK ("pickup_point_translations"."locale" <> 'az' OR "pickup_point_translations"."hours" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "pickup_points" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"method_id" uuid NOT NULL,
	"method_type" text GENERATED ALWAYS AS ('pickup'::text) STORED,
	"status" text DEFAULT 'active' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pickup_points_status_ck" CHECK ("pickup_points"."status" IN ('active','inactive'))
);
--> statement-breakpoint
CREATE TABLE "cart_line_children" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"cart_line_id" uuid NOT NULL,
	"line_type" text GENERATED ALWAYS AS ('custom_box'::text) STORED,
	"variant_id" uuid NOT NULL,
	"variant_kind" text GENERATED ALWAYS AS ('standard'::text) STORED,
	"quantity" integer NOT NULL,
	CONSTRAINT "cart_line_children_line_variant_uq" UNIQUE("cart_line_id","variant_id"),
	CONSTRAINT "cart_line_children_quantity_ck" CHECK ("cart_line_children"."quantity" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "cart_lines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"cart_id" uuid NOT NULL,
	"type" text NOT NULL,
	"variant_id" uuid,
	"packaging_option_id" uuid,
	"quantity" integer NOT NULL,
	"gift_message" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_lines_id_type_uq" UNIQUE("id","type"),
	CONSTRAINT "cart_lines_type_ck" CHECK ("cart_lines"."type" IN ('variant','custom_box')),
	CONSTRAINT "cart_lines_shape_ck" CHECK (("cart_lines"."type" = 'variant' AND "cart_lines"."variant_id" IS NOT NULL AND "cart_lines"."packaging_option_id" IS NULL)
        OR ("cart_lines"."type" = 'custom_box' AND "cart_lines"."variant_id" IS NULL AND "cart_lines"."packaging_option_id" IS NOT NULL)),
	CONSTRAINT "cart_lines_quantity_ck" CHECK ("cart_lines"."quantity" BETWEEN 1 AND 100),
	CONSTRAINT "cart_lines_gift_message_ck" CHECK (char_length("cart_lines"."gift_message") <= 200)
);
--> statement-breakpoint
CREATE TABLE "carts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"customer_id" uuid,
	"guest_token_hash" "bytea",
	"status" text DEFAULT 'active' NOT NULL,
	"coupon_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"converted_order_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "carts_guest_token_hash_uq" UNIQUE("guest_token_hash"),
	CONSTRAINT "carts_guest_token_hash_ck" CHECK (octet_length("carts"."guest_token_hash") = 32),
	CONSTRAINT "carts_one_owner_ck" CHECK (num_nonnulls("carts"."customer_id", "carts"."guest_token_hash") = 1),
	CONSTRAINT "carts_status_ck" CHECK ("carts"."status" IN ('active','converted'))
);
--> statement-breakpoint
CREATE TABLE "order_access_tokens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"origin" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_access_tokens_token_hash_uq" UNIQUE("token_hash"),
	CONSTRAINT "order_access_tokens_token_hash_ck" CHECK (octet_length("order_access_tokens"."token_hash") = 32),
	CONSTRAINT "order_access_tokens_origin_ck" CHECK ("order_access_tokens"."origin" IN ('checkout','lookup'))
);
--> statement-breakpoint
CREATE TABLE "order_addresses" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"recipient_name" text,
	"phone" text,
	"city" text,
	"district" text,
	"street_line" text,
	"building" text,
	"apartment" text,
	"notes" text,
	CONSTRAINT "order_addresses_recipient_name_ck" CHECK (char_length("order_addresses"."recipient_name") <= 120),
	CONSTRAINT "order_addresses_street_line_ck" CHECK (char_length("order_addresses"."street_line") <= 200),
	CONSTRAINT "order_addresses_notes_ck" CHECK (char_length("order_addresses"."notes") <= 300)
);
--> statement-breakpoint
CREATE TABLE "order_line_children" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_line_id" uuid NOT NULL,
	"variant_id" uuid,
	"name_snapshot" text NOT NULL,
	"sku_snapshot" text NOT NULL,
	"unit_price_minor" "money_minor" NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "order_line_children_name_ck" CHECK (char_length("order_line_children"."name_snapshot") <= 200),
	CONSTRAINT "order_line_children_sku_ck" CHECK (char_length("order_line_children"."sku_snapshot") <= 40),
	CONSTRAINT "order_line_children_quantity_ck" CHECK ("order_line_children"."quantity" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "order_lines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"type" text NOT NULL,
	"product_id" uuid,
	"variant_id" uuid,
	"packaging_option_id" uuid,
	"name_snapshot" text NOT NULL,
	"sku_snapshot" text NOT NULL,
	"unit_price_minor" "money_minor" NOT NULL,
	"quantity" integer NOT NULL,
	"line_discount_minor" "money_minor" DEFAULT 0 NOT NULL,
	"tax_minor" "money_minor" DEFAULT 0 NOT NULL,
	"line_total_minor" bigint GENERATED ALWAYS AS (unit_price_minor * quantity - line_discount_minor) STORED,
	"gift_message" text,
	"position" integer DEFAULT 0 NOT NULL,
	"age_restricted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "order_lines_type_ck" CHECK ("order_lines"."type" IN ('variant','custom_box','gift_box')),
	CONSTRAINT "order_lines_name_ck" CHECK (char_length("order_lines"."name_snapshot") <= 200),
	CONSTRAINT "order_lines_sku_ck" CHECK (char_length("order_lines"."sku_snapshot") <= 40),
	CONSTRAINT "order_lines_quantity_ck" CHECK ("order_lines"."quantity" BETWEEN 1 AND 100),
	CONSTRAINT "order_lines_discount_ck" CHECK ("order_lines"."line_discount_minor" <= "order_lines"."unit_price_minor" * "order_lines"."quantity"),
	CONSTRAINT "order_lines_gift_message_ck" CHECK (char_length("order_lines"."gift_message") <= 200)
);
--> statement-breakpoint
CREATE TABLE "order_status_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"customer_visible" boolean DEFAULT true NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_status_events_kind_ck" CHECK ("order_status_events"."kind" IN ('order','payment','delivery')),
	CONSTRAINT "order_status_events_actor_type_ck" CHECK ("order_status_events"."actor_type" IN ('customer','staff','system','provider')),
	CONSTRAINT "order_status_events_reason_ck" CHECK (char_length("order_status_events"."reason") <= 300)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"number" text NOT NULL,
	"customer_id" uuid,
	"cart_id" uuid,
	"contact_email" text,
	"contact_phone" text,
	"contact_name" text,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"payment_status" text NOT NULL,
	"delivery_status" text DEFAULT 'not_started' NOT NULL,
	"payment_method" text NOT NULL,
	"subtotal_minor" "money_minor" NOT NULL,
	"discount_minor" "money_minor" NOT NULL,
	"delivery_minor" "money_minor" NOT NULL,
	"tax_minor" "money_minor" NOT NULL,
	"total_minor" "money_minor" NOT NULL,
	"currency" char(3) DEFAULT 'AZN' NOT NULL,
	"promotion_id" uuid,
	"coupon_id" uuid,
	"promotion_name" text,
	"coupon_code" text,
	"is_test" boolean NOT NULL,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"expired_at" timestamp with time zone,
	"review_required_at" timestamp with time zone,
	"review_reason" text,
	"review_resolved_at" timestamp with time zone,
	"notes_customer" text,
	"terms_accepted_at" timestamp with time zone NOT NULL,
	"locale" text NOT NULL,
	"requires_age_check" boolean DEFAULT false NOT NULL,
	"age_attested_at" timestamp with time zone,
	"age_attestation_version" text,
	"anonymised_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_number_uq" UNIQUE("number"),
	CONSTRAINT "orders_number_ck" CHECK ("orders"."number" ~ '^[A-Z]{1,8}-[0-9]{4}-[0-9]{6,}$'),
	CONSTRAINT "orders_contact_ck" CHECK ("orders"."anonymised_at" IS NOT NULL OR ("orders"."contact_email" IS NOT NULL AND "orders"."contact_phone" IS NOT NULL AND "orders"."contact_name" IS NOT NULL)),
	CONSTRAINT "orders_contact_email_ck" CHECK (char_length("orders"."contact_email") <= 254),
	CONSTRAINT "orders_contact_name_ck" CHECK (char_length("orders"."contact_name") <= 120),
	CONSTRAINT "orders_status_ck" CHECK ("orders"."status" IN ('pending_payment','confirmed','processing','completed','expired','cancelled')),
	CONSTRAINT "orders_payment_status_ck" CHECK ("orders"."payment_status" IN ('initiated','pending','paid','failed','cancelled','expired','partially_refunded','refunded','failed_verification')),
	CONSTRAINT "orders_delivery_status_ck" CHECK ("orders"."delivery_status" IN ('not_started','preparing','out_for_delivery','delivered','failed_attempt','returned','ready_for_pickup')),
	CONSTRAINT "orders_payment_method_ck" CHECK ("orders"."payment_method" IN ('online','cash_on_delivery')),
	CONSTRAINT "orders_currency_ck" CHECK ("orders"."currency" = 'AZN'),
	CONSTRAINT "orders_totals_ck" CHECK ("orders"."total_minor" = "orders"."subtotal_minor" - "orders"."discount_minor" + "orders"."delivery_minor" AND "orders"."discount_minor" <= "orders"."subtotal_minor"),
	CONSTRAINT "orders_cancelled_at_ck" CHECK ("orders"."status" <> 'cancelled' OR "orders"."cancelled_at" IS NOT NULL),
	CONSTRAINT "orders_expired_at_ck" CHECK ("orders"."status" <> 'expired' OR "orders"."expired_at" IS NOT NULL),
	CONSTRAINT "orders_review_reason_ck" CHECK ("orders"."review_reason" IN ('late_payment','duplicate_payment')),
	CONSTRAINT "orders_review_pair_ck" CHECK (("orders"."review_required_at" IS NULL) = ("orders"."review_reason" IS NULL)),
	CONSTRAINT "orders_review_resolved_ck" CHECK ("orders"."review_resolved_at" IS NULL OR "orders"."review_required_at" IS NOT NULL),
	CONSTRAINT "orders_notes_customer_ck" CHECK (char_length("orders"."notes_customer") <= 500),
	CONSTRAINT "orders_age_attestation_version_ck" CHECK (char_length("orders"."age_attestation_version") BETWEEN 1 AND 40),
	CONSTRAINT "orders_age_attestation_ck" CHECK (NOT "orders"."requires_age_check" OR ("orders"."age_attested_at" IS NOT NULL AND "orders"."age_attestation_version" IS NOT NULL)),
	CONSTRAINT "orders_age_attestation_pair_ck" CHECK (("orders"."age_attested_at" IS NULL) = ("orders"."age_attestation_version" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "shipments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"delivery_method_id" uuid,
	"delivery_zone_id" uuid,
	"method_code" text NOT NULL,
	"method_name" text NOT NULL,
	"zone_name" text,
	"type" text NOT NULL,
	"price_minor" "money_minor" NOT NULL,
	"pickup_point_name" text,
	"pickup_point_address" text,
	"tracking_note" text,
	"status" text DEFAULT 'not_started' NOT NULL,
	"preparing_at" timestamp with time zone,
	"out_for_delivery_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"age_checked_at" timestamp with time zone,
	"age_checked_by_staff_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipments_order_id_uq" UNIQUE("order_id"),
	CONSTRAINT "shipments_type_ck" CHECK ("shipments"."type" IN ('courier','pickup')),
	CONSTRAINT "shipments_status_ck" CHECK ("shipments"."status" IN ('not_started','preparing','out_for_delivery','delivered','failed_attempt','returned','ready_for_pickup')),
	CONSTRAINT "shipments_pickup_ck" CHECK (("shipments"."type" = 'pickup') = ("shipments"."pickup_point_name" IS NOT NULL)),
	CONSTRAINT "shipments_tracking_note_ck" CHECK (char_length("shipments"."tracking_note") <= 500),
	CONSTRAINT "shipments_age_check_pair_ck" CHECK (("shipments"."age_checked_at" IS NULL) = ("shipments"."age_checked_by_staff_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "status_transitions" (
	"machine" text NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	CONSTRAINT "status_transitions_pk" PRIMARY KEY("machine","from_status","to_status"),
	CONSTRAINT "status_transitions_machine_ck" CHECK ("status_transitions"."machine" IN ('order','payment','delivery'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"method" text NOT NULL,
	"provider_ref" text,
	"provider_idempotency_key" uuid DEFAULT uuidv7() NOT NULL,
	"amount_minor" "money_minor" NOT NULL,
	"currency" char(3) DEFAULT 'AZN' NOT NULL,
	"status" text DEFAULT 'initiated' NOT NULL,
	"is_test" boolean NOT NULL,
	"verified_amount_minor" "money_minor",
	"paid_at" timestamp with time zone,
	"refunded_minor" "money_minor" DEFAULT 0 NOT NULL,
	"failure_reason" text,
	"last_event_at" timestamp with time zone,
	"initiated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_provider_idempotency_key_uq" UNIQUE("provider_idempotency_key"),
	CONSTRAINT "payments_provider_ck" CHECK ("payments"."provider" ~ '^[a-z][a-z0-9_]{1,30}$'),
	CONSTRAINT "payments_method_ck" CHECK ("payments"."method" IN ('online','cash_on_delivery')),
	CONSTRAINT "payments_amount_ck" CHECK ("payments"."amount_minor" > 0),
	CONSTRAINT "payments_currency_ck" CHECK ("payments"."currency" = 'AZN'),
	CONSTRAINT "payments_status_ck" CHECK ("payments"."status" IN ('initiated','pending','paid','failed','cancelled','expired','partially_refunded','refunded','failed_verification')),
	CONSTRAINT "payments_sandbox_is_test_ck" CHECK ("payments"."provider" <> 'sandbox' OR "payments"."is_test"),
	CONSTRAINT "payments_refunded_le_amount_ck" CHECK ("payments"."refunded_minor" <= "payments"."amount_minor"),
	CONSTRAINT "payments_failure_reason_ck" CHECK (char_length("payments"."failure_reason") <= 300),
	CONSTRAINT "payments_paid_requires_verification_ck" CHECK ("payments"."status" NOT IN ('paid','partially_refunded','refunded') OR ("payments"."paid_at" IS NOT NULL AND COALESCE("payments"."verified_amount_minor" = "payments"."amount_minor", false))),
	CONSTRAINT "payments_partially_refunded_ck" CHECK ("payments"."status" <> 'partially_refunded' OR ("payments"."refunded_minor" > 0 AND "payments"."refunded_minor" < "payments"."amount_minor")),
	CONSTRAINT "payments_refunded_ck" CHECK ("payments"."status" <> 'refunded' OR "payments"."refunded_minor" = "payments"."amount_minor")
);
--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_item_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_method_translations" ADD CONSTRAINT "delivery_method_translations_method_id_fk" FOREIGN KEY ("method_id") REFERENCES "public"."delivery_methods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_method_translations" ADD CONSTRAINT "delivery_method_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_rates" ADD CONSTRAINT "delivery_rates_method_id_fk" FOREIGN KEY ("method_id") REFERENCES "public"."delivery_methods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_rates" ADD CONSTRAINT "delivery_rates_zone_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zone_areas" ADD CONSTRAINT "delivery_zone_areas_zone_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zone_translations" ADD CONSTRAINT "delivery_zone_translations_zone_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zone_translations" ADD CONSTRAINT "delivery_zone_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickup_point_translations" ADD CONSTRAINT "pickup_point_translations_pickup_point_id_fk" FOREIGN KEY ("pickup_point_id") REFERENCES "public"."pickup_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickup_point_translations" ADD CONSTRAINT "pickup_point_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickup_points" ADD CONSTRAINT "pickup_points_method_fk" FOREIGN KEY ("method_id","method_type") REFERENCES "public"."delivery_methods"("id","type") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_line_children" ADD CONSTRAINT "cart_line_children_line_fk" FOREIGN KEY ("cart_line_id","line_type") REFERENCES "public"."cart_lines"("id","type") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_line_children" ADD CONSTRAINT "cart_line_children_variant_fk" FOREIGN KEY ("variant_id","variant_kind") REFERENCES "public"."product_variants"("id","product_kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_lines" ADD CONSTRAINT "cart_lines_cart_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_lines" ADD CONSTRAINT "cart_lines_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_lines" ADD CONSTRAINT "cart_lines_packaging_option_id_fk" FOREIGN KEY ("packaging_option_id") REFERENCES "public"."packaging_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_converted_order_id_fk" FOREIGN KEY ("converted_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_access_tokens" ADD CONSTRAINT "order_access_tokens_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_addresses" ADD CONSTRAINT "order_addresses_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_line_children" ADD CONSTRAINT "order_line_children_order_line_id_fk" FOREIGN KEY ("order_line_id") REFERENCES "public"."order_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_line_children" ADD CONSTRAINT "order_line_children_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_packaging_option_id_fk" FOREIGN KEY ("packaging_option_id") REFERENCES "public"."packaging_options"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_cart_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_delivery_method_id_fk" FOREIGN KEY ("delivery_method_id") REFERENCES "public"."delivery_methods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_delivery_zone_id_fk" FOREIGN KEY ("delivery_zone_id") REFERENCES "public"."delivery_zones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_age_checked_by_staff_id_fk" FOREIGN KEY ("age_checked_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_reservations_expiry_idx" ON "stock_reservations" USING btree ("expires_at") WHERE "stock_reservations"."status" = 'active';--> statement-breakpoint
CREATE INDEX "stock_reservations_item_idx" ON "stock_reservations" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "delivery_method_translations_locale_idx" ON "delivery_method_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "delivery_rates_zone_idx" ON "delivery_rates" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "delivery_zone_areas_zone_idx" ON "delivery_zone_areas" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "delivery_zone_translations_locale_idx" ON "delivery_zone_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "pickup_point_translations_locale_idx" ON "pickup_point_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "pickup_points_method_idx" ON "pickup_points" USING btree ("method_id");--> statement-breakpoint
CREATE INDEX "cart_line_children_variant_idx" ON "cart_line_children" USING btree ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cart_lines_cart_variant_uq" ON "cart_lines" USING btree ("cart_id","variant_id") WHERE "cart_lines"."type" = 'variant';--> statement-breakpoint
CREATE INDEX "cart_lines_cart_idx" ON "cart_lines" USING btree ("cart_id","position");--> statement-breakpoint
CREATE INDEX "cart_lines_variant_idx" ON "cart_lines" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "cart_lines_packaging_idx" ON "cart_lines" USING btree ("packaging_option_id") WHERE "cart_lines"."packaging_option_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "carts_one_active_per_customer_uq" ON "carts" USING btree ("customer_id") WHERE "carts"."status" = 'active' AND "carts"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "carts_expires_idx" ON "carts" USING btree ("expires_at") WHERE "carts"."status" = 'active';--> statement-breakpoint
CREATE INDEX "carts_customer_idx" ON "carts" USING btree ("customer_id") WHERE "carts"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "carts_converted_order_idx" ON "carts" USING btree ("converted_order_id") WHERE "carts"."converted_order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_access_tokens_order_idx" ON "order_access_tokens" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_access_tokens_expires_idx" ON "order_access_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "order_line_children_line_idx" ON "order_line_children" USING btree ("order_line_id");--> statement-breakpoint
CREATE INDEX "order_line_children_variant_idx" ON "order_line_children" USING btree ("variant_id") WHERE "order_line_children"."variant_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_lines_order_idx" ON "order_lines" USING btree ("order_id","position");--> statement-breakpoint
CREATE INDEX "order_lines_product_idx" ON "order_lines" USING btree ("product_id","order_id") WHERE "order_lines"."product_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_lines_variant_idx" ON "order_lines" USING btree ("variant_id") WHERE "order_lines"."variant_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_lines_packaging_idx" ON "order_lines" USING btree ("packaging_option_id") WHERE "order_lines"."packaging_option_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_status_events_order_idx" ON "order_status_events" USING btree ("order_id","at","id");--> statement-breakpoint
CREATE INDEX "orders_customer_placed_idx" ON "orders" USING btree ("customer_id","placed_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "orders"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_review_open_idx" ON "orders" USING btree ("review_required_at") WHERE "orders"."review_required_at" IS NOT NULL AND "orders"."review_resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "orders_cart_idx" ON "orders" USING btree ("cart_id") WHERE "orders"."cart_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_locale_idx" ON "orders" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "shipments_method_idx" ON "shipments" USING btree ("delivery_method_id");--> statement-breakpoint
CREATE INDEX "shipments_zone_idx" ON "shipments" USING btree ("delivery_zone_id");--> statement-breakpoint
CREATE INDEX "shipments_age_checked_by_idx" ON "shipments" USING btree ("age_checked_by_staff_id") WHERE "shipments"."age_checked_by_staff_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_ref_uq" ON "payments" USING btree ("provider","provider_ref") WHERE "payments"."provider_ref" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_open_per_order_uq" ON "payments" USING btree ("order_id") WHERE "payments"."status" IN ('initiated','pending');--> statement-breakpoint
CREATE INDEX "payments_pending_idx" ON "payments" USING btree ("initiated_at") WHERE "payments"."status" IN ('initiated','pending');--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments" USING btree ("order_id","initiated_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_reservation_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."stock_reservations"("id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action NOT VALID;
