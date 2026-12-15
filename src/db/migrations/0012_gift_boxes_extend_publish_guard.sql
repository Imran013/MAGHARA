-- lock: CREATE OR REPLACE FUNCTION takes a catalog lock on the function row only; no table lock. The constraint trigger products_publishable_ck on products is unchanged and keeps calling the same function name.
-- duration: < 100 ms (function body replacement; no table scan, no row rewrite).
-- safe-during-traffic: yes (a function body swap is atomic; the stricter check only applies to transactions that publish a gift_box after it commits; standard products take the unchanged path).
-- rollback: forward-fix only (never edit once applied). A reviewed reversal is to CREATE OR REPLACE FUNCTION products_publishable() with the body of migration 0010 (run by the owner, not by CI).
-- Notes: MG-152 (M4 S4.2). Adds the gift-box composition rule promised by 0010 and schema.md section 5 note 5: a published gift_box needs a composition with an active packaging option and at least one component. Checked at commit like the other rules. The body is otherwise identical to 0010.
CREATE OR REPLACE FUNCTION products_publishable() RETURNS trigger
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
  IF v_kind = 'gift_box' THEN
    IF NOT EXISTS (
      SELECT 1 FROM gift_box_compositions c
      JOIN packaging_options po ON po.id = c.packaging_option_id AND po.status = 'active'
      WHERE c.product_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'gift box % cannot be published without an active packaging option', NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'products_publishable_ck';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM gift_box_components k WHERE k.product_id = NEW.id) THEN
      RAISE EXCEPTION 'gift box % cannot be published without a component', NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'products_publishable_ck';
    END IF;
  END IF;
  RETURN NULL;
END
$$;
