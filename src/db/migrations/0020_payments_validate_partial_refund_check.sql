-- lock: VALIDATE CONSTRAINT takes SHARE UPDATE EXCLUSIVE on payments (reads and writes continue).
-- duration: < 1 s (small table).
-- safe-during-traffic: yes.
-- rollback: forward-fix only.
-- Notes: MG-176.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE payments VALIDATE CONSTRAINT payments_partially_refunded_ck;
