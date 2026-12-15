---
name: ponytail-debt
description: Inventory intentional shortcut markers and identify revisit triggers.
---

Search source comments for `shortcut:` and older `ponytail:` markers, or the marker the user specifies. Exclude generated, ignored and dependency trees. For each genuine deferral give file:line, current limit and trigger for replacing it; flag missing triggers. Report counts, including zero. Do not turn ordinary TODOs into debt or edit files during the inventory.

Check the nearby code to distinguish an active limit from a resolved note or an example string. Group multiple comments describing the same constraint and keep all relevant locations. Count raw hits separately from actionable items.

Example: “Single-process cache until a second replica is deployed.” Verify the deployment topology. If it already has multiple replicas, mark the trigger as reached and name the affected behavior. If topology is unknown, flag the missing evidence rather than guessing.

Read `GUIDE.md` (section Boundaries) only when a shortcut marker's revisit trigger is unclear; otherwise do not open it.
