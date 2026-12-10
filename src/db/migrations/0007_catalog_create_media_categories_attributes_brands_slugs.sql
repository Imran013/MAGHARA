-- lock: CREATE TABLE/INDEX on brand-new empty tables take no lock on existing relations; ADD FOREIGN KEY on the new tables to locales / staff_users takes SHARE ROW EXCLUSIVE on those (tiny) tables for milliseconds.
-- duration: < 1 s (all tables are new and empty; no rewrite).
-- safe-during-traffic: yes (additive expand step; nothing reads or writes the new tables yet).
-- rollback: forward-fix only (never edit once applied); the tables are empty until M2 code ships, so a mistake is corrected by a new migration.
-- Notes: MG-084 (M2 DB part 1). slug_registry.product_id / slug_redirects.product_id carry no FK yet (TODO MG-085: products); page_id FKs wait for M9.
CREATE TABLE "media_asset_translations" (
	"asset_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"alt" text,
	CONSTRAINT "media_asset_translations_pk" PRIMARY KEY("asset_id","locale"),
	CONSTRAINT "media_asset_translations_alt_ck" CHECK (char_length("media_asset_translations"."alt") BETWEEN 1 AND 300),
	CONSTRAINT "media_asset_translations_az_alt_ck" CHECK ("media_asset_translations"."locale" <> 'az' OR "media_asset_translations"."alt" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mime" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" "bytea" NOT NULL,
	"uploaded_by_staff_id" uuid,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_mime_ck" CHECK ("media_assets"."mime" IN ('image/jpeg','image/png','image/webp')),
	CONSTRAINT "media_assets_width_ck" CHECK ("media_assets"."width" BETWEEN 320 AND 20000),
	CONSTRAINT "media_assets_height_ck" CHECK ("media_assets"."height" BETWEEN 1 AND 20000),
	CONSTRAINT "media_assets_bytes_ck" CHECK ("media_assets"."bytes" BETWEEN 1 AND 10485760),
	CONSTRAINT "media_assets_sha256_ck" CHECK (octet_length("media_assets"."sha256") = 32)
);
--> statement-breakpoint
CREATE TABLE "media_variants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"asset_id" uuid NOT NULL,
	"width" integer NOT NULL,
	"format" text NOT NULL,
	"storage_key" text NOT NULL,
	"bytes" integer,
	CONSTRAINT "media_variants_storage_key_uq" UNIQUE("storage_key"),
	CONSTRAINT "media_variants_asset_width_format_uq" UNIQUE("asset_id","width","format"),
	CONSTRAINT "media_variants_format_ck" CHECK ("media_variants"."format" IN ('avif','webp','jpeg')),
	CONSTRAINT "media_variants_width_ck" CHECK ("media_variants"."width" IN (320,640,960,1440,2048)),
	CONSTRAINT "media_variants_storage_key_ck" CHECK ("media_variants"."storage_key" ~ '^[0-9a-f]{2}/[0-9a-f-]{36}-(320|640|960|1440|2048)\.(avif|webp|jpg)$'),
	CONSTRAINT "media_variants_storage_key_ext_ck" CHECK (("media_variants"."format" = 'jpeg' AND "media_variants"."storage_key" LIKE '%.jpg') OR ("media_variants"."format" = 'avif' AND "media_variants"."storage_key" LIKE '%.avif') OR ("media_variants"."format" = 'webp' AND "media_variants"."storage_key" LIKE '%.webp')),
	CONSTRAINT "media_variants_storage_key_dots_ck" CHECK ("media_variants"."storage_key" !~ '\.\.'),
	CONSTRAINT "media_variants_storage_key_width_ck" CHECK ("media_variants"."storage_key" LIKE '%-' || "media_variants"."width"::text || '.%'),
	CONSTRAINT "media_variants_jpeg_width_ck" CHECK ("media_variants"."format" <> 'jpeg' OR "media_variants"."width" <= 1440),
	CONSTRAINT "media_variants_bytes_ck" CHECK ("media_variants"."bytes" IS NULL OR "media_variants"."bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "attribute_option_translations" (
	"option_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"label" text NOT NULL,
	CONSTRAINT "attribute_option_translations_pk" PRIMARY KEY("option_id","locale"),
	CONSTRAINT "attribute_option_translations_label_ck" CHECK (char_length("attribute_option_translations"."label") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "attribute_options" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"attribute_id" uuid NOT NULL,
	"code" "citext" NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "attribute_options_attribute_code_uq" UNIQUE("attribute_id","code"),
	CONSTRAINT "attribute_options_id_attribute_uq" UNIQUE("id","attribute_id"),
	CONSTRAINT "attribute_options_code_ck" CHECK ("attribute_options"."code" ~ '^[a-z0-9][a-z0-9_-]{0,60}$')
);
--> statement-breakpoint
CREATE TABLE "attribute_translations" (
	"attribute_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "attribute_translations_pk" PRIMARY KEY("attribute_id","locale"),
	CONSTRAINT "attribute_translations_name_ck" CHECK (char_length("attribute_translations"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "attributes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code" "citext" NOT NULL,
	"type" text NOT NULL,
	"unit" text,
	"is_filterable" boolean DEFAULT false NOT NULL,
	"is_discovery" boolean DEFAULT false NOT NULL,
	"show_on_pdp" boolean DEFAULT false NOT NULL,
	"is_variant_axis" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attributes_code_uq" UNIQUE("code"),
	CONSTRAINT "attributes_id_type_axis_uq" UNIQUE("id","type","is_variant_axis"),
	CONSTRAINT "attributes_code_ck" CHECK ("attributes"."code" ~ '^[a-z][a-z0-9_]{1,40}$'),
	CONSTRAINT "attributes_type_ck" CHECK ("attributes"."type" IN ('single_select','multi_select','number','boolean','text')),
	CONSTRAINT "attributes_unit_ck" CHECK ("attributes"."unit" IS NULL OR ("attributes"."type" = 'number' AND char_length("attributes"."unit") BETWEEN 1 AND 20)),
	CONSTRAINT "attributes_variant_axis_ck" CHECK (NOT "attributes"."is_variant_axis" OR "attributes"."type" = 'single_select'),
	CONSTRAINT "attributes_text_not_filterable_ck" CHECK (NOT ("attributes"."is_filterable" OR "attributes"."is_discovery") OR "attributes"."type" <> 'text')
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" "citext" NOT NULL,
	"slug" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brands_name_uq" UNIQUE("name"),
	CONSTRAINT "brands_slug_uq" UNIQUE("slug"),
	CONSTRAINT "brands_name_ck" CHECK (char_length("brands"."name") BETWEEN 1 AND 80),
	CONSTRAINT "brands_slug_ck" CHECK ("brands"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("brands"."slug") <= 80)
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"parent_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"image_media_id" uuid,
	"age_restricted" boolean DEFAULT false NOT NULL,
	"restricted_sales_enabled" boolean DEFAULT false NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_parent_not_self_ck" CHECK ("categories"."parent_id" IS DISTINCT FROM "categories"."id"),
	CONSTRAINT "categories_status_ck" CHECK ("categories"."status" IN ('draft','published')),
	CONSTRAINT "categories_restricted_sales_ck" CHECK ("categories"."age_restricted" OR NOT "categories"."restricted_sales_enabled")
);
--> statement-breakpoint
CREATE TABLE "category_translations" (
	"category_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"seo_title" text,
	"seo_description" text,
	"search_name" text NOT NULL,
	"slug_entity_type" text GENERATED ALWAYS AS ('category'::text) STORED NOT NULL,
	CONSTRAINT "category_translations_pk" PRIMARY KEY("category_id","locale"),
	CONSTRAINT "category_translations_locale_slug_uq" UNIQUE("locale","slug"),
	CONSTRAINT "category_translations_slug_ck" CHECK ("category_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("category_translations"."slug") <= 80),
	CONSTRAINT "category_translations_name_ck" CHECK (char_length("category_translations"."name") BETWEEN 1 AND 120),
	CONSTRAINT "category_translations_description_ck" CHECK (char_length("category_translations"."description") <= 2000),
	CONSTRAINT "category_translations_seo_title_ck" CHECK (char_length("category_translations"."seo_title") <= 70),
	CONSTRAINT "category_translations_seo_description_ck" CHECK (char_length("category_translations"."seo_description") <= 200)
);
--> statement-breakpoint
CREATE TABLE "slug_redirects" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"entity_type" text NOT NULL,
	"locale" text NOT NULL,
	"old_slug" text NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"page_id" uuid,
	"entity_id" uuid GENERATED ALWAYS AS (COALESCE(product_id, category_id, page_id)) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slug_redirects_entity_type_locale_old_slug_uq" UNIQUE("entity_type","locale","old_slug"),
	CONSTRAINT "slug_redirects_entity_type_ck" CHECK ("slug_redirects"."entity_type" IN ('product','category','page')),
	CONSTRAINT "slug_redirects_old_slug_ck" CHECK ("slug_redirects"."old_slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("slug_redirects"."old_slug") <= 80),
	CONSTRAINT "slug_redirects_one_entity_ck" CHECK (num_nonnulls("slug_redirects"."product_id", "slug_redirects"."category_id", "slug_redirects"."page_id") = 1),
	CONSTRAINT "slug_redirects_entity_type_match_ck" CHECK (("slug_redirects"."entity_type" = 'product') = ("slug_redirects"."product_id" IS NOT NULL) AND ("slug_redirects"."entity_type" = 'category') = ("slug_redirects"."category_id" IS NOT NULL) AND ("slug_redirects"."entity_type" = 'page') = ("slug_redirects"."page_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "slug_registry" (
	"entity_type" text NOT NULL,
	"slug" text NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"page_id" uuid,
	"entity_id" uuid GENERATED ALWAYS AS (COALESCE(product_id, category_id, page_id)) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slug_registry_entity_type_slug_uq" PRIMARY KEY("entity_type","slug"),
	CONSTRAINT "slug_registry_entity_type_slug_entity_uq" UNIQUE("entity_type","slug","entity_id"),
	CONSTRAINT "slug_registry_entity_type_ck" CHECK ("slug_registry"."entity_type" IN ('product','category','page')),
	CONSTRAINT "slug_registry_slug_ck" CHECK ("slug_registry"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("slug_registry"."slug") <= 80),
	CONSTRAINT "slug_registry_one_entity_ck" CHECK (num_nonnulls("slug_registry"."product_id", "slug_registry"."category_id", "slug_registry"."page_id") = 1),
	CONSTRAINT "slug_registry_entity_type_match_ck" CHECK (("slug_registry"."entity_type" = 'product') = ("slug_registry"."product_id" IS NOT NULL) AND ("slug_registry"."entity_type" = 'category') = ("slug_registry"."category_id" IS NOT NULL) AND ("slug_registry"."entity_type" = 'page') = ("slug_registry"."page_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "media_asset_translations" ADD CONSTRAINT "media_asset_translations_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_asset_translations" ADD CONSTRAINT "media_asset_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_uploaded_by_staff_id_fk" FOREIGN KEY ("uploaded_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_variants" ADD CONSTRAINT "media_variants_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_option_translations" ADD CONSTRAINT "attribute_option_translations_option_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."attribute_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_option_translations" ADD CONSTRAINT "attribute_option_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_options" ADD CONSTRAINT "attribute_options_attribute_id_fk" FOREIGN KEY ("attribute_id") REFERENCES "public"."attributes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_translations" ADD CONSTRAINT "attribute_translations_attribute_id_fk" FOREIGN KEY ("attribute_id") REFERENCES "public"."attributes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_translations" ADD CONSTRAINT "attribute_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_image_media_id_fk" FOREIGN KEY ("image_media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_registry_fk" FOREIGN KEY ("entity_type","old_slug","entity_id") REFERENCES "public"."slug_registry"("entity_type","slug","entity_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_registry" ADD CONSTRAINT "slug_registry_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_asset_translations_locale_idx" ON "media_asset_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "media_assets_sha256_idx" ON "media_assets" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "media_assets_uploaded_by_idx" ON "media_assets" USING btree ("uploaded_by_staff_id") WHERE "media_assets"."uploaded_by_staff_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "media_variants_one_jpeg_uq" ON "media_variants" USING btree ("asset_id") WHERE "media_variants"."format" = 'jpeg';--> statement-breakpoint
CREATE INDEX "attribute_option_translations_locale_idx" ON "attribute_option_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "attribute_options_attribute_position_idx" ON "attribute_options" USING btree ("attribute_id","position");--> statement-breakpoint
CREATE INDEX "attribute_translations_locale_idx" ON "attribute_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "categories_parent_idx" ON "categories" USING btree ("parent_id","position");--> statement-breakpoint
CREATE INDEX "categories_image_media_idx" ON "categories" USING btree ("image_media_id") WHERE "categories"."image_media_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "category_translations_locale_idx" ON "category_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "slug_redirects_locale_idx" ON "slug_redirects" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "slug_redirects_category_idx" ON "slug_redirects" USING btree ("category_id") WHERE "slug_redirects"."category_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "slug_redirects_registry_idx" ON "slug_redirects" USING btree ("entity_type","old_slug","entity_id");--> statement-breakpoint
CREATE INDEX "slug_registry_entity_idx" ON "slug_registry" USING btree ("entity_id");