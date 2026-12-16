-- lock: CREATE TABLE/INDEX on new empty tables lock nothing existing; ADD FOREIGN KEY takes SHARE ROW EXCLUSIVE on the referenced tables (attributes, attribute_options, categories, media_assets, locales; milliseconds).
-- duration: < 1 s (new empty tables only).
-- safe-during-traffic: yes (additive expand step; nothing reads or writes the new tables yet; grants come from the mg_owner default privileges).
-- rollback: forward-fix only (never edit once applied). Before any data exists a reviewed reversal is to drop the five discovery_* tables, children first (run by the owner, not by CI).
-- Notes: MG-160 (S3.5/S3.6, schema.md section 8). RESTRICT FKs make a referenced category, attribute or attribute option undeletable.
CREATE TABLE "discovery_flows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_flows_name_ck" CHECK (char_length("discovery_flows"."name") BETWEEN 1 AND 120),
	CONSTRAINT "discovery_flows_status_ck" CHECK ("discovery_flows"."status" IN ('draft','active','archived'))
);
--> statement-breakpoint
CREATE TABLE "discovery_step_option_translations" (
	"option_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"label" text NOT NULL,
	CONSTRAINT "discovery_step_option_translations_pk" PRIMARY KEY("option_id","locale"),
	CONSTRAINT "discovery_step_option_translations_label_ck" CHECK (char_length("discovery_step_option_translations"."label") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "discovery_step_options" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"step_id" uuid NOT NULL,
	"step_type" text NOT NULL,
	"step_attribute_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"attribute_option_id" uuid,
	"category_id" uuid,
	"min_minor" "money_minor",
	"max_minor" "money_minor",
	"media_id" uuid,
	CONSTRAINT "discovery_step_options_target_ck" CHECK (CASE "discovery_step_options"."step_type" WHEN 'attribute' THEN "discovery_step_options"."attribute_option_id" IS NOT NULL AND "discovery_step_options"."step_attribute_id" IS NOT NULL AND num_nonnulls("discovery_step_options"."category_id", "discovery_step_options"."min_minor", "discovery_step_options"."max_minor") = 0 WHEN 'category_set' THEN "discovery_step_options"."category_id" IS NOT NULL AND num_nonnulls("discovery_step_options"."attribute_option_id", "discovery_step_options"."step_attribute_id", "discovery_step_options"."min_minor", "discovery_step_options"."max_minor") = 0 WHEN 'price_band' THEN num_nonnulls("discovery_step_options"."min_minor", "discovery_step_options"."max_minor") >= 1 AND num_nonnulls("discovery_step_options"."attribute_option_id", "discovery_step_options"."step_attribute_id", "discovery_step_options"."category_id") = 0 AND ("discovery_step_options"."min_minor" IS NULL OR "discovery_step_options"."max_minor" IS NULL OR "discovery_step_options"."min_minor" < "discovery_step_options"."max_minor") ELSE false END)
);
--> statement-breakpoint
CREATE TABLE "discovery_step_translations" (
	"step_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"helper_text" text,
	CONSTRAINT "discovery_step_translations_pk" PRIMARY KEY("step_id","locale"),
	CONSTRAINT "discovery_step_translations_title_ck" CHECK (char_length("discovery_step_translations"."title") BETWEEN 1 AND 120),
	CONSTRAINT "discovery_step_translations_helper_ck" CHECK (char_length("discovery_step_translations"."helper_text") <= 300)
);
--> statement-breakpoint
CREATE TABLE "discovery_steps" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"flow_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"type" text NOT NULL,
	"attribute_id" uuid,
	"is_skippable" boolean DEFAULT true NOT NULL,
	"selection" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_steps_id_type_uq" UNIQUE("id","type"),
	CONSTRAINT "discovery_steps_id_attribute_uq" UNIQUE("id","attribute_id"),
	CONSTRAINT "discovery_steps_type_ck" CHECK ("discovery_steps"."type" IN ('attribute','category_set','price_band')),
	CONSTRAINT "discovery_steps_selection_ck" CHECK ("discovery_steps"."selection" IN ('single','multi')),
	CONSTRAINT "discovery_steps_attribute_ck" CHECK (("discovery_steps"."type" = 'attribute') = ("discovery_steps"."attribute_id" IS NOT NULL)),
	CONSTRAINT "discovery_steps_price_single_ck" CHECK ("discovery_steps"."type" <> 'price_band' OR "discovery_steps"."selection" = 'single')
);
--> statement-breakpoint
ALTER TABLE "discovery_step_option_translations" ADD CONSTRAINT "discovery_step_option_translations_option_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."discovery_step_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_option_translations" ADD CONSTRAINT "discovery_step_option_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_options" ADD CONSTRAINT "discovery_step_options_step_fk" FOREIGN KEY ("step_id","step_type") REFERENCES "public"."discovery_steps"("id","type") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_options" ADD CONSTRAINT "discovery_step_options_step_attribute_fk" FOREIGN KEY ("step_id","step_attribute_id") REFERENCES "public"."discovery_steps"("id","attribute_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_options" ADD CONSTRAINT "discovery_step_options_attribute_option_fk" FOREIGN KEY ("attribute_option_id","step_attribute_id") REFERENCES "public"."attribute_options"("id","attribute_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_options" ADD CONSTRAINT "discovery_step_options_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_options" ADD CONSTRAINT "discovery_step_options_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_translations" ADD CONSTRAINT "discovery_step_translations_step_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."discovery_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_step_translations" ADD CONSTRAINT "discovery_step_translations_locale_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_steps" ADD CONSTRAINT "discovery_steps_flow_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."discovery_flows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_steps" ADD CONSTRAINT "discovery_steps_attribute_id_fk" FOREIGN KEY ("attribute_id") REFERENCES "public"."attributes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "discovery_flows_one_active_uq" ON "discovery_flows" USING btree ("status") WHERE "discovery_flows"."status" = 'active';--> statement-breakpoint
CREATE INDEX "discovery_step_option_translations_locale_idx" ON "discovery_step_option_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "discovery_step_options_step_position_idx" ON "discovery_step_options" USING btree ("step_id","position");--> statement-breakpoint
CREATE INDEX "discovery_step_options_attribute_option_idx" ON "discovery_step_options" USING btree ("attribute_option_id") WHERE "discovery_step_options"."attribute_option_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "discovery_step_options_category_idx" ON "discovery_step_options" USING btree ("category_id") WHERE "discovery_step_options"."category_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "discovery_step_options_media_idx" ON "discovery_step_options" USING btree ("media_id") WHERE "discovery_step_options"."media_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "discovery_step_translations_locale_idx" ON "discovery_step_translations" USING btree ("locale");--> statement-breakpoint
CREATE INDEX "discovery_steps_flow_position_idx" ON "discovery_steps" USING btree ("flow_id","position");--> statement-breakpoint
CREATE INDEX "discovery_steps_attribute_idx" ON "discovery_steps" USING btree ("attribute_id") WHERE "discovery_steps"."attribute_id" IS NOT NULL;
--> statement-breakpoint

CREATE TRIGGER discovery_flows_bump_version BEFORE UPDATE ON discovery_flows

  FOR EACH ROW EXECUTE FUNCTION bump_version();

--> statement-breakpoint

CREATE TRIGGER discovery_steps_bump_version BEFORE UPDATE ON discovery_steps

  FOR EACH ROW EXECUTE FUNCTION bump_version();
