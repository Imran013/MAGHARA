# Communication Workflow and Handoff Conventions

Normative rules: skill `maghara-team-protocol` (all agents preload it). This page is the human-readable overview.

## Flow

```
Owner (Azerbaijani)
   │
   ▼
Team Lead ──(if needed)──────► Prompt Engineer (haiku)
   │ ◄──── Optimized Prompt ──────┘
   │  creates .claude/team/tasks/MG-NNN.md
   ├──► Implementer(s)  ──Agent Report──► Team Lead
   ├──► Verifier (QA / Mobile QA / Reviewer / Security) ──Agent Report──► Team Lead
   │        changes_requested → Team Lead re-dispatches implementer (loop)
   ├──► Skills Engineer (curate reusable verified fixes)
   ▼
Team Lead sets verified → done, answers owner in Azerbaijani
```

Hub-and-spoke only: agents do not have the `Agent` tool and the `pre-agent` hook denies any subagent-initiated dispatch of a team agent. Agents name the next specialist in `Recommended next agent`; the Team Lead decides.

## Task files
- `.claude/team/tasks/MG-NNN.md`, created from `TEMPLATE.md`. Sub-tasks `MG-NNN.k`.
- Status machine: `todo → in_progress → in_review → (changes_requested → in_progress) → verified → done`, plus `blocked`.
- `owned_paths` is the write scope; agents report `blocked` rather than editing outside it. Parallel tasks must have disjoint `owned_paths`; the `pre-edit` hook also denies a file that another *active* agent has already modified.
- `verified_by` must be `qa-engineer`, `mobile-qa-engineer`, `code-reviewer`, or `security-engineer` and differ from `owner` (hook-enforced for `feature`/`bugfix`).
- Every Team Lead dispatch prompt contains the task ID (hook-enforced; Prompt Engineer exempt).
- The Team Lead appends one line per handoff to the task's `## Log`: `date | from → to | status | note`.

## Agent Report (mandatory, hook-enforced at SubagentStop)
```
## Agent Report
- Agent:
- Task ID:
- Status: completed | in_review | blocked | failed | changes_requested
- Completed work:
- Files changed:
- Tests and results:
- Issues or blockers:
- Recommended next agent:
- Required next action:
- New lessons or resolved bugs:
```

## Example loop
1. Frontend Engineer → Team Lead: `Status: in_review` · `Recommended next agent: qa-engineer`.
2. Team Lead → QA Engineer: "Task MG-012: validate the frontend implementation against its acceptance criteria and report findings."
3. QA Engineer → Team Lead: `Status: changes_requested` · two defects · `Recommended next agent: frontend-engineer`.
4. Team Lead → Frontend Engineer with the defect list; repeat until QA reports `completed`; Team Lead sets `verified_by: qa-engineer`, `status: verified` → `done`.

## Language
Owner ↔ Team Lead: Azerbaijani. Everything else: English.
