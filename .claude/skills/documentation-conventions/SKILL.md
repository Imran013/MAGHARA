---
name: documentation-conventions
description: Update setup instructions, task guides, runbooks, reference or decision records.
---

Use the project's existing location, language and terminology. Write for the reader's task: a guide gives a working path; a reference specifies a contract; a runbook gives trigger, action, verification and recovery; a decision records alternatives and consequences. Use only the sections this change needs.

Verify commands, paths and defaults against the installed version or implementation. Link to the authoritative contract instead of duplicating it. Keep example data disposable. Check the changed instructions from a reader's starting state; flag any step that could not be verified.

**Example: setup instructions.** State which directory to use, prerequisites and whether the command starts a long-running process. Show one observable success signal and how to stop it. Keep optional provider configuration separate from the shortest working path.

When a default changes, search the quick start, examples and troubleshooting notes for stale alternatives. Distinguish local-only changes from shared configuration. Validate relative links from the rendered document's location. For a handoff, record the accepted outcome, remaining blocker and first reproducible next step.
