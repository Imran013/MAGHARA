---
name: android-test-strategy
description: Select JVM or device tests for Android behavior.
---

Inspect the module, variant, runner and existing fixtures. Put pure Kotlin rules in `src/test`. Use `src/androidTest` for real platform behavior, Compose semantics and lifecycle integration. Prefer fakes and deterministic dispatchers to timing delays.

Find actual tasks via the Gradle wrapper. Run the narrowest relevant test for the chosen variant. For connected tests confirm the target emulator or test device first. Report API level, variant and failing assertion; a JVM pass cannot verify device behavior.

**Choose the boundary.** A reducer mapping a failed request to retry state needs a local test. Whether the retry button works after recreation needs a UI test. Inject a fake that fails once and succeeds once; assert the error, trigger retry and assert content and call count. Avoid asserting a private field.

For a typical `app` module, `:app:testDebugUnitTest` and `:app:connectedDebugAndroidTest` cover different environments. Confirm names for flavors. See `references/test-layers.md` for test setup examples before introducing new infrastructure.
