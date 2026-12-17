# Lessons: cross-cutting and other roles

Scope: issues affecting two or more areas, plus UX, SEO, QA, review, documentation, and process lessons.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `INDEX.md` in this directory and add a row there too.
Cross-cutting lessons: the full entry lives here; each affected area file (`knowledge-<area>/LESSONS.md`) gets a one-line pointer `- LES-NNN — <title> (see knowledge-shared)`.
Tags: add a line `- Tags: [<areas or role tags>]` directly under the title. Role tags: `[ux]`, `[seo]`, `[qa]`, `[review]`, `[docs]`, `[process]`; area tags: `[frontend]`, `[backend]`, `[database]`, `[ai]`, `[devops]`, `[security]`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

### LES-004 — Background subagents report through `SubagentHandback`; a SubagentStop hook must read it there and must not block them
- Tags: [process]
- Date: 2026-12-08
- Task: MG-005
- Component: `.claude/hooks/team.mjs` `subagent-stop`
- Bug: SubagentStop blocked background agents for a "missing" Agent Report. Because it returned early, no model/usage line went to `agents.jsonl`, and the agent's active state (`state/agents/<id>.json`) was never cleared.
- Root cause: A background agent delivers its final report as the `message` input of a `SubagentHandback` tool call, so `last_assistant_message` does not contain it. A handed-back agent cannot continue, so a block cannot make it add the report.
- Incorrect approach: Reading the report only from `last_assistant_message`, and returning before logging and state cleanup.
- Verified solution: The hook reads the transcript. The report is taken from `last_assistant_message`, then the `SubagentHandback` `input.message`, then the last text block. If the last tool call is exactly `SubagentHandback`, the hook never blocks; a missing report is logged as `report_missing`. Usage is logged (deduplicated by message id) and agent state is cleared on every path. A tool merely named like a handback does not count. The hook-bound task wins over the Task ID the agent wrote.
- Prevention: Stop/SubagentStop hooks must handle both report channels (final text and `SubagentHandback`). Do logging and cleanup before any block decision, and only block agents that can still continue.
- Regression test: `.claude/hooks/test/hooks.test.mjs`:
  - `handback report accepted (no block)`
  - `handback agent state cleared`
  - `handback report logged`
  - `handback without report is not blocked`
  - `handback without report logs report_missing`
  - `handback without report clears state`
  - `fake handback tool name is blocked`
  - `forged Task ID logged under bound task`
- Files: `.claude/hooks/team.mjs`, `.claude/hooks/test/hooks.test.mjs`
- Verified by: code-reviewer (round 2 live check: SubagentStop logged the reviewer's model and usage), security-engineer (round 3: L-B handback name/Task ID fixed)

### LES-005 — Keep a Team Lead guard-path task `in_progress`/`changes_requested` until its edits are finished
- Tags: [process]
- Date: 2026-12-08
- Task: MG-005
- Component: `.claude/hooks/team.mjs` `leadTaskAllows` (guard-path edit gate for the Team Lead)
- Bug: In MG-005 round 6, every hook edit by the Team Lead became an owner permission prompt.
- Root cause: `leadTaskAllows` lets the Team Lead edit a guard path (hooks, settings, CLAUDE.md, etc.) without asking only while a task owned by `team-lead` that lists the path in `owned_paths` has status `in_progress` or `changes_requested`. The task had already been set to `in_review`.
- Incorrect approach: Setting the task to `in_review` before the planned edits and the test run were finished.
- Verified solution: Keep the task in `changes_requested` (or `in_progress`) until all edits and `node .claude/hooks/test/hooks.test.mjs` are done, then set `in_review`.
- Prevention: Change status as the last step of a work round, never before it. An unexpected owner prompt for an owned guard path means: check the task status first.
- Regression test: no dedicated status case yet. The gate is covered by `.claude/hooks/test/hooks.test.mjs`: `lead writes owned guard path` (allow, open task), `lead writes unowned guard path` (ask), `allow: echo x > .claude/hooks/x.mjs`, `ask: echo x > CLAUDE.md`.
- Files: `.claude/hooks/team.mjs`, `.claude/team/tasks/MG-005.md`
- Verified by: team-lead (observed in MG-005 round 6; behavior confirmed in `leadTaskAllows`)

### LES-006 — Under the OS sandbox `$TMPDIR` is a scratch path; project paths must never count as scratch
- Tags: [devops] [security]
- Date: 2026-12-08
- Task: MG-005 (exposed by MG-009 sandbox enablement)
- Component: `.claude/hooks/team.mjs` pre-bash `rm` rule (`inProject`, `critical`); `.claude/hooks/lib.mjs` `isScratch`
- Bug: In the sandbox, 3 suite cases failed: `rm -rf ./build` inside the fixture project was allowed instead of asking.
- Root cause: The sandbox sets `$TMPDIR` to `/tmp/claude-<uid>`. `isScratch` treats any `/tmp/claude-*/` path as scratch. The suite creates its fixture project under `os.tmpdir()`, so the project itself looked like scratch.
- Incorrect approach: Deciding "scratch" from the path prefix alone, and comparing project paths without symlink resolution or case folding.
- Verified solution: Paths inside the project root are never scratch for the rm rule (`inProject`). The project and critical-path checks compare both the literal path and its realpath (`/tmp` ↔ `/private/tmp`), case-insensitively.
- Prevention:
  - Path-classification rules must not depend on where the environment places temp directories. Check project containment before any scratch allowance.
  - Compare paths on both the literal and the realpath form, case-insensitively (macOS).
  - Run the hook suite inside the sandbox after sandbox or hook changes.
  - The sandbox also blocks deleting read-denied files (such as a stray `.env`; MG-009 probe V6). The owner removes those from a terminal.
- Regression test: `.claude/hooks/test/hooks.test.mjs`:
  - `project under scratch path: rm -rf ./build asks`
  - `project under scratch path: rm -rf sibling scratch allowed`
  - `project via /private/tmp: rm -rf src asks`
  - `project via /private/tmp: rm -rf project denied`
  - `project case variant: rm -rf src asks`
  - `project itself: rm -rf denied`
- Files: `.claude/hooks/team.mjs`, `.claude/hooks/lib.mjs`, `.claude/hooks/test/hooks.test.mjs`, `docs/team/operations.md`
- Verified by: security-engineer (round 5: L-5 realpath/case fix), MG-009 sandbox probe (suite 360/360 in the sandbox, unlink block)

### LES-011 — Verify scripted edits actually applied before reporting them (process, tag: qa/review)
- Date: 2026-12-09
- Task: MG-039
- Component: implementer reporting discipline
- Bug: An implementer reported English `formatMoney` tests as added; they did not exist.
- Root cause: A scripted (sed/regex/text-insert) edit silently failed to match and the result was never checked.
- Incorrect approach: Reporting from the intended change instead of the file's actual state.
- Verified solution: Tests were added for real and the reviewer confirmed them in `money.test.ts` and `text.test.ts`.
- Prevention:
  - After any scripted, sed or regex edit, grep or read the file to confirm the change landed before reporting.
  - List new test names in the report so the verifier can grep for them.
- Regression test: not applicable (process lesson); evidence: `src/**/money.test.ts` en formatMoney tests, `text.test.ts` normalizeEn property
- Files: not applicable
- Verified by: code-reviewer (MG-039)

### LES-018 (pointer) — A hook allow rule that overrides an owner prompt must validate the entire command
Full entry: `knowledge-security/LESSONS.md`. Allow only a single literal segment with no expansion, wrappers or retargeting; for `git push` also read effective config and reject full-hex (null-OID) sources. Affects security and devops.

### LES-025 (pointer) — A visible UI defect class must be swept across the whole area
Full entry: `knowledge-frontend/LESSONS.md`. Tags: [ux, qa, frontend]. Render every page and state at 320–1440 px before handoff, sweep the defect class across the area, and check sibling pages for consistency.

### LES-026 (pointer) — Map RESTRICT FK violations by SQLSTATE and compare effective derived values for step-up
Full entry: `knowledge-backend/LESSONS.md`. Tags: [backend, database]. Treat SQLSTATE 23001 and 23503 as "referenced" (409 in-use); decide step-up on effective values, not on touched flags.

### LES-032 — Bodyless POST to a JSON-only route returns 415; send `{}` with a JSON content-type (tags: frontend, backend)
- Date: 2026-12-15
- Task: MG-130
- Component: admin product transition actions (publish, unpublish, archive) and the JSON-only route behind them
- Stage: integration
- Bug: Publish, unpublish and archive transitions returned 415 Unsupported Media Type.
- Root cause: The client sent a POST with no body and no Content-Type to a route that accepts only `application/json`.
- Incorrect approach: Unit tests mocked fetch and never checked the request content type. A real-browser e2e run caught it.
- Verified solution: Bodyless POST helpers send `{}` with `Content-Type: application/json`, matching the other `*-api` helpers. A unit test covers the transition helper.
- Prevention: Every POST action helper sends a JSON body (`{}` when empty) and a JSON content type. Cover the action against the real route in an e2e or integration test, not only in a mocked unit test.
- Regression test: `tests/e2e/admin-products.spec.ts` (12/12 green at 5 widths in the Team Lead run for MG-134); unit test for the transition helper added in MG-130
- Files: `src/components/admin/catalog/products-api.ts`
- Verified by: team-lead (MG-130 follow-up; e2e evidence supplied for MG-134, not an independent QA report)
- Pointers: `knowledge-frontend/LESSONS.md`, `knowledge-backend/LESSONS.md`

### LES-049 — A client must call the HTTP method the route exports; a mismatch returns 405
- Date: 2026-12-17
- Task: MG-211
- Component: admin promotions targets save (client helper and its route, `src/app/api/v1/admin/promotions/**`)
- Stage: integration
- Bug: Saving promotion targets failed with 405 and a generic error message.
- Root cause: The client sent POST, but the route module exported only PUT.
- Incorrect approach: Unit tests mocked fetch and never compared the client method with the route's exports.
- Verified solution: The client method was aligned with the exported PUT handler.
- Prevention: Check every client request method against the handler names the route exports. Add an e2e test that saves, reloads and asserts the value persisted. Related: LES-032 (request shape, not method).
- Regression test: `tests/e2e/admin-promotions.spec.ts` (targets test)
- Files: `src/app/api/v1/admin/promotions/[id]/targets/route.ts`, the admin promotions targets client
- Verified by: qa-engineer (MG-211, QA HIGH)
- Pointers: `knowledge-frontend/LESSONS.md`, `knowledge-backend/LESSONS.md`

### LES-052 — Run the full test suite before reporting; every new server module needs the server-only import
- Date: 2026-12-17
- Task: MG-207..209
- Component: agent test workflow; repo-wide server-only import invariant
- Stage: testing
- Bug: A repo-wide invariant test (server-only import rule) failed in 7 files after the agents had reported green on their targeted suites.
- Root cause: Agents ran only the suites for the files they changed, so the repo-wide invariant was not run.
- Incorrect approach: Reporting completion on targeted suites alone.
- Verified solution: The full suite was run and the 7 files were fixed in the same commit.
- Prevention: Before reporting any change, run the full test suite, not only the tests for changed files. Every new server module starts with the `server-only` import.
- Regression test: the repo-wide server-only invariant test
- Files: the 7 server modules named by the invariant test
- Verified by: team-lead (MG-207..209 finding, supplied by the Team Lead; not an independent QA report)
