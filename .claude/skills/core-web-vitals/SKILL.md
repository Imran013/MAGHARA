---
name: core-web-vitals
description: Diagnose a measured LCP, INP or CLS regression.
---

Start with field p75 for the affected device/page class; label lab-only results. Reproduce the relevant interaction or load and attribute the metric to an element, task or layout shift. Read only `references/LCP.md`, `references/INP.md` or `references/CLS.md` as applicable. Repeat under the same conditions; distinguish measured lab change from field impact.

- **LCP:** distinguish slow HTML, late resource discovery, long transfer and render delay. Don't increase fetch priority when the image already arrived and script is blocking paint.
- **INP:** separate input delay, handler work and presentation. A short event handler can still trigger expensive layout.
- **CLS:** inspect the element that moved and the cause above it. Reserve space for asynchronous content, including fonts and embeds.

Compare like-for-like cache, device, network and build settings. Report run count, baseline, new value, variability and any metric that worsened. A single initial-load trace cannot establish interaction quality.

Read `GUIDE.md` (section LCP: Largest Contentful Paint or INP) only when a measured LCP or INP regression must be diagnosed; otherwise do not open it.
