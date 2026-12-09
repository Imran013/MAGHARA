-- lock: ALTER TABLE ... SET UNLOGGED rewrites rate_limits (ACCESS EXCLUSIVE, empty table); CREATE TRIGGER takes SHARE ROW EXCLUSIVE on new empty tables.
-- duration: < 1 s (all tables empty at this point).
-- safe-during-traffic: yes on first release (tables are new); never repeat SET UNLOGGED on a populated table.
-- rollback: forward-fix only (re-create trigger/grant in a new migration).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- Ephemeral counters: no WAL cost, emptied on crash recovery (acceptable, schema.md section 1).
ALTER TABLE rate_limits SET UNLOGGED;
--> statement-breakpoint
CREATE TRIGGER number_sequences_set_updated_at BEFORE UPDATE ON number_sequences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER store_settings_bump_version BEFORE UPDATE ON store_settings
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
-- Reference data seeded by migration (required in production too, migrations.md section 3).
INSERT INTO locales (code, is_default, is_enabled) VALUES ('az', true, true)
  ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
-- Interim defaults from docs/product/open-questions.md (Q-07, Q-08, Q-25, Q-26, Q-28); admin-editable.
INSERT INTO store_settings (key, value) VALUES
  ('store.guest_checkout_enabled', 'true'::jsonb),
  ('stock.reservation_ttl_minutes', '30'::jsonb),
  ('cart.max_lines', '50'::jsonb),
  ('cart.max_qty_per_line', '20'::jsonb),
  ('order.number_prefix', '"MG"'::jsonb),
  ('order.customer_cancellation_enabled', 'false'::jsonb),
  ('inventory.low_stock_default', '5'::jsonb)
  ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
-- Reference table written only by migrations: the application role may read it, never change it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON locales FROM mg_app';
  END IF;
END
$$;
