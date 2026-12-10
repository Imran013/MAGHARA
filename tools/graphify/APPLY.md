# APPLY (Team Lead, after owner approval)

These steps touch guarded paths, so the Skills Engineer did not apply them. Nothing here writes to `~/.claude`.

## 1. `.mcp.json` (repo root, new file)

```json
{
  "mcpServers": {
    "graphify": {
      "type": "stdio",
      "command": "tools/graphify/graphify-mcp.sh",
      "args": []
    }
  }
}
```

Requires `graphify-out/graph.json` (`tools/graphify/graphify.sh build`). The server is stdio only and the graph path is pinned inside the script.

## 2. `.claude/settings.json` snippets (merge, do not replace)

```json
{
  "enabledMcpjsonServers": ["graphify"],
  "permissions": {
    "deny": ["mcp__graphify__list_prs", "mcp__graphify__get_pr_impact", "mcp__graphify__triage_prs"]
  }
}
```

Optionally allow the wrapper without prompts: `"permissions": {"allow": ["Bash(tools/graphify/graphify.sh query:*)", "Bash(tools/graphify/graphify.sh def:*)", "Bash(tools/graphify/graphify.sh callers:*)", "Bash(tools/graphify/graphify.sh callees:*)", "Bash(tools/graphify/graphify.sh importers:*)", "Bash(tools/graphify/graphify.sh outline:*)", "Bash(tools/graphify/graphify.sh affected:*)"]}`. Do not allow `semantic` or `build`.

## 3. Git hook

```sh
cp tools/graphify/post-commit .git/hooks/post-commit && chmod +x .git/hooks/post-commit
```

Runs `graphify.sh update .` (code-only, offline) detached, skipped during rebase and merge, only when a graph already exists. Remove with `rm .git/hooks/post-commit`.

## 4. CLAUDE.md (optional, by hand)

Suggested line: "Structure questions (callers, imports, impact): query the graph first with `tools/graphify/graphify.sh` (skill `graphify`), then Read the cited lines."

## 5. First run on a fresh clone

```sh
tools/graphify/setup.sh
tools/graphify/graphify.sh build && tools/graphify/graphify.sh cluster-only .
```
