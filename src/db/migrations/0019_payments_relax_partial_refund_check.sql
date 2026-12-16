-- lock: DROP/ADD CONSTRAINT takes ACCESS EXCLUSIVE on payments for the catalog change only (NOT VALID, no scan); lock_timeout 5s.
-- duration: < 1 s.
-- safe-during-traffic: yes (relaxes a CHECK; every row and every write of the previous app stays valid).
-- rollback: forward-fix only; redeploying the previous app is safe with the looser constraint.
-- Notes: MG-176. A pending refund reserves capacity, so partially_refunded may reach amount_minor; payments_refunded_le_amount_ck keeps the upper bound. Validated in 0020.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_partially_refunded_ck";--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_partially_refunded_ck" CHECK ("payments"."status" <> 'partially_refunded' OR "payments"."refunded_minor" > 0) NOT VALID;
