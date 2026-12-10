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

// Usage (MG-078): invocations vs responses, dedup per (agent_id, ts), API-equivalent cost estimate (lib PRICES).
console.log('\n== Agent usage (invocations vs responses; est. API-equivalent USD)');
const by = {}; const perTask = {};
// A resumed/handed-back agent logs several agent_stop events whose transcript usage is cumulative: keep only the last per agent_id.
const lastStop = new Map();
for (const r of read('agents.jsonl').filter(e => e.event === 'agent_stop')) lastStop.set(r.agent_id || r.ts, r);
for (const r of lastStop.values()) {
  const fam = r.effective_model || (r.models || []).map(L.modelFamily).filter(Boolean).join(',') || '?';
  const b = by[`${r.agent_type}/${fam}`] ||= { inv: 0, resp: 0, in: 0, out: 0, cr: 0, cw: 0, cost: 0, mism: 0 };
  const u = r.usage || {}; const cost = L.costUsd(fam.split(',')[0], u);
  b.inv++; b.resp += r.responses || 0; b.in += u.input || 0; b.out += u.output || 0; b.cr += u.cache_read || 0; b.cw += u.cache_create || 0; b.cost += cost;
  if (r.model_mismatch) b.mism++;
  if (r.task) perTask[r.task] = (perTask[r.task] || 0) + cost;
}
console.log(`  ${pad('agent/model', 34)} ${pad('inv', 4)} ${pad('resp', 6)} ${pad('uncached', 9)} ${pad('out', 8)} ${pad('cacheR', 11)} ${pad('cacheW', 9)} ${pad('ctx/resp', 9)} cost`);
for (const [k, b] of Object.entries(by)) console.log(`  ${pad(k, 34)} ${pad(b.inv, 4)} ${pad(b.resp, 6)} ${pad(b.in, 9)} ${pad(b.out, 8)} ${pad(b.cr, 11)} ${pad(b.cw, 9)} ${pad(b.resp ? Math.round((b.cr + b.cw + b.in) / b.resp) : 0, 9)} $${b.cost.toFixed(2)}${b.mism ? `  MODEL MISMATCH x${b.mism}` : ''}`);
const okIds = new Set(L.taskFiles(P.tasks).filter(f => { const r = L.parseFrontmatter(fs.readFileSync(f, 'utf8')); return r.ok && ['verified', 'done'].includes(r.fm.status); }).map(f => path.basename(f, '.md').toUpperCase()));
const okCosts = Object.entries(perTask).filter(([id]) => okIds.has(id)).map(([, c]) => c);
console.log(`  cost per successful task: ${okCosts.length ? '$' + (okCosts.reduce((x, y) => x + y, 0) / okCosts.length).toFixed(2) : 'n/a'} (${okCosts.length} verified/done tasks with agent runs)`);
const disp = read('handoffs.jsonl').filter(e => e.event === 'dispatch'); const perPair = {};
for (const d of disp) perPair[`${d.to}|${d.task}`] = (perPair[`${d.to}|${d.task}`] || 0) + 1;
console.log(`  dispatches: ${disp.length} (escalated: ${disp.filter(e => e.escalated).length}, retries: ${Object.values(perPair).reduce((x, n) => x + n - 1, 0)})`);

// Main session (Team Lead) from Claude Code transcripts: separate from agents, deduped by message id.
const mi = args.indexOf('--main-dir');
const mainDir = mi >= 0 ? args[mi + 1] : path.join(process.env.HOME || '', '.claude', 'projects', root.replace(/[^A-Za-z0-9]/g, '-'));
{
  const msgs = new Map();
  try {
    for (const f of fs.readdirSync(mainDir).filter(x => x.endsWith('.jsonl'))) {
      for (const line of fs.readFileSync(path.join(mainDir, f), 'utf8').split('\n')) {
        if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
        const m = e.message; if (!m || m.role !== 'assistant' || !m.usage || !m.model || m.model === '<synthetic>') continue;
        if (since && (e.timestamp || '') < since) continue;
        msgs.set(m.id || e.uuid, { fam: L.modelFamily(m.model), u: m.usage });
      }
    }
  } catch { /* directory absent */ }
  const agg = {};
  for (const { fam, u } of msgs.values()) {
    const b = agg[fam] ||= { resp: 0, in: 0, out: 0, cr: 0, cw: 0 };
    b.resp++; b.in += u.input_tokens || 0; b.out += u.output_tokens || 0; b.cr += u.cache_read_input_tokens || 0; b.cw += u.cache_creation_input_tokens || 0;
  }
  console.log('\n== Main session (top-level transcripts only; use --since to compare before/after)');
  for (const [fam, b] of Object.entries(agg)) console.log(`  ${pad(fam, 7)} resp=${pad(b.resp, 6)} uncached=${pad(b.in, 9)} out=${pad(b.out, 9)} cacheR=${pad(b.cr, 12)} cacheW=${pad(b.cw, 10)} avgCacheR/resp=${b.resp ? Math.round(b.cr / b.resp) : 0} est=$${L.costUsd(fam, { input: b.in, output: b.out, cache_read: b.cr, cache_create: b.cw }).toFixed(2)}`);
  if (!Object.keys(agg).length) console.log('  no transcripts found (use --main-dir <dir>)');
}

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
