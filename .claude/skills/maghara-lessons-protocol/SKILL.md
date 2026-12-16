---
name: maghara-lessons-protocol
description: MAĞARA continuous-learning protocol — how verified bug fixes become reusable knowledge. Defines the lesson record format, which knowledge-* skill receives each lesson, verification requirements, and what must never be stored. Use when closing a bugfix task or drafting/curating a lesson.
user-invocable: false
---

# MAĞARA Lessons Protocol

## When a lesson is required
**Owner rule (2026-12-16): every finding from any verifier (security-engineer, code-reviewer, qa-engineer, mobile-qa-engineer), at any severity and on any task type, becomes a lesson** once its fix passes verification, so agents do not repeat it on the next project. This overrides the `none` class and the "one-off" skip below for verifier findings. If an existing lesson already covers it, write nothing (mark the task `covered`). Write the prevention rule so it applies outside this codebase.

Every `type: bugfix` task must be **classified** before `done`. Classify only after independent verification (QA / Mobile QA / code-reviewer / security-engineer pass), by grepping `knowledge-shared/INDEX.md` and the area `LESSONS.md` by keyword.

| `lesson_class` | Meaning | Task fields needed for `done` | Skills-engineer? |
|---|---|---|---|
| `none` | One-off or trivial (typo, import, CSS tweak), no reusable prevention | `lesson_note:` reason (>= 10 chars) | no |
| `covered` | An existing lesson already prevents it | `lesson: LES-NNN` (must exist) | no |
| `new` | New reusable, non-critical lesson | `lesson: queued` | later, in a batch |
| `critical` | Important architecture/security lesson, or recurring failure | `lesson: LES-NNN` recorded first | yes, immediately |

Legacy tasks without `lesson_class` still need an existing `LES-NNN`.

## Flow
1. Implementing agent adds a **lesson draft** under `New lessons or resolved bugs` only when something reusable was learned (otherwise `none`).
2. Independent QA, Mobile QA or Security runs the regression and reports `verified_fix: stage | mistake and cause | fix | passing check` in `New lessons or resolved bugs`. A code review can verify the task but is not a regression run. Team Lead can supply the same facts after personally running the check on another author's work.
3. Team Lead checks the evidence, records the sanitized facts in the task log for later retrieval (the hook stores metadata only) and sets `lesson_class`. The stop hook closes `none`/`covered` drafts and leaves `new` drafts queued.
4. For a new verified reusable fix, route the facts to Skills Engineer (Haiku) with `lesson-curation` and narrowly assigned knowledge paths. Critical fixes require immediate curation. Batch deferred `new` entries at five queued tasks or milestone close. After curation set `lesson: LES-NNN` on each source task.
5. No internet research for lessons. Never call skills-engineer for typos, import fixes, trivial CSS, already-documented problems or one-offs.

## Routing
| Affected area | Knowledge file |
|---|---|
| UI, components, client state, styling | `.claude/skills/knowledge-frontend/LESSONS.md` |
| API, server logic, integrations | `.claude/skills/knowledge-backend/LESSONS.md` |
| Schema, migrations, queries, indexes, vectors-as-storage | `.claude/skills/knowledge-database/LESSONS.md` |
| RAG, embeddings, retrieval, reranking, LLM prompts, evals | `.claude/skills/knowledge-ai/LESSONS.md` |
| CI/CD, infra, build, deploy, env | `.claude/skills/knowledge-devops/LESSONS.md` |
| Vulnerabilities, authN/Z, secrets handling | `.claude/skills/knowledge-security/LESSONS.md` |
| Cross-cutting (affects 2+ areas) | Full entry in `knowledge-shared`, one-line pointer in each affected file |

Choose one or two tags by underlying cause, never by reporter. Use `mobile`, `ios`, `android`, `design`, `seo`, `qa` (test defects only), `prompt`, `documentation` or `architecture` in the shared file when no dedicated file applies. Reserve `shared` alone for team-wide practice. A UI bug found by QA is `frontend`; missing API authorization is `backend, security`. Keep one full record and link it from the index.

## Lesson record format
```
### LES-NNN — <short title>
- Date: YYYY-MM-DD
- Task: MG-NNN
- Component: <affected component>
- Stage: <design | implementation | integration | migration | testing | build | release | operations>
- Bug: <observable symptom>
- Root cause: <verified cause>
- Incorrect approach: <what was tried / what caused it>
- Verified solution: <what fixed it>
- Prevention: <rule to follow next time>
- Regression test: <test path::name>
- Files: <relevant paths>
- Verified by: <agent>
```
IDs are global and sequential across all knowledge files (check `knowledge-shared/INDEX.md`).

Each index row also carries `Applies to` (comma-separated path globs where the mistake can recur; empty for pure process lessons) and `Level` (`critical` or empty; use `critical` rarely, it is shown on every task of the area). The dispatch hook suggests at most three IDs from these columns plus the title, so keep globs narrow.

## Never store
Secrets, tokens, credentials, connection strings, personal/user data, unverified hypotheses, failed experiments presented as solutions, or copies of upstream skill text.
