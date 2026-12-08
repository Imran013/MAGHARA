# Global Lesson Index

Single source of truth for lesson IDs across all `knowledge-*` skills. Maintained by the Skills Engineer per `maghara-lessons-protocol`.

**Next ID: LES-007**

Procedure when adding a lesson: take the Next ID, append the full record to the routed `LESSONS.md` (plus pointers for cross-cutting lessons), add a row below, then increment Next ID. Never reuse or renumber IDs.

| ID | Title | Area(s) | Task | Primary file | Date | Status |
|---|---|---|---|---|---|---|
| LES-001 | Shell analysis must use one quote grammar, taken from the lexer | security | MG-005 | knowledge-security/LESSONS.md | 2026-12-08 | active |
| LES-002 | Split shell commands into words before removing quotes | security | MG-005 | knowledge-security/LESSONS.md | 2026-12-08 | active |
| LES-003 | PreToolUse hooks fail open on timeout unless `onFailure: "block"` is set | security | MG-005 | knowledge-security/LESSONS.md | 2026-12-08 | active |
| LES-004 | Background subagents report through `SubagentHandback`; SubagentStop must read it and not block them | process | MG-005 | knowledge-shared/LESSONS.md | 2026-12-08 | active |
| LES-005 | Keep a Team Lead guard-path task `in_progress`/`changes_requested` until its edits are finished | process | MG-005 | knowledge-shared/LESSONS.md | 2026-12-08 | active |
| LES-006 | Under the OS sandbox `$TMPDIR` is a scratch path; project paths must never count as scratch | devops, security | MG-005 | knowledge-shared/LESSONS.md (pointer: knowledge-security; knowledge-devops pending) | 2026-12-08 | active |
