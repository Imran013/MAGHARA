-- lock: CREATE TABLE/INDEX on brand-new empty tables take no lock on existing relations; ADD FOREIGN KEY on the new tables to categories, brands, attributes, attribute_options, media_assets, locales, staff_users takes SHARE ROW EXCLUSIVE on those (small) tables for milliseconds; the two ALTER TABLE ... ADD FOREIGN KEY on slug_redirects / slug_registry (empty) take SHARE ROW EXCLUSIVE on them and on products (empty).
-- duration: < 1 s (all tables are new and empty; no rewrite).
-- safe-during-traffic: yes (additive expand step; nothing reads or writes the new tables yet).
-- rollback: forward-fix only (never edit once applied); the tables are empty until M2 code ships, so a mistake is corrected by a new migration.
-- Notes: MG-092 (M2 DB part 2). Closes the MG-084 carry-over: slug_registry.product_id / slug_redirects.product_id now have FKs to products (page_id FKs wait for M9). Triggers, deferrable FKs, views and the append-only ledger triggers are in 0010.
CREATE TABLE "product_attribute_value_texts" (
	"value_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"text" text NOT NULL,
	CONSTRAINT "product_attribute_value_texts_pk" PRIMARY KEY("value_id","locale"),
	CONSTRAINT "product_attribute_value_texts_text_ck" CHECK (char_length("product_attribute_value_texts"."text") BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE TABLE "product_attribute_values" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid,
	"attribute_id" uuid NOT NULL,
	"attribute_type" text NOT NULL,
	"attribute_is_variant_axis" boolean NOT NULL,
	"option_id" uuid,
	"value_number" numeric(18, 4),
	"value_boolean" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_attribute_values_axis_ck" CHECK ("product_attribute_values"."attribute_is_variant_axis" = ("product_attribute_values"."variant_id" IS NOT NULL)),
	CONSTRAINT "product_attribute_values_option_ck" CHECK (("product_attribute_values"."attribute_type" IN ('single_select','multi_select')) = ("product_attribute_values"."option_id" IS NOT NULL)),
	CONSTRAINT "product_attribute_values_number_ck" CHECK (("product_attribute_values"."attribute_type" = 'number') = ("product_attribute_values"."value_number" IS NOT NULL)),
	CONSTRAINT "product_attribute_values_boolean_ck" CHECK (("product_attribute_values"."attribute_type" = 'boolean') = ("product_attribute_values"."value_boolean" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "product_categories" (
	"product_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "product_categories_pk" PRIMARY KEY("product_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "product_media" (
	"product_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_media_pk" PRIMARY KEY("product_id","media_id")
);
--> statement-breakpoint
CREATE TABLE "product_translations" (
	"product_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"seo_title" text,
	"seo_description" text,
	"search_name" text DEFAULT '' NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, search_text)) STORED,
	"slug_entity_type" text GENERATED ALWAYS AS ('product'::text) STORED NOT NULL,
	CONSTRAINT "product_translations_pk" PRIMARY KEY("product_id","locale"),
	CONSTRAINT "product_translations_locale_slug_uq" UNIQUE("locale","slug"),
	CONSTRAINT "product_translations_slug_ck" CHECK ("product_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("product_translations"."slug") <= 80),
	CONSTRAINT "product_translations_name_ck" CHECK (char_length("product_translations"."name") BETWEEN 1 AND 160),
	CONSTRAINT "product_translations_description_ck" CHECK (char_length("product_translations"."description") <= 10000),
	CONSTRAINT "product_translations_seo_title_ck" CHECK (char_length("product_translations"."seo_title") <= 70),
	CONSTRAINT "product_translations_seo_description_ck" CHECK (char_length("product_translations"."seo_description") <= 200)
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"product_kind" text NOT NULL,
	"sku" "citext" NOT NULL,
	"price_minor" "money_minor" NOT NULL,
	"compare_at_minor" "money_minor",
	"weight_g" integer,
	"position" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variants_sku_uq" UNIQUE("sku"),
	CONSTRAINT "product_variants_id_kind_uq" UNIQUE("id","product_kind"),
	CONSTRAINT "product_variants_id_product_uq" UNIQUE("id","product_id"),
	CONSTRAINT "product_variants_sku_ck" CHECK ("product_variants"."sku" ~ '^[A-Za-z0-9._-]{2,40}$'),
	CONSTRAINT "product_variants_compare_at_ck" CHECK ("product_variants"."compare_at_minor" IS NULL OR "product_variants"."compare_at_minor" > "product_variants"."price_minor"),
	CONSTRAINT "product_variants_weight_ck" CHECK ("product_variants"."weight_g" BETWEEN 0 AND 100000),
	CONSTRAINT "product_variants_status_ck" CHECK ("product_variants"."status" IN ('active','inactive'))
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"primary_category_id" uuid,
	"box_eligible" boolean DEFAULT false NOT NULL,
	"sold_separately" boolean DEFAULT true NOT NULL,
	"brand_id" uuid,
	"featured" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"price_from_minor" "money_minor",
	"price_to_minor" "money_minor",
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_id_kind_uq" UNIQUE("id","kind"),
	CONSTRAINT "products_kind_ck" CHECK ("products"."kind" IN ('standard','gift_box')),
	CONSTRAINT "products_status_ck" CHECK ("products"."status" IN ('draft','published','archived')),
	CONSTRAINT "products_primary_category_ck" CHECK ("products"."status" = 'draft' OR "products"."primary_category_id" IS NOT NULL),
	CONSTRAINT "products_box_eligible_ck" CHECK (NOT "products"."box_eligible" OR "products"."kind" = 'standard'),
	CONSTRAINT "products_sold_separately_or_box_eligible_ck" CHECK ("products"."sold_separately" OR "products"."box_eligible"),
	CONSTRAINT "products_gift_box_sold_separately_ck" CHECK ("products"."kind" <> 'gift_box' OR "products"."sold_separately"),
	CONSTRAINT "products_published_at_ck" CHECK (("products"."status" = 'published') = ("products"."published_at" IS NOT NULL) OR "products"."status" = 'archived'),
	CONSTRAINT "products_price_range_ck" CHECK ("products"."price_to_minor" >= "products"."price_from_minor")
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"variant_id" uuid,
	"variant_kind" text GENERATED ALWAYS AS (CASE WHEN variant_id IS NOT NULL THEN 'standard' END) STORED,
	"packaging_option_id" uuid,
	"on_hand" integer NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	"available" integer GENERATED ALWAYS AS (on_hand - reserved) STORED,
	"low_stock_threshold" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_items_variant_id_uq" UNIQUE("variant_id"),
	CONSTRAINT "inventory_items_packaging_option_id_uq" UNIQUE("packaging_option_id"),
	CONSTRAINT "inventory_items_on_hand_ck" CHECK ("inventory_items"."on_hand" >= 0),
	CONSTRAINT "inventory_items_reserved_ck" CHECK ("inventory_items"."reserved" >= 0),
	CONSTRAINT "inventory_items_low_stock_threshold_ck" CHECK ("inventory_items"."low_stock_threshold" >= 0),
	CONSTRAINT "inventory_items_one_target_ck" CHECK (num_nonnulls("inventory_items"."variant_id", "inventory_items"."packaging_option_id") = 1),
	CONSTRAINT "inventory_items_reserved_le_on_hand_ck" CHECK ("inventory_items"."reserved" <= "inventory_items"."on_hand")
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"inventory_item_id" uuid NOT NULL,
	"type" text NOT NULL,
	"delta_on_hand" integer NOT NULL,
	"delta_reserved" integer NOT NULL,
	"on_hand_after" integer NOT NULL,
	"reserved_after" integer NOT NULL,
	"reason" text,
	"reservation_id" uuid,
	"order_id" uuid,
	"staff_user_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_type_ck" CHECK ("inventory_movements"."type" IN ('adjustment','reservation','release','sale','return')),
	CONSTRAINT "inventory_movements_type_shape_ck" CHECK (("inventory_movements"."type" = 'adjustment' AND "inventory_movements"."delta_reserved" = 0 AND "inventory_movements"."delta_on_hand" <> 0)
        OR ("inventory_movements"."type" = 'reservation' AND "inventory_movements"."delta_on_hand" = 0 AND "inventory_movements"."delta_reserved" > 0)
        OR ("inventory_movements"."type" = 'release' AND "inventory_movements"."delta_on_hand" = 0 AND "inventory_movements"."delta_reserved" < 0)
        OR ("inventory_movements"."type" = 'sale' AND "inventory_movements"."delta_on_hand" < 0 AND "inventory_movements"."delta_reserved" = "inventory_movements"."delta_on_hand")
        OR ("inventory_movements"."type" = 'return' AND "inventory_movements"."delta_reserved" = 0 AND "inventory_movements"."delta_on_hand" > 0)),
	CONSTRAINT "inventory_movements_after_ck" CHECK ("inventory_movements"."on_hand_after" >= 0 AND "inventory_movements"."reserved_after" >= 0 AND "inventory_movements"."reserved_after" <= "inventory_movements"."on_hand_after"),
	CONSTRAINT "inventory_movements_reason_ck" CHECK (char_length("inventory_movements"."reason") <= 300),
	CONSTRAINT "inventory_movements_adjustment_reason_ck" CHECK ("inventory_movements"."type" <> 'adjustment' OR ("inventory_movements"."reason" IS NOT NULL AND char_length("inventory_movements"."reason") >= 3))
);
--> statement-breakpoint
ALTER TABLE "product_attribute_value_texts" ADD CONSTRAINT "product_attribute_value_texts_value_id_fk" FOREIGN KEY ("value_id") REFERENCES "public"."product_attribute_values"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_attribute_value_texts" ADD CONSTRAINT "product_attribute_value_texts_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_variant_fk" FOREIGN KEY ("variant_id","product_id") REFERENCES "public"."product_variants"("id","product_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_attribute_fk" FOREIGN KEY ("attribute_id","attribute_type","attribute_is_variant_axis") REFERENCES "public"."attributes"("id","type","is_variant_axis") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_option_fk" FOREIGN KEY ("option_id","attribute_id") REFERENCES "public"."attribute_options"("id","attribute_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_translations" ADD CONSTRAINT "product_translations_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_translations" ADD CONSTRAINT "product_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_kind_fk" FOREIGN KEY ("product_id","product_kind") REFERENCES "public"."products"("id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_primary_category_id_fk" FOREIGN KEY ("primary_category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_brand_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_variant_fk" FOREIGN KEY ("variant_id","variant_kind") REFERENCES "public"."product_variants"("id","product_kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_item_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_staff_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_attribute_value_texts_locale_idx" ON "product_attribute_value_texts" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "pav_attr_option_idx" ON "product_attribute_values" USING btree ("attribute_id","option_id","product_id");--> statement-breakpoint
CREATE INDEX "pav_attr_number_idx" ON "product_attribute_values" USING btree ("attribute_id","value_number","product_id") WHERE "product_attribute_values"."value_number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pav_attr_bool_idx" ON "product_attribute_values" USING btree ("attribute_id","value_boolean","product_id") WHERE "product_attribute_values"."value_boolean" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pav_product_attribute_idx" ON "product_attribute_values" USING btree ("product_id","attribute_id");--> statement-breakpoint
CREATE INDEX "pav_variant_idx" ON "product_attribute_values" USING btree ("variant_id") WHERE "product_attribute_values"."variant_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pav_option_idx" ON "product_attribute_values" USING btree ("option_id","attribute_id") WHERE "product_attribute_values"."option_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "product_categories_category_idx" ON "product_categories" USING btree ("category_id","product_id");--> statement-breakpoint
CREATE INDEX "product_media_product_position_idx" ON "product_media" USING btree ("product_id","position");--> statement-breakpoint
CREATE INDEX "product_media_media_idx" ON "product_media" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "product_translations_locale_idx" ON "product_translations" USING btree ("locale");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_gift_box_single_uq" ON "product_variants" USING btree ("product_id") WHERE "product_variants"."product_kind" = 'gift_box';--> statement-breakpoint
CREATE INDEX "product_variants_product_idx" ON "product_variants" USING btree ("product_id","position");--> statement-breakpoint
CREATE INDEX "product_variants_sku_prefix_idx" ON "product_variants" USING btree (lower("sku"::text) text_pattern_ops);--> statement-breakpoint
CREATE INDEX "products_published_idx" ON "products" USING btree ("published_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "products"."status" = 'published';--> statement-breakpoint
CREATE INDEX "products_kind_price_idx" ON "products" USING btree ("kind","price_from_minor","id") WHERE "products"."status" = 'published';--> statement-breakpoint
CREATE INDEX "products_kind_published_idx" ON "products" USING btree ("kind","published_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "products"."status" = 'published';--> statement-breakpoint
CREATE INDEX "products_box_eligible_idx" ON "products" USING btree ("published_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "products"."status" = 'published' AND "products"."box_eligible";--> statement-breakpoint
CREATE INDEX "products_brand_idx" ON "products" USING btree ("brand_id") WHERE "products"."brand_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "products_status_updated_idx" ON "products" USING btree ("status","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "products_primary_category_idx" ON "products" USING btree ("primary_category_id") WHERE "products"."primary_category_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inventory_items_available_idx" ON "inventory_items" USING btree ("variant_id") WHERE "inventory_items"."available" > 0;--> statement-breakpoint
CREATE INDEX "inventory_items_low_idx" ON "inventory_items" USING btree ("available");--> statement-breakpoint
CREATE INDEX "inventory_movements_item_idx" ON "inventory_movements" USING btree ("inventory_item_id","at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "inventory_movements_staff_idx" ON "inventory_movements" USING btree ("staff_user_id") WHERE "inventory_movements"."staff_user_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_registry" ADD CONSTRAINT "slug_registry_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "slug_redirects_product_idx" ON "slug_redirects" USING btree ("product_id") WHERE "slug_redirects"."product_id" IS NOT NULL;