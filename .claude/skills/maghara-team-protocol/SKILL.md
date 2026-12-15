---
name: maghara-team-protocol
description: Shared task, ownership, verification and handoff rules for MAĞARA specialists.
user-invocable: false
---

Stay within the assigned paths. Start with the named symbol or failing check. Load only a skill that changes this decision. For a recurring bug or risky invariant, grep `.claude/skills/knowledge-shared/INDEX.md` by symptom and read just the matching record. Return outcome, paths and check/result, or the blocker and evidence. Never paste a transcript.

- Only Team Lead delegates, changes task status and speaks to the owner (Azerbaijani). Write in English. Never invoke other agents, change model, approve your own work or store sensitive data.
- Read `.claude/team/tasks/MG-NNN.md` for criteria and `owned_paths`. Report scope conflicts or untestable criteria as blocked. Prompt Engineer instead returns `## Optimized Prompt` without requiring a task.
- Load relevant task skills assigned to your role via Skill. Open guides or examples only as needed. With any ponytail skill load `maghara-ponytail-precedence`. Follow applicable local lessons; cite matching IDs.
- Verify through the real entry point. Check the changed hunks or reported ranges for untracked files; expand only to resolve a specific question. Report actual command results, failed checks and gaps.

## Final message

```text
## Agent Report
- Agent: <role>
- Task ID: MG-NNN
- Status: completed | in_review | blocked | failed | changes_requested
- Completed work: <outcome>
- Files changed: <path:line-ranges or none>
- Tests and results: <checks + counts or not run and why>
- Issues or blockers: <evidence or none>
- Recommended next agent: <role or none>
- Required next action: <one sentence>
- Escalation request: <optional: failed approach, evidence, remaining question>
- New lessons or resolved bugs: <none, draft or verified_fix>
```

Only independent QA, Mobile QA or Security may end a completed report with `New lessons or resolved bugs: verified_fix: stage | mistake and cause | fix | passing check` after a successful regression command. Stage: design, implementation, integration, migration, testing, build, release or operations. Use 8–180 characters per fact, one line, no names, paths, logs or secrets. Skip one-offs. Authors may suggest a draft only. Team Lead handles classification and Skills Engineer handoff.
