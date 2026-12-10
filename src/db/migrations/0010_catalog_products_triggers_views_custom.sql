-- lock: every statement touches tables created by 0009 (empty, no readers) except: slug_redirects_not_live() and attributes_type_immutable() (CREATE OR REPLACE, no table lock) and two new triggers on the empty category_translations / slug_redirects-adjacent tables (SHARE ROW EXCLUSIVE, milliseconds).
-- duration: < 1 s (no data in any touched table; no rewrite).
-- safe-during-traffic: yes (additive; the M2 catalog tables have no readers or writers before this release).
-- rollback: forward-fix only (never edit once applied); functions are CREATE OR REPLACE-able, triggers/views/constraints are dropped by a new reviewed migration.
-- Notes: MG-092 (M2 DB part 2). Grants: no statements needed; scripts/db/grants.sql (ALL TABLES + default privileges, append-only section already lists inventory_movements) covers every table and view here.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- Maintenance triggers (schema.md conventions: TS = set_updated_at, V = bump_version).
CREATE TRIGGER products_bump_version BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER product_variants_bump_version BEFORE UPDATE ON product_variants
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER inventory_items_bump_version BEFORE UPDATE ON inventory_items
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER product_attribute_values_set_updated_at BEFORE UPDATE ON product_attribute_values
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
-- products.kind is immutable: variants, inventory and slugs are typed by it.
CREATE FUNCTION products_kind_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'product % kind cannot change', OLD.id
    USING ERRCODE = 'check_violation', CONSTRAINT = 'products_kind_immutable_ck';
END
$$;
--> statement-breakpoint
CREATE TRIGGER products_kind_immutable BEFORE UPDATE OF kind ON products
  FOR EACH ROW WHEN (OLD.kind IS DISTINCT FROM NEW.kind) EXECUTE FUNCTION products_kind_immutable();
--> statement-breakpoint
-- The primary category must be one of the product's categories. Deferred so a product and its category
-- rows can be written in either order inside one transaction. NO ACTION (default) lets a product delete
-- cascade to product_categories.
ALTER TABLE products ADD CONSTRAINT products_primary_category_member_fk
  FOREIGN KEY (id, primary_category_id) REFERENCES product_categories (product_id, category_id)
  DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
-- Slug registry for products (schema.md 5.2): claim on insert/update of slug, composite FK to the registry.
CREATE TRIGGER product_translations_claim_slug BEFORE INSERT OR UPDATE OF slug ON product_translations
  FOR EACH ROW EXECUTE FUNCTION claim_slug('product', 'product_id');
--> statement-breakpoint
ALTER TABLE product_translations ADD CONSTRAINT product_translations_slug_registry_fk
  FOREIGN KEY (slug_entity_type, slug, product_id)
  REFERENCES slug_registry (entity_type, slug, entity_id) ON DELETE NO ACTION ON UPDATE NO ACTION;
--> statement-breakpoint
-- Carry-over (c): changing a slug A -> B -> A reclaims A. The same-entity redirect for A in that locale must go,
-- otherwise A would redirect to itself. Other entities' redirects are untouched (the registry arbitrates them).
CREATE FUNCTION reclaim_slug_redirect() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_type text := TG_ARGV[0];
  v_entity uuid := (to_jsonb(NEW) ->> TG_ARGV[1])::uuid;
BEGIN
  DELETE FROM slug_redirects r
  WHERE r.entity_type = v_type AND r.locale = NEW.locale AND r.old_slug = NEW.slug AND r.entity_id = v_entity;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER category_translations_reclaim_redirect AFTER INSERT OR UPDATE OF slug, locale ON category_translations
  FOR EACH ROW EXECUTE FUNCTION reclaim_slug_redirect('category', 'category_id');
--> statement-breakpoint
CREATE TRIGGER product_translations_reclaim_redirect AFTER INSERT OR UPDATE OF slug, locale ON product_translations
  FOR EACH ROW EXECUTE FUNCTION reclaim_slug_redirect('product', 'product_id');
--> statement-breakpoint
-- Carry-over (b): a redirect may not shadow a live slug of the same entity in the same locale; now also products.
-- TODO(M9): 'page' branch.
CREATE OR REPLACE FUNCTION slug_redirects_not_live() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_type = 'category' AND EXISTS (
    SELECT 1 FROM category_translations ct
    WHERE ct.category_id = NEW.category_id AND ct.locale = NEW.locale AND ct.slug = NEW.old_slug
  ) THEN
    RAISE EXCEPTION 'redirect slug % is the live slug of this category', NEW.old_slug
      USING ERRCODE = 'check_violation', CONSTRAINT = 'slug_redirects_not_live_ck';
  END IF;
  IF NEW.entity_type = 'product' AND EXISTS (
    SELECT 1 FROM product_translations pt
    WHERE pt.product_id = NEW.product_id AND pt.locale = NEW.locale AND pt.slug = NEW.old_slug
  ) THEN
    RAISE EXCEPTION 'redirect slug % is the live slug of this product', NEW.old_slug
      USING ERRCODE = 'check_violation', CONSTRAINT = 'slug_redirects_not_live_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- Carry-over (b): now that product_attribute_values exists, the lookup is static (0008 used a dynamic no-op).
CREATE OR REPLACE FUNCTION attributes_type_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM product_attribute_values v WHERE v.attribute_id = OLD.id) THEN
    RAISE EXCEPTION 'attribute % type and variant-axis flag cannot change once values exist', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'attributes_type_immutable_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- Attribute value uniqueness: no duplicate option, and one value for non-multi-select attributes.
-- NULLS NOT DISTINCT so product-level values (variant_id NULL) and number/boolean values (option_id NULL) collide.
ALTER TABLE product_attribute_values ADD CONSTRAINT product_attribute_values_option_uq
  UNIQUE NULLS NOT DISTINCT (product_id, variant_id, attribute_id, option_id);
--> statement-breakpoint
CREATE UNIQUE INDEX product_attribute_values_single_uq
  ON product_attribute_values (product_id, variant_id, attribute_id) NULLS NOT DISTINCT
  WHERE attribute_type <> 'multi_select';
--> statement-breakpoint
-- A `text` attribute value needs an `az` text row at commit (ADR-022 1.2). Checked from both sides.
CREATE FUNCTION pav_text_az_required() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
  v_type text;
  v_col text := CASE WHEN TG_TABLE_NAME = 'product_attribute_values' THEN 'id' ELSE 'value_id' END;
BEGIN
  FOREACH v_id IN ARRAY ARRAY[
    CASE WHEN TG_OP <> 'INSERT' THEN (to_jsonb(OLD) ->> v_col)::uuid END,
    CASE WHEN TG_OP <> 'DELETE' THEN (to_jsonb(NEW) ->> v_col)::uuid END
  ] LOOP
    CONTINUE WHEN v_id IS NULL;
    SELECT v.attribute_type INTO v_type FROM product_attribute_values v WHERE v.id = v_id;
    IF v_type = 'text' AND NOT EXISTS (
      SELECT 1 FROM product_attribute_value_texts t WHERE t.value_id = v_id AND t.locale = 'az'
    ) THEN
      RAISE EXCEPTION 'text attribute value % needs an az text', v_id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'product_attribute_value_texts_az_required';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER product_attribute_values_az_required
  AFTER INSERT OR UPDATE OF attribute_type ON product_attribute_values
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.attribute_type = 'text')
  EXECUTE FUNCTION pav_text_az_required();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER product_attribute_value_texts_az_required
  AFTER INSERT OR UPDATE OF value_id, locale OR DELETE ON product_attribute_value_texts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pav_text_az_required();
--> statement-breakpoint
-- products.price_from_minor / price_to_minor = MIN/MAX price of active variants (NULL when none).
-- The product row is locked first: under READ COMMITTED two concurrent variant writes would otherwise
-- aggregate stale snapshots and the last writer could win with a wrong range. The UPDATE is skipped when
-- nothing changes so version/updated_at do not churn.
CREATE FUNCTION sync_product_price_from() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_ids uuid[] := '{}';
  v_id uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_ids := v_ids || OLD.product_id; END IF;
  IF TG_OP <> 'DELETE' THEN v_ids := v_ids || NEW.product_id; END IF;
  FOR v_id IN SELECT DISTINCT u FROM unnest(v_ids) AS u ORDER BY u LOOP
    PERFORM 1 FROM products p WHERE p.id = v_id FOR NO KEY UPDATE;
    UPDATE products p
    SET price_from_minor = s.lo, price_to_minor = s.hi
    FROM (
      SELECT min(v.price_minor) AS lo, max(v.price_minor) AS hi
      FROM product_variants v WHERE v.product_id = v_id AND v.status = 'active'
    ) s
    WHERE p.id = v_id AND (p.price_from_minor IS DISTINCT FROM s.lo OR p.price_to_minor IS DISTINCT FROM s.hi);
  END LOOP;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER product_variants_sync_price_from
  AFTER INSERT OR DELETE OR UPDATE OF price_minor, status, product_id ON product_variants
  FOR EACH ROW EXECUTE FUNCTION sync_product_price_from();
--> statement-breakpoint
-- Publish guard (schema.md 5): verified at commit against the current row state. The gift-box composition
-- (>= 1 component) is added by M4 (CREATE OR REPLACE) when gift_box_components exists.
CREATE FUNCTION products_publishable() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_kind text;
  v_status text;
  v_primary uuid;
  v_active integer;
BEGIN
  SELECT p.kind, p.status, p.primary_category_id INTO v_kind, v_status, v_primary FROM products p WHERE p.id = NEW.id;
  IF NOT FOUND OR v_status <> 'published' THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM product_translations t
    WHERE t.product_id = NEW.id AND t.locale = 'az' AND btrim(t.name) <> '' AND btrim(t.slug) <> ''
  ) THEN
    RAISE EXCEPTION 'product % cannot be published without an az name and slug', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'products_publishable_ck';
  END IF;
  IF v_primary IS NULL THEN
    RAISE EXCEPTION 'product % cannot be published without a primary category', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'products_publishable_ck';
  END IF;
  SELECT count(*) INTO v_active FROM product_variants v WHERE v.product_id = NEW.id AND v.status = 'active';
  IF v_active < 1 OR (v_kind = 'gift_box' AND v_active <> 1) THEN
    RAISE EXCEPTION 'product % cannot be published with % active variants', NEW.id, v_active
      USING ERRCODE = 'check_violation', CONSTRAINT = 'products_publishable_ck';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM product_media pm
    JOIN media_asset_translations mt ON mt.asset_id = pm.media_id AND mt.locale = 'az' AND btrim(mt.alt) <> ''
    WHERE pm.product_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'product % cannot be published without an image that has az alt text', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'products_publishable_ck';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER products_publishable_ck
  AFTER INSERT OR UPDATE OF status ON products
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status = 'published')
  EXECUTE FUNCTION products_publishable();
--> statement-breakpoint
-- Companions: the last active variant / the last image of a published product cannot be removed. A cascade from
-- deleting the product itself finds no product row and passes.
CREATE FUNCTION product_variants_keep_last() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'active'
    AND EXISTS (SELECT 1 FROM products p WHERE p.id = OLD.product_id AND p.status = 'published')
    AND NOT EXISTS (
      SELECT 1 FROM product_variants v WHERE v.product_id = OLD.product_id AND v.status = 'active' AND v.id <> OLD.id
    ) THEN
    RAISE EXCEPTION 'cannot delete the last active variant of published product %', OLD.product_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'product_variants_keep_last_ck';
  END IF;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER product_variants_keep_last BEFORE DELETE ON product_variants
  FOR EACH ROW EXECUTE FUNCTION product_variants_keep_last();
--> statement-breakpoint
CREATE FUNCTION product_media_keep_last() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM products p WHERE p.id = OLD.product_id AND p.status = 'published')
    AND NOT EXISTS (SELECT 1 FROM product_media m WHERE m.product_id = OLD.product_id AND m.media_id <> OLD.media_id) THEN
    RAISE EXCEPTION 'cannot delete the last image of published product %', OLD.product_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'product_media_keep_last_ck';
  END IF;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER product_media_keep_last BEFORE DELETE ON product_media
  FOR EACH ROW EXECUTE FUNCTION product_media_keep_last();
--> statement-breakpoint
-- Age restriction for standard products (schema.md 5.3 item 3). LEFT JOIN so a product without categories still
-- appears (unrestricted). M4 extends the sources with gift-box components via CREATE OR REPLACE VIEW.
CREATE VIEW product_age_effective_v AS
SELECT
  p.id AS product_id,
  COALESCE(bool_or(c.is_restricted), false) AS is_restricted,
  (NOT COALESCE(bool_or(c.is_restricted), false))
    OR (age_restricted_sales_enabled() AND COALESCE(bool_and(c.sales_enabled) FILTER (WHERE c.is_restricted), false))
    AS sales_enabled
FROM products p
LEFT JOIN product_categories pc ON pc.product_id = p.id
LEFT JOIN category_age_effective_v c ON c.category_id = pc.category_id
GROUP BY p.id;
--> statement-breakpoint
-- Append-only stock ledger (schema.md 3): triggers stop the table owner too; grants.sql removes UPDATE/DELETE/TRUNCATE from mg_app.
CREATE TRIGGER inventory_movements_forbid_mutation BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER inventory_movements_forbid_truncate BEFORE TRUNCATE ON inventory_movements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
--> statement-breakpoint
-- Hot rows (indexes.md 9): HOT updates and aggressive autovacuum. Applies to future rows only; table is empty.
ALTER TABLE inventory_items SET (autovacuum_vacuum_scale_factor = 0.02, fillfactor = 80);
--> statement-breakpoint
-- Trigger functions are never called directly: no EXECUTE for PUBLIC (and so none for mg_app), like 0004/0008.
REVOKE EXECUTE ON FUNCTION products_kind_immutable(), reclaim_slug_redirect(), pav_text_az_required(),
  sync_product_price_from(), products_publishable(), product_variants_keep_last(), product_media_keep_last()
  FROM PUBLIC;
