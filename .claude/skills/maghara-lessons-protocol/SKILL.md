---
name: maghara-lessons-protocol
description: MAĞARA continuous-learning protocol — how verified bug fixes become reusable knowledge. Defines the lesson record format, which knowledge-* skill receives each lesson, verification requirements, and what must never be stored. Use when closing a bugfix task or drafting/curating a lesson.
user-invocable: false
---

# MAĞARA Lessons Protocol

## When a lesson is required
Every task with `type: bugfix` must produce a lesson before it is marked `done`. A lesson is recorded **only after** the fix is independently verified (QA Engineer or Code Reviewer reported pass).

## Flow
1. Implementing agent puts a **lesson draft** in its report under `New lessons or resolved bugs`.
2. Verifier (QA/Reviewer) confirms the fix and the regression test.
3. Team Lead delegates curation to the **Skills Engineer**, who appends the lesson to the correct knowledge file(s) and avoids duplication.
4. Team Lead sets `lesson: LES-NNN` in the task file and only then marks it `done`. A hook blocks `done` without it.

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
