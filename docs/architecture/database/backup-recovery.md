# MAĞARA — Backup and Recovery

Implements ADR-012 and NFR-07 for the PostgreSQL 18 system of record. Targets (proposed, owner to confirm): **RPO ≤ 1 h, RTO ≤ 4 h**. Host, schedule, and off-host target wiring belong to `devops-engineer` (backup container and `scripts/ops/restore-drill.sh`); this document defines **what must be backed up, how it is verified, and how recovery is proven**. Commands are examples run only on the owner's host/CI; the agents never touch non-local databases.

## 1. What is protected

| Store | Role | Strategy | RPO | RTO |
|---|---|---|---|---|
| PostgreSQL (all business data, sessions, audit log, pg-boss `pgboss` schema) | system of record | `pg_dump -Fc` hourly/daily/weekly + off-host encrypted copy | ≤ 1 h (+ dump duration, see §3) | ≤ 4 h |
| Media volume (`MEDIA_ROOT`) | generated variants only (ADR-020: the original upload is never stored; layout `<sha-prefix>/<assetId>-<width>.<ext>`), content-addressed and immutable | daily archive (ADR-012) | ≤ 24 h | within the DB RTO (files restored in parallel) |
| Search indexes (`search_vector`, trigram GIN) | derived columns/indexes inside the DB | restored with the dump; rebuildable by `npm run search:reindex` | n/a | minutes |
| Cache / sessions | Next cache is in-memory; sessions are in the DB | sessions restored with the dump (users may be logged out if the dump is older than their login) | n/a | n/a |
| Secrets (`.env`, TOTP key, session secret) | **not in the dump** | separate encrypted store held by the owner (devops runbook); losing `TOTP_ENC_KEY` makes staff TOTP secrets unreadable → staff re-enrol via owner reset | n/a | must exist before restore |
| Derived/jobs | pg-boss queues | in-flight jobs may be lost; handlers are idempotent and cron jobs re-schedule themselves; the reconcile/expiry jobs repair payment/stock state after restore (see §6.5) | n/a | n/a |

## 2. Roles and dump settings
- Dump as `mg_readonly` (`SELECT` on everything) — never as `mg_owner`/superuser from the backup container.
- Command (hourly), consistent snapshot across all tables (orders, payments, ledger) by `pg_dump`'s default repeatable-read transaction:
  `pg_dump -h db -U mg_readonly -d maghara --format=custom --compress=zstd:3 --no-owner --no-privileges --file=maghara-$(date -u +%Y%m%dT%H%M%SZ).dump`
- `--no-owner --no-privileges`: ownership and grants are re-applied from `scripts/db/grants.sql` ([grants.md](grants.md)) after restore (roles are created by the bootstrap script; role passwords are never in dumps, so `pg_dumpall --globals-only` is **not** stored).
- Excluded: nothing. `rate_limits` is UNLOGGED — pg_dump still includes its rows (harmless; table is truncated by the first cleanup). `pgboss` schema is included.
- Each dump: `pg_restore --list <file> > /dev/null` (structure readable), size > 0 and within ±50 % of the previous (alert otherwise), SHA-256 written to `<file>.sha256`, row counts of key tables captured into `<file>.counts.json` (used by the drill, §5).
- Retention (ADR-012): hourly 48 h, daily 30 d, weekly 12 w; off-host copy after each daily dump, encrypted with `age` (recipient key held by the owner; private key kept offline), retention mirrored; restore **needs** the age private key → documented in the owner runbook.
- The latest hourly dump is also copied off-host (cheap, small DB) so that an off-host RPO of 1 h holds; if the owner declines frequent off-host sync, the achievable off-host RPO is 24 h and RPO ≤ 1 h only covers loss of the DB volume with the host alive. **Decision for owner (Q-16).**

## 3. Does hourly `pg_dump` meet RPO ≤ 1 h?
Worst-case data loss = time since the last *completed* dump = 1 h + dump runtime (seconds to a few minutes at launch scale, < 1 GB). It meets "≤ 1 h" only approximately; to meet it strictly, schedule at `:00` and alert if a dump is older than 70 minutes. The recorded RPO in drills is therefore *measured* as `now − timestamp of newest valid dump` at failure time. **Recommended upgrade (not required for launch, needs owner/devops approval):** WAL archiving with pgBackRest or `pg_receivewal` for point-in-time recovery (RPO of seconds; ADR-012 "later"). Trigger to upgrade: first real orders in production, or any month where measured dump age exceeds 60 min.

Logical-dump caveats accepted: no PITR; restore time grows with data (index rebuild dominates: GIN search indexes); `pg_dump` takes `ACCESS SHARE` locks (never blocks the app, but a migration holding `ACCESS EXCLUSIVE` would block the dump → migrations run outside the `:00–:05` window or the backup retries).

## 4. Media and DB consistency
Media files are content-addressed and immutable; the DB only references keys. The DB dump (hourly) can reference files uploaded after the last daily media archive → after a restore, some `media_variants.storage_key` may point to missing files. Mitigation: (1) the media archive runs **before** the daily dump so every file referenced by the daily dump exists in the archive (order: archive media → dump DB); (2) post-restore job `npm run media:verify` lists DB keys with missing files (report only); (3) staff re-upload affected images (rare, ≤ 24 h of uploads). Owner decision: move media sync to hourly (`rsync` is cheap) if image uploads are frequent.

## 5. Restore drill (before go-live, then monthly; also after any major version change of PostgreSQL)

**Where:** an isolated scratch environment (CI job or throwaway container, no access to production data stores except the encrypted copy; **never** the production DB). Image `postgres:18-bookworm` same digest as production.

**Procedure** (`scripts/ops/restore-drill.sh`, devops implements, DBA owns the checks):
1. Record `T0`. Pick the newest dump from the **off-host** copy (proves that copy and the age key work), verify SHA-256, decrypt.
2. Start scratch PostgreSQL 18; run role bootstrap (`mg_owner`, `mg_app`, `mg_readonly` with throwaway passwords).
3. `createdb maghara_restore -O mg_owner`; `CREATE EXTENSION` not needed in advance (dump contains `CREATE EXTENSION` for trusted `pg_trgm`, `citext`).
4. `pg_restore --exit-on-error --no-owner --role=mg_owner -d maghara_restore --jobs=4 <dump>`; then `psql -f scripts/db/grants.sql`; `ANALYZE`.
5. Run **verification SQL** (§5.1) — every query must return the expected result (0 rows for violation queries); compare table row counts with `<dump>.counts.json` (equal; the counts file is taken at dump start inside the same snapshot via `pg_export_snapshot` or accepted ≤ 0 difference because the dump is a snapshot).
6. Start the app image against the restored DB with `APP_ENV=staging`, `PAYMENT_PROVIDER=sandbox`, `JOBS_ENABLED=false`, `MAIL_TRANSPORT=file`: `GET /api/health/ready` = 200 (migrations at head), then smoke: home, a category, a PDP, `GET /api/v1/search?q=…`, an order lookup, and the **G-16 staff check (ADR-018): no staff login in drills.** Compare the `staff_users` count with the dump's captured count and expect the generic `401` from an admin login with a wrong password. No invite is issued on restored data; the demo seed creates staff only as `invited` with `password_hash = NULL` and no token.
7. Restore media archive to a scratch volume; run `npm run media:verify` and report the missing-key count.
8. Record `T1`; **measured RTO** = `T1 − T0` (+ the documented time to provision a host and fetch the off-host copy, measured once at go-live rehearsal), **measured RPO** = failure time − dump timestamp. Fail the drill if RTO estimate > 4 h or RPO > 1 h + dump runtime.
9. Destroy the scratch environment (including decrypted dump). Write the result (date, dump id, T0/T1, counts, failures) to the drill log in the runbook, and open a task for any failed check.

### 5.1 Verification queries (draft: [verify-restore.sql](verify-restore.sql), copied to `scripts/db/verify-restore.sql` by devops; "expect" in comments; checks 10-13 cover the ADR-017/018/021 additions)
```sql
-- 1. Migrations at head (compare with expected count passed as :expected_migrations)
SELECT count(*) FROM drizzle.__drizzle_migrations;                     -- = :expected_migrations

-- 2. No invalid constraints / indexes
SELECT conrelid::regclass, conname FROM pg_constraint WHERE NOT convalidated;   -- 0 rows
SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;                  -- 0 rows

-- 3. Stock invariants
SELECT id FROM inventory_items WHERE reserved < 0 OR reserved > on_hand OR on_hand < 0;                     -- 0 rows
SELECT i.id FROM inventory_items i
  LEFT JOIN (SELECT inventory_item_id, sum(delta_on_hand) oh, sum(delta_reserved) rs
             FROM inventory_movements GROUP BY 1) m ON m.inventory_item_id = i.id
 WHERE i.on_hand <> COALESCE(m.oh,0) OR i.reserved <> COALESCE(m.rs,0);                                     -- 0 rows
SELECT i.id FROM inventory_items i
  LEFT JOIN (SELECT inventory_item_id, sum(quantity) q FROM stock_reservations WHERE status='active' GROUP BY 1) r
    ON r.inventory_item_id = i.id
 WHERE i.reserved <> COALESCE(r.q,0);                                                                       -- 0 rows

-- 4. Order integrity
SELECT o.id FROM orders o JOIN LATERAL
  (SELECT sum(unit_price_minor*quantity) s, sum(line_discount_minor) d FROM order_lines WHERE order_id=o.id) l ON true
 WHERE o.subtotal_minor <> l.s OR o.discount_minor <> l.d
    OR o.total_minor <> o.subtotal_minor - o.discount_minor + o.delivery_minor;                              -- 0 rows
SELECT id FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_addresses a WHERE a.order_id=o.id)
   AND anonymised_at IS NULL;                                                                               -- 0 rows

-- 5. Payment integrity
SELECT id FROM payments WHERE status IN ('paid','partially_refunded','refunded')
   AND (paid_at IS NULL OR verified_amount_minor <> amount_minor);                                          -- 0 rows
SELECT order_id FROM payments WHERE status IN ('initiated','pending') GROUP BY 1 HAVING count(*) > 1;      -- 0 rows
SELECT p.id FROM payments p LEFT JOIN (SELECT payment_id, sum(amount_minor) a FROM refunds
   WHERE status IN ('pending','succeeded') GROUP BY 1) r ON r.payment_id=p.id
 WHERE p.refunded_minor <> COALESCE(r.a,0);                                                                 -- 0 rows
SELECT provider, provider_event_id FROM payment_events GROUP BY 1,2 HAVING count(*) > 1;                    -- 0 rows

-- 6. Promotion counters
SELECT p.id FROM promotions p LEFT JOIN (SELECT promotion_id, count(*) c FROM promotion_redemptions
   WHERE status IN ('pending','final') GROUP BY 1) r ON r.promotion_id=p.id
 WHERE p.used_count <> COALESCE(r.c,0);                                                                     -- 0 rows

-- 7. Access control and immutability survived the restore
SELECT 1 FROM information_schema.role_table_grants
 WHERE grantee='mg_app' AND table_name IN ('audit_log','inventory_movements','order_status_events','order_notes')
   AND privilege_type IN ('UPDATE','DELETE','TRUNCATE');                                                     -- 0 rows
SELECT tgname FROM pg_trigger WHERE tgrelid='audit_log'::regclass AND NOT tgisinternal;                      -- forbid_mutation + forbid_truncate present

-- 8. Staff: at least one active Owner; reference data present
SELECT count(*) FROM staff_users u JOIN staff_roles r ON r.id=u.role_id WHERE u.status='active' AND r.is_owner; -- >= 1
SELECT count(*) FROM permissions;                                                                            -- = code catalog size
SELECT count(*) FROM status_transitions;                                                                     -- = expected

-- 9. Search columns populated (derived data present or reindex needed)
SELECT count(*) FROM product_translations WHERE search_text = '' AND product_id IN (SELECT id FROM products WHERE status='published'); -- 0 (else run search:reindex)
```
Foreign-key integrity is guaranteed by `pg_restore --exit-on-error` (constraints are re-created and validated); query 2 confirms none were left `NOT VALID`.

## 6. Recovery scenarios

1. **Accidental data change (bad deploy/bug, DB alive):** do not restore in place. Restore the latest good dump into a scratch DB, extract the affected rows, repair via a reviewed forward-fix script in a transaction; audit-log entry by the DBA. The `audit_log` is itself in the dump, so "before" values of staff mutations help reconstruct.
2. **Loss of the DB volume / corruption:** provision DB per devops runbook → steps 1–4 of §5 into the production instance **after owner approval** (destructive replacement of data directory is the owner's/devops' action, never an agent's) → grants → `ANALYZE` → app up read-only (maintenance page) → verification queries → reopen.
3. **Total host loss:** new host (devops runbook), Docker/compose, secrets from the owner's secure store, restore DB + media from off-host copies, DNS switch. Time budget for RTO: provisioning ≤ 1.5 h, fetch+decrypt ≤ 0.5 h, restore ≤ 1 h (measured), verification and smoke ≤ 0.5 h, margin 0.5 h.
4. **Dump chain broken (no valid dump in 70 min):** alert; manual dump immediately; investigate.
5. **After any restore, reconcile business state with the outside world** (data in the dump can be older than reality): (a) run `payments.reconcile` over **all** payments updated since the dump timestamp (provider status query is authoritative) before reopening checkout; (b) re-run `orders.expire-reservations` and the stock integrity queries; (c) customers whose orders were placed after the dump are contacted manually from provider records; (d) invalidate no sessions unless compromise is suspected (then `UPDATE *_sessions SET revoked_at = now()`).

## 7. Retention and privacy of backups
- Backups contain personal data: encrypted at rest and in transit, access limited to the owner/devops key holders, retention as above (≤ 12 weeks; deleted accounts remain in older backups until they age out — documented in the privacy policy; Q-14 legal review).
- Anonymised accounts restored from an older dump re-appear un-anonymised: after any restore, re-run the anonymisation of `customers` listed in `audit_log` (`action = 'customer.anonymised'` after the dump timestamp are re-applied by `npm run privacy:reapply-anonymisation`; backend task).
- Production dumps are never restored on developer machines or CI with real data; staging/CI use the `[DEMO]` seed only. If production data must be used for a migration rehearsal it is anonymised first (`scripts/db/anonymise-for-rehearsal.sql`: replace names/e-mails/phones/addresses/IPs, drop sessions/tokens/TOTP, keep structure and cardinalities).

## 8. Monitoring and alerts (log-based per ADR-012)
`backup.last_success_age_minutes` (alert > 70), dump size delta, `pg_restore --list` failure, off-host copy age (alert > 26 h), disk free on the backup volume (alert < 20 %), last restore drill age (alert > 35 days). Alerts are logged by the backup container to stdout and surfaced through the host mechanism chosen by devops.

## 9. Pre-destructive-change checklist (DBA)
Before any contract/destructive migration, bulk data fix, or demo purge: (1) confirm a dump taken **after** the last write window and its id; (2) confirm that dump restored successfully within the last 35 days (drill log); (3) record the backup id in the task; (4) owner approval via the Team Lead; (5) run in a transaction where possible with row-count assertions; (6) re-run §5.1 verification afterwards.
