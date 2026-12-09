-- verify-restore.sql (DRAFT, MG-028). Run with mg_readonly against the restored database:
--   psql -v ON_ERROR_STOP=1 -v expected_migrations=<n> -f verify-restore.sql
-- Every query states its expectation. Checks 1-9 are the ones in backup-recovery.md section 5.1;
-- 10-13 cover ADR-017, ADR-018 (G-16), ADR-020 and ADR-021. Queries on tables of later
-- milestones fail until those tables exist: the drill script runs only the blocks whose tables exist.

-- 1. Migrations at head
SELECT count(*) FROM drizzle.__drizzle_migrations;                                  -- = :expected_migrations

-- 2. No invalid constraints / indexes
SELECT conrelid::regclass, conname FROM pg_constraint WHERE NOT convalidated;       -- 0 rows
SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;                     -- 0 rows

-- 3. Stock invariants
SELECT id FROM inventory_items WHERE reserved < 0 OR reserved > on_hand OR on_hand < 0;   -- 0 rows
SELECT i.id FROM inventory_items i
  LEFT JOIN (SELECT inventory_item_id, sum(delta_on_hand) oh, sum(delta_reserved) rs
             FROM inventory_movements GROUP BY 1) m ON m.inventory_item_id = i.id
 WHERE i.on_hand <> COALESCE(m.oh,0) OR i.reserved <> COALESCE(m.rs,0);             -- 0 rows
SELECT i.id FROM inventory_items i
  LEFT JOIN (SELECT inventory_item_id, sum(quantity) q FROM stock_reservations WHERE status='active' GROUP BY 1) r
    ON r.inventory_item_id = i.id
 WHERE i.reserved <> COALESCE(r.q,0);                                               -- 0 rows

-- 4. Order integrity
SELECT o.id FROM orders o JOIN LATERAL
  (SELECT sum(unit_price_minor*quantity) s, sum(line_discount_minor) d FROM order_lines WHERE order_id=o.id) l ON true
 WHERE o.subtotal_minor <> l.s OR o.discount_minor <> l.d
    OR o.total_minor <> o.subtotal_minor - o.discount_minor + o.delivery_minor;     -- 0 rows
SELECT id FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_addresses a WHERE a.order_id=o.id)
   AND anonymised_at IS NULL;                                                       -- 0 rows

-- 5. Payment integrity
SELECT id FROM payments WHERE status IN ('paid','partially_refunded','refunded')
   AND (paid_at IS NULL OR verified_amount_minor <> amount_minor);                  -- 0 rows
SELECT order_id FROM payments WHERE status IN ('initiated','pending') GROUP BY 1 HAVING count(*) > 1;  -- 0 rows
SELECT p.id FROM payments p LEFT JOIN (SELECT payment_id, sum(amount_minor) a FROM refunds
   WHERE status IN ('pending','succeeded') GROUP BY 1) r ON r.payment_id=p.id
 WHERE p.refunded_minor <> COALESCE(r.a,0);                                         -- 0 rows
SELECT provider, provider_event_id FROM payment_events GROUP BY 1,2 HAVING count(*) > 1;               -- 0 rows

-- 6. Promotion counters
SELECT p.id FROM promotions p LEFT JOIN (SELECT promotion_id, count(*) c FROM promotion_redemptions
   WHERE status IN ('pending','final') GROUP BY 1) r ON r.promotion_id=p.id
 WHERE p.used_count <> COALESCE(r.c,0);                                             -- 0 rows

-- 7. Access control and immutability survived the restore
SELECT 1 FROM information_schema.role_table_grants
 WHERE grantee='mg_app' AND table_name IN ('audit_log','inventory_movements','order_status_events','order_notes','consent_record')
   AND privilege_type IN ('UPDATE','DELETE','TRUNCATE');                            -- 0 rows
SELECT tgname FROM pg_trigger WHERE tgrelid='audit_log'::regclass AND NOT tgisinternal;   -- forbid_mutation + forbid_truncate present

-- 8. Staff: at least one active Owner; reference data present
SELECT count(*) FROM staff_users u JOIN staff_roles r ON r.id=u.role_id WHERE u.status='active' AND r.is_owner;  -- >= 1
SELECT count(*) FROM permissions;                                                   -- = code catalog size
SELECT count(*) FROM status_transitions;                                            -- = expected (incl. ADR-017 additions)

-- 9. Search columns populated
SELECT count(*) FROM product_translations WHERE search_text = '' AND product_id IN (SELECT id FROM products WHERE status='published');  -- 0 (else run search:reindex)

-- 10. ADR-017 order review columns are consistent
SELECT id FROM orders WHERE (review_required_at IS NULL) <> (review_reason IS NULL)
   OR (review_resolved_at IS NOT NULL AND review_required_at IS NULL);              -- 0 rows
SELECT count(*) AS open_reviews FROM orders WHERE review_required_at IS NOT NULL AND review_resolved_at IS NULL;  -- informational; staff must work these after a restore

-- 11. G-16 / ADR-018: staff counts only, never a login. Compare with the count captured at dump time.
SELECT status, count(*) FROM staff_users GROUP BY 1;                                -- equals the counts in <dump>.counts
SELECT count(*) FROM auth_tokens WHERE purpose = 'staff_invite' AND used_at IS NULL AND expires_at > now();  -- informational: drill must not issue invites; expired tokens only
SELECT count(*) FROM staff_users WHERE status = 'invited' AND password_hash IS NOT NULL;  -- 0 rows

-- 12. ADR-020 media keys follow the layout (no originals, no traversal)
SELECT storage_key FROM media_variants
 WHERE storage_key !~ '^[0-9a-f]{2}/[0-9a-f-]{36}-(320|640|960|1440|2048)\.(avif|webp|jpg)$';   -- 0 rows

-- 13. ADR-021 stores: grants and definer functions survived (run as mg_readonly; catalog reads only)
SELECT has_schema_privilege('mg_analytics', 'public', 'USAGE');                     -- f
SELECT has_schema_privilege('mg_analytics', 'ops', 'USAGE');                        -- f
SELECT has_schema_privilege('mg_analytics', 'pgboss', 'USAGE');                     -- f
SELECT has_table_privilege('mg_app', 'ops.app_log', 'SELECT');                      -- f (insert-only)
SELECT has_table_privilege('mg_app', 'ops.app_log', 'INSERT');                      -- t
SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('ops','analytics') AND p.prosecdef
   AND (p.proconfig IS NULL OR NOT (p.proconfig::text[] @> ARRAY['search_path=pg_catalog, pg_temp']));  -- 0 rows (every definer function pins search_path)
SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('ops','analytics') AND has_function_privilege('mg_analytics', p.oid, 'EXECUTE');   -- 0 rows
SELECT count(*) FROM analytics.event e LEFT JOIN consent_record c ON c.id = e.consent_id WHERE c.id IS NULL;  -- 0 (FK intact)
SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner
 WHERE n.nspname IN ('pgboss','ops','analytics') AND r.rolname <> 'mg_owner';       -- 0 rows

-- 14. ADR-022 (en locale, slug registry, age restriction). Run only where the tables exist.
SELECT code FROM locales WHERE code = 'en';                                          -- 1 row (en seeded); en rows are checked only where present
SELECT t.product_id FROM product_translations t WHERE NOT EXISTS
  (SELECT 1 FROM product_translations a WHERE a.product_id = t.product_id AND a.locale = 'az');   -- 0 rows (az row always exists)
SELECT t.slug FROM product_translations t LEFT JOIN slug_registry r
  ON r.entity_type = 'product' AND r.slug = t.slug AND r.entity_id = t.product_id WHERE r.slug IS NULL;  -- 0 rows (every live slug is claimed)
SELECT r.entity_type, r.slug FROM slug_registry r
 WHERE NOT EXISTS (SELECT 1 FROM slug_redirects d WHERE d.entity_type = r.entity_type AND d.old_slug = r.slug)
   AND NOT EXISTS (SELECT 1 FROM product_translations t WHERE r.entity_type = 'product' AND t.slug = r.slug)
   AND NOT EXISTS (SELECT 1 FROM category_translations t WHERE r.entity_type = 'category' AND t.slug = r.slug)
   AND NOT EXISTS (SELECT 1 FROM content_page_translations t WHERE r.entity_type = 'page' AND t.slug = r.slug);  -- 0 rows (no orphan claims)
SELECT id FROM orders o WHERE o.requires_age_check <> EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = o.id AND l.age_restricted);  -- 0 rows
SELECT id FROM orders WHERE requires_age_check AND (age_attested_at IS NULL OR age_attestation_version IS NULL);  -- 0 rows
SELECT s.id FROM shipments s JOIN orders o ON o.id = s.order_id
 WHERE s.status = 'delivered' AND o.requires_age_check AND s.age_checked_at IS NULL;   -- 0 rows
SELECT value FROM store_settings WHERE key = 'catalog.age_restricted_sales_enabled';  -- present; informational: a restore must not silently enable restricted sales (compare with the pre-dump value)
