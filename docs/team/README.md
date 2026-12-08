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
| Team Lead | main session (`CLAUDE.md`) | Opus (session model) | coordination, task files, config | final `verified`/`done` |
| Prompt Engineer | `prompt-engineer.md` | haiku | none (read-only) | — |
| Skills Engineer | `skills-engineer.md` | sonnet (opus during initial setup; switched 2026-12-08, MG-006) | `.claude/skills/**`, matrix | — |
| Software Architect | `software-architect.md` | opus | `docs/architecture/**` | design reviews |
| UI/UX Designer | `ui-ux-designer.md` | sonnet | `docs/design/**` | — |
| Frontend Engineer | `frontend-engineer.md` | sonnet | assigned frontend paths | — |
| Backend Engineer | `backend-engineer.md` | sonnet | assigned backend paths | — |
| AI Engineer | `ai-engineer.md` | opus | assigned AI/RAG/eval paths | — |
| Database Administrator | `database-administrator.md` | sonnet | assigned schema/migration paths | — |
| DevOps Engineer | `devops-engineer.md` | sonnet | Docker/CI/deploy configs | — |
| Security Engineer | `security-engineer.md` | opus | `docs/security/**`, assigned fixes | ✔ independent |
| QA Engineer | `qa-engineer.md` | sonnet | tests only | ✔ independent |
| Code Reviewer | `code-reviewer.md` | sonnet | none (read-only) | ✔ independent |
| SEO Engineer | `seo-engineer.md` | sonnet | SEO configs, `docs/seo/**` | — |
| Documentation Agent | `documentation-agent.md` | haiku | `README.md`, `docs/**`, `CHANGELOG.md` | — |

Model integrity: the model in each agent file is authoritative. Claude Code resolves a subagent model as *Agent-tool `model` param → frontmatter `model` → `CLAUDE_CODE_SUBAGENT_MODEL` → session model*. The `pre-agent` hook denies any `model` override for team agents, so frontmatter always wins. No agent has the `Agent` tool, so no agent can spawn another.

## Responsibility matrix (RACI-style)

| Activity | Lead | Prompt | Skills | Arch | UX | FE | BE | AI | DBA | DevOps | Sec | QA | Review | SEO | Docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Owner request intake | A | R | | | | | | | | | | | | | |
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
