-- lock: store_settings gets ADD CONSTRAINT NOT VALID (brief ACCESS EXCLUSIVE, about 8 rows) then VALIDATE (SHARE UPDATE EXCLUSIVE); CREATE FUNCTION/TRIGGER/VIEW on brand-new empty tables (SHARE ROW EXCLUSIVE on those tables only); the one ALTER TABLE adds a FK on the empty category_translations and takes a brief SHARE ROW EXCLUSIVE on slug_registry (also empty).
-- duration: < 1 s (no data in any touched table; no rewrite).
-- safe-during-traffic: yes (additive; the M2 tables have no readers or writers before this release).
-- rollback: forward-fix only (never edit once applied); functions are CREATE OR REPLACE-able, triggers/views/FK are dropped by a new reviewed migration.
-- Notes: MG-084. Grants: no statements needed. scripts/db/grants.sql (ALL TABLES + default privileges) gives mg_app DML and mg_readonly SELECT on every public table and view created here; none of these tables is append-only or reference-only (grants.md).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- ADR-022 section 4 kill switch. schema.md 1 / migrations.md 4 (M0b) assign this row to the platform locale
-- migration, but 0006 shipped without it and applied migrations are never edited, so it is seeded here, together
-- with the boolean-type CHECK (NOT VALID then VALIDATE; store_settings is a handful of rows). Idempotent.
INSERT INTO store_settings (key, value) VALUES ('catalog.age_restricted_sales_enabled', 'false'::jsonb)
  ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
ALTER TABLE store_settings ADD CONSTRAINT store_settings_age_restricted_sales_ck
  CHECK (key <> 'catalog.age_restricted_sales_enabled' OR jsonb_typeof(value) = 'boolean') NOT VALID;
--> statement-breakpoint
ALTER TABLE store_settings VALIDATE CONSTRAINT store_settings_age_restricted_sales_ck;
--> statement-breakpoint
-- Maintenance triggers (schema.md conventions: TS = set_updated_at, V = bump_version which also sets updated_at).
CREATE TRIGGER media_assets_set_updated_at BEFORE UPDATE ON media_assets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER categories_bump_version BEFORE UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER attributes_bump_version BEFORE UPDATE ON attributes
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER brands_bump_version BEFORE UPDATE ON brands
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
-- Category tree guard: no cycles, depth <= 4 counting the node itself and its deepest descendant
-- (moving a subtree under a deep parent is rejected, not only inserting a deep leaf). Tree edits are
-- serialised with a transaction-level advisory lock so two concurrent moves cannot create a cycle that
-- neither of them saw (READ COMMITTED only protects a statement's own snapshot).
CREATE FUNCTION categories_tree_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_up integer;
  v_down integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('categories_tree_guard'));
  WITH RECURSIVE anc(id, parent_id, depth) AS (
    SELECT c.id, c.parent_id, 1 FROM categories c WHERE c.id = NEW.parent_id
    UNION ALL
    SELECT c.id, c.parent_id, a.depth + 1 FROM categories c JOIN anc a ON c.id = a.parent_id WHERE a.depth < 8
  )
  SELECT COALESCE(max(depth), 0) INTO v_up FROM anc;
  IF EXISTS (
    WITH RECURSIVE anc(id, parent_id, depth) AS (
      SELECT c.id, c.parent_id, 1 FROM categories c WHERE c.id = NEW.parent_id
      UNION ALL
      SELECT c.id, c.parent_id, a.depth + 1 FROM categories c JOIN anc a ON c.id = a.parent_id WHERE a.depth < 8
    )
    SELECT 1 FROM anc WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'category tree cycle: % cannot be placed under its own descendant', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_no_cycle_ck';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    WITH RECURSIVE sub(id, depth) AS (
      SELECT c.id, 1 FROM categories c WHERE c.parent_id = NEW.id
      UNION ALL
      SELECT c.id, s.depth + 1 FROM categories c JOIN sub s ON c.parent_id = s.id WHERE s.depth < 8
    )
    SELECT COALESCE(max(depth), 0) INTO v_down FROM sub;
  ELSE
    v_down := 0;
  END IF;
  IF v_up + 1 + v_down > 4 THEN
    RAISE EXCEPTION 'category tree depth would be %, maximum is 4', v_up + 1 + v_down
      USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_depth_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER categories_tree_guard BEFORE INSERT OR UPDATE OF parent_id ON categories
  FOR EACH ROW WHEN (NEW.parent_id IS NOT NULL) EXECUTE FUNCTION categories_tree_guard();
--> statement-breakpoint
-- Slug registry maintenance (schema.md 5.2, ADR-022 1.3). Generic: TG_ARGV[0] = entity type,
-- TG_ARGV[1] = the translation table's entity-id column (= the registry column of the same name).
-- The registry primary key arbitrates: the second concurrent claimant blocks on the first one's index
-- entry, then either conflicts (first committed) or inserts (first rolled back). No advisory lock needed.
-- The raised unique_violation carries the registry constraint name so the app maps it to `slug-taken`.
CREATE FUNCTION claim_slug() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_type text := TG_ARGV[0];
  v_col text := TG_ARGV[1];
  v_entity uuid := (to_jsonb(NEW) ->> v_col)::uuid;
  v_owner uuid;
BEGIN
  EXECUTE format(
    'INSERT INTO slug_registry (entity_type, slug, %I) VALUES ($1, $2, $3) ON CONFLICT (entity_type, slug) DO NOTHING',
    v_col
  ) USING v_type, NEW.slug, v_entity;
  SELECT r.entity_id INTO v_owner FROM slug_registry r WHERE r.entity_type = v_type AND r.slug = NEW.slug;
  IF v_owner IS DISTINCT FROM v_entity THEN
    RAISE EXCEPTION 'slug % is already claimed by another %', NEW.slug, v_type
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'slug_registry_entity_type_slug_uq';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER category_translations_claim_slug BEFORE INSERT OR UPDATE OF slug ON category_translations
  FOR EACH ROW EXECUTE FUNCTION claim_slug('category', 'category_id');
--> statement-breakpoint
-- NO ACTION (not RESTRICT): deleting a category cascades to its translations and registry rows in one statement.
ALTER TABLE category_translations ADD CONSTRAINT category_translations_slug_registry_fk
  FOREIGN KEY (slug_entity_type, slug, category_id)
  REFERENCES slug_registry (entity_type, slug, entity_id) ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
-- A redirect may not shadow a live slug of the same entity in the same locale. Another entity's live or
-- retired slug is already excluded by the registry (composite FK + primary key).
-- TODO(MG-085): extend with the 'product' branch (product_translations); TODO(M9): 'page' branch.
CREATE FUNCTION slug_redirects_not_live() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_type = 'category' AND EXISTS (
    SELECT 1 FROM category_translations ct
    WHERE ct.category_id = NEW.category_id AND ct.locale = NEW.locale AND ct.slug = NEW.old_slug
  ) THEN
    RAISE EXCEPTION 'redirect slug % is the live slug of this category', NEW.old_slug
      USING ERRCODE = 'check_violation', CONSTRAINT = 'slug_redirects_not_live_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER slug_redirects_not_live BEFORE INSERT OR UPDATE ON slug_redirects
  FOR EACH ROW EXECUTE FUNCTION slug_redirects_not_live();
--> statement-breakpoint
-- ADR-022 1.2: any translation row of an entity needs an `az` row at commit. For products, categories and
-- pages the publish guard owns this rule; this deferred trigger covers the other translation tables.
-- TG_ARGV[0] = the translation table's entity-id column.
CREATE FUNCTION translations_az_required() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_col text := TG_ARGV[0];
  v_row jsonb;
  v_id uuid;
  v_any boolean;
  v_az boolean;
BEGIN
  FOREACH v_row IN ARRAY ARRAY[
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
  ] LOOP
    CONTINUE WHEN v_row IS NULL;
    v_id := (v_row ->> v_col)::uuid;
    EXECUTE format(
      'SELECT bool_or(true), COALESCE(bool_or(locale = ''az''), false) FROM %I.%I WHERE %I = $1',
      TG_TABLE_SCHEMA, TG_TABLE_NAME, v_col
    ) INTO v_any, v_az USING v_id;
    IF COALESCE(v_any, false) AND NOT v_az THEN
      RAISE EXCEPTION '% rows of % need an az translation', TG_TABLE_NAME, v_id
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_az_required';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER media_asset_translations_az_required
  AFTER INSERT OR UPDATE OF asset_id, locale OR DELETE ON media_asset_translations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION translations_az_required('asset_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER attribute_translations_az_required
  AFTER INSERT OR UPDATE OF attribute_id, locale OR DELETE ON attribute_translations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION translations_az_required('attribute_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER attribute_option_translations_az_required
  AFTER INSERT OR UPDATE OF option_id, locale OR DELETE ON attribute_option_translations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION translations_az_required('option_id');
--> statement-breakpoint
-- type / is_variant_axis are immutable once values exist (the composite FK from product_attribute_values
-- would also reject it; this trigger gives a named error). product_attribute_values is created by MG-085,
-- so the lookup is dynamic and a no-op until the table exists.
CREATE FUNCTION attributes_type_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_used boolean := false;
BEGIN
  IF to_regclass('public.product_attribute_values') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM product_attribute_values WHERE attribute_id = $1)' INTO v_used USING OLD.id;
  END IF;
  IF v_used THEN
    RAISE EXCEPTION 'attribute % type and variant-axis flag cannot change once values exist', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attributes_type_immutable_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER attributes_type_immutable BEFORE UPDATE OF type, is_variant_axis ON attributes
  FOR EACH ROW WHEN (OLD.type IS DISTINCT FROM NEW.type OR OLD.is_variant_axis IS DISTINCT FROM NEW.is_variant_axis)
  EXECUTE FUNCTION attributes_type_immutable();
--> statement-breakpoint
-- Age restriction (schema.md 5.3, ADR-022 section 4). STABLE, no SECURITY DEFINER: runs with the caller's
-- table privileges. Fails closed: missing row or any value other than the JSON boolean true is off.
CREATE FUNCTION age_restricted_sales_enabled() RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT s.value = 'true'::jsonb FROM store_settings s WHERE s.key = 'catalog.age_restricted_sales_enabled'),
    false
  )
$$;
--> statement-breakpoint
-- Effective flags per category: walk each category up its ancestors (depth <= 4 by trigger; the explicit
-- bound is a safety net). Every flagged ancestor-or-self must have its own restricted_sales_enabled and the
-- global switch must be on (AND rule). An un-flagged ancestor does not block; a flagged one with sales off does.
CREATE VIEW category_age_effective_v AS
WITH RECURSIVE chain(category_id, parent_id, age_restricted, restricted_sales_enabled, depth) AS (
  SELECT c.id, c.parent_id, c.age_restricted, c.restricted_sales_enabled, 0 FROM categories c
  UNION ALL
  SELECT ch.category_id, p.parent_id, p.age_restricted, p.restricted_sales_enabled, ch.depth + 1
  FROM chain ch JOIN categories p ON p.id = ch.parent_id
  WHERE ch.depth < 8
)
SELECT
  category_id,
  bool_or(age_restricted) AS is_restricted,
  (NOT bool_or(age_restricted))
    OR (age_restricted_sales_enabled() AND COALESCE(bool_and(restricted_sales_enabled) FILTER (WHERE age_restricted), false))
    AS sales_enabled
FROM chain
GROUP BY category_id;
--> statement-breakpoint
-- Trigger functions are never called directly: no EXECUTE for PUBLIC (and so none for mg_app), like 0004.
-- age_restricted_sales_enabled() stays callable: the view and storefront queries use it as mg_app/mg_readonly.
REVOKE EXECUTE ON FUNCTION categories_tree_guard(), claim_slug(), slug_redirects_not_live(),
  translations_az_required(), attributes_type_immutable() FROM PUBLIC;
