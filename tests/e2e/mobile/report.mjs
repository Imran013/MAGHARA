// Summarises test-results/mg180-shots/findings.jsonl and builds one contact sheet per state.
// Run from the repo root after the phone tests: `node tests/e2e/mobile/report.mjs`.
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const dir = resolve('test-results/mg180-shots');

// Latest record wins (earlier runs' lines stay in the file).
const rec = new Map();
for (const line of readFileSync(`${dir}/findings.jsonl`, 'utf8').trim().split('\n')) {
  const r = JSON.parse(line);
  const kind = 'keyboard' in r ? `kb:${r.keyboard}` : 'keyboardFields' in r ? 'kbn' : '';
  rec.set([r.engine, r.state, r.width, kind].join('|'), r);
}
const agg = {};
const add = (k, v) => (agg[k] ??= new Set()).add(v);
for (const r of rec.values()) {
  const at = `${r.engine}:${r.state}@${r.width}`;
  if (r.overflow > 0) add(`overflow ${r.overflow}`, at);
  for (const s of r.small ?? []) add(`small ${s}`, `${r.state}@${r.width}`);
  for (const s of r.clipped ?? []) add(`clipped ${s}`, at);
  for (const s of r.zoomFields ?? []) add(`zoom ${s.replace(/_R_\w+/, '')}`, at);
  for (const s of r.axe ?? []) add(`axe ${s}`, at);
  if (r.keyboard) add(`keyboard ${r.keyboard}`, at);
  if ('keyboardFields' in r) add(`kbfields ${r.keyboardFields}`, at);
}
for (const [k, v] of Object.entries(agg))
  console.log(k, '::', v.size, [...v].slice(0, 4).join(' '));

const files = readdirSync(dir).filter((f) => f.endsWith('.png'));
const states = new Map();
for (const f of files) {
  const m = f.match(/^(?:pixel|iphone)-(.+)-(?:320|375|768|1024|1440)\.png$/);
  const key = m && !/^(menu|filters|builder-restart)/.test(m[1]) ? m[1] : 'extra';
  if (!states.has(key)) states.set(key, []);
  states.get(key).push(f);
}
mkdirSync(`${dir}/sheets`, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1800, height: 600 } });
const width = (f) => Number(f.match(/-(\d+)\.png$/)?.[1] ?? 0);
const col = { 320: 200, 375: 234, 768: 340, 1024: 420, 1440: 520 };
for (const [key, list] of states) {
  list.sort((a, b) => width(a) - width(b) || a.localeCompare(b));
  const rows = ['pixel', 'iphone'].map((e) =>
    list
      .filter((f) => f.startsWith(e))
      .map((f) => {
        const data = readFileSync(`${dir}/${f}`).toString('base64');
        const w = key === 'extra' ? 270 : col[width(f)];
        return `<figure><figcaption>${f}</figcaption><img src="data:image/png;base64,${data}" style="width:${w}px"></figure>`;
      })
      .join(''),
  );
  await page.setContent(
    `<style>body{margin:0;background:#f0f;font:11px sans-serif}div{display:flex;gap:8px;align-items:flex-start;margin-bottom:12px;${key === 'extra' ? 'flex-wrap:wrap' : ''}}figure{margin:0}figcaption{background:#fff}img{display:block}</style>${rows.map((r) => `<div>${r}</div>`).join('')}`,
  );
  await page.screenshot({ path: `${dir}/sheets/${key}.png`, fullPage: true });
}
await browser.close();
console.log('SHEETS', [...states.keys()].join(' '));
