---
name: ponytail
description: Simplify an implementation or dependency choice without dropping acceptance criteria.
---

Look for an existing path that already solves the task. Prefer the smallest complete change preserving callers, data integrity and the required evidence. Remove speculative options and abstractions that have only one use. Defer complexity only when the known limit and trigger for revisiting it are clear. A shortcut cannot waive the repository's safety, testing or correctness requirements.

**Decision:** can an existing standard-library feature, repository utility or database constraint enforce the requirement at its source? Compare failure behavior and operational cost, not just lines saved. Consider whether new configuration, dependencies or state need their own deployment and recovery path.

Example: a unique key on a shared database can enforce uniqueness across service replicas. An in-memory set is shorter but loses the guarantee after a restart. Conversely, an isolated display formatter rarely needs a new package or a service. Verify a representative caller and the boundary most likely to break when simplifying.

Read `GUIDE.md` (section Levels) only when choosing between lite, full and ultra simplification; otherwise do not open it.
