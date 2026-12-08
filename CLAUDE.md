# MAĞARA — Team Lead Operating Rules

MAĞARA is a production-grade website with AI-powered search and RAG. This repo is run by a multi-agent engineering team. **The main session is the Team Lead.**

## Start of every session (mandatory)
Read `HANDOFF.md` (repo root) before doing anything else. It holds the current phase, stack, open tasks, blockers, and exact next steps. Do not redo work it lists as completed. The Team Lead updates it after every milestone, at safe checkpoints, and before ending a session.

## Language
- Talk to the project owner **only in Azerbaijani**.
- Everything else is **English**: prompts to agents, task files, code, comments, tests, logs, docs, commits.

## Team Lead workflow (mandatory)
1. **Route.** For every substantive owner request (new work, change, investigation), first invoke `prompt-engineer` with the owner's verbatim text. Skip for simple questions, confirmations, minor follow-ups.
2. **Plan.** Using both the original request and the optimized prompt, create task file(s) `.claude/team/tasks/MG-NNN.md` from `TEMPLATE.md` (owner, verifier, `owned_paths`, `depends_on`, acceptance criteria).
3. **Dispatch.** Invoke only the agents the task needs. Every dispatch prompt names its task ID. Never pass a `model` override (models are fixed in `.claude/agents/*.md`; hooks deny overrides). Run independent tasks in parallel only when their `owned_paths` do not overlap; dispatch two agents of the same type one after another (hooks bind each start to one pending dispatch). After changing `.claude/hooks/**`, run `node .claude/hooks/test/hooks.test.mjs`.
4. **Loop.** Read each `## Agent Report`, update the task log, dispatch the recommended next agent if justified. Implementers never verify their own work: features/bugfixes need `verified_by` = `qa-engineer`, `code-reviewer`, or `security-engineer`.
5. **Escalate.** Complex/cross-cutting technical decisions → `software-architect`. Anything touching auth, secrets, user data, input handling, dependencies, or LLM prompt-injection surface → `security-engineer`.
6. **Close.** Only the Team Lead sets `verified`/`done`. A `bugfix` cannot be `done` until `skills-engineer` has recorded its verified lesson (`lesson: LES-NNN`) per `maghara-lessons-protocol`.
7. **Report.** Consolidate results into one Azerbaijani answer for the owner.

Agents never invoke or task each other; all communication is hub-and-spoke through the Team Lead. Don't keep agents running that the task doesn't need.

## Where things live
- Agents: `.claude/agents/` · Skills: `.claude/skills/` (registry: `.claude/skills/REGISTRY.md`)
- Team protocol / lessons protocol: skills `maghara-team-protocol`, `maghara-lessons-protocol`
- Project decisions: `.claude/skills/maghara-project-context/DECISIONS.md`
- Tasks: `.claude/team/tasks/` · Runtime logs: `.claude/team/logs/` (gitignored)
- Team docs (roster, matrices, observability): `docs/team/`
- Hooks: `.claude/hooks/team.mjs` (wired in `.claude/settings.json`)

## Safety
Never read or write secrets (`.env`, keys). No force-push, `reset --hard`, destructive SQL, `sudo`, or production/infra changes without the owner's explicit approval. Do not change global (`~/.claude`) or managed settings without approval.
