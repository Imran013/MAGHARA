# MAĞARA Skill Registry

Maintained by the Skills Engineer. Last update: 2026-12-15 (AI Team sync).
Agent assignments are defined in `.claude/hooks/skill-policy.json` and documented in `docs/team/agent-skill-matrix.md`.

Rules:
- `.upstream` records the pinned source and adaptations. Preserve licenses, original guides and references; short entry points are local adaptations. Only Skills Engineer updates pinned content after review.
- Custom, knowledge, and protocol skills have no `.upstream` file.
- Update this file whenever a skill is added, removed, upgraded (new commit), or reassigned.

## Installed skills

### Upstream (19)

| Name | Source | Commit | License | Purpose |
|---|---|---|---|---|
| frontend-design | [anthropics/skills](https://github.com/anthropics/skills) `skills/frontend-design` | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 | Intentional, non-templated visual design: token plan, typography, layout, restraint, UI copy |
| webapp-testing | [anthropics/skills](https://github.com/anthropics/skills) `skills/webapp-testing` | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 | Browser verification of local web apps with Playwright (Python); `scripts/with_server.py` manages local servers |
| performance | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) `skills/performance` | afa8da942115f2961fdbfa80807ea0b232ff6c00 | MIT | Evidence-led web performance: budgets, critical path, images, fonts, caching, runtime, third parties |
| core-web-vitals | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) `skills/core-web-vitals` | afa8da942115f2961fdbfa80807ea0b232ff6c00 | MIT | LCP/INP/CLS diagnosis and fixes with field + lab data (references `performance/references/MEASUREMENT.md`; keep both installed) |
| accessibility | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) `skills/accessibility` | afa8da942115f2961fdbfa80807ea0b232ff6c00 | MIT | WCAG 2.2 audit and remediation patterns |
| seo | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) `skills/seo` | afa8da942115f2961fdbfa80807ea0b232ff6c00 | MIT | Technical/on-page SEO, structured data, sitemaps, AI discoverability |
| web-design-guidelines | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `skills/web-design-guidelines` | 5a37a6329fbad3666c3207392a6a7c0110e92efb | MIT (declared in repo README; no license file upstream) | UI code review checklist (a11y, focus, forms, motion, content, i18n); rules bundled and pinned (SHA-256 verified), no network fetch |
| responsive-design | [wshobson/agents](https://github.com/wshobson/agents) `plugins/ui-design/skills/responsive-design` | e66c24f24d475dff3d34cc3042038b4003ced44e | MIT | Mobile-first layouts, container queries, fluid type, breakpoint strategy (CSS-level, framework-neutral) |
| owasp-security | [agamm/claude-code-owasp](https://github.com/agamm/claude-code-owasp) `.claude/skills/owasp-security` | 1ae29cb22518560e3625d77f2ae64f61647d9201 | MIT | Security review + secure implementation: OWASP Top 10:2025, ASVS 5.0, LLM Top 10 (2026), Agentic Top 10, config/supply chain, 20+ languages |
| security-threat-model | [openai/skills](https://github.com/openai/skills) `skills/.curated/security-threat-model` | 49f948faa9258a0c61caceaf225e179651397431 | Apache-2.0 | Repository-grounded threat modeling (trust boundaries, abuse paths, mitigations) |
| find-bugs | [getsentry/skills](https://github.com/getsentry/skills) `skills/find-bugs` | a582c51ee29d0f35e6ac321340796f77d43da733 | Apache-2.0 | Structured diff review for bugs and security issues with pre-conclusion audit (uses `git`/`gh` to get the diff) |
| skill-scanner | [getsentry/skills](https://github.com/getsentry/skills) `skills/skill-scanner` | a582c51ee29d0f35e6ac321340796f77d43da733 | Apache-2.0 | Security vetting of third-party skills (static scan script + manual review phases) |
| prompt-optimizer | [getsentry/skills](https://github.com/getsentry/skills) `skills/prompt-optimizer` | a582c51ee29d0f35e6ac321340796f77d43da733 | Apache-2.0 | Eval-driven creation/optimization of system, agent, and product LLM prompts; model-family adapters |
| systematic-debugging | [obra/superpowers](https://github.com/obra/superpowers) `skills/systematic-debugging` | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT | Root-cause-first debugging process (4 phases), tracing, defense-in-depth |
| test-driven-development | [obra/superpowers](https://github.com/obra/superpowers) `skills/test-driven-development` | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT | Red-green-refactor discipline; writing tests that catch real breaks |
| verification-before-completion | [obra/superpowers](https://github.com/obra/superpowers) `skills/verification-before-completion` | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT | Evidence before completion claims; applies to agent reports |
| receiving-code-review | [obra/superpowers](https://github.com/obra/superpowers) `skills/receiving-code-review` | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT | Technically rigorous handling of review feedback (status `changes_requested`) |
| dispatching-parallel-agents | [obra/superpowers](https://github.com/obra/superpowers) `skills/dispatching-parallel-agents` | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT | Splitting independent work across parallel agents with precise context |
| property-based-testing | [trailofbits/skills](https://github.com/trailofbits/skills) `plugins/property-based-testing/skills/property-based-testing` | 149d7b21f4067765b82e67029730b42d228ef4b4 | CC-BY-SA-4.0 | Property-based tests (roundtrip, idempotence, invariants) — useful for normalization, tokenization, ranking, serialization |

Notes on upstream skills:
- obra/superpowers skills reference sibling skills as `superpowers:<name>`; in this project those resolve to the identically named local skills (`test-driven-development`, `verification-before-completion`). References to `superpowers:writing-skills` point to a skill that is intentionally not installed.
- skill-scanner: its GUIDE.md text contains the literal sequence ``!`command` `` while documenting load-time command syntax. If the harness expands it, it can only run the no-op shell builtin `command`. Its `scripts/scan_skill.py` is read-only (stdout JSON) and needs `pyyaml` (via `uv run`, which downloads it from PyPI); if unavailable, use the manual phases.
- webapp-testing: example scripts write screenshots to `/tmp` and `/mnt/user-data/outputs`; agents must write artifacts to the session scratchpad or a project-owned path instead. Requires Python Playwright (to be installed only after the test tooling decision).
- find-bugs: Phase 1 uses `gh repo view` to find the default branch; with no GitHub remote, use `git diff main...HEAD`.
- owasp-security: version claims verified on 2026-12-07 (OWASP LLM Top 10 2026 edition, published Aug 2026, LLM01–LLM05 order matches the OWASP GenAI project README).

### Pinned guides (4) — ponytail, MG-067

| Name | Source | Commit | License | Purpose |
|---|---|---|---|---|
| ponytail | [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) tag v5.3.3 `skills/ponytail/SKILL.md` (blob d64edd32265ba21cbf5270158f04e97d96925f27) | 7801d061243d7b753bad0e0b3c057cd250b11755 | MIT | Trim unrequested extras while building |
| ponytail-review | same, `skills/ponytail-review/SKILL.md` (blob a50e3ac6ded6fccc9edae34ce37877bbce11e3fa) | 7801d061243d7b753bad0e0b3c057cd250b11755 | MIT | Review a diff for over-engineering |
| ponytail-audit | same, `skills/ponytail-audit/SKILL.md` (blob ff9a95480700600fe2664d2d0906a4d750b2da0b) | 7801d061243d7b753bad0e0b3c057cd250b11755 | MIT | Audit for simplification opportunities |
| ponytail-debt | same, `skills/ponytail-debt/SKILL.md` (blob 3124f520a65d2a4fa75a2f5db6225c38ebdb8620) | 7801d061243d7b753bad0e0b3c057cd250b11755 | MIT | List `shortcut:` debt (read-only git grep) |

Notes: skills-only install; upstream plugin, hooks, band webhook, config writes and commands are NOT installed. Each skill dir holds a compact SKILL.md, GUIDE.md plus upstream MIT `LICENSE`. No auto-update; upgrade = re-vet + new pin. `ponytail-gain` and `ponytail-help` deliberately skipped (describe plugin mechanics absent here). Local rules: custom skill `maghara-ponytail-precedence` (required with each ponytail skill; ponytail loses every conflict). Security verdict: MG-067 (approve with conditions).

### Upstream derivative (1) — modified copy, MG-066

| Name | Source | Commit | License | Purpose |
|---|---|---|---|---|
| graphify | [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) tag v0.9.129 (`graphify/skill.md`, PyPI graphifyy 0.9.129) | 10e7522ede1b4ddd1421bdc6c710988dfe9bc35a | Apache-2.0 | Query the local repo code knowledge graph (def/callers/importers/affected/query) via the guarded wrapper `tools/graphify/graphify.sh`; install, clone/add/watch, hook and subagent flows removed (see `.claude/skills/graphify/UPSTREAM.md`). Tool and MCP/hook sources: `tools/graphify/`. Security conditions C1-C10 in MG-066. |

### Custom (17)

| Name | Type | Purpose |
|---|---|---|
| prompt-request-optimization | custom | Azerbaijani/mixed-language owner requests → English task prompts with scope, testable acceptance criteria, ambiguity glossary |
| rag-retrieval-engineering | custom | Vendor-neutral RAG pipeline rules: chunking, embeddings versioning, true hybrid retrieval + RRF, reranking, ACL filtering, grounding/citations, Azerbaijani text handling |
| rag-evaluation | custom | Golden sets, retrieval/generation metrics, LLM-as-judge calibration, regression gates, online signals |
| database-engineering-practices | custom | Engine-agnostic schema, constraints, expand/contract migrations, plan-driven indexing, transactions, vector storage, backup/restore drills |
| api-design-standards | custom | HTTP API contract rules: RFC 9457 errors, cursor pagination, idempotency keys, versioning, rate limits, tracing, SSE streaming for AI answers |
| delivery-pipeline-baseline | custom | Platform-agnostic Docker hardening, CI stages/gates, artifact promotion, secrets, migration ordering, rollout/rollback, observability minimum |
| seo-search-site | custom | SEO specific to search-centric sites: internal search/facet indexation, curated landing pages, rendering, hreflang, AI crawler policy |
| documentation-conventions | custom | Doc types and locations (Diátaxis), required sections, style, docs definition-of-done |
| nextjs-app-router | custom (stack) | Next.js 16.5 App Router rules: RSC boundaries, proxy.ts, thin route handlers, Cache Components, CSP nonce, instrumentation.ts, no Server Actions. Source: nextjs.org/docs |
| drizzle-postgres | custom (stack) | Drizzle 0.45 / drizzle-kit 0.31 / PG 18 / PGlite 0.6: schema, queries, transactions, reviewed migrations, driver factory. Source: orm.drizzle.team, pglite.dev |
| typescript-strict-zod | custom (stack) | TS 6.0 strict config, Zod 4.6 contract schemas, RFC 9457 mapping, zod-openapi 6. Source: zod.dev, typescriptlang.org |
| secure-session-auth | custom (stack) | ADR-005 recipes: hashed session tokens, __Host- cookies, CSRF guard, argon2id, TOTP + recovery codes, enumeration safety, ASVS 5.0 mapping. Source: thecopenhagenbook.com, OWASP |
| playwright-e2e-ts | custom (stack) | Playwright 1.65 TS suite: config, fixtures, auth state + TOTP, axe, traces, snapshot policy. Source: playwright.dev |
| vitest-pglite-testing | custom (stack) | Vitest 5.1 + PGlite 0.6: template-clone DB, in-process handler tests, TEST_DATABASE_URL switch, fast-check, coverage. Source: vitest.dev, pglite.dev |
| react-aria-components | custom (stack) | RAC 1.23 patterns with CSS Modules + tokens: combobox, dialog, menu, tabs, DnD reorder, forms. Source: react-aria docs |
| maghara-project-context | custom (context) | Living record of project decisions; `DECISIONS.md` ADR log |
| maghara-ponytail-precedence | custom (policy) | Precedence rules for ponytail skills: team protocol, acceptance criteria, tests, security always win (MG-067) |

### Knowledge (7) — verified project lessons, `user-invocable: false`

| Name | Area |
|---|---|
| knowledge-frontend | UI, client state, styling |
| knowledge-backend | API, server logic, integrations |
| knowledge-database | schema, migrations, queries, vectors-as-storage |
| knowledge-ai | RAG, embeddings, retrieval, reranking, prompts, evals |
| knowledge-devops | CI/CD, infra, build, deploy, env |
| knowledge-security | vulnerabilities, authN/Z, secrets handling |
| knowledge-shared | cross-cutting + UX/SEO/QA/review/docs/process; holds `INDEX.md` |

### Protocol (3) — pre-existing, owned by Team Lead

| Name | Purpose |
|---|---|
| maghara-team-protocol | Task IDs, statuses, ownership, mandatory report, language policy |
| maghara-lessons-protocol | Lesson lifecycle, routing, record format |
| maghara-model-routing | Claude model escalation and risk policy |

### AI Team additions (14)

| Skill | Purpose | Source |
|---|---|---|
| android-compose | Adaptive Compose layouts, state restoration and frame drops. | [skills](android-compose/.upstream) · 3b5552aefa4cdf0fe5996a002ff4dea7f0e14fe9 · Apache-2.0 |
| android-test-strategy | Select JVM or device tests for Android behavior. | [skills](android-test-strategy/.upstream) · 3b5552aefa4cdf0fe5996a002ff4dea7f0e14fe9 · Apache-2.0 |
| eas-app-stores | EAS builds, TestFlight and Google Play release checks. | [skills](eas-app-stores/.upstream) · 6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f · MIT |
| expo-data-fetching | Mobile cache, refresh and offline request states. | [skills](expo-data-fetching/.upstream) · 6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f · MIT |
| expo-native-ui | Mobile screen layout, gestures and platform controls. | [skills](expo-native-ui/.upstream) · 6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f · MIT |
| expo-router | Expo Router screens, links and back stacks. | [skills](expo-router/.upstream) · 6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f · MIT |
| maestro-mobile-testing | Maestro mobile E2E flows and flaky test diagnosis. | [maestro-mobile-testing-skill](maestro-mobile-testing/.upstream) · 0233c6b7f38dceede83d23f6b43c7c2bf3cb1329 · MIT |
| react-native-best-practices | Profile React Native startup, scrolling and memory. | [agent-skills](react-native-best-practices/.upstream) · 59e9d17446a248b21d86f078fcd0bd2d36db1ca4 · MIT |
| swift-concurrency | Swift actor isolation, cancellation and Sendable errors. | [Swift-Concurrency-Agent-Skill](swift-concurrency/.upstream) · 3b1580d8398e0b5408b3bf0bada0e941a1cfc642 · MIT |
| swiftui-expert-skill | SwiftUI ownership, identity and view updates. | [SwiftUI-Agent-Skill](swiftui-expert-skill/.upstream) · 62bd760f005093d1e2e4de5db156e456a5f96400 · MIT |
| ui-ux-pro-max | Choose UI tokens, type, palettes, charts and platform patterns from local design data. | [ui-ux-pro-max-skill](ui-ux-pro-max/.upstream) · dc798091282c826f85948d65968ac75492e62b9d · MIT |
| unslop | Polish an existing interface using the product's own data, language and visual identity. | Condensed adaptation of [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky · CC BY 4.0 |
| team-lead-routing | Team Lead only. Decompose work, select the least costly qualified profile and verify handoffs. | Local |
| lesson-curation | Curate an independently verified bug fix into a reusable, indexed prevention rule. | Local |

### Provenance note (MG-017)
The seven `custom (stack)` skills were authored from the official documentation of the pinned versions; no upstream skill was installed for them. No upstream candidate was evaluated or scanned in this run (no network access to upstream repos from this session), so none was adopted. API/option names are from knowledge of the documented APIs and were not executed against the pinned packages; implementers must confirm against the pinned-version docs and report drift to the Skills Engineer. Deferred: `maghara-backend-conventions` (after M0 scaffold), `next-intl-az` (before M0 S0.11), `docker-compose-node` (before M0 S0.8/S0.9), `pg-boss-jobs` (before M5), `sharp-media-pipeline` (before M2 S2.4).

## Rejected candidates

Repositories inspected (shallow clones, commits as above unless noted): anthropics/skills, obra/superpowers, trailofbits/skills, addyosmani/web-quality-skills, vercel-labs/agent-skills, getsentry/skills, cloudflare/skills (47dfc2ce), cloudflare/security-audit-skill (c1c8a8c1), openai/skills, Jeffallan/claude-skills (a18b83dc), wshobson/agents, agamm/claude-code-owasp.

| Candidate | Reason |
|---|---|
| anthropics: skill-creator | Heavyweight (~5.6k lines), interactive eval viewer starting a local HTTP server, spawns `claude -p` subprocesses; not needed for current scope (skill-scanner + protocols suffice). Revisit if skill eval benchmarking is required. |
| anthropics: doc-coauthoring | Interactive human co-authoring workflow (not suited to subagents); no license file in skill dir. Replaced by `documentation-conventions`. |
| anthropics: claude-api | LLM provider not chosen (stack-specific). Revisit after model-provider ADR. |
| anthropics: mcp-builder, web-artifacts-builder, theme-factory, canvas-design, algorithmic-art, brand-guidelines, docx, xlsx, pptx, pdf, internal-comms, slack-gif-creator, academy-guide, discernment-nudge | Not relevant to product engineering scope. |
| obra/superpowers: writing-plans, executing-plans, subagent-driven-development, requesting-code-review | Assume an agent dispatches its own subagents/reviewers; conflicts with hub-and-spoke protocol (only Team Lead delegates; verifiers assigned by Team Lead). |
| obra/superpowers: brainstorming, using-superpowers | Force-trigger meta-skills ("MUST use before any creative work"); brainstorming bundles scripts for a local visual companion server. Conflicts with Team Lead-led requirements flow. |
| obra/superpowers: using-git-worktrees, finishing-a-development-branch | Git workflow decisions belong to Team Lead; not yet defined. |
| obra/superpowers: writing-skills, diagnosing-superpowers | Overlap with skill-scanner / superpowers-internal. |
| trailofbits: differential-review | Depends on plugin-registered agent (`differential-review:adversarial-modeler`) and other plugin skills not installable as plain skills; smart-contract leaning; overlaps find-bugs + owasp-security. |
| trailofbits: sharp-edges | Good quality but overlaps owasp-security for current needs. Revisit for API/config footgun reviews after stack ADR. |
| trailofbits: semgrep, codeql, sarif-parsing | SAST tooling choice not made; language not chosen. Revisit with CI ADR. |
| trailofbits: supply-chain-risk-auditor | 8 scripts with network calls to advisory sources; no dependency manifests exist yet. Revisit once manifests exist (security review required). |
| trailofbits: agentic-actions-auditor, fp-check, mutation-testing, modern-python, fuzzing/C/C++/Rust/smart-contract/blockchain skills | Not applicable now, stack-specific, or overlapping. mutation-testing: revisit once a test suite exists. |
| getsentry: security-review | Strong (OWASP cheat-sheet derived, 8.4k lines) but overlaps owasp-security; owasp-security chosen for LLM Top 10 2026, Agentic Top 10 and ASVS 5.0 coverage relevant to RAG. Best alternative if owasp-security becomes unmaintained. |
| getsentry: code-review | Sentry/Django-specific conventions. |
| getsentry: gha-security-review | CI provider not chosen. Revisit if GitHub Actions is selected. |
| getsentry: skill-writer, agents-md, commit, create-branch, iterate-pr, pr-writer, pr-*, django-*, sred-*, blog/presentation/brand skills, others | Overlapping, Sentry-workflow-specific, or out of scope. agents-md: CLAUDE.md is Team Lead's domain. |
| vercel-labs: writing-guidelines | Fetches its rules from the network at runtime (remote instruction loading). |
| vercel-labs: react-best-practices, composition-patterns, react-view-transitions, react-native-skills | Stack-specific (React). Revisit if React is chosen. |
| vercel-labs: deploy-to-vercel, vercel-cli-with-tokens, vercel-optimize | Vendor-specific; token handling. |
| addyosmani: best-practices | Overlaps owasp-security (headers/CSP) and seo/performance. |
| addyosmani: web-quality-audit | Umbrella overlapping the four installed web-quality skills; bundled shell analyzer redundant. |
| cloudflare/skills: web-perf | Overlaps performance + core-web-vitals. Other skills are Cloudflare-specific. |
| cloudflare/security-audit-skill | Heavy (~350 KB) multi-phase audit; overlaps owasp-security. |
| openai/skills: security-best-practices | Large (~430 KB) language/framework-specific references; overlaps owasp-security. Revisit after stack ADR. |
| openai/skills: playwright, playwright-interactive | Wrapper runs `npx` playwright-cli (runtime package download); overlaps webapp-testing. |
| openai/skills: gh-fix-ci, *-deploy, figma-*, notion-*, others | CI/hosting/vendor not chosen or out of scope. Repo last commit 2026-06-23 (acceptable for the installed threat-model skill). |
| wshobson/agents: rag-implementation, embedding-strategies, hybrid-search-implementation, similarity-search-patterns, vector-index-tuning, llm-evaluation | Thin SKILL.md with vendor-specific templates (LangGraph, specific vector DBs); fragmented across 6 skills. Replaced by custom `rag-retrieval-engineering` + `rag-evaluation`. |
| wshobson/agents: prompt-engineering-patterns | Overlaps prompt-optimizer; bundles a script. |
| wshobson/agents: api-design-principles, architecture-patterns, error-handling-patterns, auth-implementation-patterns | Generic textbook content; replaced by `api-design-standards` (and owasp-security for auth). |
| wshobson/agents: architecture-decision-records | Generic; ADR format provided by `maghara-project-context/DECISIONS.md`. |
| wshobson/agents: sql-optimization-patterns, database-migration, postgresql-table-design | Postgres/ORM-specific or generic; replaced by `database-engineering-practices`. Revisit Postgres-specific skills after DB ADR. |
| wshobson/agents: deployment-pipeline-design, github-actions-templates, secrets-management | Kubernetes/Argo/vendor-specific; replaced by `delivery-pipeline-baseline`. |
| wshobson/agents: design-system-patterns, accessibility-compliance, wcag-audit-patterns, e2e-testing-patterns | Overlap installed skills, or framework-specific (Playwright/Cypress). e2e-testing-patterns: revisit after E2E framework ADR. |
| Jeffallan/claude-skills: rag-architect | Vendor-specific code (LangChain/OpenAI/Qdrant); its hybrid-search example only rescores dense results with BM25 (not true hybrid retrieval). |
| Jeffallan/claude-skills: api-designer, devops-engineer, prompt-engineer, test-master, secure-code-guardian, database-optimizer, others | Persona-style generic skills overlapping chosen skills; many stack-specific. |
| supabase/postgres-best-practices, neondatabase/neon-postgres (not cloned) | Stack-specific; revisit after DB ADR. |
| LambdaTest/agent-skills test framework skills, sanity-io/seo-aeo-best-practices (not cloned) | Framework/vendor-specific by description; overlap with installed skills. Not inspected. |

## Revisit triggers
- Stack ADRs accepted (framework, DB, vector store, LLM provider, CI, hosting) → evaluate technology-specific skills listed above.
- Any upstream skill: check upstream for changes quarterly; upgrade = re-vet + new commit SHA in `.upstream` and here.
