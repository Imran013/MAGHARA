---
name: knowledge-ai
description: Find verified bug precedents for retrieval, indexing and model integration.
user-invocable: false
---

Identify the failing layer: ingestion, retrieval, ranking, prompt assembly, generation or evaluation. Capture one sanitized query, expected document and first stage that loses it. Search `../knowledge-shared/INDEX.md` by symptom, technology and underlying invariant. Follow matching IDs to their evidence and check model, index and framework versions.

Example: if the expected passage is absent from candidates, tuning the answer prompt cannot recover it. Use a matching local record if one exists; otherwise measure the first failing stage. Report a verified match or clearly label a new hypothesis. Send an independently checked reusable fix to QA or Team Lead for `verified_fix`.
