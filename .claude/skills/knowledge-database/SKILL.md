---
name: knowledge-database
description: Find verified bug precedents for data invariants, migrations and database behavior.
user-invocable: false
---

Identify the engine, isolation level, migration version and whether connections are pooled. Search `../knowledge-shared/INDEX.md` by symptom. Read only the relevant record in `LESSONS.md`: unexpected lock timeout (LES-009), parallel setup failures (LES-010), cross-row invariant (LES-014), missing seed rows (LES-023) or generated metadata (LES-024).

For example, if a deployment fails only under concurrency, separate catalog changes from ordinary writes before inferring a lock bug. Recheck with independent connections on the target engine. Report the matched ID, local conditions and observable invariant after commit. Send newly confirmed fixes to QA or Team Lead.
