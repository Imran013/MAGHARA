-- lock: only new tables; the FKs reference existing catalog/identity/platform tables (no scan of them, brief SHARE ROW EXCLUSIVE on the referenced tables); lock_timeout 5s.
-- duration: < 1 s (empty new tables).
-- safe-during-traffic: yes (additive; nothing reads or writes the new tables before this release).
-- rollback: forward-fix only (never edit once applied); a new reviewed migration drops the tables. Restore: tables are empty at apply time, so a backup restore loses no content.
-- Notes: MG-218 (M9 DB). content pages, homepage blocks, navigation, site settings. Default privileges give mg_app DML; mg_analytics gets nothing.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "content_page_translations" (
	"page_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"body_markdown" text DEFAULT '' NOT NULL,
	"seo_title" text,
	"seo_description" text,
	"noindex" boolean DEFAULT false NOT NULL,
	CONSTRAINT "content_page_translations_pk" PRIMARY KEY("page_id","locale"),
	CONSTRAINT "content_page_translations_locale_slug_uq" UNIQUE("locale","slug"),
	CONSTRAINT "content_page_translations_slug_ck" CHECK ("content_page_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("content_page_translations"."slug") <= 80),
	CONSTRAINT "content_page_translations_title_ck" CHECK (char_length("content_page_translations"."title") BETWEEN 1 AND 160),
	CONSTRAINT "content_page_translations_body_ck" CHECK (char_length("content_page_translations"."body_markdown") <= 100000),
	CONSTRAINT "content_page_translations_seo_title_ck" CHECK (char_length("content_page_translations"."seo_title") <= 70),
	CONSTRAINT "content_page_translations_seo_description_ck" CHECK (char_length("content_page_translations"."seo_description") <= 200)
);
--> statement-breakpoint
CREATE TABLE "content_pages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"key" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_staff_id" uuid,
	"updated_by_staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_pages_key_uq" UNIQUE("key"),
	CONSTRAINT "content_pages_key_ck" CHECK ("content_pages"."key" IS NULL OR "content_pages"."key" ~ '^[a-z][a-z0-9_]{1,40}$'),
	CONSTRAINT "content_pages_status_ck" CHECK ("content_pages"."status" IN ('draft','published','archived')),
	CONSTRAINT "content_pages_published_at_ck" CHECK (coalesce("content_pages"."status" <> 'published' OR "content_pages"."published_at" IS NOT NULL, false))
);
--> statement-breakpoint
CREATE TABLE "home_block_translations" (
	"block_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"content" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "home_block_translations_pk" PRIMARY KEY("block_id","locale"),
	CONSTRAINT "home_block_translations_content_ck" CHECK (coalesce(jsonb_typeof("home_block_translations"."content") = 'object', false))
);
--> statement-breakpoint
CREATE TABLE "home_blocks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"type" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_staff_id" uuid,
	"updated_by_staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "home_blocks_type_ck" CHECK ("home_blocks"."type" IN ('hero','collection','category_tiles','banner','rich_text')),
	CONSTRAINT "home_blocks_status_ck" CHECK ("home_blocks"."status" IN ('draft','published')),
	CONSTRAINT "home_blocks_position_ck" CHECK ("home_blocks"."position" >= 0),
	CONSTRAINT "home_blocks_schedule_ck" CHECK ("home_blocks"."starts_at" IS NULL OR "home_blocks"."ends_at" IS NULL OR "home_blocks"."ends_at" > "home_blocks"."starts_at"),
	CONSTRAINT "home_blocks_config_ck" CHECK (coalesce(jsonb_typeof("home_blocks"."config") = 'object', false))
);
--> statement-breakpoint
CREATE TABLE "nav_item_translations" (
	"item_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"label" text NOT NULL,
	CONSTRAINT "nav_item_translations_pk" PRIMARY KEY("item_id","locale"),
	CONSTRAINT "nav_item_translations_label_ck" CHECK (char_length("nav_item_translations"."label") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "nav_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"menu_id" uuid NOT NULL,
	"parent_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"kind" text NOT NULL,
	"target_page_id" uuid,
	"target_category_id" uuid,
	"url" text,
	"status" text DEFAULT 'published' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nav_items_parent_not_self_ck" CHECK ("nav_items"."parent_id" IS DISTINCT FROM "nav_items"."id"),
	CONSTRAINT "nav_items_position_ck" CHECK ("nav_items"."position" >= 0),
	CONSTRAINT "nav_items_status_ck" CHECK ("nav_items"."status" IN ('draft','published')),
	CONSTRAINT "nav_items_target_ck" CHECK (coalesce(
        ("nav_items"."kind" = 'page' AND "nav_items"."target_page_id" IS NOT NULL AND "nav_items"."target_category_id" IS NULL AND "nav_items"."url" IS NULL)
        OR ("nav_items"."kind" = 'category' AND "nav_items"."target_category_id" IS NOT NULL AND "nav_items"."target_page_id" IS NULL AND "nav_items"."url" IS NULL)
        OR ("nav_items"."kind" = 'url' AND "nav_items"."url" IS NOT NULL AND "nav_items"."target_page_id" IS NULL AND "nav_items"."target_category_id" IS NULL), false)),
	CONSTRAINT "nav_items_url_ck" CHECK ("nav_items"."url" IS NULL OR (char_length("nav_items"."url") <= 500 AND "nav_items"."url" ~ '^(/[^/]|/$|https://|mailto:|tel:)'))
);
--> statement-breakpoint
CREATE TABLE "nav_menus" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nav_menus_key_uq" UNIQUE("key"),
	CONSTRAINT "nav_menus_key_ck" CHECK ("nav_menus"."key" IN ('header','footer'))
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by_staff_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_settings_key_ck" CHECK ("site_settings"."key" ~ '^[a-z][a-z0-9_.]{1,80}$'),
	CONSTRAINT "site_settings_value_ck" CHECK (jsonb_typeof("site_settings"."value") <> 'null')
);
--> statement-breakpoint
ALTER TABLE "content_page_translations" ADD CONSTRAINT "content_page_translations_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."content_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_page_translations" ADD CONSTRAINT "content_page_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_pages" ADD CONSTRAINT "content_pages_created_by_staff_id_fk" FOREIGN KEY ("created_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_pages" ADD CONSTRAINT "content_pages_updated_by_staff_id_fk" FOREIGN KEY ("updated_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_block_translations" ADD CONSTRAINT "home_block_translations_block_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."home_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_block_translations" ADD CONSTRAINT "home_block_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_blocks" ADD CONSTRAINT "home_blocks_created_by_staff_id_fk" FOREIGN KEY ("created_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_blocks" ADD CONSTRAINT "home_blocks_updated_by_staff_id_fk" FOREIGN KEY ("updated_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nav_item_translations" ADD CONSTRAINT "nav_item_translations_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."nav_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nav_item_translations" ADD CONSTRAINT "nav_item_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nav_items" ADD CONSTRAINT "nav_items_menu_id_fk" FOREIGN KEY ("menu_id") REFERENCES "public"."nav_menus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nav_items" ADD CONSTRAINT "nav_items_parent_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."nav_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nav_items" ADD CONSTRAINT "nav_items_target_page_id_fk" FOREIGN KEY ("target_page_id") REFERENCES "public"."content_pages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nav_items" ADD CONSTRAINT "nav_items_target_category_id_fk" FOREIGN KEY ("target_category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_updated_by_staff_id_fk" FOREIGN KEY ("updated_by_staff_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_page_translations_locale_idx" ON "content_page_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "home_blocks_status_position_idx" ON "home_blocks" USING btree ("status","position");--> statement-breakpoint
CREATE INDEX "nav_items_menu_idx" ON "nav_items" USING btree ("menu_id","parent_id","position");--> statement-breakpoint
CREATE INDEX "nav_items_parent_idx" ON "nav_items" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "nav_items_target_page_idx" ON "nav_items" USING btree ("target_page_id") WHERE "nav_items"."target_page_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "nav_items_target_category_idx" ON "nav_items" USING btree ("target_category_id") WHERE "nav_items"."target_category_id" IS NOT NULL;