// MAĞARA shared helpers for hooks, statusline and team-status. Dependency-free.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const TEAM_AGENTS = new Set([
  'prompt-engineer', 'skills-engineer', 'software-architect', 'ui-ux-designer',
  'frontend-engineer', 'backend-engineer', 'ai-engineer', 'database-administrator',
  'devops-engineer', 'security-engineer', 'qa-engineer', 'code-reviewer',
  'seo-engineer', 'documentation-agent',
  'mobile-engineer', 'ios-engineer', 'android-engineer', 'mobile-qa-engineer',
]);
export const VERIFIERS = new Set(['qa-engineer', 'mobile-qa-engineer', 'code-reviewer', 'security-engineer']);
export const STATUSES = new Set(['todo', 'in_progress', 'in_review', 'changes_requested', 'verified', 'done', 'blocked']);

export function paths(root) {
  const team = path.join(root, '.claude', 'team');
  return {
    root, team,
    logs: path.join(team, 'logs'),
    state: path.join(team, 'state'),
    agents: path.join(team, 'state', 'agents'),
    claims: path.join(team, 'state', 'claims'),
    pending: path.join(team, 'state', 'pending'),
    tasks: path.join(team, 'tasks'),
    skills: path.join(root, '.claude', 'skills'),
  };
}

// Claude preloads the full body of every frontmatter skill. Expose names only until needed.
export function roleSkills(root, role) {
  const policy = readJson(path.join(root, '.claude', 'hooks', 'skill-policy.json'), {});
  const row = policy?.[role];
  if (!Array.isArray(row?.team) || !Array.isArray(row.project)) return [];
  return [...row.team, ...row.project];
}

const lessonAreas = {
  'frontend-engineer': ['frontend'], 'backend-engineer': ['backend'], 'database-administrator': ['database'],
  'security-engineer': ['security'], 'devops-engineer': ['devops'], 'ui-ux-designer': ['design', 'ux', 'frontend'],
  'mobile-engineer': ['mobile'], 'ios-engineer': ['ios', 'mobile'], 'android-engineer': ['android', 'mobile'],
  'mobile-qa-engineer': ['qa', 'mobile', 'ios', 'android'], 'qa-engineer': ['qa'], 'ai-engineer': ['ai'],
  'seo-engineer': ['seo'], 'documentation-agent': ['documentation'], 'prompt-engineer': ['prompt', 'ai'],
  'software-architect': ['architecture'],
};

// Could an owned path and a lesson glob name the same file? Heuristic: regex test when one side is
// literal, otherwise the literal head and tail must be compatible. [slug] is literal on both sides.
function pathsOverlap(a, b) {
  const wild = /[*?{]/;
  // Three or more star runs can backtrack for seconds; those fall through to the head/tail check.
  const safe = g => (g.match(/\*+/g) || []).length <= 2;
  if (!wild.test(a) && safe(b)) return globToRegex(b, { literalBrackets: true }).test(a);
  if (!wild.test(b) && safe(a)) return globToRegex(a, { literalBrackets: true }).test(b);
  const head = g => g.split(wild)[0];
  const tail = g => g.split(/[*?}]/).pop().replace(/^\//, '');
  const fits = (x, y, end) => x[end](y) || y[end](x);
  return fits(head(a), head(b), 'startsWith') && fits(tail(a), tail(b), 'endsWith');
}

// Match the existing Markdown index, not lesson bodies. Never inject free text from the index.
// Order: critical lessons of the role's area, then title matches, then path overlap with owned_paths.
export function relatedLessons(skills, role, task = {}) {
  const words = s => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(w => !/^(the|and|for|with|from|not|must|this|that|are)$/.test(w)));
  const terms = words(String(task.title || ''));
  const owned = (task.owned || []).map(String).filter(p => p.length <= 200).flatMap(p => expandBraces(p)).slice(0, 64);
  // Verifiers check another role's work, so that role's areas decide what applies.
  // hasOwn: an owner such as `constructor` must not reach Object.prototype.
  const areasOf = k => (Object.hasOwn(lessonAreas, k) ? lessonAreas[k] : undefined);
  const own = VERIFIERS.has(role) ? [...(areasOf(task.owner) || []), ...(areasOf(role) || [])] : areasOf(role);
  const critical = VERIFIERS.has(role) ? areasOf(task.owner) || areasOf(role) : areasOf(role);
  let text;
  try { text = fs.readFileSync(path.join(skills, 'knowledge-shared', 'INDEX.md'), 'utf8'); } catch { return []; }
  const matches = [];
  for (const line of text.split('\n')) {
    if (line.length > 1000) continue;
    // A pipe inside a backtick span (`||`) is text, not a column separator.
    const cells = line.replace(/`[^`]*`/g, s => s.replaceAll('|', ' ')).split('|').map(s => s.trim());
    const [, id, topic, areas, , , , status, applies = '', level = ''] = cells;
    if (!/^LES-\d+$/.test(id) || status !== 'active') continue;
    const tags = areas.split(/,\s*/);
    const direct = !own?.length || tags.some(t => own.includes(t));
    if (!direct && !tags.some(t => t === 'shared' || t === 'process')) continue;
    const must = level === 'critical' && !!critical && tags.some(t => critical.includes(t));
    const score = [...words(topic)].filter(w => terms.has(w)).length;
    // Deepest matching glob wins ties: a narrow lesson beats a `src/**` one.
    let depth = 0;
    for (const g of applies.split(/,\s*/).filter(g => g && g.length <= 200))
      if (owned.some(p => pathsOverlap(p, g))) depth = Math.max(depth, g.split(/[*?]/)[0].length + 1);
    if (must || score >= 2 || depth) matches.push({ id, must, title: score >= 2 ? score : 0, depth, direct, n: +id.slice(4) });
  }
  matches.sort((a, b) => b.must - a.must || b.direct - a.direct || b.title - a.title || b.depth - a.depth || (a.depth ? b.n - a.n : 0));
  return [...new Set(matches.map(m => m.id))].slice(0, 3);
}

// ---------- sanitizing ----------
// Strip C0/C1 control chars (terminal escape injection) and cap length.
export function clean(v, max = 200) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, max);
}
// Identifier-like values only (task ids, statuses, agent names) for context injection.
export function ident(v) { return String(v ?? '').replace(/[^\w.\-]/g, '').slice(0, 40); }
export function redact(s) {
  return String(s ?? '')
    .replace(/((?:^|\s)(?:-u|--user)\s+[^:\s]+:)\S+/g, '$1[REDACTED]')
    .replace(/(\b(?:mysql|mariadb|mysqldump|mysqladmin)\b[^\n;|&]*?\s-p)(?!\s)\S+/gi, '$1[REDACTED]')
    .replace(/(--(?:password|passwd|token|secret|api-key|apikey)[\s=]+)\S+/gi, '$1[REDACTED]')
    .replace(/\b(github_pat_|glpat-|AIza|xox[a-z]-|AKIA)[A-Za-z0-9_\-]{8,}/g, '[REDACTED]')
    .replace(/(authorization:\s*)(bearer|basic|token)?\s*[^\s'"]+/gi, '$1[REDACTED]')
    .replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]')
    .replace(/((?:api[_-]?key|token|secret|password|passwd|pwd|access[_-]?key|client[_-]?secret)\s*[=:]\s*)[^\s&'"]+/gi, '$1[REDACTED]')
    .replace(/\b(export\s+[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*=)\S+/g, '$1[REDACTED]')
    .replace(/\b(sk|pk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9-_]{10,}/g, '[REDACTED]')
    .replace(/(:\/\/[^\s:/@]+:)[^\s@]+@/g, '$1[REDACTED]@');
}

// ---------- JSON / JSONL ----------
export function readJson(p, dflt) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return dflt; } }
export function writeJsonAtomic(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  fs.renameSync(tmp, p);
}
export function readJsonl(file, since = '') {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { const e = JSON.parse(line); if (!since || (e.ts || '') >= since) out.push(e); } catch { /* skip torn line */ }
  }
  return out;
}

// ---------- frontmatter ----------
// Returns { fm, ok, error }. Rejects missing block and duplicate keys. Values lower-cased for enum keys.
const ENUM_KEYS = new Set(['status', 'type', 'owner', 'verifier', 'verified_by']);
export function parseFrontmatter(text) {
  const t = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = /^---\n([\s\S]*?)\n---(\n|$)/.exec(t);
  if (!m) return { fm: {}, ok: false, error: 'missing frontmatter block' };
  const fm = {}; const seen = new Set();
  for (const raw of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(raw);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    if (seen.has(key)) return { fm, ok: false, error: `duplicate key "${key}"` };
    seen.add(key);
    let v = kv[2].replace(/\s+#.*$/, '').trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    fm[key] = ENUM_KEYS.has(key) ? v.toLowerCase() : v;
  }
  return { fm, ok: true, error: null };
}
export function parseList(v) {
  const s = String(v ?? '').trim().replace(/^\[|\]$/g, '');
  if (!s) return [];
  return s.split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
}
export function taskFiles(tasksDir) {
  try { return fs.readdirSync(tasksDir).filter(f => /^MG-\d+(\.\d+)?\.md$/i.test(f)).map(f => path.join(tasksDir, f)); }
  catch { return []; }
}
export function readTask(tasksDir, id) {
  if (!/^MG-\d+(\.\d+)?$/i.test(id || '')) return null;
  const f = path.join(tasksDir, `${id.toUpperCase()}.md`);
  try { return { file: f, ...parseFrontmatter(fs.readFileSync(f, 'utf8')) }; } catch { return null; }
}
export function extractTaskId(s) { const m = /\bMG-\d+(\.\d+)?\b/i.exec(String(s ?? '')); return m ? m[0].toUpperCase() : null; }

// ---------- paths ----------
// Resolve to a canonical absolute path: realpath of the nearest existing ancestor (fixes case and symlinks on macOS).
export function canonical(p, root) {
  if (!p) return '';
  let abs = path.resolve(root, String(p));
  const rest = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  try { cur = fs.realpathSync.native(cur); } catch {}
  return path.join(cur, ...rest);
}
export function relTo(root, abs) {
  let r = root; try { r = fs.realpathSync.native(root); } catch {}
  return path.relative(r, abs).split(path.sep).join('/');
}
// Glob → RegExp. Supports **, *, ?, classes incl. [!x] [^x], a leading ] in a class, and POSIX [:alpha:] classes.
// literalBrackets: treat [ and ] literally (owned_paths such as app/[slug]/page.tsx).
const POSIX = { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', lower: 'a-z', upper: 'A-Z', space: ' \\t', xdigit: '0-9a-fA-F', word: '\\w' };
export function globToRegex(g, { literalBrackets = false } = {}) {
  let re = '';
  // Runs of 3+ stars mean the same as ** — collapse them so the regex cannot backtrack catastrophically.
  const s = String(g).replace(/^\.\//, '').replace(/\*{3,}/g, '**');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '*' && s[i + 1] === '*') {
      const tok = s[i + 2] === '/' ? '(?:.*/)?' : '.*';
      if (!re.endsWith('.*') && !re.endsWith('(?:.*/)?')) re += tok; // never emit two unbounded runs in a row
      i += s[i + 2] === '/' ? 2 : 1;
    }
    else if (c === '*') { if (!re.endsWith('[^/]*') && !re.endsWith('.*')) re += '[^/]*'; }
    else if (c === '?') re += '[^/]';
    else if (c === '[' && !literalBrackets) {
      let j = i + 1, neg = false, body = '';
      if (s[j] === '!' || s[j] === '^') { neg = true; j++; }
      if (s[j] === ']') { body += '\\]'; j++; } // a leading ] is a literal member
      while (j < s.length && s[j] !== ']') {
        const pm = /^\[:(\w+):\]/.exec(s.slice(j, j + 12));
        if (pm) { body += POSIX[pm[1]] || ' -~'; j += pm[0].length; continue; }
        body += /[\\\]\[^]/.test(s[j]) ? '\\' + s[j] : s[j]; j++;
      }
      if (j >= s.length) { re += '\\['; continue; } // unclosed → literal [
      re += `[${neg ? '^/' : ''}${body}]`; i = j;
    }
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  try { return new RegExp(`^${re}$`, 'i'); } catch { return /^$/; }
}
// Brace expansion ({a,b}, nested), capped to keep hooks fast.
export function expandBraces(p, cap = 64) {
  const s = String(p);
  const open = s.indexOf('{');
  if (open < 0) return [s];
  let depth = 0, close = -1; const commas = [];
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) { close = i; break; }
    else if (s[i] === ',' && depth === 1) commas.push(i);
  }
  if (close < 0 || !commas.length) return [s];
  const parts = []; let prev = open + 1;
  for (const c of [...commas, close]) { parts.push(s.slice(prev, c)); prev = c + 1; }
  const out = [];
  for (const part of parts) for (const e of expandBraces(s.slice(0, open) + part + s.slice(close + 1), cap)) { out.push(e); if (out.length >= cap) return out; }
  return out;
}
// zsh grouping in globs: .e(n)v → .env, (a|b) → {a,b}.
const zshGroups = (p) => String(p).replace(/\(([^()]*)\)/g, (_, inner) => inner.includes('|') ? `{${inner.split('|').join(',')}}` : inner);

// Secret-file policy shared by Read/Grep/Glob/Edit/Bash checks.
export function isSecretPath(rel) {
  const r = String(rel);
  return ((/(^|\/)[^/]*\.env(\.[^/]*)?$/i.test(r) && !/\.env\.(example|sample|template)$/i.test(r)) ||
    /\.(pem|key|p12|pfx)$/i.test(r) || /(^|\/)id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/i.test(r) ||
    /(^|\/)secrets?(\/|$)/i.test(r) || /(^|\/)credentials(\.json)?$/i.test(r) || /(^|\/)\.(netrc|envrc)$/i.test(r));
}
// Multi-character names on purpose, so single-char classes like [a-z] do not look like secret globs.
const SECRET_SAMPLES = ['.env', '.env.local', '.env.production', '.env.staging', '.env.development', '.env.test',
  'apps/web/.env', 'apps/web/.env.local', 'apps/web/.env.staging', 'prod.env', 'server.pem', 'certs/server.pem',
  'server.key', 'cert.p12', 'cert.pfx', 'id_rsa', 'keys/id_ed25519', 'credentials', 'credentials.json',
  '.netrc', '.envrc', 'secrets/db.txt', 'secrets/prod/db.txt', 'apps/secrets/db.txt'];
const NORMAL_SAMPLES = ['app.ts', 'src/app.ts', 'README.md', 'docs/guide.md', 'package.json', 'src/web/index.tsx', 'main.py', 'config.json'];
// Hidden or conventionally gitignored secrets: the files a Grep glob can newly expose (ripgrep globs override
// hidden/gitignore filtering; ordinary files are searched anyway).
const isIgnoredSecret = (c) => /^\./.test(c.split('/').pop()) || /\.(pem|key|p12|pfx)$/i.test(c);

// Secret files that actually exist in the repo (bounded walk, cached per process).
let repoSecrets = null;
export function secretFilesIn(root, { maxEntries = 20000, maxDepth = 8 } = {}) {
  if (repoSecrets) return repoSecrets;
  repoSecrets = []; let seen = 0;
  const skip = /^(node_modules|\.git|\.next|dist|build|\.venv|venv|__pycache__)$/;
  const walk = (dir, rel, depth) => {
    if (depth > maxDepth || seen > maxEntries) return;
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (++seen > maxEntries) return;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!skip.test(e.name) && r !== '.claude/team') walk(path.join(dir, e.name), r, depth + 1); }
      else if (isSecretPath(r)) repoSecrets.push(r);
    }
  };
  walk(root, '', 0);
  return repoSecrets;
}
// Does a glob pattern reach secret files?
//   shell: true    → shell semantics: `*`/`?` do not match a leading dot; zsh grouping understood.
//   targetedOnly   → flag only patterns that match secrets but no ordinary file (name listings, shell words).
//   ignoredOnly    → test only hidden/gitignored secrets (Grep's broad-glob exposure).
//   extra          → additional candidate paths (real secret files in the repo).
export function globTargetsSecret(pattern, { shell = false, targetedOnly = false, ignoredOnly = false, extra = [] } = {}) {
  let cands = [...SECRET_SAMPLES, ...extra];
  if (ignoredOnly) cands = cands.filter(isIgnoredSecret);
  const src = String(pattern).replace(/\\(.)/g, '$1');
  // Bounded analysis: a pattern too complex to evaluate cheaply is treated as reaching secrets (fail closed).
  const stars = src.replace(/\*+/g, '*');
  if (src.length > 512 || (stars.match(/[*?[]/g) || []).length > 24) return !targetedOnly || /env|pem|key|secret|netrc|cred|id_/i.test(src);
  for (const p0 of expandBraces(shell ? zshGroups(src) : src)) {
    const p = p0.replace(/^\.\//, '');
    if (!p) continue;
    const variants = p.includes('/') ? [p] : [p, `**/${p}`]; // slashless globs match at any depth (ripgrep/glob tools)
    const res = variants.flatMap(v => [globToRegex(v), globToRegex(v.replace(/\/?$/, '/**'))]);
    const leadDot = /^\.|^\[[^\]]*\.[^\]]*\]/.test(p.split('/').pop());
    const hitsSecret = cands.some(c => {
      if (shell && /^\./.test(c.split('/').pop()) && !leadDot) return false;
      return res.some(r => r.test(c));
    });
    if (!hitsSecret) continue;
    if (targetedOnly && NORMAL_SAMPLES.some(c => variants.some(v => globToRegex(v).test(c)))) continue;
    return true;
  }
  return false;
}
// owned_paths matching: glob semantics, plus a literal-bracket reading for route dirs like app/[slug]/.
export function matchesAny(rel, globs) {
  return globs.some(g => {
    const dir = g.replace(/\/?$/, '/**');
    return globToRegex(g).test(rel) || globToRegex(dir).test(rel) ||
      (/[[\]]/.test(g) && (globToRegex(g, { literalBrackets: true }).test(rel) || globToRegex(dir, { literalBrackets: true }).test(rel)));
  });
}
export function isScratch(abs, scratchDir) {
  const a = abs.toLowerCase();
  if (/^\/(private\/)?tmp\/claude-[^/]+\//.test(a)) return true;
  if (scratchDir) { const s = String(scratchDir).toLowerCase().replace(/\/?$/, '/'); if (a.startsWith(s)) return true; }
  return false;
}

// ---------- per-agent state (one file per agent; atomic) ----------
const safeId = (id) => String(id).replace(/[^\w.-]/g, '_').slice(0, 80);
export function setActive(P, id, obj) { writeJsonAtomic(path.join(P.agents, `${safeId(id)}.json`), obj); }
export function getActive(P, id) { return id ? readJson(path.join(P.agents, `${safeId(id)}.json`), null) : null; }
export function clearActive(P, id) { try { fs.unlinkSync(path.join(P.agents, `${safeId(id)}.json`)); } catch {} }
export function listActive(P) {
  try { return fs.readdirSync(P.agents).filter(f => f.endsWith('.json')).map(f => readJson(path.join(P.agents, f), null)).filter(Boolean); }
  catch { return []; }
}
// File claims: returns { ok: true } or { ok: false, holder }.
export function claimFile(P, rel, agentId, agentType) {
  fs.mkdirSync(P.claims, { recursive: true });
  const f = path.join(P.claims, crypto.createHash('sha1').update(rel.toLowerCase()).digest('hex') + '.json');
  const rec = { path: rel, agent_id: agentId, agent_type: agentType, ts: new Date().toISOString() };
  try { const fd = fs.openSync(f, 'wx'); fs.writeSync(fd, JSON.stringify(rec)); fs.closeSync(fd); return { ok: true }; }
  catch (e) { if (e.code !== 'EEXIST') return { ok: true }; }
  const cur = readJson(f, null);
  if (cur && cur.agent_id !== agentId && getActive(P, cur.agent_id)) return { ok: false, holder: cur };
  writeJsonAtomic(f, rec);
  return { ok: true };
}
export function releaseClaims(P, agentId) {
  try {
    for (const f of fs.readdirSync(P.claims)) {
      const p = path.join(P.claims, f); const c = readJson(p, null);
      if (!c || c.agent_id === agentId) { try { fs.unlinkSync(p); } catch {} }
    }
  } catch {}
}
export function resetDir(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} fs.mkdirSync(d, { recursive: true }); }

// ---------- model policy (MG-078) ----------
// Single source: .claude/hooks/model-policy.json (guard path: only the Team Lead edits it).
export const MODEL_RANK = Object.freeze({ __proto__: null, haiku: 1, sonnet: 2, opus: 3 }); // null prototype: 'constructor' is not a model
export function modelPolicy(root) {
  const here = path.join(root, '.claude', 'hooks', 'model-policy.json');
  return readJson(here, null);
}
// Map a concrete model id from a transcript (claude-sonnet-5-5, …) to its family alias, or null.
export function modelFamily(id) {
  const m = /(haiku|sonnet|opus)/i.exec(String(id ?? ''));
  return m ? m[1].toLowerCase() : null;
}
// Token cost, USD per million tokens, API-equivalent estimate (input, output, cache read, cache write). Update if prices change.
export const PRICES = {
  haiku:  { in: 1,  out: 5,  cr: 0.1, cw: 1.25 },
  sonnet: { in: 3,  out: 15, cr: 0.3, cw: 3.75 },
  opus:   { in: 5,  out: 25, cr: 0.5, cw: 6.25 },
};
export function costUsd(family, u) {
  const p = PRICES[family]; if (!p || !u) return 0;
  return ((u.input || 0) * p.in + (u.output || 0) * p.out + (u.cache_read || 0) * p.cr + (u.cache_create || 0) * p.cw) / 1e6;
}
