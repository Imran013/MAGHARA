# MAĞARA skill assignments

Runtime source: `.claude/hooks/skill-policy.json` (Team Lead maintains it); provenance: `.claude/skills/REGISTRY.md`. `team` mirrors the portable team. `project` keeps stack and policy extensions local. All specialists preload only `maghara-team-protocol`; Prompt Engineer also preloads `prompt-request-optimization`. Every other entry is on demand.

SubagentStart supplies that role's available skill names and up to two relevant lesson IDs. Pick only applicable skills from the task's inline `skills` list; a verifier may share a task with a different owner. Use Skill when a decision needs it. For all ponytail variants load `maghara-ponytail-precedence` too. Search the local lesson index by symptom; follow matching records only.

| Role | Team | Project |
|---|---|---|
| `team-lead` | team-lead-routing, dispatching-parallel-agents, lesson-curation, knowledge-shared | maghara-model-routing, maghara-lessons-protocol, maghara-project-context, graphify |
| `ai-engineer` | rag-retrieval-engineering, rag-evaluation, prompt-optimizer, knowledge-ai, owasp-security, property-based-testing, systematic-debugging | typescript-strict-zod |
| `android-engineer` | android-compose, android-test-strategy, systematic-debugging, accessibility | — |
| `backend-engineer` | api-design-standards, database-engineering-practices, knowledge-backend, owasp-security, property-based-testing, systematic-debugging, test-driven-development, receiving-code-review, ponytail | nextjs-app-router, typescript-strict-zod, drizzle-postgres, secure-session-auth, vitest-pglite-testing, graphify, maghara-ponytail-precedence |
| `code-reviewer` | find-bugs, ponytail-review, ponytail-audit, ponytail-debt, owasp-security, knowledge-shared | graphify, maghara-ponytail-precedence, nextjs-app-router, drizzle-postgres, secure-session-auth, typescript-strict-zod |
| `database-administrator` | database-engineering-practices, knowledge-database, property-based-testing, systematic-debugging, test-driven-development, ponytail | drizzle-postgres, vitest-pglite-testing, graphify, maghara-ponytail-precedence |
| `devops-engineer` | delivery-pipeline-baseline, knowledge-devops, owasp-security, systematic-debugging, ponytail, eas-app-stores | maghara-ponytail-precedence |
| `documentation-agent` | documentation-conventions, knowledge-shared | maghara-project-context |
| `frontend-engineer` | frontend-design, responsive-design, accessibility, core-web-vitals, performance, web-design-guidelines, webapp-testing, knowledge-frontend, systematic-debugging, test-driven-development, ponytail, unslop, ui-ux-pro-max | nextjs-app-router, typescript-strict-zod, secure-session-auth, playwright-e2e-ts, react-aria-components, maghara-ponytail-precedence |
| `ios-engineer` | swiftui-expert-skill, swift-concurrency, systematic-debugging, accessibility | — |
| `mobile-engineer` | expo-router, expo-data-fetching, expo-native-ui, react-native-best-practices, systematic-debugging | — |
| `mobile-qa-engineer` | maestro-mobile-testing, android-test-strategy, accessibility, verification-before-completion | — |
| `prompt-engineer` | prompt-optimizer, prompt-request-optimization, knowledge-ai | maghara-project-context |
| `qa-engineer` | knowledge-shared, property-based-testing, webapp-testing, accessibility, rag-evaluation, systematic-debugging, test-driven-development, verification-before-completion | playwright-e2e-ts, vitest-pglite-testing, graphify, nextjs-app-router |
| `security-engineer` | owasp-security, security-threat-model, knowledge-security, find-bugs, skill-scanner, delivery-pipeline-baseline, verification-before-completion | graphify, secure-session-auth |
| `seo-engineer` | seo, seo-search-site, core-web-vitals, performance, knowledge-shared | nextjs-app-router |
| `skills-engineer` | skill-scanner, lesson-curation, knowledge-shared | maghara-lessons-protocol |
| `software-architect` | api-design-standards, database-engineering-practices, security-threat-model, rag-retrieval-engineering, documentation-conventions, knowledge-shared, ponytail | maghara-project-context, graphify, maghara-ponytail-precedence |
| `ui-ux-designer` | frontend-design, responsive-design, accessibility, web-design-guidelines, knowledge-frontend, unslop, ui-ux-pro-max, expo-native-ui | react-aria-components |

## Triggers

Use `team-lead-routing` before dispatch, `maghara-model-routing` for escalation, `dispatching-parallel-agents` for isolated work. Use `lesson-curation` with `maghara-lessons-protocol` for verified fixes. Follow project decisions and the specific installed stack skill when its API is involved. Verify before claiming success even when the role has no separate verification skill.

Choose `ui-ux-pro-max` for design data and `unslop` for interface polish. Mobile: `expo-router` for navigation, `expo-data-fetching` for network state, `expo-native-ui` for platform interaction, `react-native-best-practices` for performance; use the native skills for Swift or Kotlin work, Maestro for device flows and EAS for distribution. A small browser viewport alone is web work.
