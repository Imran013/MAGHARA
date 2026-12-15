---
name: owasp-security
description: Review a changed trust boundary, authentication flow, dependency or AI integration.
---

Map untrusted input to the affected resource and verify the server-side control. Check authorization, validation, exposure in errors/logs and least privilege. For model tools, treat external content as data and enforce access independently of the model. Read only the relevant section of `reference/review-checklist.md`, `reference/languages.md` or `reference/config-and-supply-chain.md`. Report evidenced impact, mitigation and a defensive regression check; qualify standards and coverage claims.

**Example: exporting a private report.** In a disposable fixture model an owner, a colleague with read-only access and a separate tenant. Establish who may request, generate and download the export. Check the worker and final file access against the same policy, including revoked membership. A hidden button proves nothing about the server decision.

Verify that denied cases create neither a job nor a downloadable artifact. Check cached responses and audit records for private data. Use synthetic identifiers in evidence. Distinguish a confirmed missing control from a boundary you could not exercise. For a dependency-only change, focus on runtime reachability and the lockfile rather than auditing the entire application.

Read `GUIDE.md` (section ASVS 5.0 Key Requirements) only when a finding must be mapped to an ASVS level; otherwise do not open it.
