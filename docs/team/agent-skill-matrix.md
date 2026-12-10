# MAĞARA Agent-to-Skill Matrix

Owner: Skills Engineer. Source of truth for agent frontmatter `skills:` lists (the Team Lead applies them to `.claude/agents/*.md`). Skill details and provenance: `.claude/skills/REGISTRY.md`.
Last update: 2026-12-08 (MG-017).

- **Preload** = listed in the agent's frontmatter `skills:`; full content is loaded at agent start. Kept minimal to save context.
- **On-demand** = the agent invokes the skill (Skill tool) or the Team Lead names it in the task file when relevant. Not preloaded.
- Every agent preloads `maghara-team-protocol` and its knowledge skill. Agents whose lessons route to `knowledge-shared` (per `maghara-lessons-protocol`) preload `knowledge-shared`; verifiers read the area knowledge file of the task being verified on demand.
- Stack-specific skills (MG-017, stack per ADR-002..011): `nextjs-app-router`, `drizzle-postgres`, `typescript-strict-zod`, `secure-session-auth`, `playwright-e2e-ts`, `vitest-pglite-testing`, `react-aria-components`. Deferred skills are listed in REGISTRY.

## 1. team-lead (main session)
Main session has no agent frontmatter; these are the skills the Team Lead consults.
- Uses: `maghara-team-protocol`, `maghara-lessons-protocol`, `maghara-project-context`, `knowledge-shared`, `dispatching-parallel-agents`, `verification-before-completion`
- On-demand: `prompt-request-optimization`
- Why: coordinates and verifies agent reports with evidence; only role that dispatches parallel agents.

## 2. prompt-engineer
- Preload: `maghara-team-protocol`, `knowledge-shared`, `maghara-project-context`, `prompt-request-optimization`, `prompt-optimizer`
- On-demand: `knowledge-ai`, `rag-evaluation`
- Why: turns Azerbaijani requests into English task prompts consistent with recorded decisions; eval-driven prompt work for product LLM prompts.

## 3. skills-engineer
- Preload: `maghara-team-protocol`, `maghara-lessons-protocol`, `knowledge-shared`, `skill-scanner`
- On-demand: none (reads `knowledge-*` files directly when curating)
- Why: vets third-party skills before install; curates lessons and the global index.

## 4. software-architect
- Preload: `maghara-team-protocol`, `knowledge-shared`, `maghara-project-context`, `graphify`, `ponytail`, `maghara-ponytail-precedence`, `ponytail-audit`
- On-demand: `security-threat-model`, `api-design-standards`, `database-engineering-practices`, `rag-retrieval-engineering`, `delivery-pipeline-baseline`, `documentation-conventions`
- Why: owns decisions (ADR log); domain standards loaded only for the decision at hand.

## 5. ui-ux-designer
- Preload: `maghara-team-protocol`, `knowledge-frontend`, `knowledge-shared`, `frontend-design`, `accessibility`
- On-demand: `react-aria-components`, `web-design-guidelines`, `responsive-design`
- Why: distinctive, accessible design from the start; UI checklist and responsive patterns when specifying layouts.

## 6. frontend-engineer
- Preload: `maghara-team-protocol`, `knowledge-frontend`, `verification-before-completion`, `test-driven-development`, `responsive-design`, `nextjs-app-router`, `ponytail`, `maghara-ponytail-precedence`
- On-demand: `react-aria-components`, `typescript-strict-zod`, `playwright-e2e-ts`, `accessibility`, `performance`, `core-web-vitals`, `web-design-guidelines`, `frontend-design`, `api-design-standards`, `webapp-testing`, `systematic-debugging`, `receiving-code-review`, `maghara-lessons-protocol`
- Why: test-first, verified, responsive implementation; performance/a11y/design skills when the task touches them.

## 7. backend-engineer
- Preload: `maghara-team-protocol`, `knowledge-backend`, `verification-before-completion`, `test-driven-development`, `api-design-standards`, `nextjs-app-router`, `drizzle-postgres`, `typescript-strict-zod`, `secure-session-auth`, `vitest-pglite-testing`, `graphify`, `ponytail`, `maghara-ponytail-precedence`
- On-demand: `owasp-security`, `database-engineering-practices`, `knowledge-database`, `property-based-testing`, `systematic-debugging`, `receiving-code-review`, `maghara-lessons-protocol`
- Why: every endpoint follows the contract standards and is test-first; security/DB guidance when touched.

## 8. ai-engineer
- Preload: `maghara-team-protocol`, `knowledge-ai`, `verification-before-completion`, `rag-retrieval-engineering`, `rag-evaluation`
- On-demand: `prompt-optimizer`, `owasp-security` (LLM Top 10 / Agentic sections), `database-engineering-practices` (vector storage), `api-design-standards` (streaming), `test-driven-development`, `property-based-testing`, `systematic-debugging`, `receiving-code-review`, `maghara-lessons-protocol`
- Why: retrieval rules and mandatory eval are needed on every AI task; the rest is situational.

## 9. database-administrator
- Preload: `maghara-team-protocol`, `knowledge-database`, `verification-before-completion`, `database-engineering-practices`, `drizzle-postgres`, `graphify`, `ponytail`, `maghara-ponytail-precedence`
- On-demand: `vitest-pglite-testing`, `rag-retrieval-engineering` (vector storage context), `owasp-security`, `test-driven-development`, `systematic-debugging`, `receiving-code-review`, `maghara-lessons-protocol`
- Why: schema, migration, indexing, vector, and backup rules apply to every DB task.

## 10. devops-engineer
- Preload: `maghara-team-protocol`, `knowledge-devops`, `verification-before-completion`, `delivery-pipeline-baseline`, `ponytail`, `maghara-ponytail-precedence`
- On-demand: `owasp-security` (config-and-supply-chain reference), `database-engineering-practices` (migrations, backups), `systematic-debugging`, `receiving-code-review`, `maghara-lessons-protocol`
- Why: container/CI/CD baseline applies to every infra task; security references for pipeline hardening.

## 11. security-engineer
- Preload: `maghara-team-protocol`, `knowledge-security`, `owasp-security`, `graphify`
- On-demand: `secure-session-auth`, `security-threat-model`, `find-bugs`, `skill-scanner`, `delivery-pipeline-baseline`, `api-design-standards`, `maghara-lessons-protocol`
- Why: OWASP web + LLM + agentic standards for every review; threat modeling and skill vetting when requested.

## 12. qa-engineer
- Preload: `maghara-team-protocol`, `knowledge-shared`, `verification-before-completion`, `webapp-testing`, `playwright-e2e-ts`, `vitest-pglite-testing`, `graphify`
- On-demand: `nextjs-app-router`, `test-driven-development`, `property-based-testing`, `rag-evaluation`, `accessibility`, `core-web-vitals`, `performance`, `systematic-debugging`, `maghara-lessons-protocol`, area `knowledge-*` of the task under test
- Why: evidence-based verification in a real browser; AI, a11y, and performance verification methods loaded per task.

## 13. code-reviewer
- Preload: `maghara-team-protocol`, `knowledge-shared`, `find-bugs`, `graphify`, `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `maghara-ponytail-precedence`
- On-demand: `nextjs-app-router`, `drizzle-postgres`, `typescript-strict-zod`, `secure-session-auth`, `owasp-security`, `api-design-standards`, `database-engineering-practices`, `rag-retrieval-engineering`, `web-design-guidelines`, `accessibility`, `maghara-lessons-protocol`, area `knowledge-*` of the change
- Why: structured diff review on every task; domain standards loaded to match the changed area.

## 14. seo-engineer
- Preload: `maghara-team-protocol`, `knowledge-shared`, `seo`, `seo-search-site`
- On-demand: `core-web-vitals`, `performance`, `accessibility`
- Why: general SEO plus search-site-specific indexation rules; performance skills for page-experience work.

## 15. documentation-agent
- Preload: `maghara-team-protocol`, `knowledge-shared`, `documentation-conventions`
- On-demand: `maghara-project-context`, `api-design-standards`
- Why: consistent doc types, locations, and definition-of-done; decisions and API standards referenced when documenting them.

## Summary table (preload counts)

| Agent | Preload count | Preloaded skills |
|---|---|---|
| prompt-engineer | 5 | maghara-team-protocol, knowledge-shared, maghara-project-context, prompt-request-optimization, prompt-optimizer |
| skills-engineer | 4 | maghara-team-protocol, maghara-lessons-protocol, knowledge-shared, skill-scanner |
| software-architect | 7 | maghara-team-protocol, knowledge-shared, maghara-project-context, graphify, ponytail, maghara-ponytail-precedence, ponytail-audit |
| ui-ux-designer | 5 | maghara-team-protocol, knowledge-frontend, knowledge-shared, frontend-design, accessibility |
| frontend-engineer | 8 | maghara-team-protocol, knowledge-frontend, verification-before-completion, test-driven-development, responsive-design, nextjs-app-router, ponytail, maghara-ponytail-precedence |
| backend-engineer | 13 | maghara-team-protocol, knowledge-backend, verification-before-completion, test-driven-development, api-design-standards, nextjs-app-router, drizzle-postgres, typescript-strict-zod, secure-session-auth, vitest-pglite-testing, graphify, ponytail, maghara-ponytail-precedence |
| ai-engineer | 5 | maghara-team-protocol, knowledge-ai, verification-before-completion, rag-retrieval-engineering, rag-evaluation |
| database-administrator | 8 | maghara-team-protocol, knowledge-database, verification-before-completion, database-engineering-practices, drizzle-postgres, graphify, ponytail, maghara-ponytail-precedence |
| devops-engineer | 6 | maghara-team-protocol, knowledge-devops, verification-before-completion, delivery-pipeline-baseline, ponytail, maghara-ponytail-precedence |
| security-engineer | 4 | maghara-team-protocol, knowledge-security, owasp-security, graphify |
| qa-engineer | 7 | maghara-team-protocol, knowledge-shared, verification-before-completion, webapp-testing, playwright-e2e-ts, vitest-pglite-testing, graphify |
| code-reviewer | 8 | maghara-team-protocol, knowledge-shared, find-bugs, graphify, ponytail-review, ponytail-audit, ponytail-debt, maghara-ponytail-precedence |
| seo-engineer | 4 | maghara-team-protocol, knowledge-shared, seo, seo-search-site |
| documentation-agent | 3 | maghara-team-protocol, knowledge-shared, documentation-conventions |

## Maintenance
- When a stack ADR is accepted, the Skills Engineer evaluates technology-specific skills (see REGISTRY "Revisit triggers"), updates this matrix and REGISTRY, and the Team Lead syncs agent frontmatter.
- On-demand use requires agents to have access to the Skill tool (or the Team Lead names the skill path in the task file).
