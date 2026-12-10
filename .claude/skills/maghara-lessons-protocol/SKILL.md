---
name: maghara-lessons-protocol
description: MAĞARA continuous-learning protocol — how verified bug fixes become reusable knowledge. Defines the lesson record format, which knowledge-* skill receives each lesson, verification requirements, and what must never be stored. Use when closing a bugfix task or drafting/curating a lesson.
user-invocable: false
---

# MAĞARA Lessons Protocol

## When a lesson is required
Every `type: bugfix` task must be **classified** before `done` (no mandatory LLM call). Classify only after independent verification (QA / code-reviewer / security-engineer pass), by grepping `knowledge-shared/INDEX.md` and the area `LESSONS.md` by keyword.

| `lesson_class` | Meaning | Task fields needed for `done` | Skills-engineer? |
|---|---|---|---|
| `none` | One-off or trivial (typo, import, CSS tweak), no reusable prevention | `lesson_note:` reason (>= 10 chars) | no |
| `covered` | An existing lesson already prevents it | `lesson: LES-NNN` (must exist) | no |
| `new` | New reusable, non-critical lesson | `lesson: queued` | later, in a batch |
| `critical` | Important architecture/security lesson, or recurring failure | `lesson: LES-NNN` recorded first | yes, immediately |

Legacy tasks without `lesson_class` still need an existing `LES-NNN`.

## Flow
1. Implementing agent adds a **lesson draft** under `New lessons or resolved bugs` only when something reusable was learned (otherwise `none`).
2. Verifier confirms the fix and the regression test.
3. Team Lead sets `lesson_class` (+ fields above). The stop hook auto-closes drafts of `none`/`covered` tasks and leaves `new` drafts queued.
4. **Batch curation:** invoke skills-engineer (Haiku) once >= 5 `new` drafts are queued, a `critical` lesson exists, or a milestone closes. Brief it with draft list and task IDs only; afterwards set the queued tasks' `lesson: LES-NNN`.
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

Other roles (UX, SEO, QA, review) record into `knowledge-shared` with a tag.

## Lesson record format
```
### LES-NNN — <short title>
- Date: YYYY-MM-DD
- Task: MG-NNN
- Component: <affected component>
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

## Never store
Secrets, tokens, credentials, connection strings, personal/user data, unverified hypotheses, failed experiments presented as solutions, or copies of upstream skill text.
