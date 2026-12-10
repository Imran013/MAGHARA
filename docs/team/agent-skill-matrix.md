# MAĞARA Skill Matrix (loading strategy)

Source of truth for which skills load when. Provenance, licenses and upstream commits: `.claude/skills/REGISTRY.md` (do not read it for routing). Models: `.claude/hooks/model-policy.json`.
Last update: 2026-12-10 (MG-078).

## Loading rules
- **Preload (agent frontmatter `skills:`)** — only `maghara-team-protocol` and the agent's own `knowledge-<area>` skill (`skills-engineer` also `maghara-lessons-protocol`; `prompt-engineer` also `prompt-request-optimization`). Nothing else is preloaded.
- **On-demand** — the Team Lead lists the needed skills in the task file `skills:` field (inline list) from the table below; the agent loads each with the Skill tool before the relevant work. Mandatory = must be loaded whenever the trigger is met. An agent may load one more skill if a new domain appears mid-task.
- **Team Lead only** — `maghara-model-routing` (routing, models, escalation), `maghara-project-context` (before writing task prompts or choosing technology), `dispatching-parallel-agents`. Agents never load them.
- Lessons: agents Grep their area's `LESSONS.md` / `knowledge-shared/INDEX.md` by keyword; they never read whole lesson files.
- Upstream skills are never edited; their loading is controlled here only.

## Trigger table
| Skill | Agents | Trigger (task scope / files) | Mode |
|---|---|---|---|
| verification-before-completion | all implementers, QA | before any "done / fixed / passing" claim | mandatory (always) |
| api-design-standards | backend, frontend (client), ai, architect | REST routes, `src/server/http`, `/api/v1`, error format, pagination, idempotency | mandatory when triggered |
| nextjs-app-router | backend, frontend, seo | `app/`, route handlers, `proxy.ts`, Next config, caching, CSP | mandatory when triggered |
| typescript-strict-zod | backend, frontend, ai | Zod schemas, contracts, tsconfig, lint rules | on-demand |
| drizzle-postgres | database-administrator, backend | schema, migrations, queries, `drizzle/`, DB test setup | mandatory when triggered |
| database-engineering-practices | database-administrator, architect, backend | schema design, migrations, indexes, slow queries, backups | mandatory when triggered |
| secure-session-auth | backend, security, frontend (forms) | login, registration, reset, 2FA, sessions, staff auth | mandatory when triggered |
| owasp-security | security-engineer, code-reviewer, backend | security review, auth, input handling, files/URLs, LLM features | mandatory for security-engineer on any code/diff review |
| security-threat-model | security-engineer, architect | owner or Team Lead asks for a threat model | on-demand |
| systematic-debugging | all implementers, QA | bug or failing test with unknown root cause | mandatory when triggered |
| test-driven-development | backend, frontend | new feature or bugfix code | on-demand |
| vitest-pglite-testing | qa, backend, database-administrator | unit/module/API integration tests | on-demand |
| playwright-e2e-ts | qa, frontend | end-to-end / browser verification | on-demand |
| webapp-testing | qa | ad-hoc browser checks of the local app | on-demand |
| property-based-testing | qa, backend | parsers, validators, encoders, canonicalizers | on-demand |
| responsive-design | frontend, ui-ux-designer | layout, breakpoints, container queries | on-demand |
| accessibility | frontend, ui-ux-designer, qa | forms, dialogs, navigation, WCAG-sensitive UI | mandatory when triggered |
| react-aria-components | frontend, ui-ux-designer | combobox, select, dialog, menu, tabs, DnD | on-demand |
| frontend-design | ui-ux-designer, frontend | new visual design or reshaping UI | on-demand |
| web-design-guidelines | ui-ux-designer, frontend | UI/UX audit | on-demand |
| performance, core-web-vitals | frontend, seo | LCP/INP/CLS, load time | on-demand |
| seo, seo-search-site | seo-engineer | metadata, structured data, sitemaps, hreflang, indexation | mandatory for seo-engineer when triggered |
| rag-retrieval-engineering | ai-engineer, architect | retrieval, chunking, embeddings, reranking (out of scope until owner authorizes AI) | mandatory when triggered |
| rag-evaluation | ai-engineer, qa | before/after retrieval or prompt changes | mandatory when triggered |
| prompt-optimizer | prompt-engineer, ai-engineer | product LLM prompts, agent prompt tuning | on-demand |
| prompt-request-optimization | prompt-engineer | owner request translation | preload (prompt-engineer) |
| delivery-pipeline-baseline | devops-engineer, security | Dockerfile, compose, CI/CD, deploy, rollout | mandatory when triggered |
| documentation-conventions | documentation-agent, architect | any docs creation or update | mandatory for documentation-agent |
| find-bugs, ponytail-review, ponytail-audit, ponytail-debt | code-reviewer | diff review (find-bugs); over-engineering (ponytail-*) | on-demand |
| ponytail, maghara-ponytail-precedence | architect, devops | writing code/config or choosing dependencies; load both together | on-demand |
| receiving-code-review | implementers | handling `changes_requested` feedback | on-demand |
| graphify | architect, code-reviewer, DBA, QA, security | structural questions: callers, imports, blast radius, cycles; use focused queries only | on-demand |
| skill-scanner | skills-engineer, security | before installing any third-party skill | mandatory when triggered |
| maghara-lessons-protocol | skills-engineer; Team Lead when classifying | closing a bugfix, curating lessons | preload (skills-engineer) / on-demand |
| knowledge-* | each agent's own area | always preloaded (~200 words each); Grep LESSONS.md by keyword | preload |

## Notes
- `verification-before-completion` is no longer preloaded; the team protocol states the rule and the table makes loading mandatory before completion claims.
- Sizes (words) of the largest on-demand skills: owasp-security 2125, accessibility 1883, seo 1819, frontend-design 1516, test-driven-development 1475, skill-scanner 1368. They cost context only when loaded.
- Adding or reassigning a skill: update this table and `REGISTRY.md`; only the Skills Engineer edits skills, and only for the reasons in `maghara-model-routing`.
