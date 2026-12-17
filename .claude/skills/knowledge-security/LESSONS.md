# Lessons: security

Scope: vulnerabilities, authentication and authorization, secrets handling, supply chain, LLM-specific security.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `.claude/skills/knowledge-shared/INDEX.md` and add the entry there too.
Cross-cutting lessons are stored in `knowledge-shared`; this file then holds a one-line pointer: `- LES-NNN — <title> (see knowledge-shared)`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

### LES-001 — Shell analysis must use one quote grammar, taken from the lexer
- Date: 2026-12-08
- Task: MG-005
- Component: `.claude/hooks/team.mjs` pre-bash (`lexShell`, `inlineScripts`, `QUOTED`, glob view)
- Bug: Several passes misread quoting, and each misread let a dangerous command through:
  - `<<` inside quotes or comments was taken as a heredoc start (`echo "<<EOF"` then `rm -rf ~`), and so was arithmetic `<<` (`$((1<<3))`, `((…))`, `$[…]`). Both hid the lines that followed.
  - Line-bound quote regexes mis-paired after a multi-line string, so a quoted redirect target (`> ".husky/pre-commit"`) was allowed for subagents.
  - Partly quoted glob words (`"$PWD"/.env*`) skipped the secret check.
  - Double-quoted `sh -c`/`eval` bodies were cut at the first `\"`, so `bash -c "cd \"src\" && git push --force …"` was allowed.
- Root cause: Heredoc detection, quote blanking, inline-script extraction and glob checks each used their own quote regex. None matched the shell grammar for newlines inside strings, backslash escapes in `"…"`, arithmetic context, or partial quoting.
- Incorrect approach: Patching each pass with another regex over the raw command. Every round of fixes produced a new mis-pairing.
- Verified solution: A single-pass lexer (`lexShell`) tracks `'…'`, `"…"`, `$'…'`, comments, nested `$(…)`/backticks/`<(…)`, arithmetic frames and heredocs. An unterminated heredoc is analyzed as code. All later passes run on lexer output (comments stripped, quotes balanced) and use one shared `QUOTED` regex, which spans newlines and honors `\` inside `"…"`. Raw fragments (inline scripts, heredoc substitutions) are lexed before analysis. `inlineScripts` unescapes with the lexer's rules. The glob view keeps quoted text and turns quoted glob characters into literal placeholders, so a partly quoted word is checked as one word.
- Prevention: Never add a quote, heredoc or escape regex that runs on the raw command. Every new shell check consumes `lexShell` output. Each new rule gets regression cases with: a multi-line string before it, an escaped inner quote, a partly quoted word, and `<<` in quotes, comments and arithmetic.
- Regression test: `.claude/hooks/test/hooks.test.mjs`, case labels (newlines written as `\n`):
  - `deny: echo "<<EOF"\nrm -rf ~\nEOF`
  - `deny: n=$((1<<3))\nrm -rf ~`
  - `deny: cat <<NEVER\nrm -rf ~`
  - `deny: git commit -m "T\n\nB"; rm -rf "/"`
  - `subagent guard write: printf "#!/bin/sh\necho hi" > ".husky/pre-commit"`
  - `deny: cat "$PWD"/.env*`
  - `deny: bash -c "cd \"src\" && git push --force origin main"`
  - `deny: eval "echo \"x\"; rm -rf ~"`
  - Allow cases with no false positive: `allow: echo $((1<<2))`, `allow: rg "\.env" src`
- Files: `.claude/hooks/team.mjs`, `.claude/hooks/test/hooks.test.mjs`
- Verified by: security-engineer (MG-005 rounds 3–5), code-reviewer (R5-1 re-check, 413/413)

### LES-002 — Split shell commands into words before removing quotes
- Date: 2026-12-08
- Task: MG-005
- Component: `.claude/hooks/team.mjs` pre-bash command-position detection (`protectQuoted`, `words`, `dequote`)
- Bug: `FOO="a b" rm -rf /` was not denied. Operators inside quotes (`X="a;b" rm -rf /`) had the same effect.
- Root cause: Quotes were removed before the command was split into segments and words. `FOO="a b"` became the two tokens `FOO=a` and `b`, so `b` took the command position and `rm` was never seen as the command. A quoted `;`, `|` or `&` split the segment in the wrong place.
- Incorrect approach: Dequoting the whole command first, then splitting on whitespace and operators.
- Verified solution: `protectQuoted` swaps whitespace, newlines and the operators ``; & | ( ) ` < >`` inside quotes for control-character placeholders. The command is then split on shell operators and whitespace. `words` restores the placeholders in each word, and `dequote` runs only after that.
- Prevention: Tokenize in this order: lex → protect quoted text → split → dequote each word. Never dequote before splitting. Test every command-position rule with a quoted-space env assignment and a quoted-operator env assignment in front of the command.
- Regression test: `.claude/hooks/test/hooks.test.mjs`, case labels (newlines written as `\n`):
  - `deny: FOO="a b" rm -rf /`
  - `deny: X="a;b" rm -rf /`
  - `deny: echo x | FOO="a b" rm -rf /`
  - `deny: GIT_SSH_COMMAND="ssh -i k" git push --force origin main`
  - `deny: NODE_OPTIONS="--a --b" CFLAGS='-O2 -g' rm -rf ~`
  - `ask: FOO="a b" git push origin main`
  - `ask: CFLAGS="-O2 -g" rm -rf ./dist`
- Files: `.claude/hooks/team.mjs`, `.claude/hooks/test/hooks.test.mjs`
- Verified by: code-reviewer (found it in round 4), security-engineer (confirmed the fix in round 5)

### LES-003 — PreToolUse hooks fail open on timeout unless `onFailure: "block"` is set
- Date: 2026-12-08
- Task: MG-005
- Component: `.claude/settings.json` PreToolUse handlers; `.claude/hooks/lib.mjs` `globToRegex`/`globTargetsSecret`; `.claude/hooks/team.mjs` `preBash` budget
- Bug: A crafted glob (`{****…z,.env.staging}`) ran past the 10 s hook timeout. The tool call then went ahead: the hook failed open. Substitution amplification (`$(` nested 1000+ times) was a second path to the same timeout.
- Root cause:
  - Claude Code treats a hook timeout or error as non-blocking unless the handler sets `"onFailure": "block"` (official hooks docs, v2.1.295+).
  - `globToRegex` emitted adjacent unbounded runs (`.*`, `[^/]*`), which caused catastrophic backtracking (about 30 s).
- Incorrect approach: Relying on the hook's own deny logic while its run time on untrusted input had no bound.
- Verified solution:
  - `"onFailure": "block"` on all 4 PreToolUse handlers.
  - `globToRegex` collapses runs of 3+ stars and never emits two unbounded runs in a row. Secret-glob analysis caps the pattern at 512 characters and 24 wildcards and treats anything beyond as reaching secrets. Result: about 1 ms.
  - `preBash` has a 2.5 s budget checked in its loops and a 64 KB expansion cap. Both fail closed: deny for subagents, ask for the Team Lead.
  - Commands over 8000 characters ask.
  - Unexpected errors in pre-* modes fail closed and are logged as `hook_error`.
- Prevention: Every PreToolUse handler sets `"onFailure": "block"`. Analysis of untrusted input must be linear, or bounded by an explicit size and time budget that fails closed. Every new parser or regex path gets a timed adversarial case (< 2 s).
- Regression test: `.claude/hooks/test/hooks.test.mjs`, case labels (newlines written as `\n`):
  - `every PreToolUse hook has onFailure: block`
  - `star-run glob decided under 2s (…ms)`
  - `Grep adversarial glob denied under 2s (…ms)`
  - `nested $( amplification under 2s (…ms)`
  - `adversarial 8KB command under 2s (…ms)`
  - `deny: cat {****************************z,.env.staging}`
  - `lead pre-edit fails closed to ask`
- Files: `.claude/settings.json`, `.claude/hooks/lib.mjs`, `.claude/hooks/team.mjs`, `.claude/hooks/test/hooks.test.mjs`
- Verified by: security-engineer (found N1 in round 3; in round 4 confirmed the fix and that `onFailure` is placed as the docs require)

- LES-006 — Under the OS sandbox `$TMPDIR` is a scratch path; project paths must never count as scratch (see knowledge-shared)
- LES-007 — Bash `set -e` does not protect functions called in `||`/`&&`/`if` context or inside `$(...)`; a failed backup was recorded as success (full entry: knowledge-devops)

### LES-008 — Next 16 route handlers: `request.url` carries the server listen host, not the client Host
- Date: 2026-12-09
- Task: MG-029
- Component: API route platform, admin host gate (`ADMIN_ORIGIN`), per-origin CSRF
- Bug: A host gate keyed on `new URL(request.url).host` saw the server listen host, so it did not reflect the host the client requested.
- Root cause: In Next 16 route handlers `request.url` is built from the listen address; the client-supplied host is only in the `Host` header.
- Incorrect approach: Deriving the host from `request.url`; tests that passed a client-style URL and so hid the problem. Trusting `X-Forwarded-Host` is equally wrong, since clients can set it.
- Verified solution: Gate on `request.headers.get('host')` and ignore `X-Forwarded-Host`. Tests use a listen-style URL plus a separate `Host` header. Any origin-related change gets a live `next start` probe. The reverse proxy must forward the original `Host`.
- Prevention: Never derive host or origin from `request.url` in Next 16 handlers. Read the `Host` header and ignore `X-Forwarded-Host`. Unit tests must not use the client host as the request URL. Confirm origin changes against a running `next start`.
- Regression test: tests/integration/http/route-platform.test.ts::host gate reads the Host header, not request.url (Next 16 listen host)
- Files: `src/` route platform host gate and CSRF code; `tests/integration/http/route-platform.test.ts`
- Verified by: security-engineer (MG-029)

### LES-016 (pointer) — Pin and test scanner config against the exact CI scanner version
Full entry: `knowledge-devops/LESSONS.md`. A secret-scan allowlist must be proven narrow with a defaults-only control scan and a planted non-`EXAMPLE` key, run with the exact CI scanner version.

### LES-017 — A self-service password reset must never complete on an emailed token alone
- Date: 2026-12-09
- Task: MG-057
- Component: staff password reset (`src/server/staff/**`), `staff:recover --issue-reset-link` CLI, SEC-41(d)
- Bug: Reset completed with only the emailed token when the account had no enrolled TOTP, so mailbox access alone took over an account (invite, reset-2FA and recovery windows).
- Root cause: The second-factor check was conditional on "TOTP enrolled", so a factorless account silently degraded to single-factor; a test even asserted that behaviour.
- Incorrect approach: Treating "no factor enrolled" as "no factor required"; checking enrolment only at request time.
- Verified solution: Refuse issuance (request returns the same silent 202) and refuse confirmation (`invalid_token`, token left unused) for accounts without an enrolled second factor, reading enrolment at confirm time. Factorless recovery goes only through an operator-issued token (`staff:recover --issue-reset-link`, stdout-only, 1 h, single use, audited) whose `OP-` marker lives inside the hashed secret (base32 tokens never contain `-`); a distinct DB purpose is the cleaner follow-up for the next identity migration.
- Prevention: Any reset or recovery flow must fail closed when the second factor is absent, and must re-check enrolment at completion, not only at issuance. Emergency paths need an operator-held channel, not a weaker self-service one. Keep the marker inside the hashed secret, never in a client-controlled field.
- Regression test: tests/integration/staff/password-reset.test.ts::an account without enrolled TOTP gets no self-service token and no mail, and a token for it never resets (SEC-41 d); tests/integration/staff/provision.test.ts::--issue-reset-link (lost password and lost 2FA)
- Files: `src/server/staff/**` (password reset), staff recover CLI, `tests/integration/staff/password-reset.test.ts`, `tests/integration/staff/provision.test.ts`
- Verified by: security-engineer (MG-057)

### LES-018 — A hook allow rule that overrides an owner prompt must validate the entire command
- Date: 2026-12-10
- Task: MG-060
- Component: PreToolUse Bash hook (`.claude/hooks/team.mjs`) allowlists for `rm` and `git push`
- Bug: Three review rounds found commands that passed the allowlist but did something else: `rm` retargeted outside the allowed path, and `git push` that deleted remote refs or force-mirrored.
- Root cause: The allowlist checked the part of the command it recognised, not the whole string. The shell then expanded or reordered the rest: braces, `$(...)`, backticks and globs plus `..` resolve to other paths; `xargs` appends input as arguments; earlier segments (`ln`, `mv`, `cd`) retarget later ones; quotes and escapes hid `cd`. For `git push`, a full-length hex source (null OID) deletes a remote ref just like `:dst`, and push behaviour also comes from config (mirror, `remote.*.push` refspecs, pushRemote, pushDefault, include.path) that the command text does not show.
- Incorrect approach: Matching a dangerous pattern per segment (deny-list); checking config only in the root repo; checking only `+` refspecs; trusting a path that was not compared to its realpath.
- Verified solution: Allow only when the whole command is ONE segment whose word 0 is the literal command (`rm`, or `git push [-u|--set-upstream|--follow-tags] [origin [ref|src:dst]]`), with no env prefix, wrappers, xargs, redirections, quotes, escapes or expansion characters (braces, `$`, backticks, globs), cwd equal to the project root, and literal path equal to realpath. For push, reject full 40/64-hex sources and read the effective config with `git config --includes --get-regexp`: deny mirror or `+` push; ask on any `remote.*.push`, pushRemote, pushDefault, non-origin remote, pushurl, receivepack or include. Anything else falls back to ask.
- Prevention: An allow that replaces an owner prompt is a positive allowlist over the whole command, never a deny-list over fragments. Fail to ask on anything not matched exactly. For git, include effective config in the decision, not only argv. Each bypass found gets a regression case before the fix.
- Regression test: `.claude/hooks/test/hooks.test.mjs` cases `MG-060`, `MG-060r2`, `MG-060r3` (run `node .claude/hooks/test/hooks.test.mjs`, 518/0 at verification)
- Files: `.claude/hooks/team.mjs`, `.claude/hooks/test/hooks.test.mjs`
- Verified by: security-engineer (MG-060, round 3, including a real-git check against a bare remote with no refs deleted). Open LOW follow-up: `env -C <dir> rm` is not seen by `findCmd`.

### LES-019 — Multi-realm login hardening: per-realm hash slots, shared failure-spike path, count-based timing tests
- Date: 2026-12-10
- Task: MG-061
- Component: customer and staff login (`src/server/shared/password.ts`, `src/server/ratelimit/index.ts`, `src/server/{customer,staff}/service.ts`), SEC-26
- Bug: (a) One global argon2 concurrency cap let storefront load make staff login return 503. (b) The SEC-26 cross-account failure-spike event (>50/min) was missing. (c) Timing-parity tests could not detect a regression.
- Root cause: (a) A single slot pool was shared across realms of different privilege. (b) The spike counter was not in the common failure path, so no realm had it. (c) The 429 and 503 paths skip hashing, and the wall-clock thresholds (60 ms) sat above the hash time, so skipped or extra hashing still passed.
- Incorrect approach: One shared concurrency pool for all realms; wall-clock median comparisons as enumeration or timing proof; a per-email limiter in the sample, which turned samples into 429s.
- Verified solution: A separate argon2 slot pool per realm. `recordFailureSpike` lives in the shared `recordFailure` path of every login realm and audits `auth.<realm>.login.failure_spike` once per window at the 51st failure, without PII. Timing-parity tests assert response statuses and argon2 call counts through spies, and avoid the per-email limiter.
- Prevention: Never let a lower-privilege realm exhaust a resource that a higher-privilege realm needs; give each realm its own pool. Put cross-account detection in the shared failure path, not in per-route code. Prove timing parity by statuses plus hash call counts, never by wall-clock medians.
- Regression test: tests/integration/customer/login-session.test.ts, tests/integration/customer/register-verify.test.ts, tests/integration/staff/lockout-enumeration.test.ts (call-count spies, status asserts, failure_spike audit); tests/integration/staff/crypto-password.test.ts
- Files: `src/server/shared/password.ts`, `src/server/staff/password.ts`, `src/server/ratelimit/index.ts`, `src/server/{customer,staff}/service.ts`, tests above
- Verified by: security-engineer (MG-061)

### LES-020 — Mail to an address with unproven ownership must not carry user-supplied profile fields
- Date: 2026-12-10
- Task: MG-061
- Component: customer mail (`src/server/customer/mail.ts`, `service.ts`): account-exists, reset, password-changed, verify
- Bug: Mail sent to an unverified address greeted with the stored `fullName`, so an attacker who registered with a chosen name could inject their own text into a genuine, correctly signed message to a victim.
- Root cause: The mail templates interpolated a profile field into mail whose recipient had not proven ownership of the address.
- Incorrect approach: Treating profile fields set at registration as trusted content.
- Verified solution: A `greet` helper names the user only when `emailVerifiedAt` is set; otherwise a neutral "Hello,"/"Salam,". `Who.fullName` is `string|null`, and call sites select `emailVerifiedAt`. Reset-confirm does not set `emailVerifiedAt`, so password-changed stays neutral.
- Prevention: No user-supplied field in mail to an address whose ownership is unproven, including verification and enumeration-safe mails. Greet by name only after verification. Add a regression test with a hostile name that must be absent from every such mail.
- Regression test: tests/integration/customer/password-reset.test.ts (unverified "evil.example" name absent from account-exists, reset and password-changed mails)
- Files: `src/server/customer/mail.ts`, `src/server/customer/service.ts`, `tests/integration/customer/password-reset.test.ts`
- Verified by: security-engineer (MG-061)

### LES-021 / LES-022 (pointer) — Credential forms and URL-fragment secrets
Full entries: `knowledge-frontend/LESSONS.md`. Credential forms need `method="post"` plus hydration-gated submit; a cached one-time fragment secret is cleared when the last consumer unmounts (deferred one tick for Strict Mode).

### LES-027 — Strict canonical base64url for MACs; forgery tests must mutate a significant character
- Tags: [security]
- Date: 2026-12-10
- Task: MG-077
- Component: opaque pagination cursor verifier (`src/server/shared/cursor.ts`)
- Bug: A cursor whose MAC was re-encoded with different trailing characters still verified, so a non-canonical encoding of a valid MAC was accepted.
- Root cause: Node's base64url decoder is lenient: it ignores spare low bits and stray characters, so several strings decode to the same MAC bytes.
- Incorrect approach: Comparing decoded bytes only. Forgery tests that replace the last character (`.replace(/.$/, 'A')`) are flaky: about 1 in 16 runs leaves the cursor valid.
- Verified solution: Re-encode the decoded MAC and require it to equal the input text (`cursor.ts:26-27`), then compare the bytes in constant time. Forgery tests mutate a significant character in the middle of the MAC and loop over 200 iterations.
- Prevention: Accept only the canonical text form of any encoded MAC or token. Reject any other encoding before comparison. Forgery tests must mutate a character that changes the decoded bytes, not the last character.
- Regression test: `tests/integration/staff/staff-admin-api.test.ts` (cursor-forgery test, 200 iterations; the file was flagged as flaky at line 142 before the fix).
- Files: `src/server/shared/cursor.ts`, `tests/integration/staff/staff-admin-api.test.ts`
- Verified by: security-engineer PASS (MG-077, 2026-12-10), no findings

### LES-034 — A UI pre-warning read of a sliding-expiry session endpoint must not extend the idle timeout
- Tags: [security, frontend]
- Date: 2026-12-10
- Task: MG-089
- Component: admin session guard (`src/components/admin/SessionGuard.tsx`) and staff session touch (`src/server/staff/sessions.ts`)
- Stage: implementation
- Bug: An idle admin tab never showed the timeout warning and never redirected, because the warning phase re-read the session before showing the dialog.
- Root cause: For 2FA-verified sessions, the `/me` read slides the idle expiry on the server. The client re-read `/me` when the warning phase began, so each deadline was pushed forward before the warning could appear.
- Incorrect approach: Treating the re-read as a harmless freshness check. A defect-marker test (`.fails`) had flagged the behavior but was not enforced.
- Verified solution: Remove the pre-warning re-read. `/me` is read on mount and on the explicit "Stay signed in" action only. The regression test asserts the warning appears at the threshold when the server slides the idle window on each `/me` call.
- Prevention: Any client read that refreshes a sliding session, token or expiry must run only on explicit user activity, never on a timer or phase transition. Idle-timeout tests must use a server that slides on each read and must assert that the warning still appears on time.
- Regression test: `tests/components/admin/SessionGuard.test.tsx::shows the warning at the threshold when the server slides the idle window on each /me call` (the `.fails` marker was removed)
- Files: `src/components/admin/SessionGuard.tsx`, `tests/components/admin/SessionGuard.test.tsx`, `src/server/staff/sessions.ts`
- Verified by: security-engineer completed report (MG-089, 2026-12-10); Team Lead independent code check of the fix and the server slide path (2026-12-16)

### LES-046 — An identity change must void every pending token that restores access through the old identity
- Tags: [security, backend]
- Date: 2026-12-17
- Task: MG-196
- Component: customer email change (confirm flow, `src/server/customer/**`)
- Stage: implementation
- Bug: After an email change was confirmed, a password reset token requested before the change stayed valid and could still restore access through the old mailbox.
- Root cause: The confirm step voided only the email-change token, not other pending tokens bound to the old identity.
- Incorrect approach: Voiding only the token type that the change flow itself creates.
- Verified solution: On confirm, void all pending password_reset, email_verify and email_change tokens for the account.
- Prevention: When an account identity (email, phone, login) changes, revoke every pending token that can grant access through the previous identity, in the same transaction as the change.
- Regression test: reset requested, email changed, old reset token returns 422 (MG-196 regression test, fails without the fix)
- Files: `src/server/customer/**`, `src/app/api/v1/auth/email-change/**`, `tests/integration/customer/**`
- Verified by: security-engineer (MG-196 changes_requested then exact-fix follow-up verified by team-lead, 2026-12-17)

### LES-047 — A credential change and a login must serialize on the account row; a rehash writes only if the stored hash is unchanged
- Tags: [security, backend]
- Date: 2026-12-17
- Task: MG-186
- Component: customer password login (login transaction and hash-upgrade rehash, `src/server/customer/service.ts`)
- Stage: implementation
- Bug: A login with the old password, overlapping a password change or reset, kept a live session. Its hash-upgrade rehash could restore the old password.
- Root cause: The password was verified before the transaction. The session and the rehash were then written without rechecking the credential, so a change that committed in between was overwritten by a rehash computed from the stale hash.
- Incorrect approach: Trusting the result of the verification made before the transaction opened.
- Verified solution: Inside the login transaction, re-read the account row `FOR NO KEY UPDATE`. Issue no session unless the account is still active and its stored hash equals the hash that was verified. Write the rehash only in that same branch.
- Prevention: Any write that creates a session or changes a credential (login, rehash, password change, reset confirm) must lock the account row or compare-and-set a credential version in the same transaction. A rehash may write only if the stored hash is still the one it was computed from.
- Regression test: `tests/integration/customer/login-race.test.ts` ("never writes the old password back through the rehash upgrade")
- Files: `src/server/customer/service.ts`, `tests/integration/customer/login-race.test.ts`
- Verified by: security-engineer (MG-186 HIGH finding; MG-186 status verified with verified_by security-engineer). Regression command not rerun for this record.
