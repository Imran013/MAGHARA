---
name: knowledge-shared
description: Find verified bug precedents for cross-area bugs, QA and team workflows.
user-invocable: false
---

Search `INDEX.md` by observed symptom, then by the invariant at risk. A backend problem can be recorded under database or security. Follow only matching IDs to their canonical `LESSONS.md` records. For orchestration, check child completion (LES-004), task gates (LES-005), path handling (LES-006) and no-op scripted edits (LES-011).

Example: a file rewrite exits successfully but the intended test is missing. Verify the changed text and that the named test actually ran. Match conditions, not keywords alone. Distinguish historical evidence from your current check. For a new reusable fix, give the independent verifier a concise stage, cause, solution and regression result.
