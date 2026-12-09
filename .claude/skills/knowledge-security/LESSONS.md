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
