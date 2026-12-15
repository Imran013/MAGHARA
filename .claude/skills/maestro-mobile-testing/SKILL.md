---
name: maestro-mobile-testing
description: Maestro mobile E2E flows and flaky test diagnosis.
---

Verify the installed app ID, test account and selected simulator or emulator. Reuse existing YAML flows. Test one visible outcome per flow. Prefer stable IDs across locales, text for visible copy. Wait for an observable state with `assertVisible` or bounded `extendedWaitUntil`, not sleeps.

Check actual sign-in state: clearing app data may leave iOS Keychain entries. Verify optimistic changes after reopening. Run `maestro test <flow.yaml>` on the isolated target. Record the first failed step and redact personal data.

**Example: save a favorite.** Seed a unique unsaved item. Confirm its initial state, tap once and check both immediate feedback and persistence after leaving the screen and returning. A success toast cannot distinguish a committed change from one later rolled back.

If a selector fails, inspect the accessibility hierarchy for duplicate, off-screen or merged controls before increasing timeouts. Separate guest and signed-in flows; a conditional branch must not silently skip the intended assertion. See `references/selectors.md` for ID, text and waiting patterns.
