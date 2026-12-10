#!/usr/bin/env node
// MAĞARA status line: model · active team agents · open tasks · context % · 5h limit %.
// Reads Claude Code statusline JSON on stdin and team state files. No network, no writes.
import fs from 'node:fs';
import path from 'node:path';
import * as L from './lib.mjs';

let s = {};
try { s = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
const root = s.workspace?.project_dir || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const P = L.paths(root);

const active = L.listActive(P).map(a => L.ident(a.agent_type));
let open = 0, blocked = 0, invalid = 0;
for (const f of L.taskFiles(P.tasks)) {
  let r = { ok: false, fm: {} };
  try { r = L.parseFrontmatter(fs.readFileSync(f, 'utf8')); } catch {}
  if (!r.ok) { open++; invalid++; continue; } // consistent with session-start, which lists these as INVALID
  if (r.fm.status !== 'done') open++;
  if (r.fm.status === 'blocked') blocked++;
}

const parts = ['MAĞARA', L.clean(s.model?.display_name || '?', 40)];
const fam = L.modelFamily(s.model?.id || s.model?.display_name);
if (fam && fam !== 'sonnet') parts.push('LEAD NOT SONNET (/model sonnet)');
parts.push(active.length ?`agents: ${active.join(',')}` : 'agents: idle');
const extra = [blocked && `${blocked} blocked`, invalid && `${invalid} invalid`].filter(Boolean).join(', ');
parts.push(`tasks: ${open} open${extra ? ` (${extra})` : ''}`);
if (s.context_window?.used_percentage != null) parts.push(`ctx ${Math.round(s.context_window.used_percentage)}%`);
if (s.rate_limits?.five_hour?.used_percentage != null) parts.push(`5h ${Math.round(s.rate_limits.five_hour.used_percentage)}%`);
process.stdout.write(parts.join(' · '));
