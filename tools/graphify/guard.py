"""MG-066 guard: deny-by-default subcommand and flag allowlist in front of the pinned graphify CLI.

Run only through tools/graphify/graphify.sh (scrubbed environment). Anything not listed here is refused:
installers, global/other-platform config writers, provider management, clone/add/watch, PR tools, HTTP serving,
database/cloud exporters. Output-affecting paths must resolve inside <repo>/graphify-out/.
"""
from __future__ import annotations

import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(os.environ["GRAPHIFY_REPO"]).resolve()
HERE = Path(os.environ["GRAPHIFY_TOOLS_DIR"]).resolve()
OUT = (REPO / "graphify-out").resolve()
if Path(os.environ.get("GRAPHIFY_OUT", "")).resolve() != OUT:
    sys.exit("guard: GRAPHIFY_OUT must be <repo>/graphify-out (run via graphify.sh)")
PY = str(HERE / ".venv" / "bin" / "python")
GITLEAKS = HERE / "bin" / "gitleaks"

# Flag kinds: b=boolean, v=free value, n=integer, g=path inside graphify-out/, r=path inside the repo, m=multi value
GRAPH = {"--graph": "g"}
LOOKUP = {**GRAPH, "--depth": "n"}
SPECS: dict[str, tuple[dict[str, str], str | None]] = {
    # name -> (flags, positional-kind for ALL positionals: None=free text, 'r'=repo path, 'g'=graphify-out path)
    "query": ({**GRAPH, "--dfs": "b", "--context": "v", "--seed": "v", "--budget": "n", "--depth": "n"}, None),
    "path": ({**GRAPH, "--directed": "b", "--undirected": "b"}, None),
    "explain": ({**GRAPH, "--all": "b"}, None),
    "section": ({**GRAPH, "--max-chars": "n"}, None),
    "affected": ({**GRAPH, "--relation": "v", "--depth": "n"}, None),
    "def": (LOOKUP, None),
    "callers": (LOOKUP, None),
    "callees": (LOOKUP, None),
    "chain": (LOOKUP, None),
    "importers": (LOOKUP, None),
    "tests": (LOOKUP, None),
    "outline": (LOOKUP, None),
    "god-nodes": ({**GRAPH, "--top": "n", "--json": "b"}, None),
    "cycles": ({**GRAPH, "--max-length": "n", "--top": "n", "--json": "b"}, None),
    "check-update": ({}, "r"),
    "update": ({"--force": "b", "--no-cluster": "b"}, "r"),
    "cluster-only": ({**GRAPH, "--no-viz": "b", "--model": "v"}, "r"),
    "benchmark": ({}, "g"),
    "tree": ({**GRAPH, "--output": "g", "--root": "r", "--max-children": "n", "--top-k-edges": "n", "--label": "v"}, None),
    "save-result": ({"--question": "v", "--answer": "v", "--type": "v", "--nodes": "m", "--outcome": "v",
                     "--correction": "v", "--memory-dir": "g"}, None),
    "reflect": ({"--memory-dir": "g", "--out": "g", "--graph": "g", "--analysis": "g", "--labels": "g",
                 "--half-life-days": "n", "--min-corroboration": "n"}, None),
}
# Two-word commands: first word -> {second word -> flags}
EXPORTS = {
    "html": {**GRAPH, "--labels": "g", "--node-limit": "n", "--no-viz": "b"},
    "svg": {**GRAPH, "--labels": "g"},
    "graphml": GRAPH,
    "wiki": {**GRAPH, "--labels": "g"},
    "callflow-html": {**GRAPH, "--labels": "g", "--report": "g", "--sections": "g", "--output": "g",
                      "--max-sections": "n", "--diagram-scale": "n", "--lang": "v"},
    "obsidian": {**GRAPH, "--labels": "g", "--dir": "g"},
}
DIAGNOSE = {**GRAPH, "--json": "b", "--max-examples": "n", "--directed": "b", "--undirected": "b"}
FORCED_ARGS = {"cluster-only": ["--no-label"]}


def die(msg: str, code: int = 2) -> "None":
    print(f"graphify-guard: {msg}", file=sys.stderr)
    sys.exit(code)


def inside(p: str, base: Path) -> Path:
    r = Path(p if os.path.isabs(p) else os.path.join(REPO, p)).resolve()
    if r != base and base not in r.parents:
        die(f"path outside {base.relative_to(REPO) if base != REPO else '.'}/: {p}")
    return r


def check_value(kind: str, flag: str, val: str) -> str:
    if kind == "n":
        if not val.isdigit():
            die(f"{flag} needs a non-negative integer")
        return val
    if kind == "g":
        return str(inside(val, OUT))
    if kind == "r":
        return str(inside(val, REPO))
    return val


def parse(args: list[str], flags: dict[str, str], pos_kind: str | None) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--":
            die("'--' is not allowed")
        if a.startswith("-") and len(a) > 1:
            name, eq, val = a.partition("=")
            kind = flags.get(name)
            if kind is None:
                die(f"flag not allowed: {name}")
            if kind == "b":
                if eq:
                    die(f"{name} takes no value")
                out.append(name)
            elif kind == "m":
                vals = [val] if eq else []
                while not eq and i + 1 < len(args) and not args[i + 1].startswith("--"):
                    i += 1
                    vals.append(args[i])
                if not vals:
                    die(f"{name} needs a value")
                out.append(name)
                out.extend(vals)
            else:
                if not eq:
                    i += 1
                    if i >= len(args):
                        die(f"{name} needs a value")
                    val = args[i]
                out.extend([name, check_value(kind, name, val)])
        else:
            out.append(check_value(pos_kind, "argument", a) if pos_kind else a)
        i += 1
    return out


def run_graphify(argv: list[str], env_extra: dict[str, str] | None = None, cwd: Path | None = None,
                 replace: bool = False) -> int:
    env = dict(os.environ)
    env.update(env_extra or {})
    cmd = [PY, "-m", "graphify", *argv]
    if replace:
        os.chdir(cwd or REPO)
        os.execve(PY, cmd, env)
    return subprocess.run(cmd, env=env, cwd=cwd or REPO, check=False).returncode


# ---- repo-owned pipelines ------------------------------------------------------------------------------

DOC_SKIP_PREFIXES = (".claude/skills/", "node_modules/", "graphify-out/", ".claude/team/logs/")
SECRETISH = (".pem", ".key", ".p12", ".pfx", ".crt", ".kdbx", ".sqlite", ".sqlite3", ".db", ".dump", ".gz",
             ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".pdf", ".woff", ".woff2", ".ttf", ".otf", ".zip", ".mp4")


def tracked_files() -> list[str]:
    raw = subprocess.run(["git", "ls-files", "-z"], cwd=REPO, capture_output=True, check=True).stdout
    return [p for p in raw.decode("utf-8", "surrogateescape").split("\0") if p]


def eligible(rel: str) -> bool:
    parts = rel.split("/")
    base = parts[-1].lower()
    if any(p.startswith((".env", ".gitleaks")) for p in parts) or base.startswith(("id_rsa", "id_ed25519", "credentials")):
        return False
    if base.endswith(SECRETISH) or rel in ("package-lock.json", "hdr.json"):
        return False
    if "secrets" in parts[:-1] or "backups-local" in parts[:-1]:
        return False
    p = REPO / rel
    return p.is_file() and not p.is_symlink() and p.stat().st_size <= 1_000_000


def stage_corpus(includes: list[str], stage: Path) -> Path:
    """Copy git-tracked, eligible files into <stage>/repo (C2: tracked only, secrets excluded)."""
    dst_root = stage / "repo"
    dst_root.mkdir(parents=True)
    prefixes = []
    for inc in includes:
        r = inside(inc, REPO)
        prefixes.append(str(r.relative_to(REPO)))
    n = 0
    for rel in tracked_files():
        if prefixes:
            if not any(rel == p or rel.startswith(p.rstrip("/") + "/") for p in prefixes):
                continue
        elif rel.startswith(DOC_SKIP_PREFIXES):
            continue
        if not eligible(rel):
            continue
        d = dst_root / rel
        d.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / rel, d)
        n += 1
    ig = REPO / ".graphifyignore"
    if ig.is_file():
        shutil.copy2(ig, dst_root / ".graphifyignore")
    if n == 0:
        die("no eligible tracked files for the requested corpus", 1)
    print(f"graphify-guard: staged {n} tracked files", file=sys.stderr)
    return dst_root


def secret_scan(path: Path, stage: Path) -> None:
    """C2: fail-closed gitleaks pre-scan of exactly what would be sent to the model.

    The config is pinned to the repo's .gitleaks.toml. Ignore files are neutralised: .gitleaks* files are never
    staged, -i points at an empty file (default would be the repo cwd's .gitleaksignore), and inline
    `gitleaks:allow` comments are ignored. (`gitleaks dir` never reads git history, so no --no-git flag exists.)
    """
    if not GITLEAKS.is_file():
        die("gitleaks 8.30.1 missing at tools/graphify/bin/gitleaks; semantic pass refused", 1)
    ver = subprocess.run([str(GITLEAKS), "version"], capture_output=True, text=True).stdout.strip()
    if ver != "8.30.1":
        die(f"gitleaks version {ver!r} != 8.30.1; semantic pass refused", 1)
    cfg = REPO / ".gitleaks.toml"
    if not cfg.is_file():
        die(".gitleaks.toml missing at repo root; semantic pass refused", 1)
    empty_ignore = stage / "empty.gitleaksignore"
    empty_ignore.write_text("")
    r = subprocess.run([str(GITLEAKS), "dir", str(path), "--no-banner", "--redact", "--config", str(cfg),
                        "--gitleaks-ignore-path", str(empty_ignore), "--ignore-gitleaks-allow"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write(r.stdout[-2000:] + r.stderr[-2000:])
        reason = "gitleaks reported findings" if r.returncode == 1 else f"gitleaks failed (rc={r.returncode})"
        die(f"{reason}; semantic pass refused (fail-closed)", 1)


def claude_env(model: str) -> dict[str, str]:
    """C1: isolate the `claude -p` subprocess: no tools, no MCP, no slash commands/skills, no hooks, user settings only."""
    settings = json.dumps({"disableAllHooks": True}, separators=(",", ":"))
    extra = ["--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "user",
             "--settings", settings]
    return {
        "GRAPHIFY_BACKEND": "claude-cli",
        "GRAPHIFY_CLAUDE_CLI_ARGS": " ".join(shlex.quote(x) for x in extra),
        "GRAPHIFY_CLAUDE_CLI_MODEL": model,
        "GRAPHIFY_CLAUDE_CLI_PARALLEL": "",
    }


def semantic(args: list[str], canary: bool = False) -> int:
    includes: list[str] = []
    model = "haiku"
    it = iter(args)
    for a in it:
        name, eq, val = a.partition("=")
        if name == "--include":
            includes.append(val if eq else next(it, ""))
        elif name == "--model":
            model = val if eq else next(it, "")
            if model not in ("haiku", "sonnet"):
                die("--model must be haiku or sonnet")
        else:
            die(f"flag not allowed: {a}")
    if shutil.which("claude") is None:
        die("claude CLI not on PATH", 1)
    # Fresh private staging dir under TMPDIR, outside the repo: no parent project instruction file or settings
    # dir is discoverable from the claude-cli cwd. Always removed on exit, including failures.
    stage = Path(tempfile.mkdtemp(prefix="graphify-stage-")).resolve()
    try:
        return _semantic_run(stage, includes, model, canary)
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def _semantic_run(stage: Path, includes: list[str], model: str, canary: bool) -> int:
    if canary:
        corpus = stage / "repo"
        corpus.mkdir()
        shutil.copy2(HERE / "canary" / "injection-canary.md", corpus / "injection-canary.md")
        dest = OUT / "canary"
    else:
        corpus = stage_corpus(includes, stage)
        dest = OUT / "subset" if includes else OUT
    secret_scan(corpus, stage)
    stage_out = stage / "out"
    env = {"GRAPHIFY_OUT": str(stage_out), **claude_env(model)}
    # cwd = stage (parent of the corpus, under TMPDIR): nothing project-level is discoverable from there.
    rc = run_graphify(["extract", str(corpus), "--backend", "claude-cli", "--max-concurrency", "1",
                       "--no-gitignore"], env, cwd=stage)
    if rc == 0:
        res = stage_out if (stage_out / "graph.json").is_file() else stage_out / "graphify-out"
        if not (res / "graph.json").is_file():
            rc = 1
            print("graphify-guard: extraction produced no graph.json", file=sys.stderr)
        else:
            OUT.mkdir(exist_ok=True)
            if dest.exists() and dest != OUT:
                shutil.rmtree(dest)
            dest.mkdir(parents=True, exist_ok=True)
            for item in res.iterdir():
                t = dest / item.name
                if t.is_dir():
                    shutil.rmtree(t)
                elif t.exists():
                    t.unlink()
                shutil.move(str(item), str(t))
            print(f"graphify-guard: graph written to {dest.relative_to(REPO)}/", file=sys.stderr)
    return rc


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help", "help"):
        print("subcommands: build | semantic [--include PATH]... [--model haiku|sonnet] | canary | version | "
              + " | ".join(sorted(SPECS)) + " | export <" + "|".join(EXPORTS) + "> | diagnose multigraph")
        return 0
    cmd, rest = argv[0], argv[1:]
    if os.path.islink(REPO / "graphify-out"):
        die("graphify-out is a symlink; refusing to run", 1)
    OUT.mkdir(exist_ok=True)
    if cmd == "version":
        return run_graphify(["--version"])
    if cmd == "build":
        if rest:
            die("build takes no arguments")
        return run_graphify(["extract", str(REPO), "--code-only"], replace=True)
    if cmd == "semantic":
        return semantic(rest)
    if cmd == "canary":
        return semantic(rest, canary=True)
    if cmd == "export":
        if not rest or rest[0] not in EXPORTS:
            die(f"export target must be one of: {', '.join(EXPORTS)}")
        return run_graphify(["export", rest[0], *parse(rest[1:], EXPORTS[rest[0]], None)], replace=True)
    if cmd == "diagnose":
        if not rest or rest[0] != "multigraph":
            die("only 'diagnose multigraph' is allowed")
        return run_graphify(["diagnose", "multigraph", *parse(rest[1:], DIAGNOSE, None)], replace=True)
    if cmd not in SPECS:
        die(f"subcommand not allowed: {cmd}")
    flags, pos_kind = SPECS[cmd]
    parsed = parse(rest, flags, pos_kind)
    return run_graphify([cmd, *parsed, *FORCED_ARGS.get(cmd, [])], replace=True)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
