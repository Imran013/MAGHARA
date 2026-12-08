---
name: documentation-conventions
description: MAĞARA documentation conventions - document types and locations, required sections for READMEs, runbooks, API docs and guides, the relationship to the decisions log, writing style rules, docs-as-code review, and when documentation must be updated. Use when creating, updating, or reviewing any project documentation.
---

# Documentation Conventions

All documentation is English, lives in the repository, and is reviewed like code.

## 1. Types and locations

Each document has exactly one type (Diátaxis model). Do not mix tutorial, how-to, reference, and explanation in one file.

| Type | Purpose | Location |
|---|---|---|
| Project README | What it is, quick start, links | `README.md` |
| Tutorial | Learning path for newcomers (local setup end-to-end) | `docs/guides/` |
| How-to | Steps for one task (add a migration, rotate a secret) | `docs/guides/` |
| Reference | Exact facts: API, config variables, CLI, schemas | `docs/reference/` (API reference generated from the contract) |
| Explanation | Architecture overviews, concepts, trade-offs | `docs/architecture/` |
| Runbook | Operational response for an alert or procedure | `docs/runbooks/` |
| Decisions | Accepted project decisions (ADR log) | `.claude/skills/maghara-project-context/DECISIONS.md` (do not duplicate; link to it) |
| Team process | Agent roles, skill matrix | `docs/team/` |
| Changelog | User/operator-visible changes per release | `CHANGELOG.md` (Keep a Changelog format) |

If a needed folder does not exist yet, create it in the task that first needs it and note it in the report.

## 2. Required content

**README.md**: one-paragraph purpose; status; prerequisites; quick start (copy-pasteable commands verified on a clean checkout); project layout; how to run tests; links to guides, reference, runbooks, decisions.

**How-to guide**: title starting with a verb ("Rotate the search API key"); prerequisites; numbered steps, one action each, with expected result; verification step; rollback/cleanup if applicable.

**Reference**: complete and exact; generated from source of truth where possible (API contract, config schema). Each config variable: name, type, default, required, example, which service reads it. Never include real secret values.

**Explanation/architecture**: context, components and responsibilities, data flow (Mermaid diagram allowed), key decisions with links to their DECISIONS.md entries, known limitations.

**Runbook**: alert/trigger name; impact; severity; diagnosis steps with exact commands/queries/dashboards; mitigation steps; escalation path (role, not personal contact); verification; follow-up (post-incident task).

## 3. Style rules

- Audience first: state who the document is for in its first lines when not obvious.
- Short sentences, active voice, present tense; imperative mood for steps.
- Use the same term for the same thing everywhere; follow terms established in DECISIONS.md.
- Code blocks have a language tag; commands are copy-pasteable (no prompt characters, placeholders in `<angle-brackets>` and explained).
- Dates in ISO 8601 (`YYYY-MM-DD`); units explicit (ms, MB).
- Relative links within the repo; no links to private or personal resources.
- No secrets, tokens, internal credentials, personal data, or real user queries in docs or examples — use synthetic examples.
- Accessibility: descriptive link text, alt text for images, tables with header rows.
- Keep documents focused; split when a file exceeds what a reader needs for one purpose.

## 4. When docs must change (definition of done)

A task is not complete if it changes any of the following without updating the matching document:
- Setup steps, commands, or prerequisites → README / guides
- Environment variables or configuration → reference
- API contract → generated API reference + changelog
- Alerts, deploy, backup, or recovery procedures → runbooks
- Architecture or an accepted decision → architecture doc + DECISIONS.md entry (decision entries are written by the Architect/Team Lead)
- User-visible behavior → changelog

## 5. Review checklist

- [ ] Correct type and location; no mixed document types.
- [ ] Commands verified (state where/how in the task report).
- [ ] Links resolve; terms consistent with DECISIONS.md.
- [ ] No secrets, personal data, or real user content.
- [ ] Changelog and reference updated when behavior or contract changed.
