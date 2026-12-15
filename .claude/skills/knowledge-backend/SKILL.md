---
name: knowledge-backend
description: Find verified bug precedents for services, contracts and jobs.
user-invocable: false
---

Trace one failed request or job. Note the last correct boundary (validation, authorization, transaction, delivery or retry) and what the caller observed. Search `LESSONS.md` by symptom, then follow only the matching ID to its evidence. Use `../knowledge-shared/INDEX.md` for cross-area cases.

**Example:** an accepted locale fails during registration. Check the request enum against the actual reference rows in a migrated database (LES-023) before weakening validation. If the value exists, inspect the writer's connection and transaction visibility instead.

Check engine, framework and deployment assumptions before applying a previous fix. Reproduce the triggering condition with a small fixture and verify both the response and durable state. Report the matching ID, local evidence and any important difference. No match is a valid result. Return novel verified cases to QA or Team Lead for `verified_fix`.
