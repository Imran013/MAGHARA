#!/usr/bin/env node
// MAĞARA session checkpoint check (read-only, no model calls). Prints READY or NOT READY for a fresh session.
// Usage: node .claude/team/bin/checkpoint.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as L from '../../hooks/lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const P = L.paths(root);
const blockers = [], notes = [];
const FRESH_MS = 45 * 60 * 1000;

const live = L.listActive(P).filter(a => Date.now() - Date.parse(a.started) < FRESH_MS);
if (live.length) blockers.push(`active agents still bound: ${live.map(a => `${L.ident(a.agent_type)}(${(a.tasks || []).join(',') || '-'})`).join(', ')}`);

let pend = 0;
try { for (const f of fs.readdirSync(P.pending)) pend += L.readJson(path.join(P.pending, f), []).filter(p => Date.now() - Date.parse(p.ts) < 5 * 60 * 1000).length; } catch {}
if (pend) blockers.push(`${pend} pending dispatch(es) not started yet`);

let claims = 0; try { claims = fs.readdirSync(P.claims).length; } catch {}
if (claims && !live.length) notes.push(`${claims} orphan file claim(s); a fresh session clears them`);

const open = [];
for (const f of L.taskFiles(P.tasks)) {
  const { fm, ok } = L.parseFrontmatter(fs.readFileSync(f, 'utf8'));
  if (!ok) { blockers.push(`${path.basename(f)} has invalid frontmatter`); continue; }
  if (fm.status === 'in_progress') open.push(fm.id);
  if (fm.status === 'in_review' && !fm.verifier) blockers.push(`${fm.id} in_review without verifier`);
}
if (open.length) notes.push(`in_progress tasks (record their remaining work in HANDOFF.md): ${open.join(', ')}`);

const drafts = L.readJson(path.join(P.state, 'lesson-drafts.json'), []).filter(d => !d.processed);
if (drafts.length) notes.push(`${drafts.length} lesson draft(s) queued (classify; batch-curate at >= 5)`);

try {
  const words = fs.readFileSync(path.join(root, 'HANDOFF.md'), 'utf8').split(/\s+/).filter(Boolean).length;
  if (words > 900) blockers.push(`HANDOFF.md has ${words} words (target <= 800): move history to docs/archive/`);
  else notes.push(`HANDOFF.md ${words} words`);
} catch { blockers.push('HANDOFF.md missing'); }

try {
  const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  if (dirty.length) notes.push(`${dirty.length} uncommitted path(s) — list them in HANDOFF.md "Working state"`);
} catch {}

for (const n of notes) console.log(`  note: ${L.clean(n, 200)}`);
for (const b of blockers) console.log(`  BLOCKER: ${L.clean(b, 200)}`);
console.log(blockers.length ? 'NOT READY for a fresh session' : 'READY for a fresh session');
process.exit(blockers.length ? 1 : 0);
