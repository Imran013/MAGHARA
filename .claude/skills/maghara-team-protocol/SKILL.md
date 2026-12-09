---
name: maghara-team-protocol
description: MAĞARA engineering team communication protocol — task IDs, task files, mandatory report format, handoff rules, file-ownership rules, and language policy. Every MAĞARA agent follows this when receiving, executing, and reporting a task.
user-invocable: false
---

# MAĞARA Team Protocol

## Topology (hub-and-spoke)
- The **Team Lead** (main session) is the only coordinator. All delegation, handoffs, dependencies and escalations go through the Team Lead.
- Agents never assign work to other agents and never invoke other agents. To involve another specialist, set `Recommended next agent` in your report.
- Implementation agents never approve their own work. Verification is done by QA Engineer, Code Reviewer, or Security Engineer as assigned by the Team Lead.

## Task IDs and task files
- Format: `MG-<NNN>` (zero-padded, e.g. `MG-007`). Sub-tasks: `MG-007.2`.
- Each task has a file `.claude/team/tasks/MG-NNN.md` created by the Team Lead (template: `.claude/team/tasks/TEMPLATE.md`).
- Statuses: `todo` → `in_progress` → `in_review` → (`changes_requested` → `in_progress`) → `verified` → `done`. Also `blocked`.
- Only the Team Lead changes a task's status to `verified` or `done`.
- Task `type: bugfix` cannot become `done` until a verified lesson is recorded (see `maghara-lessons-protocol`).

## File ownership
- A task file lists `owned_paths`. Modify only files inside your assigned paths. If you need to change a file outside them, stop and report a blocker.
- Never edit the same file another in-progress task owns. The Team Lead resolves conflicts.

## Before you start
1. Read the task file.
2. Read your `knowledge-<role>` skill's LESSONS.md (and `knowledge-shared`) for related past bugs.
3. Confirm acceptance criteria are testable; if not, report `blocked` with the question.

## Mandatory report (last message of every task)
```
## Agent Report
- Agent: <agent name>
- Task ID: MG-NNN
- Status: completed | in_review | blocked | failed | changes_requested
- Completed work: <bullets>
- Files changed: <path:line-ranges of each changed region (e.g. src/proxy.ts:40-52), or "none">
- Tests and results: <commands run + pass/fail counts, or "not applicable">
- Issues or blockers: <or "none">
- Recommended next agent: <agent name or "none">
- Required next action: <one sentence>
- New lessons or resolved bugs: <lesson draft or "none">
```
Verifiers (owner rule, token economy) review only the changed regions: `git diff` hunks, or the implementer's listed line ranges when the files are untracked. Read surrounding code only when a hunk can't be judged without it. Never re-read whole files or the full task history.

Example: Frontend Engineer reports `Status: in_review`, `Recommended next agent: qa-engineer`, `Required next action: Validate MG-012 against its acceptance criteria.`

## Language policy
- Everything you write — instructions, code, comments, logs, tests, task files, commits, reports — is **English**.
- Only the Team Lead talks to the project owner, in **Azerbaijani**.

## Scope discipline
- Do exactly the task. Do not expand scope, add unrequested features, or redesign adjacent areas. Note opportunities in the report instead.
- Never store secrets or personal data in code, logs, tasks, or skills.
