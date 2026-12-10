-- lock: single-row INSERT into locales (ROW EXCLUSIVE only; no table rewrite, no DDL).
-- duration: < 1 s (one row).
-- safe-during-traffic: yes (additive reference data; idempotent via ON CONFLICT DO NOTHING).
-- rollback: forward-fix only (never edit once applied). Do not delete the row: customers.preferred_locale references it.
-- Notes: MG-075. English is in launch scope (ADR-022); registering with locale 'en' violated the customers.preferred_locale FK because only 'az' was seeded.
INSERT INTO locales (code, is_default, is_enabled) VALUES ('en', false, true)
  ON CONFLICT (code) DO NOTHING;
