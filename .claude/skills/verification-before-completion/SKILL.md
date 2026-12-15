---
name: verification-before-completion
description: Check the actual result before reporting a fix, pass or completed change.
---

Identify which observation proves the claim. Run the relevant command or inspect the visible outcome after the final edit. Read the exit code, failures, skips and tested scope. Report the command and result; say what could not be checked. A clean lint run cannot establish that a user journey works.

Match the check to the failure boundary: a parser fixture for interpretation, two connections for a transaction race, a reload for persistence, a real browser or device for focus and gestures. For a regression, confirm that the original behavior would fail the check where feasible.

Check for false passes: zero selected tests, a pipeline reporting only its last command, stale build output or a mock replacing the component under test. Name what passed and what remains unknown. Example: “The Android emulator passed the offline flow. iOS was not run.” Do not infer cross-platform coverage.

Read `GUIDE.md` (section Common Failures) only when a completion claim rests on a check that may be a false pass; otherwise do not open it.
