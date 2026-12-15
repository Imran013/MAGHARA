# Hooks, Continuous Learning, and Observability

## Hooks (`.claude/settings.json` → `.claude/hooks/team.mjs <mode>`)

Single dependency-free Node script. Logs contain metadata only (no file contents, prompt text, or command output beyond a 120-char command preview).

| Event | Mode | Purpose |
|---|---|---|
| SessionStart | `session-start` | Retain fresh bindings; inject open tasks and pending lesson drafts into Team Lead context |
| UserPromptSubmit | `prompt-submit` | Route clear requests directly; reply in Azerbaijani |
| SubagentStart | `subagent-start` | Bind agent to task, show assigned skill names and up to two relevant local lesson IDs |
| PreToolUse `Skill` | `pre-skill` | Check assigned skills in `.claude/hooks/skill-policy.json`. The protocol is shared; role skills are loaded on demand. |
| SubagentStop | `subagent-stop` | Enforce `## Agent Report` (one retry, loop-guarded; read from the final text **or** the `SubagentHandback` message that background agents end with — a handed-back agent is never blocked, a missing report is logged as `report_missing`); log models + token usage from the agent transcript; log handoff; capture lesson drafts; release file claims |
| PreToolUse `Agent` | `pre-agent` | Enforce Claude model policy and escalation limits, deny agent→agent dispatch, require an existing task file except for prompt clarification; deny a second same-type task while one is still pending (5-min TTL); log dispatch |
| PreToolUse `Edit\|Write\|NotebookEdit` | `pre-edit` | Protect secrets; guardrail files incl. `CLAUDE.md`/`CLAUDE.local.md` and `.claude/` dirs **at any depth** (Claude Code loads nested ones); config/agents/skills/hooks write ownership; task files only via Write/Edit with a validated `type`; upstream skills read-only; task status machine (verified/done only by Team Lead, independent verifier, bugfix lesson classification); concurrent-file conflict detection |
| PreToolUse `Bash` | `pre-bash` | Deny destructive ops (`rm -rf /`, force-push, `reset --hard`, `git clean -f`, destructive SQL via DB clients, `sudo`, `curl \| sh`, reading `.env`, touching `~/.claude`, subagent shell writes to guardrail paths, remote code via `$(curl …)`/`<(curl …)`, abbreviated git long options). A single-pass lexer tracks quotes, comments, nested `$(…)`/backticks/`<(…)`, here-strings and heredocs (bodies fed to interpreters, `source` or `.` are analyzed as code); commands that exceed the size/time budget fail closed. Deny always wins over ask in compound commands; ask for `git push`, publish, recursive delete in the project, infra apply, anything piped into a shell/interpreter |
| PreToolUse `Read\|Grep\|Glob` | `pre-read` | Deny secrets (`.env*` except `.example/.sample/.template`, keys, `id_*`, `secrets/`, `.netrc`), resolved through symlinks and case-insensitively. Grep `glob` values that can reach a secret are denied (incl. `*`, `**/*`, braces, char classes) because ripgrep globs override hidden/gitignore filtering; Glob patterns are denied only when they target secrets (names only). Residual: a Grep `path` pointing at a directory relies on ripgrep skipping hidden/gitignored files |
| PostToolUse (edit/bash/skill/agent/web) | `post-tool` | Tool log, skill invocation/update log; per-file Prettier/ESLint/Ruff **only if** installed in the project (cheap, never blocks) |
| Stop | `stop` | Completion gate: verified bugfix without lesson, unprocessed lesson drafts for verified tasks, `in_review` without verifier |
| TaskCompleted | `task-completed` | A native bugfix task must reference an existing `LES-NNN`, `lesson: queued` or `lesson: none (reason)` |

Every PreToolUse hook sets `"onFailure": "block"` (Claude Code ≥ 2.1.295): a hook that times out, crashes or prints invalid output **blocks** the tool call instead of letting it through (the documented default is to continue). `pre-bash` additionally keeps its own 2.5 s analysis budget and fails closed before the 10 s timeout.

Static `permissions.deny` in settings back up the hook (secrets, force-push, reset --hard, sudo). Test suites are **not** run on every edit; QA runs them at verification time.

Hook regression suite: `node .claude/hooks/test/hooks.test.mjs` — synthetic stdin per mode against a throwaway project copy in the OS temp dir; exits 1 on failure. Every confirmed hook bypass must add a case. Run it after any change to `.claude/hooks/**`.

**Hooks are a guardrail; the OS sandbox is the hard boundary.** Shell commands can still write or read files in ways no denylist fully anticipates (obfuscation, generated scripts, interpreters opening files). Claude Code's OS sandbox has been **enabled** in the project `.claude/settings.json` since 2026-12-08 (MG-009, owner-approved). It is configured as described in `docs/team/sandbox-proposal.md` §4:
- It fails closed and runs in strict mode, so there is no unsandboxed retry.
- Shell writes are limited to the project, `$TMPDIR`, and the npm cache. Every `.claude/` directory and every `CLAUDE.md` is write-protected.
- Shell reads of secrets and home credential stores are denied, and token env vars are stripped.
- Network access goes through a 7-host allowlist on port 443 plus a hard deny list. Localhost is blocked.

What the sandbox does **not** cover stays hook-only:
- the Read, Edit, Write, Grep and Glob tools
- `owned_paths`
- destructive operations inside the project
- the task state machine

Hooks and the status line run outside the sandbox, so logging keeps working. Friction, limitations and rollback are in the proposal (§8, §10, §12). The pre-change backup is `.claude/team/backups/settings.json.pre-MG-009`.

Operating notes:
- When a network prompt appears, answer "Yes" (session only), never "don't ask again".
- Do not change policy from the `/sandbox` panel. Both of those write to `settings.local.json`.
- The sandbox also blocks *deleting* read-denied files, such as a stray `.env`. The owner removes those from a terminal.
- Inside the sandbox, `$TMPDIR` is under `/tmp/claude-*`.

## Continuous learning

1. An author may suggest a draft. QA, Mobile QA or Security reports `verified_fix` in `New lessons or resolved bugs` after independently checking the fix. The stop hook checks the task binding, reporter, status, field format and latest relevant tool result. Invalid submissions are rejected; completed background handbacks cannot be resumed, so check `lessons.jsonl` for `verified_fix_rejected`.
2. The draft queue holds metadata only. Team Lead checks actual evidence, records sanitized facts in the task log and can supply an independent verification directly after testing another author's fix.
3. Classify before closure: `none` needs a reason, `covered` an existing ID, `new` an ID or `queued`, and `critical` a recorded ID. Dispatch `skills-engineer` through the lead for reusable cases with assigned knowledge paths. Keep one canonical record, tag by cause and update the index in the same task.
4. `subagent-start` matches task titles to active local index rows by role, preferring specific matches over shared ones. Only IDs enter context; use targeted searches for additional evidence.

Routing and record format: `maghara-lessons-protocol` and `lesson-curation`. Pinned skills have a protected `.upstream` marker; project lessons live in `knowledge-*`.

Hooks cannot judge whether a lesson is *correct*. That judgment stays with the verifier and Skills Engineer. The hooks only guarantee that the workflow is followed.

## Observability

### CLI
| What | How |
|---|---|
| Active agents, their model & effort, stop them | `/tasks` (shows running/finished background agents with model) · `Ctrl+B` background · `Ctrl+X Ctrl+K` stop all background agents |
| Status at a glance | Project status line: `MAĞARA · model · agents: <active> · tasks: N open · ctx % · 5h %` |
| Team report (tasks, statuses, models per agent, tokens, handoffs, skills, lesson drafts, tool calls) | `node .claude/team/bin/team-status.mjs [--since 2026-12-07] [--tail 30]` |
| Raw event streams | `.claude/team/logs/{agents,handoffs,tasks,tools,skills,lessons,events}.jsonl` |
| Live tail | `tail -f .claude/team/logs/handoffs.jsonl` |
| Agent messages / transcripts | Subagent transcripts under `~/.claude/projects/<project>/<session>/subagents/` (path logged by hooks) |
| Cost / usage | `/usage` (alias `/cost`) |
| Hooks configured | `/hooks` |
| Agent definitions | `.claude/agents/*.md` (on 2.1.337 `/agents` only prints a pointer) |
| Debug unknown frontmatter | `claude --debug` → grep "does not recognize or apply" |
| Optional OpenTelemetry | set `CLAUDE_CODE_ENABLE_TELEMETRY=1` + `OTEL_*` exporters in **your shell or user settings** (project `env` cannot set OTel exporters). Metrics: `claude_code.token.usage`, `claude_code.cost.usage`; events carry `agent_id`, `parent_agent_id`, `query_source`, `model` |

### VS Code
- "**N agents**" indicator above the prompt box → agent map: status, elapsed time, token count, read-only transcript, stop button. `/tasks` opens the same map.
- "Run in background" button for long agents.
- `/usage` → Account & usage dialog with attribution by skill and subagent (claude.ai plan sign-ins).
- Integrated terminal: `node .claude/team/bin/team-status.mjs`, `tail -f .claude/team/logs/handoffs.jsonl`.
- The VS Code panel may not show the custom status line. Use the agent map plus `team-status.mjs`.

### Agent Teams (not enabled)
Native Agent Teams are experimental. Teammates message each other directly, ignore the `skills:` preload, and cannot be resumed. That conflicts with the hub-and-spoke rule and skill scoping, so the project sets `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=0` and uses custom subagents. To try teams later: set it to `1` in `.claude/settings.local.json`, run interactively, and keep the Team Lead as the only task assigner.

## Cost benchmark (MG-078)
Baseline (before optimization): Main session Opus 1,335 responses, 212M cache-read tokens (~159K per response); Security Engineer Opus 884 / 65M; Backend Sonnet 431 / 48M; Software Architect Opus 150 / 13M; Skills Engineer Opus 86 / 8M.
Compare: run comparable tasks, then `node .claude/team/bin/team-status.mjs --since YYYY-MM-DD` per period (date = optimization commit). Compare responses, cache-read per response, estimated USD (API-equivalent, `PRICES` in `lib.mjs`), cost per verified task, escalated dispatches and MODEL MISMATCH lines. Main session is a separate section (`--main-dir` overrides the transcript folder). No savings are claimed until comparable tasks have run.
Before a fresh session: `node .claude/team/bin/checkpoint.mjs` (READY / NOT READY, no model calls).
