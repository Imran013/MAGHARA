---
name: expo-data-fetching
description: Mobile cache, refresh and offline request states.
---

Reuse the data client. Scope cache keys to user and query. Wait for session hydration. Cancel obsolete requests or ignore late results after a route or account change.

Distinguish initial loading, failure, resolved empty and content. Keep cached content on refresh failure with a retry. Preserve drafts and block duplicate submits; replay writes only with an idempotency contract. Test offline → reconnect and switching accounts mid-request.

**Race check.** Key by account, resource and filters. Switching keys must clear the previous account's visible data immediately; refreshing the same key may keep it. On sign-out cancel pending work and drop private caches, including persisted entries.

For manual requests track a monotonically increasing generation, not just the current key: A → B → A can still receive the first A last. Guard success, error **and** loading cleanup by generation. Abort for efficiency; cancellation alone cannot prevent a late completion. Check `response.ok` before interpreting JSON.

Use deferred promises in tests: finish an obsolete request while the new one is pending, then reject an older request after the new one succeeds. Neither may change the current screen. See `references/offline-and-cancellation.md` for Expo examples.
