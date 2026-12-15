# MAĞARA Engineering Team

Persistent multi-agent setup built on native Claude Code (v2.1.339 CLI; VS Code extension 2.1.337) custom subagents, skills, and hooks. No external orchestration framework.

- Roster & models: below
- Agent-to-skill mapping: [agent-skill-matrix.md](agent-skill-matrix.md)
- Skill provenance: [../../.claude/skills/REGISTRY.md](../../.claude/skills/REGISTRY.md)
- Communication & handoffs: [protocol.md](protocol.md) (normative text lives in the `maghara-team-protocol` skill)
- Hooks, learning loop, observability: [operations.md](operations.md)

## Roster and model matrix

| Agent | File | Model | Writes | Verifier role |
|---|---|---|---|---|
| Team Lead | main session (`CLAUDE.md`) | Sonnet (fixed, medium effort; project settings) | coordination, task files, config | final `verified`/`done` |
| Prompt Engineer | `prompt-engineer.md` | haiku (fixed) | none (read-only) | — |
| Skills Engineer | `skills-engineer.md` | haiku (fixed) | `.claude/skills/**`, matrix | — |
| Software Architect | `software-architect.md` | sonnet, max opus | `docs/architecture/**` | design reviews |
| UI/UX Designer | `ui-ux-designer.md` | sonnet, max opus | web/mobile specs, design tokens | — |
| Frontend Engineer | `frontend-engineer.md` | sonnet, max opus | assigned frontend paths | — |
| Mobile Engineer | `mobile-engineer.md` | sonnet, max opus | shared React Native and Expo | — |
| iOS Engineer | `ios-engineer.md` | sonnet, max opus | Swift, SwiftUI, UIKit | — |
| Android Engineer | `android-engineer.md` | sonnet, max opus | Kotlin, Compose, Views | — |
| Mobile QA Engineer | `mobile-qa-engineer.md` | sonnet, max opus | device tests and fixtures | ✔ independent |
| Backend Engineer | `backend-engineer.md` | sonnet, max opus | assigned backend paths | — |
| AI Engineer | `ai-engineer.md` | sonnet, max opus | assigned AI/RAG/eval paths | — |
| Database Administrator | `database-administrator.md` | sonnet (fixed) | assigned schema/migration paths | — |
| DevOps Engineer | `devops-engineer.md` | sonnet (fixed) | Docker/CI/deploy configs | — |
| Security Engineer | `security-engineer.md` | sonnet, max opus | `docs/security/**`, assigned fixes | ✔ independent |
| QA Engineer | `qa-engineer.md` | sonnet, max opus | tests only | ✔ independent |
| Code Reviewer | `code-reviewer.md` | sonnet (fixed) | none (read-only) | ✔ independent |
| SEO Engineer | `seo-engineer.md` | haiku, max sonnet | SEO configs, `docs/seo/**` | — |
| Documentation Agent | `documentation-agent.md` | haiku (fixed) | `README.md`, `docs/**`, `CHANGELOG.md` | — |

Model integrity (MG-078): `.claude/hooks/model-policy.json` is the single source (default, max per agent); each agent file's `model:` must equal its default (tested). The Agent-tool `model` param is allowed only inside [default, max]; above default it needs `model_agent`, `model_to`, `escalation_reason` in the task file (Opus also `complexity: critical` + `opus_justification`). Fixed-model agents (max = default) never escalate. `CLAUDE_CODE_SUBAGENT_MODEL` set in the environment makes the hook deny every dispatch. At agent stop the hook compares the transcript's model with the requested one (`model_mismatch` in `events.jsonl`). Routing and escalation decisions: Team Lead skill `maghara-model-routing`. No agent has the `Agent` tool, so no agent can spawn another.

## Responsibility matrix (RACI-style)

Mobile: the lead assigns shared work to Mobile and native changes to iOS or Android, with independent Mobile QA verification. UX owns mobile interaction specs, DevOps owns signing and distribution. For browser layouts use Frontend and web QA.

| Activity | Lead | Prompt | Skills | Arch | UX | FE | BE | AI | DBA | DevOps | Sec | QA | Review | SEO | Docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Owner request intake | R/A | C | | | | | | | | | | | | | |
| Task planning & dispatch | R/A | | | C | | | | | | | | | | | |
| Architecture / ADRs | A | | | R | C | C | C | C | C | C | C | | | C | |
| UX / design specs | A | | | C | R | C | | | | | | | | C | |
| Frontend implementation | A | | | | C | R | | | | | | | | C | |
| API / server logic | A | | | C | | | R | | | | C | | | | |
| RAG / search / evals | A | | | C | | | C | R | C | | C | | | | |
| Schema / migrations / backups | A | | | C | | | C | C | R | C | C | | | | |
| CI/CD / Docker / deploy | A | | | C | | | | | C | R | C | | | | |
| Security review / threat model | A | | | C | | | | | | | R | | | | |
| Verification of features | A | | | | | | | | | | R* | R | R | | |
| Technical SEO | A | | | C | C | C | | | | | | | | R | |
| Documentation | A | | | C | | | | | | | | | | | R |
| Skills & lessons curation | A | | R | | | | | | | | | | | | |

R = responsible, A = accountable, C = consulted. R* = security-sensitive tasks only.
