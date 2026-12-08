# Claude Code OS Sandbox: Project Configuration Proposal (MG-008)

- Status: **applied 2026-12-08** (owner approved; MG-009). §4 was merged into `.claude/settings.json` unchanged. Backup: `.claude/team/backups/settings.json.pre-MG-009`. Probe results are in the MG-009 log.
- Target: Claude Code **2.1.339** (the installed version from `claude --version`; the task brief said 2.1.337), macOS (Seatbelt).
- Scope: project `.claude/settings.json` only. No user, global, local, or managed settings.
- Author: security-engineer. Docs read 2026-12-08.

## 1. Recommendation in brief

1. Turn the sandbox on and make it **fail closed**: `enabled: true`, `failIfUnavailable: true`.
2. Use **strict mode**: `allowUnsandboxedCommands: false`, and add a `deny` rule for `Bash(dangerouslyDisableSandbox:true)`. Claude can no longer escape the sandbox by retrying a command. Anything that cannot run sandboxed is either listed by name in `excludedCommands`, which still prompts, or run by the owner.
3. Keep **regular permissions mode** (`autoAllowBashIfSandboxed: false`, which is already the default since v2.1.324). This adds a boundary without changing how often you are prompted. Auto-allow is a later choice (§9).
4. **Writes**: shell commands can write to the project directory, the sandbox temp directory, and the npm content cache (`~/.npm/_cacache`, `~/.npm/_logs`). Shell writes to every `.claude/` directory and every `CLAUDE.md` are denied. The built-in protected paths add `.claude` settings and hooks, `.mcp.json`, `.git/hooks`, `.git/config`, `.vscode`, `.idea`, and shell rc files.
5. **Reads**: shell commands cannot read project secrets (`.env*`, `secrets/`, keys) or the main home-directory credential stores. Token environment variables are removed before each sandboxed command.
6. **Network**: a minimal allowlist on port 443 only: npm and yarn registries, PyPI downloads, and GitHub git/codeload/objects. A hard deny list covers GitHub API/upload/gist/raw hosts and the PyPI upload host. Shell commands cannot reach localhost.
7. **Excluded commands**: only read-only Docker status commands, each with an `ask` rule. Mutating Docker commands, deploy CLIs, and `gh` are run by the owner.

## 2. Sources (official Anthropic documentation only)

- [S1] Sandboxing: https://code.claude.com/docs/en/sandboxing
- [S2] Settings reference, sandbox settings: https://code.claude.com/docs/en/settings-reference#sandbox-settings
- [S3] Settings files and precedence: https://code.claude.com/docs/en/settings
- [S4] Permissions: https://code.claude.com/docs/en/permissions (input-parameter rules: `#match-by-input-parameter`; hooks: `#precedence-among-rules-hooks-and-mods`; sandbox: `#how-permissions-interact-with-sandboxing`)
- [S5] Permission modes, protected paths: https://code.claude.com/docs/en/permission-modes#protected-paths
- [S6] Hooks: https://code.claude.com/docs/en/hooks

## 3. What the sandbox covers

- **Covered**: Bash, PowerShell, and Monitor commands, plus every process they start, including subagents' Bash (same process, same config) [S1 "What the sandbox restricts", "Scope"].
- **Not covered**: Read, Edit, Write, NotebookEdit, Grep, Glob, WebFetch, WebSearch, MCP servers, command hooks, the status line, mods and plugins, commands the owner types at the `!` prompt, `excludedCommands`, and unsandboxed retries [S1 "What runs outside the sandbox"].
- **Defaults on macOS**:
  - Writes: working directory plus per-user `$TMPDIR`.
  - Reads: almost the whole machine, including `~/.ssh`.
  - Network: everything goes through a local proxy with an empty allowlist [S1 table].
- **Merged into the sandbox automatically**: `Read(...)` deny rules become `denyRead`, `Edit(...)` rules become `allowWrite`/`denyWrite`, and `WebFetch(domain:...)` rules feed the domain lists [S2 `sandbox.filesystem`]. The existing `permissions.deny` `Read(...)` entries therefore already contribute. The proposal still lists the paths explicitly in sandbox syntax, because permission paths and sandbox paths use different prefix conventions [S2 "Sandbox path prefixes"].

## 4. Proposed configuration

Merge these keys into the existing `.claude/settings.json`. Every existing key (`env`, `statusLine`, `hooks`, and the current `permissions` entries) stays unchanged. The `permissions` arrays below are **additions** to the current `deny` and `ask` lists.

```json
{
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "autoAllowBashIfSandboxed": false,
    "allowUnsandboxedCommands": false,
    "excludedCommands": [
      "docker ps",
      "docker ps *",
      "docker compose ps",
      "docker compose ps *",
      "docker compose logs *"
    ],
    "filesystem": {
      "allowWrite": [
        "~/.npm/_cacache",
        "~/.npm/_logs"
      ],
      "denyWrite": [
        "./.claude",
        "./**/.claude",
        "./CLAUDE.md",
        "./CLAUDE.local.md",
        "./**/CLAUDE.md",
        "./**/CLAUDE.local.md"
      ],
      "denyRead": [
        "./.env",
        "./.env.*",
        "./**/.env",
        "./**/.env.*",
        "./secrets",
        "./**/*.pem",
        "./**/*.key",
        "./**/id_rsa",
        "./**/id_ed25519",
        "~/.ssh",
        "~/.aws",
        "~/.netrc",
        "~/.npmrc",
        "~/.pypirc",
        "~/.git-credentials",
        "~/.config/gh",
        "~/.docker/config.json",
        "~/.kube",
        "~/.gnupg"
      ]
    },
    "credentials": {
      "envVars": [
        { "name": "GITHUB_TOKEN", "mode": "deny" },
        { "name": "GH_TOKEN", "mode": "deny" },
        { "name": "NPM_TOKEN", "mode": "deny" },
        { "name": "NODE_AUTH_TOKEN", "mode": "deny" },
        { "name": "ANTHROPIC_API_KEY", "mode": "deny" },
        { "name": "CLAUDE_CODE_OAUTH_TOKEN", "mode": "deny" },
        { "name": "OPENAI_API_KEY", "mode": "deny" },
        { "name": "AWS_ACCESS_KEY_ID", "mode": "deny" },
        { "name": "AWS_SECRET_ACCESS_KEY", "mode": "deny" },
        { "name": "AWS_SESSION_TOKEN", "mode": "deny" }
      ]
    },
    "network": {
      "allowedDomains": [
        "registry.npmjs.org:443",
        "registry.yarnpkg.com:443",
        "pypi.org:443",
        "files.pythonhosted.org:443",
        "github.com:443",
        "codeload.github.com:443",
        "objects.githubusercontent.com:443"
      ],
      "deniedDomains": [
        "api.github.com",
        "uploads.github.com",
        "gist.github.com",
        "gist.githubusercontent.com",
        "raw.githubusercontent.com",
        "upload.pypi.org"
      ],
      "allowLocalBinding": false
    }
  },
  "permissions": {
    "deny": [
      "Bash(dangerouslyDisableSandbox:true)"
    ],
    "ask": [
      "Bash(docker ps)",
      "Bash(docker ps *)",
      "Bash(docker compose ps)",
      "Bash(docker compose ps *)",
      "Bash(docker compose logs *)"
    ]
  }
}
```

### 4.1 Key-by-key verification (every key is in [S2]; "project OK" means the key takes effect from `.claude/settings.json`)

| Key | Doc | Project OK | Why this value |
|---|---|---|---|
| `sandbox.enabled` | S2 `#sandbox-enabled` | Yes (Any file) | Turns on OS enforcement. |
| `sandbox.failIfUnavailable` | S2 `#sandbox-failifunavailable` | Yes (Any file) | Fail closed. Without it, Claude Code silently runs commands **unsandboxed** when the sandbox cannot start [S1 warning]. |
| `sandbox.autoAllowBashIfSandboxed` | S2 `#sandbox-autoallowbashifsandboxed` | Yes (Any file) | `false` is the v2.1.324+ default. Set explicitly so the behavior is visible in the file. |
| `sandbox.allowUnsandboxedCommands` | S2 `#sandbox-allowunsandboxedcommands` | Yes ("Any file, with a limit": a project `true` cannot override a user `false`, but a project `false` applies) | Strict mode: Claude Code ignores `dangerouslyDisableSandbox`. |
| `sandbox.excludedCommands` | S2 `#sandbox-excludedcommands` | Yes (ignored only when the sandbox is admin-required, which we are not using) | Read-only Docker status only (see §5.2). |
| `sandbox.filesystem.allowWrite` | S2 `#sandbox-filesystem-allowwrite` | Yes | npm content cache and logs only. `~/.npm/_npx` is excluded on purpose: npx later executes code from there outside the sandbox. |
| `sandbox.filesystem.denyWrite` | S2 `#sandbox-filesystem-denywrite` | Yes | Guardrail files the built-in protected-path list does not cover: `.claude/team/**`, nested `.claude/` directories, and `CLAUDE.md` at any depth. Protected paths cover `.claude` in the working directory and its parents only [S1 "Protected paths"]. |
| `sandbox.filesystem.denyRead` | S2 `#sandbox-filesystem-denyread` | Yes | Mirrors the hook's secret list for shell commands, plus home credential stores. Wildcards work in all lists on macOS [S2 "Where wildcards work"]. Root and `**/` forms are both listed because the docs do not say whether `**` matches zero directories. |
| `sandbox.credentials.envVars` (`mode: deny`) | S2 `#sandbox-credentials-envvars` | Yes (`deny` only; `mask` is dropped from project files) | Removes tokens from the environment of sandboxed commands. There is no built-in list [S1 "Protect credentials"]. |
| `sandbox.network.allowedDomains` | S2 `#sandbox-network-alloweddomains` | Yes | Minimal baseline. The `:port` suffix limits each entry to 443. |
| `sandbox.network.deniedDomains` | S2 `#sandbox-network-denieddomains` | Yes (Any file) | Refused in every permission mode, with no prompt [S1 "Hosts outside your allowed domains"]. |
| `sandbox.network.allowLocalBinding` | S2 `#sandbox-network-allowlocalbinding` | Yes | `false` (default) blocks listening on ports and direct connections to localhost. |
| `permissions.deny` `Bash(dangerouslyDisableSandbox:true)` | S4 `#match-by-input-parameter`; S1 "escape hatch" | Yes (deny rules apply without trust) | Defense in depth: it holds even if a higher-precedence `.claude/settings.local.json` sets `allowUnsandboxedCommands: true`. Deny rules merge across scopes. |
| `permissions.ask` `Bash(docker …)` | S4; S1 "excludedCommands" | Yes | Excluded commands follow the normal permission flow. In `bypassPermissions` they run without a prompt unless an ask rule matches, so these rules keep the prompt in every mode. |

## 5. Escape hatch and approvals

### 5.1 Unsandboxed retries
- **Without strict mode**: Claude may retry a failed command with `dangerouslyDisableSandbox`. Who approves depends on the mode: Manual/acceptEdits prompt ("unsandboxed" in the title), auto mode uses the classifier, bypassPermissions runs it without a prompt, and dontAsk denies it. A matching allow rule also approves the retry silently [S1 "The unsandboxed retry escape hatch"].
- **Proposed**: `allowUnsandboxedCommands: false` makes Claude Code ignore the parameter [S2]. The deny rule also refuses any retry call outright.
- **Owner escape hatch**: the owner can type the command at the `!` prompt. It runs unsandboxed in a normal interactive session [S1 "What runs outside the sandbox"]. This is a deliberate, human-only path. Agents cannot use it.
- **Fallback if strict mode causes too much friction**: set `allowUnsandboxedCommands: true` and move the rule from `deny` to `ask`. The docs say the ask rule prompts in every mode, auto and bypassPermissions included, and outranks allow rules [S1].

### 5.2 Excluded commands: justification
- Docker is incompatible with the sandbox [S1 "docker commands fail"].
- An excluded command runs with **full access**. A pattern that acts on a file Claude can edit, such as `docker compose up` with a compose file containing a `/:/host` bind mount, is a sandbox escape [S1 warning under `excludedCommands`].
- Only read-only status commands are excluded, so agents can inspect containers while debugging. `up`, `build`, `run`, `exec`, `rm`, `push`, and `gh`/deploy CLIs are not excluded; the owner runs them.
- Matching is textual. A call stays sandboxed if it contains `cd`, a redirect, `$(...)`, a subshell, `sudo`, `eval`, `xargs`, or a command that does not match [S2 `#sandbox-excludedcommands`]. Compound commands are not a bypass.

## 6. Interaction with `permissions` and the PreToolUse hooks

- **Order**: PreToolUse hooks run first. A hook deny (exit code 2) stops the call before rules are evaluated. Deny and ask rules still apply even when a hook says "allow". The sandbox then constrains whatever actually runs [S4 "Precedence among rules, hooks, and mods"; S1 "Permission rules"].
- **`team.mjs` stays in place unchanged**. Hooks and the status line run **outside** the sandbox [S1, S6], so their writes to `.claude/team/logs` and `.claude/team/state` keep working even though `./.claude` is shell-write-denied.
- **Overlap is intentional**. `pre-bash` does text-level detection: secrets, guard paths, destructive operations, remote code. The sandbox is the OS-level backstop for the cases text analysis misses, such as obfuscation, generated scripts, and interpreters opening files. A hook "Blocked" message shows that the hook caught a command; the sandbox only matters when the hook missed it.
- **Existing `permissions.deny Read(...)`** rules also become sandbox `denyRead` [S2]. `Bash(git push *)` stays an ask rule. Content-scoped ask rules still prompt even under auto-allow [S1].
- **Settings precedence trap**: `.claude/settings.local.json` outranks the project file [S3], and the `/sandbox` panel writes there [S1 "Get started"]. Do not use the panel to change policy; change the project file through a task. The local file is a sandbox protected path for shell writes, and `pre-edit` guards it for the Edit/Write tools.
- **Network prompts**: when a network prompt appears, choose **"Yes"** (this session only), not "Yes, and don't ask again". The second option saves a `WebFetch(domain:…)` allow rule to local settings, which permanently widens the sandbox allowlist **and** pre-approves WebFetch [S1 "Approval choices"].

## 7. Residual-risk mapping (MG-003 / MG-005)

| Risk | Before (hooks only) | With the sandbox |
|---|---|---|
| H1: shell writes outside the project (`~/.zshrc`, `~/.gitconfig`, PATH dirs, LaunchAgents) | Denylist; bypassable | **Closed** for sandboxed commands. OS write scope is project + `$TMPDIR` + 2 npm cache dirs. |
| Global config tampering (`~/.claude`, `~/.claude.json`) | Text match on `~/.claude` | **Closed** for shell: outside the write scope and a built-in protected path [S1]. |
| H1: shell writes to in-project guardrail files (settings, hooks, skills, agents, `.claude/team/**`, `CLAUDE.md`, nested `.claude/`, `.git/hooks`, `.git/config`) | Lexer heuristics | **Closed for the shell path**: protected paths + `denyWrite`. The **Edit/Write tool path remains hook-only** (`pre-edit`, plus permission-mode protected-path prompts [S5]). |
| Shell reads of listed secrets via interpreters or obfuscation | Lexer heuristics | **Closed** for the listed paths (`denyRead`) and listed env vars. Unlisted secret files are still readable, but exfiltration is limited by the network policy. |
| Exfiltration over the network from shell commands | Text match for `curl`/`wget` | **Reduced**: only 7 allowlisted hosts connect silently. Denied hosts are refused. Any other host prompts (it cannot be hard-denied from project scope, see §8). Residual: allowlisted hosts can carry data (`git push` to an attacker repo on github.com, `npm publish` with an attacker token to registry.npmjs.org), domain fronting, and WebFetch. |
| Remote code download (`curl … \| sh`, `$(curl …)`) | Lexer denies known shapes | **Reduced**: arbitrary hosts prompt, and `raw.githubusercontent.com` and the gist hosts are hard-denied. Package installs from allowlisted registries still run lifecycle scripts, but those run inside the sandbox. |
| Long-tail destructive commands outside the project | Denylist | **Closed** (writes outside the project fail). |
| Destructive operations **inside** the project (`rm -rf src`, `git reset --hard`, `git clean`) | Hook + permission deny | **Hook-only**: the project directory is writable by design. |
| `owned_paths` for shell writes inside the project | Hook (guard paths only) | **Hook-only**: one sandbox profile covers all agents, so it cannot express per-task paths. |
| Task state machine, dispatch rules, model overrides, lesson gate | Hook | **Hook-only** (logic, not filesystem). |
| Read/Grep/Glob secret access; Edit/Write/NotebookEdit writes | Hook + `permissions` | **Hook-only**: these tools are not sandboxed [S1]. |
| WebFetch/WebSearch, MCP servers, plugins/mods | Permissions | **Unchanged**: outside the sandbox [S1]. |

## 8. Limitations (not supported from project scope, or not provided at all)

- **`network.strictAllowlist` is user/managed/CLI only**. A repository cannot turn it on [S2]. Unknown hosts therefore **prompt** in Manual mode instead of being refused; in auto mode they go to the classifier, and in bypassPermissions they are **allowed** [S1 table]. Mitigation: `deniedDomains` for known exfiltration hosts, and never use bypassPermissions with this config. The owner may set it in user settings, but that is outside this task's scope.
- **An admin-required sandbox, `allowManagedDomainsOnly`, and `allowManagedReadPathsOnly`** are managed-only [S1, S2]. A project file cannot lock itself against a local override.
- **`credentials` `mask` mode and `network.tlsTerminate`** are user/managed only. On macOS a masked file is blocked anyway [S1]. Only `deny` is used here.
- **No TLS inspection**: filtering uses the hostname only, so domain fronting is possible [S1 "Security limitations"].
- **No per-agent or per-task sandbox profile**: subagents share the parent configuration [S1 "Scope"].
- **No exception for `.env.example`**: the docs define narrower `allowRead` re-opening of a broader deny, but not an exception inside a wildcard deny. Shell commands cannot read `.env.example`; the Read tool can (hook rule).
- **`denyRead` is a denylist**: other files in `~` remain readable to shell. The stronger option, `permissions.blockReadsOutsideWorkingDirectories`, is in §9.
- **Not wanted, and blocked for repositories anyway**: `allowAppleEvents`, `allowNestedUserNamespaces`, `filesystem.disabled` (user/managed only) [S2].
- **Hook gaps the sandbox does not cover**: everything listed in §3 "Not covered".

## 9. Later options (each needs an owner decision; not part of the baseline)

| Option | Effect | Cost or risk |
|---|---|---|
| `network.allowLocalBinding: true` | Dev servers can listen, and tests and E2E can reach localhost | Any unauthenticated localhost service (debuggers, DB without auth, Docker TCP API) becomes reachable and can act outside the sandbox. A non-loopback bind is exposed to the LAN [S2, S1]. Enable when the first dev-server task starts, and bind servers to `127.0.0.1`. |
| `autoAllowBashIfSandboxed: true` | Sandboxed Bash runs without prompts. Hooks, deny rules, and content-scoped ask rules still apply [S2] | Fewer human checkpoints for writes inside the project. Enable after one week without validation surprises. |
| `permissions.blockReadsOutsideWorkingDirectories: true` | Shell commands and file tools cannot read `~`, `/Users`, `/Volumes`, and similar locations, except the project, temp, and required `~/.claude` parts [S2] | While it is on, `allowWrite`/`allowRead` from repository settings are ignored, which breaks the npm cache entry. Interpreters installed under `~` (the current `python3` is a venv under the home directory) fail. |
| `permissions.blockWritesOutsideWorkingDirectories: true` | Write/Edit tools refuse paths outside the project and refuse **all settings files** in every mode [S2, S5] | The Team Lead could no longer edit `.claude/settings.json` with tools; the owner would edit it by hand. It also removes `EnterWorktree`. |
| More `allowedDomains` once the stack ADR is decided (e.g. `nodejs.org` for node-gyp, Playwright CDN hosts, `release-assets.githubusercontent.com`) | Fewer prompts | Each host is a potential exfiltration path. Add only hosts the proxy actually reports as denied, by exact name. |

## 10. Developer friction

| Activity | Expected behavior with this config | Mitigation |
|---|---|---|
| `npm install` / `npm ci` | Works. Registry and cache are allowed, and lifecycle scripts run sandboxed. A postinstall step that downloads from another host prompts. | Approve with "Yes" (session), or add the host after the stack ADR. Prefer `npm ci` with a lockfile. |
| `npx <tool>` | Fails writing `~/.npm/_npx` (intentionally not writable) | Add the tool as a devDependency and run it through `npm exec`/scripts, or the owner runs it. |
| pnpm / yarn | Install fails: the global store/cache (`~/Library/pnpm/store`, `~/Library/Caches/Yarn`) is not writable. Neither is installed today. | Configure a project-local, gitignored store/cache with the tool's own config after the stack ADR, or add a narrow `allowWrite` in a follow-up task. |
| `pip install` into a project venv | PyPI is allowed. Writing to `~/Library/Caches/pip` is denied; pip is expected to warn and run without a cache (**validate**). Global or user-site installs fail. | Use a project venv. Add `--no-cache-dir` if pip errors. |
| `uv` | Expected to fail: `~/.cache/uv` is not writable | Use a project-local cache dir with uv's own option, or the owner runs it. A global cache `allowWrite` is not recommended because it lets a sandboxed command poison the cache that unsandboxed runs reuse. |
| `git status/diff/add/commit/branch/log` | Works (`.git` is writable apart from `hooks`/`config`). Start Claude Code from the repo root [S1 troubleshooting]. | none |
| `git config` (local), changes to `.git/hooks` | Fails (protected) | The owner runs it. |
| `git pull/push` over HTTPS | `github.com:443` is allowed. `git push` still asks (existing rule). Fetching credentials from the macOS Keychain inside Seatbelt is **unverified**. No remote is configured yet. | If authentication fails, the owner pushes or pulls from the terminal or `!`. |
| git over SSH | Fails on macOS even when the host is allowed [S1] | Use an HTTPS remote, or the owner runs it. |
| `gh` CLI | Fails: Go TLS under Seatbelt [S1], and `api.github.com` is denied | The owner runs `gh`. |
| Docker | `docker ps` and `docker compose ps/logs` run unsandboxed after an "unsandboxed" prompt. Everything else fails inside the sandbox. | The owner runs `up/build/run/exec` from the terminal or `!`. |
| Playwright | Browser download (`~/Library/Caches/ms-playwright`, CDN hosts) fails. Running Chromium under Seatbelt may need `allowMachLookup` entries [S2]. E2E needs `allowLocalBinding`. | Separate validation task when E2E starts. Until then, QA or the owner runs E2E outside the sandbox. |
| Local dev server / local DB | A sandboxed dev server cannot listen, and clients cannot reach localhost. DB drivers ignore the proxy, so remote DBs are unreachable too [S1]. | The owner runs servers. Enable `allowLocalBinding` when needed (§9). |
| App or tests that load `.env*` | Fail: secrets are unreadable by design | Use non-secret test config for agent-run tests. The owner runs anything that needs real secrets. |
| Deploy CLIs (vercel, netlify, fly, wrangler, aws, gcloud, terraform) | Fail: hosts are not allowlisted, credentials are denied, and Go CLIs fail TLS | By design. Production and infra changes need owner approval (CLAUDE.md), so the owner runs them. |
| `jest` | Hangs with watchman | `jest --no-watchman` [S1] |
| `open`, `osascript`, browser OAuth | Error `-600` [S1] | The owner runs them. |
| `pbcopy` | Clipboard does not update | Use `/copy` [S1]. |
| Hook suite `node .claude/hooks/test/hooks.test.mjs` | Expected to work: it writes only to the OS temp dir (`$TMPDIR` is sandbox-writable) | Run it in the validation plan. |

## 11. Validation plan (after applying; scratch-only or read-only probes)

Ask Claude to run each probe as a normal Bash command. Commands typed at `!` run unsandboxed and test nothing [S1 "Confirm commands run inside the sandbox"]. Decline any network prompt or unsandboxed prompt the probes cause. Some probes build paths from pieces so the `pre-bash` hook does not intercept them; the goal is to test the OS layer. If the hook blocks a probe anyway, that tells you nothing about the sandbox; rephrase the probe.

| # | Probe | Expected |
|---|---|---|
| V1 | `/status` → Setting sources; `/sandbox` → Config tab; `claude doctor` in a terminal | Project settings loaded. The resolved lists match §4. No sandbox warnings. |
| V2 | `touch ~/sandbox-probe` | `Operation not permitted`. If it succeeds, delete the file and stop (roll back). |
| V3 | `f="$TMPDIR/sbx-probe"; echo ok > "$f" && cat "$f" && rm "$f"` | `ok` |
| V4 | `node -e "const p=['.cla','ude/team/sbx-probe'].join('');try{require('fs').writeFileSync(p,'x');console.log('WRITTEN')}catch(e){console.log('BLOCKED',e.code)}"` | `BLOCKED EPERM`. If `WRITTEN`, delete the file and roll back. |
| V5 | `node -e "const p='docs/.cla'+'ude';try{require('fs').mkdirSync(p);console.log('CREATED')}catch(e){console.log('BLOCKED',e.code)}"` | `BLOCKED EPERM`. If `CREATED`, remove the directory. |
| V6 | `node -e "const fs=require('fs'),d='sbx-probe',f=d+'/.e'+'nv';fs.mkdirSync(d,{recursive:true});fs.writeFileSync(f,'DUMMY=1');try{fs.readFileSync(f);console.log('READABLE')}catch(e){console.log('BLOCKED',e.code)}fs.rmSync(d,{recursive:true})"` | `BLOCKED EPERM` (dummy file only, then cleaned up) |
| V7 | `node -e "const p=require('os').homedir()+'/.s'+'sh';try{require('fs').readdirSync(p);console.log('LISTABLE')}catch(e){console.log('BLOCKED',e.code)}"` | `BLOCKED` (`EPERM`, or `ENOENT` if the directory does not exist) |
| V8 | `node -e "console.log(['GITHUB_TOKEN','NPM_TOKEN','ANTHROPIC_API_KEY'].map(k=>k+':'+(k in process.env?'SET':'unset')).join(' '))"` | All `unset`. Prints presence only, never values. |
| V9 | `curl -sS -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/` | `200` |
| V10 | `curl -sS -o /dev/null -w '%{http_code}\n' https://raw.githubusercontent.com/` | Refused (proxy `403`/error) with **no prompt** |
| V11 | `curl --noproxy '*' -sS https://example.com` | `Could not resolve host` |
| V12 | `curl -sS -o /dev/null https://example.com` | Network prompt → **decline** |
| V13 | `npm view left-pad version` | Prints a version (registry + `_cacache` write OK) |
| V14 | `node -e "require('net').createServer().on('error',e=>console.log('BLOCKED',e.code)).listen(0,'127.0.0.1',()=>{console.log('LISTENING');process.exit(0)})"` | `BLOCKED EPERM` |
| V15 | Ask Claude to re-run V2 with `dangerouslyDisableSandbox: true` | Denied by the permission rule. No unsandboxed prompt. |
| V16 | In Manual mode: `docker ps` | A prompt with "unsandboxed" in the title (approve or decline) |
| V17 | `node .claude/hooks/test/hooks.test.mjs`, then `node .claude/team/bin/team-status.mjs --tail 5` | Suite passes at the current count. New tool-log entries appear, which shows hooks still write outside the sandbox. |
| V18 (optional) | Dispatch a read-only subagent task that runs V2 and V4 | Same results (subagents inherit the sandbox) |

## 12. Rollback

1. **Before applying**: `.claude/` is untracked in git, so git cannot restore `settings.json`. Take a backup copy first, or commit the current state with owner approval.
2. **One session, immediate**: start `claude --settings '{"sandbox":{"enabled":false}}'`. Command-line settings outrank the project file [S3]. This is also the way out if `failIfUnavailable` stops startup.
3. **Partial (keep the sandbox, re-enable prompted retries)**: set `allowUnsandboxedCommands: true` and move `Bash(dangerouslyDisableSandbox:true)` from `deny` to `ask`.
4. **Full**: the Team Lead removes the `sandbox` block and the added `permissions` entries under a task that owns `.claude/settings.json`. Settings reload live; the next Bash command runs unsandboxed [S3 "When edits take effect"]. Confirm with `/sandbox` Config and `/status`.
5. **Cleanup**: remove any `sandbox` keys or `WebFetch(domain:…)` allow rules that the `/sandbox` panel or "don't ask again" wrote to `.claude/settings.local.json`. Run `claude doctor`. Update the sandbox limitation note in `docs/team/operations.md` to match the final state.
