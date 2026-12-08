#!/usr/bin/env node
// MAĞARA team status report from hook logs (read-only).
// Usage: node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD] [--tail N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../hooks/lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const P = L.paths(root);
const args = process.argv.slice(2);
function arg(name, dflt) {
  const i = args.indexOf(name);
  if (i < 0) return dflt;
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--')) { console.error(`${name} requires a value`); process.exit(1); }
  return v;
}
const since = arg('--since', '');
if (since && !/^\d{4}-\d{2}-\d{2}/.test(since)) { console.error('--since must be YYYY-MM-DD'); process.exit(1); }
const tailN = Number(arg('--tail', '15'));
if (!Number.isInteger(tailN) || tailN <= 0) { console.error('--tail must be a positive integer'); process.exit(1); }

const read = (f) => L.readJsonl(path.join(P.logs, f), since);
const c = (v, n = 60) => L.clean(v, n);
const pad = (v, n) => c(v, n).padEnd(n);

console.log('== Active agents');
const act = L.listActive(P);
console.log(act.length ? act.map(a => `  ${c(a.agent_type, 30)} task=${c((a.tasks || []).join(',') || '-', 30)} since ${c(a.started, 30)}`).join('\n') : '  none');

console.log('\n== Tasks');
const files = L.taskFiles(P.tasks).sort();
if (!files.length) console.log('  none');
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const { fm, ok, error } = L.parseFrontmatter(text);
  if (!ok) { console.log(`  ${pad(path.basename(f), 9)} INVALID (${c(error)})`); continue; }
  console.log(`  ${pad(fm.id, 9)} ${pad(fm.status, 18)} ${pad(fm.type, 9)} owner=${pad(fm.owner, 22)} verified_by=${pad(fm.verified_by || '-', 18)} ${c(fm.title, 90)}`);
}

console.log('\n== Agent runs (models, tokens)');
const by = {};
for (const r of read('agents.jsonl').filter(e => e.event === 'agent_stop')) {
  const b = by[r.agent_type] ||= { runs: 0, models: new Set(), in: 0, out: 0, cache: 0 };
  b.runs++; (r.models || []).forEach(m => b.models.add(m));
  b.in += r.usage?.input || 0; b.out += r.usage?.output || 0; b.cache += (r.usage?.cache_read || 0) + (r.usage?.cache_create || 0);
}
console.log(`  ${pad('agent', 24)} ${pad('runs', 5)} ${pad('models', 34)} ${pad('in', 9)} ${pad('out', 9)} cache`);
for (const [k, b] of Object.entries(by)) console.log(`  ${pad(k, 24)} ${pad(b.runs, 5)} ${pad([...b.models].join(','), 34)} ${pad(b.in, 9)} ${pad(b.out, 9)} ${b.cache}`);

console.log(`\n== Last ${tailN} handoffs`);
for (const h of read('handoffs.jsonl').slice(-tailN)) {
  const detail = h.event === 'report' ? `status=${c(h.status ?? '-', 20)} next=${c(h.next ?? '-', 40)}` : h.event === 'report_missing' ? 'REPORT MISSING' : '';
  console.log(`  ${c(h.ts, 19).slice(0, 19)} ${pad(h.from, 22)} → ${pad(h.to || '-', 22)} ${pad(h.task || '-', 9)} ${detail}`);
}

console.log('\n== Skill activity');
const sk = read('skills.jsonl');
const inv = {}; for (const e of sk.filter(e => e.event === 'skill_invoked')) inv[e.skill] = (inv[e.skill] || 0) + 1;
console.log('  invoked: ' + (Object.entries(inv).map(([k, v]) => `${c(k, 40)}×${v}`).join(', ') || 'none'));
const upd = [...new Set(sk.filter(e => e.event === 'skill_updated').map(e => c(String(e.path).split('/')[2], 40)))];
console.log('  updated: ' + (upd.join(', ') || 'none'));

console.log(`\n== Lesson drafts captured: ${read('lessons.jsonl').length}`);
const errs = read('events.jsonl').filter(e => e.event === 'hook_error');
if (errs.length) console.log(`\n== Hook errors: ${errs.length} (last: ${c(errs.at(-1).mode)} ${c(errs.at(-1).error, 100)})`);
const per = {}; for (const t of read('tools.jsonl')) per[t.agent] = (per[t.agent] || 0) + 1;
console.log('\n== Tool calls by agent: ' + (Object.entries(per).map(([k, v]) => `${c(k, 30)}=${v}`).join(', ') || 'none'));
