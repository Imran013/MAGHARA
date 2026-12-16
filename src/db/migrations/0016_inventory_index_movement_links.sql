-- no-transaction
-- lock: CREATE INDEX CONCURRENTLY on inventory_movements (SHARE UPDATE EXCLUSIVE; reads and writes continue).
-- duration: < 1 s (both partial indexes are empty when built).
-- safe-during-traffic: yes.
-- rollback: forward-fix only; an INVALID index left by a failed build is dropped CONCURRENTLY by the owner before the re-run.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "inventory_movements_order_idx" ON "inventory_movements" USING btree ("order_id") WHERE "inventory_movements"."order_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "inventory_movements_reservation_idx" ON "inventory_movements" USING btree ("reservation_id") WHERE "inventory_movements"."reservation_id" IS NOT NULL;
