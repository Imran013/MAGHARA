-- lock: triggers go on tables created by 0014 (empty, no readers); VALIDATE CONSTRAINT on inventory_movements takes SHARE UPDATE EXCLUSIVE (reads and writes continue).
-- duration: < 1 s (new tables are empty; inventory_movements is small and its new reference columns are all NULL).
-- safe-during-traffic: yes (additive; nothing reads or writes the new tables before this release).
-- rollback: forward-fix only (never edit once applied); functions are CREATE OR REPLACE-able, triggers and seed rows are changed by a new reviewed migration.
-- Notes: MG-169 (M5 DB). Ordinary-table grants come from the mg_owner default privileges.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- Added NOT VALID by 0014; validated here, in its own transaction.
ALTER TABLE inventory_movements VALIDATE CONSTRAINT inventory_movements_reservation_id_fk;
--> statement-breakpoint
ALTER TABLE inventory_movements VALIDATE CONSTRAINT inventory_movements_order_id_fk;
--> statement-breakpoint
CREATE TRIGGER delivery_zones_bump_version BEFORE UPDATE ON delivery_zones
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER delivery_methods_bump_version BEFORE UPDATE ON delivery_methods
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER delivery_rates_bump_version BEFORE UPDATE ON delivery_rates
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER pickup_points_set_updated_at BEFORE UPDATE ON pickup_points
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER carts_bump_version BEFORE UPDATE ON carts
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER orders_bump_version BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER shipments_bump_version BEFORE UPDATE ON shipments
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE TRIGGER payments_bump_version BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION bump_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER delivery_zone_translations_az_required
  AFTER INSERT OR UPDATE OF zone_id, locale OR DELETE ON delivery_zone_translations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION translations_az_required('zone_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER delivery_method_translations_az_required
  AFTER INSERT OR UPDATE OF method_id, locale OR DELETE ON delivery_method_translations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION translations_az_required('method_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER pickup_point_translations_az_required
  AFTER INSERT OR UPDATE OF pickup_point_id, locale OR DELETE ON pickup_point_translations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION translations_az_required('pickup_point_id');
--> statement-breakpoint
-- At most 50 lines per cart. The cart row lock serialises concurrent inserts for one cart. BEFORE INSERT
-- also fires for INSERT ... ON CONFLICT DO UPDATE, so an upsert of an existing variant line passes.
CREATE FUNCTION limit_cart_lines() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.cart_id = OLD.cart_id THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM carts c WHERE c.id = NEW.cart_id FOR UPDATE;
  IF NEW.type = 'variant' AND EXISTS (
    SELECT 1 FROM cart_lines l WHERE l.cart_id = NEW.cart_id AND l.variant_id = NEW.variant_id
  ) THEN
    RETURN NEW;
  END IF;
  IF (SELECT count(*) FROM cart_lines l WHERE l.cart_id = NEW.cart_id) >= 50 THEN
    RAISE EXCEPTION 'cart % already has 50 lines', NEW.cart_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'cart_lines_limit_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER cart_lines_limit BEFORE INSERT OR UPDATE OF cart_id ON cart_lines
  FOR EACH ROW EXECUTE FUNCTION limit_cart_lines();
--> statement-breakpoint
-- Order totals must equal the lines at commit. Attached to orders and to order_lines, so a line added to
-- an existing order cannot break the totals either.
CREATE FUNCTION orders_lines_total() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  v_order orders%ROWTYPE;
  v_count bigint;
  v_subtotal numeric;
  v_discount numeric;
  v_age boolean;
BEGIN
  SELECT * INTO v_order FROM orders o WHERE o.id = v_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT count(*), sum(l.unit_price_minor::bigint * l.quantity), sum(l.line_discount_minor::bigint),
         bool_or(l.age_restricted)
    INTO v_count, v_subtotal, v_discount, v_age
    FROM order_lines l WHERE l.order_id = v_id;
  IF v_count = 0
    OR v_subtotal <> v_order.subtotal_minor
    OR v_discount <> v_order.discount_minor
    OR v_age <> v_order.requires_age_check THEN
    RAISE EXCEPTION 'order % totals or age flag do not match its lines', v_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'orders_lines_total_ck';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER orders_lines_total_ck AFTER INSERT ON orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION orders_lines_total('id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER order_lines_total_ck AFTER INSERT ON order_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION orders_lines_total('order_id');
--> statement-breakpoint
-- Orders are write-once except for the listed lifecycle columns. FK actions may null customer_id and
-- cart_id. Contact data and the customer note change only in the statement that sets anonymised_at.
CREATE FUNCTION orders_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_free text[] := ARRAY['status','payment_status','delivery_status','paid_at','review_required_at',
    'review_reason','review_resolved_at','is_test','cancelled_at','cancel_reason','expired_at',
    'version','updated_at','promotion_id','coupon_id'];
BEGIN
  IF NEW.customer_id IS NULL THEN v_free := v_free || 'customer_id'::text; END IF;
  IF NEW.cart_id IS NULL THEN v_free := v_free || 'cart_id'::text; END IF;
  IF OLD.anonymised_at IS NULL AND NEW.anonymised_at IS NOT NULL THEN
    v_free := v_free || ARRAY['anonymised_at','contact_email','contact_phone','contact_name','notes_customer'];
  END IF;
  IF (to_jsonb(NEW) - v_free) IS DISTINCT FROM (to_jsonb(OLD) - v_free) THEN
    RAISE EXCEPTION 'order % is immutable', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'orders_immutable_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER orders_immutable BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_immutable();
--> statement-breakpoint
-- order_lines and order_line_children: only FK SET NULL of reference columns (named in TG_ARGV), plus
-- erasing order_lines.gift_message (personal data) once the parent order is anonymised.
-- line_total_minor is generated and not yet computed in NEW inside a BEFORE trigger, so it is excluded.
CREATE FUNCTION order_snapshot_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_free text[] := ARRAY['line_total_minor'];
  v_col text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOREACH v_col IN ARRAY TG_ARGV LOOP
      IF to_jsonb(NEW) ->> v_col IS NULL THEN v_free := v_free || v_col; END IF;
    END LOOP;
    IF TG_TABLE_NAME = 'order_lines' AND to_jsonb(NEW) ->> 'gift_message' IS NULL AND EXISTS (
      SELECT 1 FROM orders o
      WHERE o.id = (to_jsonb(OLD) ->> 'order_id')::uuid AND o.anonymised_at IS NOT NULL
    ) THEN
      v_free := v_free || 'gift_message'::text;
    END IF;
    IF (to_jsonb(NEW) - v_free) IS NOT DISTINCT FROM (to_jsonb(OLD) - v_free) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_immutable_ck';
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_lines_immutable BEFORE UPDATE OR DELETE ON order_lines
  FOR EACH ROW EXECUTE FUNCTION order_snapshot_immutable('product_id', 'variant_id', 'packaging_option_id');
--> statement-breakpoint
CREATE TRIGGER order_line_children_immutable BEFORE UPDATE OR DELETE ON order_line_children
  FOR EACH ROW EXECUTE FUNCTION order_snapshot_immutable('variant_id');
--> statement-breakpoint
-- Addresses: required fields on insert; changes only once the parent order is anonymised.
CREATE FUNCTION order_addresses_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF num_nulls(NEW.recipient_name, NEW.phone, NEW.city, NEW.street_line) > 0 THEN
      RAISE EXCEPTION 'order address needs recipient, phone, city and street'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'order_addresses_required_ck';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.order_id = OLD.order_id AND EXISTS (
    SELECT 1 FROM orders o WHERE o.id = OLD.order_id AND o.anonymised_at IS NOT NULL
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'order address is immutable'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'order_addresses_immutable_ck';
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_addresses_guard BEFORE INSERT OR UPDATE OR DELETE ON order_addresses
  FOR EACH ROW EXECUTE FUNCTION order_addresses_guard();
--> statement-breakpoint
-- Status guards. TG_ARGV[0] names the machine; unchanged status passes.
CREATE FUNCTION guard_status_transition() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> NEW.status AND NOT EXISTS (
    SELECT 1 FROM status_transitions t
    WHERE t.machine = TG_ARGV[0] AND t.from_status = OLD.status AND t.to_status = NEW.status
  ) THEN
    RAISE EXCEPTION '% status cannot move from % to %', TG_ARGV[0], OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_status_transition_ck';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER orders_status_guard BEFORE UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION guard_status_transition('order');
--> statement-breakpoint
CREATE TRIGGER payments_status_guard BEFORE UPDATE OF status ON payments
  FOR EACH ROW EXECUTE FUNCTION guard_status_transition('payment');
--> statement-breakpoint
CREATE TRIGGER shipments_status_guard BEFORE UPDATE OF status ON shipments
  FOR EACH ROW EXECUTE FUNCTION guard_status_transition('delivery');
--> statement-breakpoint
-- An age-restricted order cannot be delivered without a recorded ID check (ADR-022 section 4).
CREATE FUNCTION shipments_age_check() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'delivered' AND NEW.age_checked_at IS NULL AND EXISTS (
    SELECT 1 FROM orders o WHERE o.id = NEW.order_id AND o.requires_age_check
  ) THEN
    RAISE EXCEPTION 'order % needs an age check before delivery', NEW.order_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'shipments_age_check_required';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER shipments_age_check BEFORE INSERT OR UPDATE OF status, order_id, age_checked_at ON shipments
  FOR EACH ROW EXECUTE FUNCTION shipments_age_check();
--> statement-breakpoint
CREATE TRIGGER order_status_events_forbid_mutation BEFORE UPDATE OR DELETE ON order_status_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER order_status_events_forbid_truncate BEFORE TRUNCATE ON order_status_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION limit_cart_lines(), orders_lines_total(), orders_immutable(),
  order_snapshot_immutable(), order_addresses_guard(), guard_status_transition(), shipments_age_check()
  FROM PUBLIC;
--> statement-breakpoint
-- Reference data (domain-model.md section 4, schema.md section 12).
INSERT INTO status_transitions (machine, from_status, to_status) VALUES
  ('order', 'pending_payment', 'confirmed'),
  ('order', 'pending_payment', 'expired'),
  ('order', 'pending_payment', 'cancelled'),
  ('order', 'confirmed', 'processing'),
  ('order', 'confirmed', 'cancelled'),
  ('order', 'processing', 'completed'),
  ('order', 'processing', 'cancelled'),
  ('order', 'expired', 'confirmed'),
  ('order', 'cancelled', 'confirmed'),
  ('payment', 'initiated', 'pending'),
  ('payment', 'initiated', 'paid'),
  ('payment', 'initiated', 'failed'),
  ('payment', 'initiated', 'cancelled'),
  ('payment', 'initiated', 'expired'),
  ('payment', 'initiated', 'failed_verification'),
  ('payment', 'pending', 'paid'),
  ('payment', 'pending', 'failed'),
  ('payment', 'pending', 'cancelled'),
  ('payment', 'pending', 'expired'),
  ('payment', 'pending', 'failed_verification'),
  ('payment', 'paid', 'partially_refunded'),
  ('payment', 'paid', 'refunded'),
  ('payment', 'partially_refunded', 'refunded'),
  ('payment', 'failed_verification', 'paid'),
  ('payment', 'failed_verification', 'failed'),
  ('payment', 'expired', 'paid'),
  ('payment', 'expired', 'failed_verification'),
  ('payment', 'cancelled', 'paid'),
  ('payment', 'cancelled', 'failed_verification'),
  ('payment', 'failed', 'paid'),
  ('payment', 'failed', 'failed_verification'),
  ('delivery', 'not_started', 'preparing'),
  ('delivery', 'preparing', 'out_for_delivery'),
  ('delivery', 'preparing', 'ready_for_pickup'),
  ('delivery', 'out_for_delivery', 'delivered'),
  ('delivery', 'out_for_delivery', 'failed_attempt'),
  ('delivery', 'failed_attempt', 'out_for_delivery'),
  ('delivery', 'failed_attempt', 'returned'),
  ('delivery', 'ready_for_pickup', 'delivered')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON status_transitions FROM mg_app';
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON order_status_events FROM mg_app';
  END IF;
END
$$;
