# graphify tooling (MG-066)

Repo-local code knowledge graph. Pinned: `graphifyy[mcp]==0.9.129` (commit 10e7522), Apache-2.0, hash-locked in `requirements.lock`.

| File                        | Purpose                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| `setup.sh`                  | Recreate `.venv` from the lock (`--require-hashes --only-binary :all: --no-deps`).               |
| `graphify.sh`               | Only supported entry point. Scrubbed `env -i` allowlist, then `guard.py`.                        |
| `guard.py`                  | Deny-by-default subcommand and flag allowlist; output paths must resolve inside `graphify-out/`. |
| `graphify-mcp.sh`           | MCP stdio server over `graphify-out/graph.json` (no HTTP).                                       |
| `post-commit`               | Source for the git hook (copied to `.git/hooks/` by the Team Lead, see `APPLY.md`).              |
| `canary/`                   | Prompt-injection fixture for `graphify.sh canary`.                                               |
| `.venv/`, `bin/` | Gitignored: venv, checksum-verified gitleaks 8.30.1. |

## Commands

`tools/graphify/graphify.sh build` (code-only, offline), `update .`, `cluster-only .`, query family (`query path explain def callers callees chain importers tests outline affected god-nodes cycles section`), `export html|svg|graphml|wiki|obsidian|callflow-html`, `semantic [--include PATH] [--model haiku|sonnet]`, `canary`.

## Semantic pass guarantees (C1, C2)

- Corpus is staged from `git ls-files` only (secret-looking names, binaries and images excluded; default also skips `.claude/skills/`), then scanned with gitleaks 8.30.1 (`bin/gitleaks`). gitleaks runs with the repo `.gitleaks.toml` pinned via `--config`; `.gitleaks*` files are never staged, `.gitleaksignore` and inline `gitleaks:allow` are ignored. Any finding or scanner error aborts before anything is sent.
- Backend is `claude -p` with `--tools "" --strict-mcp-config --disable-slash-commands --setting-sources user --settings {"disableAllHooks":true}`, concurrency 1, run from a fresh `mktemp -d` staging dir under `TMPDIR` (outside the repo, removed on exit and on failure) so no project `CLAUDE.md`/`.claude/` is discoverable. Default model `haiku`.
- `--include` runs write to `graphify-out/subset/` and never touch the main graph.

## Permanently refused (C10)

Third-party LLM providers and keys, `install`/`hook`/`claude`/other platform installers, `--strict`/hook-guard, MCP HTTP transport, PR tools, `add`/`clone`/`watch`, `provider`, `global`, `merge-graphs`, image extraction, Neo4j/FalkorDB export.

## gitleaks binary

Download `gitleaks_8.30.1_darwin_arm64.tar.gz` from the v8.30.1 GitHub release, verify against `gitleaks_8.30.1_checksums.txt` (`shasum -a 256 -c`), place the binary at `tools/graphify/bin/gitleaks`.
