---
name: expo-router
description: Expo Router screens, links and back stacks.
---

Check the installed SDK, router version and active route root (`app` or `src/app`). Keep helpers outside it. Map URL → route groups → `_layout` navigators → screen. Groups do not add URL segments.

Pass stable IDs, validate deep-link parameters and restore auth before redirects. Push for drill-down; replace only when returning would be wrong. Test cold links, in-app navigation and back/dismiss with no previous screen.

**Example:** `(tabs)/orders/[id].tsx` may resolve to `/orders/42`. A shared URL must work before the list loads. Fetch by validated ID, handle missing or inaccessible records and provide a list destination if there is no history. Don't serialize an order or session token in the URL.

For redirect loops trace the first layout and each guard during hydration. Mount the root navigator before navigating. Check Android Back and iOS interactive dismiss separately. For nested tabs and dynamic routes see `references/route-structure.md`.
