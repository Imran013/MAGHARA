-- lock: triggers attach to tables created by 0025 (empty, no readers); ACCESS EXCLUSIVE is held only for the CREATE TRIGGER statements; lock_timeout 5s.
-- duration: < 1 s (new tables are empty; seed inserts 6 pages and 2 menus).
-- safe-during-traffic: yes (additive; nothing reads or writes the new tables before this release).
-- rollback: forward-fix only (never edit once applied); a new reviewed migration drops the triggers/function and deletes the seed rows by key. Restore: tables hold only seed rows at apply time.
-- Notes: MG-218 (M9 DB). updated_at triggers, nav one-level guard, seeds six footer pages in az as draft ("draft - not legal text") and the header/footer menus. Default privileges give mg_app DML; mg_analytics gets nothing.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TRIGGER content_pages_set_updated_at BEFORE UPDATE ON content_pages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER home_blocks_set_updated_at BEFORE UPDATE ON home_blocks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER content_pages_bump_version BEFORE UPDATE ON content_pages
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER home_blocks_bump_version BEFORE UPDATE ON home_blocks
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER nav_menus_set_updated_at BEFORE UPDATE ON nav_menus
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER nav_items_set_updated_at BEFORE UPDATE ON nav_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER site_settings_set_updated_at BEFORE UPDATE ON site_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
-- Navigation depth: at most one level. The parent must be top-level and in the same menu, and an
-- item that already has children cannot itself get a parent.
CREATE FUNCTION nav_items_tree_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  p_parent uuid;
  p_menu uuid;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT parent_id, menu_id INTO p_parent, p_menu FROM nav_items WHERE id = NEW.parent_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nav_items: parent % does not exist', NEW.parent_id USING ERRCODE = '23503';
  END IF;
  IF p_parent IS NOT NULL THEN
    RAISE EXCEPTION 'nav_items: navigation depth is limited to one level' USING ERRCODE = '23514';
  END IF;
  IF p_menu <> NEW.menu_id THEN
    RAISE EXCEPTION 'nav_items: parent belongs to a different menu' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM nav_items WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'nav_items: an item with children cannot become a child' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER nav_items_tree_guard BEFORE INSERT OR UPDATE OF parent_id, menu_id ON nav_items
  FOR EACH ROW EXECUTE FUNCTION nav_items_tree_guard();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION nav_items_tree_guard() FROM PUBLIC;
--> statement-breakpoint
INSERT INTO nav_menus (key) VALUES ('header'), ('footer') ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
WITH seed(key, slug, title) AS (
  VALUES
    ('about', 'haqqimizda', 'Haqqımızda'),
    ('privacy', 'mexfilik-siyaseti', 'Məxfilik siyasəti'),
    ('terms', 'istifade-sertleri', 'İstifadə şərtləri'),
    ('returns', 'qaytarma-siyaseti', 'Qaytarma siyasəti'),
    ('delivery', 'catdirilma', 'Çatdırılma'),
    ('contact', 'elaqe', 'Əlaqə')
), pages AS (
  INSERT INTO content_pages (key, status)
  SELECT key, 'draft' FROM seed
  ON CONFLICT (key) DO NOTHING
  RETURNING id, key
)
INSERT INTO content_page_translations (page_id, locale, slug, title, body_markdown, noindex)
SELECT p.id, 'az', s.slug, s.title, 'draft - not legal text', true
FROM pages p JOIN seed s ON s.key = p.key
ON CONFLICT DO NOTHING;
