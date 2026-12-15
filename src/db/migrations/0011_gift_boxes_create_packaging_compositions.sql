-- lock: CREATE TABLE/INDEX on new empty tables lock nothing existing; ADD FOREIGN KEY takes SHARE ROW EXCLUSIVE on the referenced tables (products, product_variants, media_assets, locales; milliseconds) and, for inventory_items.packaging_option_id -> packaging_options, SHARE ROW EXCLUSIVE on inventory_items plus a validation scan (every packaging_option_id is NULL or absent today; table is small).
-- duration: < 1 s (new empty tables; inventory_items scan is one pass over a small table, no rewrite).
-- safe-during-traffic: yes (additive expand step; nothing reads or writes the new tables yet; the new FK cannot reject existing rows because no inventory row references packaging).
-- rollback: forward-fix only (never edit once applied). Before any packaging data exists a reviewed reversal is: ALTER TABLE inventory_items DROP CONSTRAINT inventory_items_packaging_option_id_fk, then drop gift_box_components, gift_box_compositions, packaging_media, packaging_option_translations, packaging_options in that order (run by the owner, not by CI).
-- Notes: MG-149 (M4 data model, S4.1/S4.2). Adds the FK deferred in 0009. The gift-box publish guard (>= 1 component) and product_age_effective_v / gift_box_availability_v extensions are NOT part of this migration.
CREATE TABLE "gift_box_components" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"variant_kind" text GENERATED ALWAYS AS ('standard'::text) STORED,
	"quantity" integer NOT NULL,
	CONSTRAINT "gift_box_components_product_variant_uq" UNIQUE("product_id","variant_id"),
	CONSTRAINT "gift_box_components_quantity_ck" CHECK ("gift_box_components"."quantity" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "gift_box_compositions" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"product_kind" text GENERATED ALWAYS AS ('gift_box'::text) STORED,
	"packaging_option_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "packaging_media" (
	"packaging_option_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "packaging_media_pk" PRIMARY KEY("packaging_option_id","media_id")
);
--> statement-breakpoint
CREATE TABLE "packaging_option_translations" (
	"packaging_option_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "packaging_option_translations_pk" PRIMARY KEY("packaging_option_id","locale"),
	CONSTRAINT "packaging_option_translations_name_ck" CHECK (char_length("packaging_option_translations"."name") BETWEEN 1 AND 120),
	CONSTRAINT "packaging_option_translations_description_ck" CHECK (char_length("packaging_option_translations"."description") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "packaging_options" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sku" "citext" NOT NULL,
	"capacity_slots" integer NOT NULL,
	"price_minor" "money_minor" NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"builder_visible" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"primary_media_id" uuid,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "packaging_options_sku_uq" UNIQUE("sku"),
	CONSTRAINT "packaging_options_sku_ck" CHECK ("packaging_options"."sku" ~ '^[A-Za-z0-9._-]{2,40}$'),
	CONSTRAINT "packaging_options_capacity_slots_ck" CHECK ("packaging_options"."capacity_slots" BETWEEN 1 AND 100),
	CONSTRAINT "packaging_options_status_ck" CHECK ("packaging_options"."status" IN ('draft','active','archived')),
	CONSTRAINT "packaging_options_builder_visible_ck" CHECK (NOT "packaging_options"."builder_visible" OR "packaging_options"."status" = 'active')
);
--> statement-breakpoint
ALTER TABLE "gift_box_components" ADD CONSTRAINT "gift_box_components_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."gift_box_compositions"("product_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_box_components" ADD CONSTRAINT "gift_box_components_variant_fk" FOREIGN KEY ("variant_id","variant_kind") REFERENCES "public"."product_variants"("id","product_kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_box_compositions" ADD CONSTRAINT "gift_box_compositions_product_fk" FOREIGN KEY ("product_id","product_kind") REFERENCES "public"."products"("id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_box_compositions" ADD CONSTRAINT "gift_box_compositions_packaging_option_id_fk" FOREIGN KEY ("packaging_option_id") REFERENCES "public"."packaging_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packaging_media" ADD CONSTRAINT "packaging_media_packaging_option_id_fk" FOREIGN KEY ("packaging_option_id") REFERENCES "public"."packaging_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packaging_media" ADD CONSTRAINT "packaging_media_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packaging_option_translations" ADD CONSTRAINT "packaging_option_translations_packaging_option_id_fk" FOREIGN KEY ("packaging_option_id") REFERENCES "public"."packaging_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packaging_option_translations" ADD CONSTRAINT "packaging_option_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packaging_options" ADD CONSTRAINT "packaging_options_primary_media_id_fk" FOREIGN KEY ("primary_media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_box_components_variant_idx" ON "gift_box_components" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "gift_box_compositions_packaging_idx" ON "gift_box_compositions" USING btree ("packaging_option_id");--> statement-breakpoint
CREATE INDEX "packaging_media_option_position_idx" ON "packaging_media" USING btree ("packaging_option_id","position");--> statement-breakpoint
CREATE INDEX "packaging_media_media_idx" ON "packaging_media" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "packaging_option_translations_locale_idx" ON "packaging_option_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "packaging_options_builder_idx" ON "packaging_options" USING btree ("position","id") WHERE "packaging_options"."builder_visible";--> statement-breakpoint
CREATE INDEX "packaging_options_primary_media_idx" ON "packaging_options" USING btree ("primary_media_id") WHERE "packaging_options"."primary_media_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_packaging_option_id_fk" FOREIGN KEY ("packaging_option_id") REFERENCES "public"."packaging_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE TRIGGER packaging_options_bump_version BEFORE UPDATE ON packaging_options
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER gift_box_compositions_set_updated_at BEFORE UPDATE ON gift_box_compositions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
