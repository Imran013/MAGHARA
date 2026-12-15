#!/usr/bin/env node
// MAĞARA team hooks — single entry point. Shared helpers in ./lib.mjs.
// Usage (from settings.json): node "$CLAUDE_PROJECT_DIR/.claude/hooks/team.mjs" <mode>
// Modes: session-start | prompt-submit | subagent-start | subagent-stop | pre-agent | pre-edit | pre-skill |
//        pre-bash | pre-read | post-tool | stop | task-completed
// PreToolUse decisions are JSON on stdout (exit 0). Unexpected errors in pre-* modes fail closed
// (deny for subagents, ask for the Team Lead). Logs never contain file contents or prompt text.
// Limitation: hooks are a guardrail, not a sandbox — shell commands can still write files in ways
// no denylist fully anticipates. The OS sandbox is the hard boundary (see docs/team/operations.md).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const MODE = process.argv[2] || '';
// Fail closed if the helper library cannot load (a static import error would exit non-blocking).
let L;
try { L = await import('./lib.mjs'); }
catch {
  if (MODE.startsWith('pre-')) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse',
    permissionDecision: 'ask', permissionDecisionReason: 'MAĞARA hook library failed to load; failing closed.' } }));
  process.exit(0);
}
const PENDING_TTL_MS = 5 * 60 * 1000; // a dispatch not started within this window is stale
const AGENT_TTL_MS = 45 * 60 * 1000; // an agent record older than this is treated as dead by a fresh session
const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const P = L.paths(ROOT);
const HOME = os.homedir();
// realpath of the longest existing ancestor + the rest (so /tmp/x and /private/tmp/x compare equal)
const realish = (p) => {
  let head = path.resolve(p), tail = '';
  for (let i = 0; i < 64 && head !== path.dirname(head); i++) {
    try { return path.join(fs.realpathSync(head), tail); } catch { tail = path.join(path.basename(head), tail); head = path.dirname(head); }
  }
  return path.resolve(p);
};
const PROJECT_ROOTS = [...new Set([path.resolve(ROOT), realish(ROOT)])];
const REPORT_EXEMPT = new Set(['prompt-engineer']);
const now = () => new Date().toISOString();

function readStdin() { try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; } }
function log(file, obj) { fs.mkdirSync(P.logs, { recursive: true }); fs.appendFileSync(path.join(P.logs, file), JSON.stringify({ ts: now(), ...obj }) + '\n'); }
function out(o) { process.stdout.write(JSON.stringify(o)); }
function decide(decision, reason) {
  // Every ask reaches the owner: log it (MG-060) so noisy rules can be found and tuned.
  // MG-074: subagent denies are logged too (they replaced asks), as hook_deny.
  if (decision === 'ask' || (decision === 'deny' && isSub)) { try { log('events.jsonl', { event: decision === 'ask' ? 'hook_ask' : 'hook_deny', actor, reason: L.clean(reason, 200) }); } catch {} }
  // Reasons are shown to the owner: strip control chars (terminal escape injection via file names).
  out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: L.clean(reason, 500) } });
  process.exit(0);
}

const input = readStdin();
const isSub = typeof input.agent_id === 'string' && input.agent_id.length > 0;
const actor = isSub ? (input.agent_type || L.getActive(P, input.agent_id)?.agent_type || 'unknown-subagent') : 'team-lead';

// ---------- path policy ----------
// Guardrail paths: Claude instruction/config files at ANY depth (Claude Code loads nested CLAUDE.md and
// nested .claude/ dirs), plus repo/editor config. Root .claude/agents and .claude/skills have their own rule.
const GUARD = [
  /^\.claude\/settings[^/]*\.json$/i, /^\.claude\/hooks(\/|$)/i, /^\.claude\/team\/(bin|state|logs)(\/|$)/i,
  /^\.claude\/(commands|rules|output-styles|agents-memory)(\/|$)/i, /^\.claude\/[^/]+\.(md|json)$/i,
  /(^|\/)claude(\.local)?\.md$/i, /(^|\/)\.mcp\.json$/i, /.\/\.claude(\/|$)/i,
  /^\.git(\/|$)/i, /^\.husky(\/|$)/i, /^\.vscode(\/|$)/i, /^\.idea(\/|$)/i,
];
const isSecret = (rel) => L.isSecretPath(rel);
const TASK_TYPES = new Set(['feature', 'bugfix', 'research', 'review', 'chore']);
function leadTaskAllows(rel) {
  for (const f of L.taskFiles(P.tasks)) {
    const { fm, ok } = L.parseFrontmatter(fs.readFileSync(f, 'utf8'));
    if (ok && fm.owner === 'team-lead' && ['in_progress', 'changes_requested'].includes(fm.status) &&
        L.matchesAny(rel, L.parseList(fm.owned_paths))) return fm.id;
  }
  return null;
}
function lessonExists(id) {
  if (!/^LES-\d+$/i.test(id || '')) return false;
  const re = new RegExp(`^### ${id}\\b`, 'mi');
  try {
    for (const d of fs.readdirSync(P.skills)) {
      if (!d.startsWith('knowledge-')) continue;
      const f = path.join(P.skills, d, 'LESSONS.md');
      if (fs.existsSync(f) && re.test(fs.readFileSync(f, 'utf8'))) return true;
    }
  } catch {}
  return false;
}
// Lesson classes (MG-078): none (reason in lesson_note) | covered (existing LES-NNN) | new (queued for batch curation,
// lesson: queued or LES-NNN) | critical (LES-NNN required before done). No class = legacy task: an existing LES-NNN is required.
const LESSON_CLASSES = new Set(['none', 'covered', 'new', 'critical']);
function lessonOk(fm) {
  const cls = String(fm.lesson_class || '').toLowerCase();
  const les = String(fm.lesson || '').trim().toUpperCase();
  if (!cls) return lessonExists(les);
  if (cls === 'none') return String(fm.lesson_note || '').trim().length >= 10;
  if (cls === 'new') return les === 'QUEUED' || lessonExists(les);
  if (cls === 'covered' || cls === 'critical') return lessonExists(les);
  return false;
}
function freshPending(list) {
  const cutoff = Date.now() - PENDING_TTL_MS;
  return (Array.isArray(list) ? list : []).filter(p => p && Date.parse(p.ts) >= cutoff);
}
function upstreamSkill(rel) {
  const m = /^\.claude\/skills\/([^/]+)\//i.exec(rel);
  return !!m && fs.existsSync(path.join(P.skills, m[1], '.upstream'));
}


// ---------- model policy (MG-078) ----------
// Per-agent allowlist from .claude/hooks/model-policy.json. No override → the agent's frontmatter default (kept equal
// to policy `default` by hooks.test.mjs). An override is allowed only within [default, max]; above default it needs
// a recorded escalation on the task; opus also needs complexity: critical and a justification.
function checkModel(t, ti, task, T) {
  const pol = L.modelPolicy(ROOT);
  const a = pol && pol.agents && pol.agents[t];
  if (!a || !L.MODEL_RANK[a.default] || !L.MODEL_RANK[a.max]) decide('deny', `No valid model policy for ${t} (.claude/hooks/model-policy.json). Failing closed.`);
  if (process.env.CLAUDE_CODE_SUBAGENT_MODEL) decide('deny', 'CLAUDE_CODE_SUBAGENT_MODEL is set: it overrides every agent model and bypasses the per-agent policy. Unset it.');
  const fm = (T && T.ok && T.fm) || {};
  const meta = { complexity: L.ident(fm.complexity || '') || null, risk: L.ident(fm.security_risk || '') || null };
  const raw = ti.model === undefined || ti.model === null || ti.model === '' ? null : String(ti.model).trim().toLowerCase();
  if (raw === null || raw === a.default) return { model: a.default, escalated: false, ...meta };
  if (!L.MODEL_RANK[raw]) decide('deny', `Unknown or unsupported model "${L.clean(raw, 40)}" for ${t}. Allowed: ${a.default}${a.max !== a.default ? '..' + a.max : ' only'}.`);
  if (L.MODEL_RANK[raw] < L.MODEL_RANK[a.default]) decide('deny', `${t} may not run below its default model ${a.default} (requested ${raw}).`);
  if (L.MODEL_RANK[raw] > L.MODEL_RANK[a.max]) decide('deny', a.max === a.default
    ? `${t} is a fixed-model agent (${a.default} only); never escalate it. Decompose the work, ask for clarification, or report a blocker.`
    : `${t} may use at most ${a.max} (requested ${raw}).`);
  if (!T || !T.ok) decide('deny', `Model escalation of ${t} to ${raw} needs a valid task file recording it.`);
  if (escalatedCount(t, task) >= 1) decide('deny', `${t} was already escalated once for ${task}: one escalation per task and agent. Report a blocker to the owner instead.`);
  if (L.ident(fm.model_agent || '') !== t || String(fm.model_to || '').toLowerCase() !== raw)
    decide('deny', `Escalation of ${t} to ${raw} is not recorded: set model_agent: ${t} and model_to: ${raw} in ${task}.md (plus escalation_reason).`);
  const reason = String(fm.escalation_reason || '').trim();
  if (reason.length < 15) decide('deny', `Escalation of ${t} to ${raw} needs an escalation_reason (>= 15 chars) in ${task}.md.`);
  if (raw === 'opus') {
    if (String(fm.complexity || '').toLowerCase() !== 'critical') decide('deny', `Opus dispatch needs complexity: critical in ${task}.md.`);
    if (String(fm.opus_justification || '').trim().length < 15) decide('deny', `Opus dispatch needs opus_justification (>= 15 chars) in ${task}.md.`);
  }
  return { model: raw, escalated: true, reason: L.clean(reason, 160), ...meta };
}
function escalatedCount(t, task) {
  try { return L.readJsonl(path.join(P.logs, 'handoffs.jsonl'), '').filter(e => e.event === 'dispatch' && e.to === t && e.task === task && e.escalated).length; } catch { return 0; }
}
// Dispatch count per (task, agent) guards against unbounded retry loops.
function dispatchCount(t, task) {
  try { return L.readJsonl(path.join(P.logs, 'handoffs.jsonl'), '').filter(e => e.event === 'dispatch' && e.to === t && e.task === task).length; } catch { return 0; }
}

// ---------- modes ----------
function run() {
  switch (MODE) {
    case 'session-start': {
      const src = input.source || 'startup';
      const kept = [];
      if (['startup', 'clear'].includes(src)) {
        // MG-078: a fresh session must not discard bindings, claims or pending dispatches of unfinished work.
        // Agent records younger than AGENT_TTL_MS survive; stale ones, orphan claims and expired pending entries go.
        for (const d of [P.agents, P.claims, P.pending]) fs.mkdirSync(d, { recursive: true });
        for (const f of fs.readdirSync(P.agents).filter(x => x.endsWith('.json'))) {
          const a = L.readJson(path.join(P.agents, f), null);
          if (a && Date.now() - Date.parse(a.started) < AGENT_TTL_MS) kept.push(a);
          else { try { fs.unlinkSync(path.join(P.agents, f)); } catch {} }
        }
        const keepIds = new Set(kept.map(a => a.agent_id));
        for (const f of fs.readdirSync(P.claims)) {
          const c = L.readJson(path.join(P.claims, f), null);
          if (!c || !keepIds.has(c.agent_id)) { try { fs.unlinkSync(path.join(P.claims, f)); } catch {} }
        }
        for (const f of fs.readdirSync(P.pending).filter(x => x.endsWith('.json'))) {
          const fresh = freshPending(L.readJson(path.join(P.pending, f), []));
          if (fresh.length) L.writeJsonAtomic(path.join(P.pending, f), fresh); else { try { fs.unlinkSync(path.join(P.pending, f)); } catch {} }
        }
      }
      const open = [];
      for (const f of L.taskFiles(P.tasks)) {
        const { fm, ok } = L.parseFrontmatter(fs.readFileSync(f, 'utf8'));
        if (!ok) open.push(`${L.ident(path.basename(f))}(INVALID FRONTMATTER)`);
        else if (fm.status !== 'done') open.push(`${L.ident(fm.id)}(${L.ident(fm.status)}, ${L.ident(fm.owner)})`);
      }
      const drafts = L.readJson(path.join(P.state, 'lesson-drafts.json'), []).filter(d => !d.processed);
      log('events.jsonl', { event: 'session_start', source: L.ident(src), kept_agents: kept.length });
      const lines = ['MAĞARA Team Lead context:', `Open tasks: ${open.length ? open.join(', ') : 'none'}`];
      if (kept.length) lines.push(`WARNING: ${kept.length} agent binding(s) from a previous session are still recorded (${kept.map(a => L.ident(a.agent_type)).join(', ')}); their claims and pending dispatches were kept (expire after ${AGENT_TTL_MS / 60000} min). Do not start overlapping file work until they report or expire.`);
      if (drafts.length) lines.push(`Lesson drafts queued: ${drafts.length} — classify per maghara-lessons-protocol; batch-curate with skills-engineer (Haiku) only when >= 5 queued, a critical lesson exists, or a milestone closes.`);
      const mdl = L.modelFamily(input.model);
      if (input.model && mdl !== 'sonnet') lines.push(`WARNING: Team Lead must run on Sonnet (medium effort) but this session reports model "${L.clean(input.model, 40)}". Switch with /model sonnet; delegate Opus-class work to an authorized specialist.`);
      out({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } });
      return;
    }

    case 'prompt-submit': {
      const p = String(input.prompt || '').trim();
      log('events.jsonl', { event: 'prompt', chars: p.length });
      if (p.startsWith('/')) return;
      const trivial = p.length < 80 && !p.includes('\n') &&
        (/^(bəli|beli|xeyr|hə|he|yox|ok(ay)?|oldu|razıyam|təşəkkür\w*|sağ ?ol\w*|davam( et)?|yes|no|thanks|continue|go on)\b/i.test(p) || p.endsWith('?'));
      const ctx = trivial
        ? 'Team Lead: looks like a question or confirmation — prompt optimization not required. Reply to the owner in Azerbaijani.'
        : 'Team Lead: load team-lead-routing once before delegation. Apply maghara-model-routing for model decisions. For clear work write a scoped task directly; use prompt-engineer only for ambiguity or prompt work. Reply in Azerbaijani; everything else in English.';
      out({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx } });
      return;
    }

    case 'pre-skill': {
      const name = input.tool_input?.skill;
      // Leave unrelated interactive commands alone. Team agents use their own allowlist.
      if (!isSub && (typeof name !== 'string' || !/^[a-z0-9-]+$/.test(name) || !fs.existsSync(path.join(P.skills, name, 'SKILL.md')))) return;
      if (isSub && L.TEAM_AGENTS.has(actor) && name === 'maghara-team-protocol') return;
      if ((isSub && !L.TEAM_AGENTS.has(actor)) || !L.roleSkills(ROOT, actor).includes(name))
        decide('deny', `Skill not assigned to ${actor}. Use the matching specialist via Team Lead.`);
      return;
    }

    case 'pre-agent': {
      const ti = input.tool_input || {};
      const t = String(ti.subagent_type || '');
      if (isSub) decide('deny', `Only the Team Lead may invoke ${t}. Report "Recommended next agent: ${t}" instead.`);
      if (!L.TEAM_AGENTS.has(t)) return;
      // Prefer an explicit "Task: MG-NNN" / "Task ID: MG-NNN" over the first MG id mentioned anywhere.
      // "Task: MG-NNN" (colon required) wins; several bare MG ids without it are ambiguous → deny.
      const promptText = String(ti.prompt || '');
      const explicit = /\btask(?:\s+id)?\s*:\s*(MG-\d+(?:\.\d+)?)\b/i.exec(promptText);
      const mentioned = new Set((promptText.match(/\bMG-\d+(?:\.\d+)?\b/gi) || []).map(x => x.toUpperCase()));
      if (!explicit && mentioned.size > 1 && t !== 'prompt-engineer')
        decide('deny', `Dispatch prompt mentions several task IDs (${[...mentioned].join(', ')}): start it with "Task: MG-NNN" to name the one this agent works on.`);
      const task = explicit ? explicit[1].toUpperCase() : L.extractTaskId(ti.prompt);
      if (t !== 'prompt-engineer') {
        if (!task) decide('deny', `Dispatch to ${t} must reference a task ID (MG-NNN) from .claude/team/tasks/.`);
        const T = L.readTask(P.tasks, task);
        if (!T) decide('deny', `Task file .claude/team/tasks/${task}.md does not exist. Create it before dispatching.`);
        if (!T.ok) decide('deny', `Task file ${task}.md has invalid frontmatter (${T.error}).`);
        const cap = (L.modelPolicy(ROOT) || {}).max_dispatches_per_task_agent || 5;
        if (dispatchCount(t, task) >= cap) decide('deny', `${t} was already dispatched ${cap} times for ${task}: report a blocker to the owner instead of looping (one retry + one escalation max).`);
      }
      const mdl = checkModel(t, ti, task, t === 'prompt-engineer' ? null : L.readTask(P.tasks, task));
      // SubagentStart carries no prompt, so a start is bound to the single fresh dispatch of its type.
      // Two concurrent same-type dispatches would be ambiguous → dispatch them one after another.
      const pf = path.join(P.pending, `${t}.json`);
      let pend = freshPending(L.readJson(pf, []));
      if (t !== 'prompt-engineer') {
        if (pend.some(p => p.task !== task))
          decide('deny', `A ${t} dispatch (${pend[0].task || 'no task'}) has not started yet (pending entries expire after ${PENDING_TTL_MS / 60000} min). Dispatch same-type agents one at a time so each binds to the right task's owned_paths.`);
        pend = []; // re-dispatch of the same task (e.g. after a rejected or failed call) replaces its stale entry
      }
      pend.push({ task, ts: now(), model: mdl.model }); L.writeJsonAtomic(pf, pend);
      log('handoffs.jsonl', { event: 'dispatch', from: 'team-lead', to: t, task, background: ti.run_in_background !== false, model: mdl.model, escalated: mdl.escalated, ...(mdl.escalated ? { escalation_reason: mdl.reason } : {}), complexity: mdl.complexity, security_risk: mdl.risk });
      return;
    }

    case 'subagent-start': {
      const t = input.agent_type || 'unknown';
      let tasks = [], reqModel = null;
      if (L.TEAM_AGENTS.has(t)) {
        const pf = path.join(P.pending, `${t}.json`);
        const pend = freshPending(L.readJson(pf, []));
        const first = pend.shift(); // bind exactly one dispatch (FIFO); stale entries were dropped
        if (first && first.task) tasks = [first.task];
        if (first && first.model) reqModel = first.model;
        L.writeJsonAtomic(pf, pend);
        // Resume (SendMessage) restarts the same agent_id with no new dispatch: rebind its last task,
        // but only for the same agent type and only while that task is still open.
        const bf = path.join(P.state, 'bindings.json');
        const binds = L.readJson(bf, {});
        const key = String(input.agent_id || '');
        if (!tasks.length && key && binds[key] && binds[key].agent_type === t) {
          const prev = (binds[key].tasks || []).filter(id => {
            const st = String(L.readTask(P.tasks, id)?.fm?.status || '').toLowerCase();
            return st && !['done', 'verified', 'cancelled'].includes(st);
          });
          if (prev.length) { tasks = prev; reqModel = binds[key].model || null; }
        }
        if (tasks.length && key) { binds[key] = { agent_type: t, tasks, ts: now(), model: reqModel || undefined }; L.writeJsonAtomic(bf, binds); }
      }
      if (L.TEAM_AGENTS.has(t) && !reqModel) reqModel = (L.modelPolicy(ROOT)?.agents?.[t] || {}).default || null;
      L.setActive(P, input.agent_id || t, { agent_id: input.agent_id, agent_type: t, tasks, started: now(), model: reqModel });
      log('agents.jsonl', { event: 'agent_start', agent_type: t, agent_id: input.agent_id, tasks, requested_model: reqModel });
      if (L.TEAM_AGENTS.has(t)) {
        const fm = L.readTask(P.tasks, tasks[0])?.fm || {};
        const readOnly = ['prompt-engineer', 'code-reviewer'].includes(t);
        const owned = readOnly ? [] : L.parseList(fm.owned_paths);
        const skills = L.roleSkills(ROOT, t);
        const selected = L.parseList(fm.skills).filter(s => skills.includes(s));
        const lessons = L.relatedLessons(P.skills, t, { title: fm.title, owner: fm.owner, owned: L.parseList(fm.owned_paths) });
        out({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext:
          [`MAĞARA: ${t}. Bound task(s): ${tasks.join(', ') || 'none'}. Model: ${reqModel || 'n/a'}. Allowed write paths: ${owned.join(', ') || 'none (read-only)'}.`,
           `On demand: ${skills.join(', ')}.`,
           selected.length && `Task skills for this role: ${selected.join(', ')}.`,
           lessons.length && `Before changing or checking code read only these lesson records (grep the ID in .claude/skills/knowledge-*/LESSONS.md): ${lessons.join(', ')}.`,
           t === 'prompt-engineer' ? 'Return ## Optimized Prompt.' : 'Finish with ## Agent Report.'].filter(Boolean).join('\n') } });
      }
      return;
    }

    case 'subagent-stop': {
      const t = input.agent_type || 'unknown';
      // Models + token usage (deduplicated by message id: transcripts repeat usage per content block), and the
      // final report. Background agents end with a SubagentHandback tool call whose `message` IS the report,
      // so last_assistant_message alone is not enough.
      const models = new Set(); const byMsg = new Map();
      let handback = null, lastText = '', lastTool = null;
      let checkId = null, passedCheck = false;
      const tp = input.agent_transcript_path;
      if (tp && fs.existsSync(tp)) {
        for (const line of fs.readFileSync(tp, 'utf8').split('\n')) {
          if (!line) continue;
          let e; try { e = JSON.parse(line); } catch { continue; }
          const m = e.message;
          if (m?.role === 'user') {
            const results = Array.isArray(m.content) ? m.content.filter(c => c.type === 'tool_result') : [];
            if (!results.length) { checkId = null; passedCheck = false; }
            for (const c of results) {
              if (checkId && c.tool_use_id === checkId)
                passedCheck = !c.is_error && !e.toolUseResult?.interrupted && !e.toolUseResult?.backgroundTaskId;
            }
          }
          if (!m || m.role !== 'assistant' || !m.model || m.model === '<synthetic>') continue;
          models.add(m.model);
          if (m.usage) byMsg.set(m.id || e.uuid || byMsg.size, m.usage);
          for (const c of Array.isArray(m.content) ? m.content : []) {
            if (c.type === 'tool_use') {
              lastTool = c.name || '';
              if (['Bash', 'Edit', 'Write', 'NotebookEdit'].includes(lastTool)) {
                passedCheck = false;
                const command = String(c.input?.command || '').trim();
                checkId = lastTool === 'Bash' && !c.input?.run_in_background && /test|spec\b|check|verify|assert|maestro|playwright|lint|build|gradlew|detox/i.test(command)
                  && !/^(echo|printf|true|cat|ls|git status)\b/.test(command) ? c.id : null;
              }
              if (c.name === 'SubagentHandback' && typeof c.input?.message === 'string') handback = c.input.message;
            } else if (c.type === 'text' && c.text) lastText = c.text;
          }
        }
      }
      const reportOf = (s) => { const i = String(s || '').search(/#+\s*Agent Report/i); return i >= 0 ? String(s).slice(i) : ''; };
      const msg = String(input.last_assistant_message || '');
      const rep = reportOf(msg) || reportOf(handback) || reportOf(lastText);
      const field = (name) => { const r = new RegExp(`^\\s*[-*]?\\s*\\**${name}\\**\\s*:\\s*(.*)$`, 'im').exec(rep); return r ? r[1].trim() : null; };
      const reportOk = !!(rep && field('Task ID') && field('Status') && field('Recommended next agent'));
      const active = L.getActive(P, input.agent_id) || {};
      if (L.TEAM_AGENTS.has(t) && !REPORT_EXEMPT.has(t) && !reportOk) {
        // A handed-back agent cannot continue, so blocking it would only leak its state. Log instead.
        if (!input.stop_hook_active && !(handback !== null && lastTool === 'SubagentHandback')) {
          out({ decision: 'block', reason: 'MAĞARA protocol: end with the mandatory "## Agent Report" block (Agent, Task ID, Status, Completed work, Files changed, Tests and results, Issues or blockers, Recommended next agent, Required next action, New lessons or resolved bugs).' });
          return;
        }
        log('handoffs.jsonl', { event: 'report_missing', from: t, task: (active.tasks || [])[0] || null });
      }
      const usage = { input: 0, output: 0, cache_read: 0, cache_create: 0 };
      const responses = byMsg.size; // distinct model responses (message ids), not content blocks
      for (const u of byMsg.values()) {
        usage.input += u.input_tokens || 0; usage.output += u.output_tokens || 0;
        usage.cache_read += u.cache_read_input_tokens || 0; usage.cache_create += u.cache_creation_input_tokens || 0;
      }
      // The hook-bound task wins over the Task ID the agent wrote (a report cannot redirect itself to another task).
      const claimed = L.extractTaskId(field('Task ID'));
      const task = (active.tasks || [])[0] || claimed || L.extractTaskId(msg);
      const mismatch = claimed && claimed !== task ? { claimed_task: claimed } : {};
      const status = L.ident((field('Status') || '').split(/[\s|,(]/)[0].toLowerCase()) || null;
      const next = L.clean(field('Recommended next agent') || '', 80) || null;
      let draft = field('New lessons or resolved bugs') || '';
      const verified = /^verified_fix\b/i.test(draft);
      if (verified) {
        const fm = L.readTask(P.tasks, task)?.fm;
        const independent = ['qa-engineer', 'mobile-qa-engineer', 'security-engineer'].includes(t)
          && active.agent_type === t && active.tasks?.[0] === claimed && fm?.owner && fm.owner !== t;
        const facts = /^verified_fix: (design|implementation|integration|migration|testing|build|release|operations) \| ([^|]+) \| ([^|]+) \| ([^|]+)$/i.exec(draft);
        if (!independent || !reportOk || status !== 'completed' || !passedCheck ||
            !facts || facts.slice(2).some(s => s.trim().length < 8 || s.length > 180) ||
            L.redact(draft) !== draft || /[\\/@`<>{}$]|https?:|ignore (?:all |previous )?instructions/i.test(draft)) {
          log('lessons.jsonl', { event: 'verified_fix_rejected', agent: t, task });
          if (!input.stop_hook_active && lastTool !== 'SubagentHandback') {
            out({ decision: 'block', reason: 'verified_fix requires a bound independent QA, Mobile QA or Security pass, a successful regression command and four short generic fields. Correct it or use none.' });
            return;
          }
          draft = ''; // Already handed back: skip capture but still record usage and release claims.
        }
      }
      const fams = [...new Set([...models].map(L.modelFamily).filter(Boolean))];
      const want = active.model || null;
      const wrong = want && fams.length && (fams.length > 1 || fams[0] !== want);
      if (wrong) log('events.jsonl', { event: 'model_mismatch', agent_type: t, task, requested: want, effective: fams.join(',') });
      log('agents.jsonl', { event: 'agent_stop', agent_type: t, agent_id: input.agent_id, models: [...models], requested_model: want, effective_model: fams.join(',') || null, ...(wrong ? { model_mismatch: true } : {}), responses, usage, task, ...mismatch, status, next });
      if (L.TEAM_AGENTS.has(t)) log('handoffs.jsonl', { event: 'report', from: t, to: 'team-lead', task, ...mismatch, status, next });
      // Lesson draft capture (metadata only).
      if (draft && !/^[-*\s]*none\b/i.test(draft)) {
        const pf = path.join(P.state, 'lesson-drafts.json');
        const drafts = L.readJson(pf, []);
        const existing = drafts.find(d => task && d.task === task && !d.processed);
        const meta = { ts: now(), agent: t, task, processed: false, chars: draft.length, ...(verified ? { verified_fix: true } : {}) };
        if (!existing) drafts.push(meta);
        else if (verified) Object.assign(existing, meta);
        L.writeJsonAtomic(pf, drafts);
        log('lessons.jsonl', { event: verified ? 'verified_fix' : 'lesson_draft', agent: t, task });
      }
      L.clearActive(P, input.agent_id || t);
      L.releaseClaims(P, input.agent_id);
      return;
    }

    case 'pre-read': {
      const ti = input.tool_input || {};
      const tool = input.tool_name;
      // Grep globs override ripgrep's hidden/gitignore filtering and expose file *contents*, so any Grep glob
      // that can reach a secret is denied. Glob only lists names, so only secret-targeted patterns are denied.
      const lazy = (() => { let v; return () => (v ??= L.secretFilesIn(ROOT)); })();
      const globHits = (g, broad) => L.globTargetsSecret(g, { targetedOnly: true, extra: lazy() }) ||
        (broad && L.globTargetsSecret(g, { ignoredOnly: true, extra: lazy() }));
      // Grep globs override ripgrep's hidden/gitignore filtering and expose file *contents*: deny any Grep glob that
      // reaches a hidden/ignored secret, or that targets secrets. Glob only lists names: deny only targeted patterns.
      for (const [g, broad] of [[ti.glob, true], [tool === 'Glob' ? ti.pattern : null, false]]) {
        if (typeof g === 'string' && g && globHits(g, broad))
          decide('deny', `Pattern ${g} can match secret files (.env*, keys, secrets/). Narrow it (e.g. "*.ts").`);
      }
      for (const c of [ti.file_path, ti.path]) {
        if (typeof c !== 'string' || !c) continue;
        // Always resolve the real path (tools resolve `..` lexically, so `x[/../.env` is a real read of .env).
        const rel = L.relTo(ROOT, L.canonical(c, ROOT));
        if (isSecret(rel)) decide('deny', `Reading ${rel} is blocked: it may contain secrets. Use .env.example.`);
        if (tool !== 'Read' && /[*?[{]/.test(c) && globHits(c, tool === 'Grep')) decide('deny', `Pattern ${c} targets secret files.`);
      }
      return;
    }

    case 'pre-edit': {
      const ti = input.tool_input || {};
      const fp = ti.file_path || ti.notebook_path || '';
      if (typeof fp !== 'string' || !fp) return;
      const abs = L.canonical(fp, ROOT);
      const rel = L.relTo(ROOT, abs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        if (L.isScratch(abs, input.scratchpad_dir)) return;
        // MG-060: subagents get a deny (they report it) instead of an owner prompt.
        decide(isSub ? 'deny' : 'ask', `Write outside the project (${L.clean(fp, 120)}). ${isSub ? 'Report the need to the Team Lead.' : 'Requires owner approval.'}`);
      }
      if (isSecret(rel)) decide('deny', `Protected sensitive file: ${rel}. Secrets must never be written by agents.`);
      if (GUARD.some(re => re.test(rel))) {
        if (isSub) decide('deny', `${rel} is a guardrail file; only the Team Lead may change it. Report the needed change instead.`);
        if (!leadTaskAllows(rel)) decide('ask', `Guardrail change to ${rel}: no open Team Lead task lists it in owned_paths. Owner approval required.`);
      }
      if (/^\.claude\/(agents|skills)\//i.test(rel)) {
        if (isSub && actor !== 'skills-engineer') decide('deny', `Only the Team Lead or Skills Engineer may change ${rel}. Report the needed change instead.`);
        if (upstreamSkill(rel) && actor !== 'skills-engineer') decide('deny', `Upstream skill ${rel} is read-only. Put project knowledge in a knowledge-* skill.`);
      }
      if (/^\.claude\/team\/tasks\//i.test(rel)) {
        if (isSub) decide('deny', 'Only the Team Lead writes task files. Put status and findings in your Agent Report.');
        if (input.tool_name !== 'Write' && input.tool_name !== 'Edit') decide('deny', `Task files are edited only with Write or Edit (got ${input.tool_name}).`);
        if (/^\.claude\/team\/tasks\/MG-/i.test(rel)) validateTaskWrite(abs, rel, ti);
      }
      if (isSub) {
        if (!L.TEAM_AGENTS.has(actor)) decide('deny', `Non-team subagent ${actor} may not modify project files. Dispatch a MAĞARA agent with a task.`);
        const a = L.getActive(P, input.agent_id);
        const tasks = (a && a.tasks) || [];
        if (!tasks.length) decide('deny', `${actor} has no bound task, so owned_paths cannot be checked for ${rel}. Report blocked to the Team Lead (it re-dispatches with "Task: MG-NNN").`);
        const owned = tasks.flatMap(id => L.parseList(L.readTask(P.tasks, id)?.fm?.owned_paths));
        if (!L.matchesAny(rel, owned)) decide('deny', `${rel} is outside owned_paths of ${tasks.join(', ')} (${owned.join(', ') || 'read-only task'}). Report blocked to the Team Lead.`);
        const c = L.claimFile(P, rel, input.agent_id, actor);
        if (!c.ok) decide('deny', `File conflict: ${rel} is being modified by ${c.holder.agent_type} (active). Report a blocker to the Team Lead.`);
      }
      return;
    }

    case 'pre-bash': return preBash();

    case 'post-tool': {
      const ti = input.tool_input || {};
      const tool = input.tool_name;
      const target = tool === 'Bash' ? L.redact(L.clean(ti.command, 160))
        : tool === 'Skill' ? L.clean(ti.skill, 80)
        : tool === 'Agent' ? L.clean(ti.subagent_type, 60)
        : tool === 'WebFetch' ? L.redact(L.clean(ti.url, 160))
        : tool === 'WebSearch' ? L.clean(ti.query, 120)
        : L.relTo(ROOT, L.canonical(ti.file_path || ti.notebook_path || '', ROOT));
      log('tools.jsonl', { agent: actor, agent_id: input.agent_id, tool, target });
      if (tool === 'Skill') log('skills.jsonl', { event: 'skill_invoked', skill: L.clean(ti.skill, 80), agent: actor });
      if (['Edit', 'Write', 'NotebookEdit'].includes(tool)) {
        const r = L.relTo(ROOT, L.canonical(ti.file_path || ti.notebook_path || '', ROOT));
        if (/^\.claude\/skills\//i.test(r)) log('skills.jsonl', { event: 'skill_updated', path: r, agent: actor });
        formatFile(r);
      }
      return;
    }

    case 'stop': {
      if (input.stop_hook_active) return;
      const problems = [];
      const status = {}, klass = {}, lesson = {};
      for (const f of L.taskFiles(P.tasks)) {
        const { fm, ok, error } = L.parseFrontmatter(fs.readFileSync(f, 'utf8'));
        if (!ok) { problems.push(`${path.basename(f)} has invalid frontmatter (${error}).`); continue; }
        const id = (fm.id || '').toUpperCase();
        status[id] = fm.status; klass[id] = String(fm.lesson_class || '').toLowerCase(); lesson[id] = fm.lesson;
        if (fm.type === 'bugfix' && fm.status === 'verified' && !lessonOk(fm))
          problems.push(`${fm.id} is a verified bugfix without a lesson classification — set lesson_class (none + lesson_note | covered/critical + LES-NNN | new + lesson: queued); only a critical or new-reusable lesson needs skills-engineer.`);
        if (fm.status === 'in_review' && !fm.verifier) problems.push(`${fm.id} is in_review without an assigned verifier.`);
      }
      // Drafts of classified tasks are closed automatically (none/covered) or queued for batch curation (new);
      // a draft whose task has an existing LES-NNN is processed. Only unclassified/critical ones block.
      const df = path.join(P.state, 'lesson-drafts.json');
      const all = L.readJson(df, []); let changed = false;
      for (const d of all) {
        if (d.processed || !d.task) continue;
        const id = String(d.task).toUpperCase();
        if (!['verified', 'done'].includes(status[id])) continue;
        if (['none', 'covered'].includes(klass[id]) || lessonExists(String(lesson[id] || '').toUpperCase())) { d.processed = true; d.closed_by = 'class:' + (klass[id] || 'lesson'); changed = true; }
        else if (klass[id] === 'new') continue;
        else if (klass[id] === 'critical') problems.push(`Critical lesson draft from ${id} is unrecorded — have skills-engineer record it before closing.`);
        else if (!klass[id]) problems.push(`Lesson draft from ${id} has no lesson_class — classify it (none | covered | new | critical).`);
      }
      if (changed) L.writeJsonAtomic(df, all);
      log('events.jsonl', { event: 'stop', problems: problems.length });
      if (problems.length) out({ decision: 'block', reason: 'MAĞARA completion gate:\n- ' + problems.join('\n- ') });
      return;
    }

    case 'task-completed': {
      const text = `${input.task_subject || ''}\n${input.task_description || ''}`;
      log('tasks.jsonl', { event: 'native_task_completed', task_id: L.clean(input.task_id, 40), subject: L.clean(input.task_subject, 80) });
      if (/\bbug(s|fix(es)?)?\b/i.test(text)) {
        const les = (/\bLES-\d+\b/i.exec(text) || [])[0];
        const ok = (les && lessonExists(les.toUpperCase())) || /\blesson\s*:\s*(none\s*\([^)]{10,}\)|queued\b)/i.test(text);
        if (!ok) {
          process.stderr.write('Bugfix task cannot complete without a lesson classification: an existing LES-NNN, "lesson: none (reason)" or "lesson: queued". Follow maghara-lessons-protocol.\n');
          process.exit(2);
        }
      }
      return;
    }

    default:
      process.stderr.write(`team.mjs: unknown mode ${L.clean(MODE, 40)}\n`);
  }
}

// ---------- task status machine ----------
function validateTaskWrite(abs, rel, ti) {
  let next;
  if (input.tool_name === 'Write') next = String(ti.content ?? '');
  else {
    let cur = ''; try { cur = fs.readFileSync(abs, 'utf8'); } catch {}
    const oldS = String(ti.old_string ?? ''); const newS = String(ti.new_string ?? '');
    if (!oldS) next = cur ? null : newS; // empty old_string only creates a new file
    else if (!cur.includes(oldS)) next = null; // cannot simulate (e.g. quote normalization) → fail closed
    else if (ti.replace_all) next = cur.split(oldS).join(newS);
    else { const i = cur.indexOf(oldS); next = cur.slice(0, i) + newS + cur.slice(i + oldS.length); } // no $-pattern expansion
    if (next === null) decide('deny', `Task file ${rel}: old_string not found verbatim, so the result cannot be validated. Re-read the file and retry.`);
  }
  const { fm, ok, error } = L.parseFrontmatter(next);
  if (!ok) decide('deny', `Task file ${rel}: invalid frontmatter (${error}).`);
  if (!L.STATUSES.has(fm.status)) decide('deny', `Task file ${rel}: status must be one of ${[...L.STATUSES].join(', ')}.`);
  if (!TASK_TYPES.has(fm.type)) decide('deny', `Task file ${rel}: type must be one of ${[...TASK_TYPES].join(', ')}.`);
  const fileId = path.basename(rel, '.md').toUpperCase();
  if ((fm.id || '').toUpperCase() !== fileId) decide('deny', `Task file ${rel}: id must be ${fileId}.`);
  if (['verified', 'done'].includes(fm.status) && ['feature', 'bugfix'].includes(fm.type)) {
    if (!L.VERIFIERS.has(fm.verified_by || '')) decide('deny', `Task ${fm.id}: verified_by must be one of ${[...L.VERIFIERS].join(', ')} (independent verification).`);
    if (fm.verified_by === fm.owner) decide('deny', `Task ${fm.id}: owner cannot verify its own work.`);
  }
  if (fm.lesson_class && !LESSON_CLASSES.has(String(fm.lesson_class).toLowerCase())) decide('deny', `Task file ${rel}: lesson_class must be one of ${[...LESSON_CLASSES].join(', ')}.`);
  if (fm.complexity && !['low', 'medium', 'high', 'critical'].includes(String(fm.complexity).toLowerCase())) decide('deny', `Task file ${rel}: complexity must be low, medium, high or critical.`);
  if (fm.security_risk && !['low', 'standard', 'critical'].includes(String(fm.security_risk).toLowerCase())) decide('deny', `Task file ${rel}: security_risk must be low, standard or critical.`);
  if (fm.model_to && !L.MODEL_RANK[String(fm.model_to).toLowerCase()]) decide('deny', `Task file ${rel}: model_to must be haiku, sonnet or opus.`);
  if (fm.status === 'done' && fm.type === 'bugfix' && !lessonOk(fm))
    decide('deny', `Bugfix ${fm.id} cannot be done: classify the lesson (maghara-lessons-protocol) — lesson_class none + lesson_note, covered/critical + existing LES-NNN, or new + lesson: queued.`);
  log('tasks.jsonl', { event: 'task_write', task: L.ident(fm.id), status: L.ident(fm.status), owner: L.ident(fm.owner), by: actor });
}

// ---------- shell policy ----------
// Hooks are a guardrail, not a sandbox. A single-pass lexer tracks quotes ('…', "…", $'…'), comments, nested
// $(…) / `…` / <(…), and heredocs, so the rules below see what the shell will actually execute. Anything that
// cannot be analyzed within the size/time budget fails closed. Adversarial obfuscation beyond ordinary shell is
// the OS sandbox's job (docs/team/operations.md).
const WRAP = /^(sudo|env|command|builtin|exec|nohup|time|nice|timeout|gtimeout|xargs|eval|watch|then|do|else|elif|if|while|until|!|npx|bunx|pnpx|pnpm|yarn|dlx|(ba|z|da|k)?sh)$/;
const REDIR = /^\d*(>>?|<|&>>?|>&|>\||<<-?)/; // a redirection token (`2>&1`, `>/dev/null`, `<in`) can precede the command
const INTERP = /^((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby|osascript|deno|bun|php|source|\.)$/;
const DBCLI = '(psql|pg_restore|mysql|mariadb|sqlite3?|sqlcmd|mongosh|mongo|duckdb|clickhouse(-client)?|cockroach|redis-cli|prisma|knex|sequelize|supabase|drizzle-kit)';
const SHELL_OPS = /;|&&|\|\||(?<!>)\||\n|`|\$\(|<\(|>\(|\(|\)|(?<![<>&|])&(?![&>])/; // `>|` is a redirection, not a pipe
const baseName = (x) => String(x).split('/').pop();
const isWrapArg = (t) => WRAP.test(baseName(t)) || REDIR.test(t) || /^-/.test(t) || /^\d+(\.\d+)?[smhd]?$/.test(t) || /^\w+=/.test(t);
const cmdAt = (toks, i) => i >= 0 && toks.slice(0, i).every(isWrapArg);
const findCmd = (toks, name) => toks.findIndex((x, i) => (typeof name === 'string' ? baseName(x) === name : name.test(baseName(x))) && cmdAt(toks, i));
// Whitespace and operator characters inside quotes belong to one word (`FOO="a b" rm`, `X="a;b" rm`): they are
// swapped for control-character placeholders before splitting and restored in each word afterwards.
const PROT = { ' ': '\u0001', '\t': '\u0002', ';': '\u0003', '&': '\u0004', '|': '\u0005', '(': '\u0006', ')': '\u0007', '`': '\u000e', '<': '\u000f', '>': '\u0010' };
const UNPROT = Object.fromEntries(Object.entries(PROT).map(([k, v]) => [v, k]));
const protect = (s) => s.replace(/[ \t;&|()`<>]/g, c => PROT[c]);
const protectQuoted = (s) => s.replace(/'[^']*'|"(?:[^"\\]|\\[\s\S])*"/g, m => protect(m).replace(/\n/g, '\u0001'));
const unprotect = (t) => t.replace(/[\u0001-\u0007\u000e-\u0010]/g, c => UNPROT[c] ?? c);
const words = (seg) => {
  const raw = seg.trim().split(/\s+/).map(t => unprotect(t).replace(/^[{(]+/, '').replace(/[})]+$/, '')).filter(Boolean);
  const out = [];
  for (let k = 0; k < raw.length; k++) { // `> file` → one redirection token, so it is skippable as a unit
    if (/^\d*(>>?|<|&>>?|>&|>\|)$/.test(raw[k]) && k + 1 < raw.length) { out.push(raw[k] + raw[k + 1]); k++; }
    else out.push(raw[k]);
  }
  return out;
};
// Shell quote removal: quotes go; a backslash outside quotes escapes the next char; inside "…"/'…' it stays
// (so `rg "\.env"` is the regex \.env, while unquoted `.e\nv` is .env).
// Quoted strings may span lines: these run on lexer output (comments stripped, quotes balanced), so pairing
// matches the shell's. Raw text from elsewhere (inline scripts, heredoc substitutions) is lexed first.
const QUOTED = /'[^']*'|"(?:[^"\\]|\\[\s\S])*"/g;
const dequote = (s) => s.replace(/'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S])/g, (m, a, b, c) => a ?? b ?? (c === '\n' ? ' ' : c ?? ''));
const blankQuotes = (s) => s.replace(QUOTED, '""');
// Glob characters inside quotes are literal: keep them as placeholders so they never act as wildcards.
const GLOBLIT = { '*': '\u0011', '?': '\u0012', '[': '\u0013', '{': '\u0014', '(': '\u0015', ')': '\u0016' };
const quoteGlobs = (s) => s.replace(QUOTED, m => m.replace(/[*?[{()]/g, c => GLOBLIT[c]));

// Top-level $(…) / `…` bodies in an unquoted heredoc body (quotes are literal there).
function bodySubs(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '$' && s[i + 1] === '(') {
      let d = 0, j = i + 1;
      for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')' && --d === 0) break; }
      out.push(s.slice(i + 2, j)); i = j; // skip the whole body: no re-scan (amplification)
    } else if (s[i] === '`') {
      const j = s.indexOf('`', i + 1);
      if (j < 0) { out.push(s.slice(i + 1)); break; }
      out.push(s.slice(i + 1, j)); i = j;
    }
  }
  return out;
}

function lexShell(raw) {
  let code = '';
  const bodies = [], subs = [], pending = [];
  const stack = [{ t: 'n', d: 0 }];
  let subDepth = 0, i = 0;
  const closeSub = () => {
    const fr = stack.pop(); subDepth--;
    if (subDepth === 0) subs.push(code.slice(fr.open)); // top-level only: nested text is inside this body
  };
  const openSub = (t) => { stack.push({ t, d: 0, sub: true, open: code.length }); subDepth++; };
  while (i < raw.length) {
    const f = stack[stack.length - 1]; const c = raw[i];
    if (f.t === 's' || f.t === 'a') {
      if (f.t === 'a' && c === '\\') { code += raw[i + 1] === "'" ? '\\_' : raw.slice(i, i + 2); i += 2; continue; } // `\'` must not look like a closing quote
      code += c; i++; if (c === "'") stack.pop(); continue;
    }
    if (f.t === 'ar') { // arithmetic $((…)) / ((…)) / $[…]: `<<` is a shift here, never a heredoc
      if (c === '$' && raw[i + 1] === '(' && raw[i + 2] !== '(') { code += '$('; i += 2; openSub('n'); continue; }
      if (f.br) { code += c; i++; if (c === '[') f.d++; else if (c === ']' && f.d-- === 0) stack.pop(); continue; }
      if (c === '(') { f.d++; code += c; i++; continue; }
      if (c === ')') {
        if (f.d > 0) { f.d--; code += c; i++; continue; }
        if (raw[i + 1] === ')') { code += '))'; i += 2; stack.pop(); continue; }
      }
      code += c; i++; continue;
    }
    if (f.t === 'd') {
      if (c === '\\') { code += raw.slice(i, i + 2); i += 2; continue; }
      if (c === '"') { code += c; i++; stack.pop(); continue; }
      if (c === '$' && raw[i + 1] === '(' && raw[i + 2] === '(') { code += '$(('; i += 3; stack.push({ t: 'ar', d: 0 }); continue; }
      if (c === '$' && raw[i + 1] === '[') { code += '$['; i += 2; stack.push({ t: 'ar', d: 0, br: true }); continue; }
      if (c === '$' && raw[i + 1] === '(') { code += '$('; i += 2; openSub('n'); continue; }
      if (c === '`') { code += c; i++; openSub('b'); continue; }
      code += c; i++; continue;
    }
    // normal frame ('n') or backtick body ('b'): ordinary shell
    if (c === '\\') { code += raw.slice(i, i + 2); i += 2; continue; }
    if (c === "'") { code += c; i++; stack.push({ t: 's' }); continue; }
    if (c === '$' && raw[i + 1] === "'") { code += "'"; i += 2; stack.push({ t: 'a' }); continue; } // $'…' → '…'
    if (c === '"') { code += c; i++; stack.push({ t: 'd' }); continue; }
    if (c === '#' && (code === '' || /[\s;&|(]$/.test(code))) { while (i < raw.length && raw[i] !== '\n') i++; continue; }
    if (c === '$' && raw[i + 1] === '(' && raw[i + 2] === '(') { code += '$(('; i += 3; stack.push({ t: 'ar', d: 0 }); continue; }
    if (c === '$' && raw[i + 1] === '[') { code += '$['; i += 2; stack.push({ t: 'ar', d: 0, br: true }); continue; }
    if (c === '(' && raw[i + 1] === '(' && (code === '' || /[\s;&|(!]$/.test(code))) { code += '(('; i += 2; stack.push({ t: 'ar', d: 0 }); continue; }
    if (c === '$' && raw[i + 1] === '(') { code += '$('; i += 2; openSub('n'); continue; }
    if ((c === '<' || c === '>') && raw[i + 1] === '(') { code += c + '('; i += 2; openSub('n'); continue; }
    if (c === '`') { if (f.t === 'b') { closeSub(); code += c; i++; } else { code += c; i++; openSub('b'); } continue; }
    if (c === '(' && f.t === 'n') { f.d++; code += c; i++; continue; }
    if (c === ')' && f.t === 'n') {
      if (f.d > 0) f.d--; else if (f.sub) closeSub();
      code += c; i++; continue;
    }
    if (c === '<' && raw[i + 1] === '<') {
      if (raw[i + 2] === '<') { code += '<<<'; i += 3; continue; } // here-string (handled after lexing)
      // The delimiter is the whole word after quote removal (`E"OF"` → EOF); any quoting makes the body literal.
      const m = /^<<(-?)[ \t]*((?:'[^'\n]*'|"[^"\n]*"|\\.|[^\s'"\\<>;&|()])+)/.exec(raw.slice(i, i + 200));
      if (m) { m[4] = dequote(m[2]); m[3] = /['"\\]/.test(m[2]) ? 'q' : ''; m[2] = ''; }
      if (m && m[4]) {
        // The receiving command can sit before or after the operator (`python3 - <<EOF`, `<<EOF bash`).
        const lineEnd = raw.indexOf('\n', i);
        const rest = raw.slice(i + m[0].length, lineEnd < 0 ? raw.length : lineEnd);
        const seg = (blankQuotes(code.slice(code.lastIndexOf('\n') + 1)).split(SHELL_OPS).pop() || '') + ' ' + (blankQuotes(rest).split(SHELL_OPS)[0] || '');
        pending.push({ tag: m[4], quoted: !!(m[2] || m[3]), interp: findCmd(words(seg), INTERP) >= 0 });
        code += ' <<HEREDOC '; i += m[0].length; continue;
      }
    }
    if (c === '\n' && pending.length) {
      code += '\n'; i++;
      for (const h of pending.splice(0)) {
        let body = '', closed = false;
        while (i < raw.length) {
          const nl = raw.indexOf('\n', i); const end = nl < 0 ? raw.length : nl;
          const line = raw.slice(i, end); i = nl < 0 ? raw.length : nl + 1;
          if (line.trim() === h.tag) { closed = true; break; } // lenient terminator → never hides more than bash would
          body += line + '\n';
        }
        // A heredoc that never terminates is most likely a mis-detection: analyze the swallowed text as code.
        bodies.push({ ...h, body, interp: h.interp || !closed });
      }
      continue;
    }
    code += c; i++;
  }
  for (let k = stack.length - 1; k > 0; k--) if (stack[k].sub && subDepth === 1) { subs.push(code.slice(stack[k].open)); break; } // unterminated
  return { code, bodies, subs };
}
// Inline scripts: sh -c '…', eval '…' (their text runs as shell).
function inlineScripts(s) {
  const out = [];
  // Same escape rules as the lexer: '…' has no escapes; in "…" a backslash escapes \ " $ ` and newline.
  for (const m of s.matchAll(/(?:^|[\s;&|(])(?:(?:ba|z|da|k)?sh\s+(?:-\w+\s+)*-\w*c\w*|eval)\s+(?:'([^']*)'|"((?:[^"\\]|\\[\s\S])*)")/g))
    out.push(m[1] ?? m[2].replace(/\\\n/g, '').replace(/\\([\\"$`])/g, '$1'));
  return out;
}
function shellWordSecret(w) {
  if (/(^|\/)\.env(\.[\w.-]*)?$/i.test(w) && !/\.env\.(example|sample|template)$/i.test(w)) return true;
  if (/(^|\/)\.(netrc|envrc)$/i.test(w)) return true;
  if (/(^|\/)id_(rsa|ed25519|ecdsa|dsa)$/i.test(w) || /(^|\/)\.(aws|ssh|gnupg)\//i.test(w)) return true;
  if (!/[./]/.test(w)) return false; // plain words like "credentials" in a grep are not paths
  return /\.(pem|key|p12|pfx)$/i.test(w) || /(^|\/)id_(rsa|ed25519|ecdsa|dsa)$/i.test(w) ||
    /(^|\/)secrets?\//i.test(w) || /(^|\/)credentials\.json$/i.test(w);
}
const abbrev = (a, full) => a === full || (a.length >= 4 && a.startsWith('--') && full.startsWith(a.split('=')[0]));

function preBash() {
  const t0 = Date.now();
  const failClosed = (why) => decide(isSub ? 'deny' : 'ask', `${why} — failing closed; review manually or put it in a script file.`);
  const budget = () => { if (Date.now() - t0 > 2500) failClosed('Shell command too complex to analyze in time'); };
  const raw = String((input.tool_input || {}).command || '');
  if (actor === 'code-reviewer') {
    const gitRead = ['git diff --no-ext-diff', 'git diff --cached --no-ext-diff', 'git status --short'].includes(raw.trim());
    // Allow single-symbol project lookups, never graph maintenance, output flags or shell expansion.
    const graphRead = /^tools\/graphify\/graphify\.sh (def|callers|callees|importers|tests|outline|affected) [a-zA-Z0-9_][a-zA-Z0-9_.:/-]*$/.test(raw.trim());
    if (!gitRead && !graphRead) decide('deny', 'Code review is read-only. Use the approved git commands or a single-symbol Graphify lookup.');
  }
  // MG-074: subagents get a deny with guidance instead of an owner prompt.
  if (raw.length > 8000) decide(isSub ? 'deny' : 'ask', isSub
    ? 'Very long shell command (> 8000 chars) is not analyzed. Split it into shorter commands, or put benign content (data, heredoc text) in a scratchpad script file; never use a script to run anything this hook would block or ask about.'
    : 'Very long shell command — review manually (or put it in a script file).');
  const cwd = input.cwd || ROOT;

  // Lex; heredocs fed to interpreters are code and are lexed again (bounded depth).
  const parts = [], subs = [], hdBodies = [];
  const collect = (text, depth) => {
    const lx = lexShell(text);
    parts.push(lx.code); subs.push(...lx.subs);
    for (const b of lx.bodies) {
      hdBodies.push(b);
      if (b.interp) { if (depth < 3) collect(b.body, depth + 1); else parts.push(b.body); }
      else if (!b.quoted) subs.push(...bodySubs(b.body).map(s => lexShell(s).code)); // only substitutions execute in a plain heredoc
    }
  };
  collect(raw, 0);
  const all = parts.join('\n');
  for (const m of all.matchAll(/<<<\s*(?:'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+))/g)) subs.push(m[1] ?? m[2] ?? m[3] ?? '');
  const subsText = subs.join('\n');
  if (all.length + subsText.length > 64000) failClosed('Shell command expands beyond the analysis limit');
  const inl = inlineScripts(all + '\n' + subsText).map(s => lexShell(s).code); // lexed: comments stripped, quotes balanced
  // bare: quoted text blanked (no false positives on messages) + executable fragments appended.
  const bare = blankQuotes(all) + '\n' + blankQuotes(subsText) + '\n' + inl.join('\n');
  // unq: shell quote removal (so "$HOME", \rm, .e\nv normalize) + executable fragments appended.
  const unq = dequote(all + '\n' + subsText) + '\n' + dequote(inl.join('\n'));
  // Glob view: quoted glob characters become literal placeholders (a quoted ".*" is a regex, not a glob), while
  // the quoted text itself stays, so a partly quoted word (`"$PWD"/.env*`, `./".env"*`) is still seen whole.
  const unquoted = dequote(quoteGlobs(all) + '\n' + quoteGlobs(subsText)) + '\n' + dequote(quoteGlobs(inl.join('\n')));
  const normPath = (s) => s.replace(/\/(?:\.\/)+/g, '/').replace(/\/{2,}/g, '/'); // .claude//hooks, .claude/./hooks
  const lower = normPath(unq.toLowerCase());
  // Command segments: quoted text stays inside its word (no split at quoted spaces or operators).
  const segs = (dequote(protectQuoted(all + '\n' + subsText)) + '\n' + dequote(inl.join('\n')))
    .split(SHELL_OPS).map(words).filter(t => t.length);
  budget();
  const deny = (why) => decide('deny', `Blocked (${why}). Requires explicit owner approval via the Team Lead.`);
  let askWhy = null; // asks are collected so a later deny in a compound command always wins
  const ask = (why) => { if (!askWhy) askWhy = why; };

  // Global, keyword-level rules
  if (/(^|[\s;&|(`])sudo\s/.test(bare)) deny('sudo');
  if (/\b(mkfs(\.\w+)?|diskutil\s+(erase\w*|partition\w*)|dd\s+[^;&|\n]*\bof=\/dev)\b/.test(bare)) deny('disk-level destructive operation');
  if (/\bchmod\s+(-\w+\s+)*-R\s+0?777\b|\bchmod\s+0?777\s+-R\b/.test(bare)) deny('chmod -R 777');
  if (/\b(curl|wget)\b[^;&\n]*\|\s*(sudo\s+)?(env\s+)?((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby|source|\.)(\s|$)/m.test(bare)) deny('piping remote content to an interpreter');
  if (subs.some(s => /(^|[\s;&|(])(curl|wget)\s/.test(s)) && segs.some(tk => findCmd(tk, INTERP) >= 0 || findCmd(tk, 'eval') >= 0))
    deny('executing remotely fetched content ($(curl …) / <(curl …) passed to an interpreter or eval)');
  if (/(~[\w.-]*|\$\{?HOME\}?|\/Users\/[^/\s]+|\/home\/[^/\s]+)\/\.claude(\/|\s|$)/.test(unq) || unq.includes(`${HOME}/.claude`)) deny('touching global Claude config');
  let secretProbe = null;
  const splitWords = (text) => {
    // Words split at parens (open('.env'), $(cat .env)) plus whole words that use zsh grouping (.e(n)v).
    const set = new Set(text.split(/[\s;|&<>=()`$]+/).flatMap(w => /\[\[?:/.test(w) ? [w] : w.split(':')));
    for (const w of text.split(/[\s;|&<>=]+/)) if (/\w\([^()]*\)|\([^()]*\)\w/.test(w)) set.add(w.replace(/^[$(`]+/, '').replace(/[)`]+$/, ''));
    return [...set].filter(Boolean);
  };
  const isGlobWord = (w) => /[*?[{]/.test(w) || /\w\([^()]*\)|\([^()]*\)\w/.test(w);
  const probe = () => (secretProbe ??= L.secretFilesIn(ROOT));
  const secretMsg = (w) => `accessing secret files (${w}). If this is only text (e.g. a commit message), rephrase it or use the Edit tool`;
  // Owner-approved exception (2026-12-10): the main session may run the local DB migrate/seed scripts with
  // `--env-file=.env` (Node reads the file itself; its content never reaches the transcript). The WHOLE command must be
  // exactly these fixed script invocations (optionally `mkdir -p .data &&`, joined by `&&`); nothing else can be chained.
  const ENV_SCRIPT = String.raw`node --env-file=\.env --import tsx scripts/db/(?:migrate|seed)\.ts`;
  const envAllowed = !isSub && new RegExp(`^(?:mkdir -p \\.data && )?${ENV_SCRIPT}(?: && ${ENV_SCRIPT})*$`).test(raw.trim());
  // Literal paths (quoted or not) are real file names → deny.
  if (!envAllowed) for (const w of splitWords(unq)) if (!isGlobWord(w) && shellWordSecret(w)) deny(secretMsg(w));
  budget();
  // Unquoted glob words are expanded by the shell → deny when they reach secrets.
  // A prefix the hook cannot resolve ($PWD/, ~/, /abs/, ../) is dropped by also checking the last path segment.
  for (const w of splitWords(unquoted)) {
    if (!isGlobWord(w)) continue;
    const last = w.slice(w.lastIndexOf('/') + 1);
    if (last !== w && last && !isGlobWord(last) && shellWordSecret(last)) deny(secretMsg(w));
    for (const v of new Set([w, last])) if (v && isGlobWord(v) && L.globTargetsSecret(v, { shell: true, targetedOnly: true, extra: probe() })) deny(secretMsg(w));
    budget();
  }
  // Glob arguments that programs expand themselves (find -name, rg -g/--glob, grep --include) → ask.
  for (const tk of segs) {
    for (let k = 0; k < tk.length; k++) {
      const m = /^(--glob|--iglob|--include)=(.+)$/.exec(tk[k]);
      const arg = m ? m[2] : (/^(-i?name|-i?path|-i?wholename|-g|--glob|--iglob|--include)$/.test(tk[k]) ? tk[k + 1] : null);
      if (arg && L.globTargetsSecret(arg, { targetedOnly: true, extra: probe() })) ask(`Glob argument ${arg} may select secret files — confirm.`);
    }
  }
  budget();
  if (new RegExp(`(^|[\\s;|&(])${DBCLI}(?=\\s|$)`, 'i').test(unq) &&
      /\b(DROP\s+(DATABASE|SCHEMA|TABLE|INDEX|VIEW|COLLECTION)\b|TRUNCATE(\s+TABLE)?\s+[\w."]+|DELETE\s+FROM\s+[\w."]+\s*(;|"|'|$)|dropDatabase\s*\(|\.drop\s*\(|FLUSHALL|FLUSHDB|migrate\s+reset|db\s+reset|push\s+--force-reset)/im.test(raw))
    deny('destructive database operation');

  // Writes to guardrail paths through the shell. Quoted text is blanked unless it contains the path itself,
  // so `grep "chmod" .claude/hooks/x` is a read while `echo x > "$PWD/.claude/hooks/x"` is a write.
  const guardTargets = ['.claude/settings', '.claude/hooks', '.claude/team/', 'claude.md', 'claude.local.md', '.mcp.json', '.git/',
    '.husky', '.vscode', '.idea', '.claude/commands', '.claude/rules', '.claude/output-styles', '.claude/agents', '.claude/skills'];
  const src = all + '\n' + subsText;
  for (const tgt of guardTargets) {
    if (!lower.includes(tgt)) continue;
    budget();
    const e = tgt.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    // A kept quote stays one word (protected), so an interpreter script or a spaced path stays in its segment.
    const T = normPath(src.replace(QUOTED, m => normPath(m.toLowerCase()).includes(tgt) ? protect(m.slice(1, -1)).replace(/\n/g, '\u0001') : '""').replace(/\\/g, '') + '\n' + inl.join('\n'));
    const tsegs = T.split(SHELL_OPS).map(words).filter(t => t.length);
    const redirect = new RegExp(`(>>?|&>|>\\|)\\s*[^\\s&|;]*${e}`, 'i').test(T);
    const verb = tsegs.some(tk => {
      if (!tk.some(x => x.toLowerCase().includes(tgt))) return false;
      const ti = findCmd(tk, 'tar'); // tar t/--list and unzip -l/-t/-v/-Z only read
      if (ti >= 0 && !tk.includes('--list') && !(/^-?[a-zA-Z]*t[a-zA-Z]*$/.test(tk[ti + 1] || '') && !/[cxru]/.test(tk[ti + 1]))) return true;
      const ui = findCmd(tk, 'unzip');
      if (ui >= 0 && !tk.slice(ui + 1).some(x => /^-[a-zA-Z]*[ltvZ]/.test(x))) return true;
      if (findCmd(tk, /^(mv|rm|ln|chmod|chown|truncate|touch|unlink|patch|tee|dd|curl|wget)$/) >= 0) return true; // any operand position
      const si = findCmd(tk, /^(sed|gsed|perl)$/);
      if (si >= 0 && tk.slice(si + 1).some(x => /^-[a-zA-Z]*i/.test(x))) return true;
      const g = findCmd(tk, 'git');
      if (g >= 0 && /^(apply|checkout|restore|mv|rm|am)$/.test(tk[g + 1] || '')) return true;
      const ci = findCmd(tk, /^(cp|install|rsync|ditto|scp)$/);
      if (ci < 0) return false;
      if (tk.some((x, k) => (x === '-t' || x === '--target-directory') && (tk[k + 1] || '').toLowerCase().includes(tgt))) return true;
      if (tk.some(x => /^--target-directory=/.test(x) && x.toLowerCase().includes(tgt))) return true;
      return tk[tk.length - 1].toLowerCase().includes(tgt); // otherwise a copy writes only its last operand
    });
    // Inline interpreter code that mentions the path in the same segment (-c/-e among the leading options).
    const code = tsegs.some(tk => {
      const k = findCmd(tk, INTERP);
      if (k < 0 || !tk.slice(k).some(x => x.toLowerCase().includes(tgt))) return false;
      for (const x of tk.slice(k + 1)) { if (!x.startsWith('-')) return false; if (/^-[a-zA-Z]*[ce]$/.test(x)) return true; }
      return false;
    }) ||
      hdBodies.some(b => b.interp && b.body.toLowerCase().includes(tgt));
    if (!redirect && !verb && !code) continue;
    if (tgt === '.claude/agents' || tgt === '.claude/skills') {
      if (isSub && actor !== 'skills-engineer') deny(`shell write to ${tgt} (Team Lead / Skills Engineer only)`);
      continue;
    }
    if (isSub) deny(`shell write to guardrail path ${tgt}`);
    if (tgt === '.claude/team/' && /\.claude\/team\/tasks/i.test(unq)) deny('shell write to task files — use Edit/Write so the task state machine is validated');
    const sample = { '.claude/settings': '.claude/settings.json', '.claude/hooks': '.claude/hooks/x', '.claude/team/': '.claude/team/bin/x', 'claude.md': 'CLAUDE.md', 'claude.local.md': 'CLAUDE.local.md' }[tgt] || `${tgt.replace(/\/$/, '')}/x`;
    if (!leadTaskAllows(sample)) ask(`Shell write to guardrail path ${tgt}: no open Team Lead task owns it. Owner approval required.`);
  }

  // Per-command analysis. A word counts as the command only in command position: preceded solely by
  // wrappers (sudo, env, xargs, timeout 5s, npx, `sh -c`, …), their flags/durations, or VAR=value.
  for (const toks of segs) {
    budget();
    if (findCmd(toks, 'sudo') >= 0) deny('sudo');
    // rm
    const ri = findCmd(toks, 'rm');
    if (ri >= 0) {
      const args = toks.slice(ri + 1);
      const recursive = args.some(f => /^-[a-zA-Z]*[rR]/.test(f) || abbrev(f, '--recursive'));
      const targets = args.filter(a => !a.startsWith('-'));
      // MG-060: the regenerable-dir allowance applies only when the WHOLE command is one literal `rm` with
      // plain flags and targets: no other segments (ln/mv/cd/xargs could retarget it), wrappers, redirections,
      // quotes, escapes or expansions.
      const onlyRm = segs.length === 1 && toks === segs[0] && ri === 0 && toks[0] === 'rm' &&
        !/[;&|<>`$\\{}'"()~*?\[\]\n]/.test(raw.trim().replace(/\/\*$/, '')) &&
        args.every(a => /^-[rRfv]+$/.test(a) || a === '--recursive' || a === '--force' || !a.startsWith('-'));
      if (recursive) {
        let allScratch = targets.length > 0;
        for (const t0 of targets) {
          const t = t0.replace(/^~(?=\/|$)/, HOME).replace(/^~([\w.-]+)/, (_, u) => path.join(path.dirname(HOME), u)).replace(/\$\{?HOME\}?/g, HOME);
          const hasGlob = /[*?[]/.test(t); const hasVar = /\$/.test(t);
          const abs = path.resolve(cwd, t);
          const globBase = hasGlob ? path.resolve(cwd, t.replace(/\/?[^/]*[*?[][^/]*.*$/, '') || '/') : abs;
          // Compared case-insensitively on both the literal and the symlink-resolved path (macOS: /tmp → /private/tmp).
          const forms = (x) => [...new Set([x, realish(x)].map(v => v.toLowerCase()))];
          const roots = PROJECT_ROOTS.map(r => r.toLowerCase()), home = HOME.toLowerCase();
          const critical = (x) => forms(x).some(v => v === '/' || v === home || v === path.dirname(home) || /^\/(users|home)\/[^/]+$/.test(v) ||
            roots.some(r => v === r || r.startsWith(v + '/')));
          if (critical(abs) || critical(globBase)) deny('recursive delete of root, a home directory, or the project');
          // Project files are never scratch, even when the project itself lives under a /tmp/claude-* path.
          const inProject = forms(abs).some(p => roots.some(r => p === r || p.startsWith(r + '/')));
          // MG-060: a recursive delete of regenerable build output / caches / test artifacts inside the project
          // needs no owner prompt. Only a plain literal word qualifies (no `..`/`.` segments, braces, globs except
          // one trailing `/*`, substitutions, `~`, trailing `/`), the command must not change directory, the
          // shell must start in the project root, and no symlink may sit on the path (literal == realpath).
          // Anything else (sources, untracked work, .data, media, backups, secrets, .git, guardrail paths,
          // variables, outside the project/scratchpad) still asks.
          const PLAIN = /^(?:\.\/)?(?:node_modules|\.next|out|coverage|test-results|playwright-report|tests\/e2e\/output|\.turbo|\.cache|\.vitest|dist|build)(?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._@-]+)*(?:\/\*)?$/;
          let safeInProject = false;
          if (onlyRm && PLAIN.test(t0) && !t0.split('/').some(x => x === '..' || (x === '.' && t0.indexOf(x) !== 0)) &&
              PROJECT_ROOTS.some(r => path.resolve(cwd) === r) ) {
            const lit = path.resolve(ROOT, t0.replace(/\/\*$/, ''));
            const relLit = path.relative(ROOT, lit), relReal = path.relative(realish(ROOT), realish(lit));
            safeInProject = relLit === relReal && !relLit.startsWith('..') && relLit !== '' &&
              !/(^|\/)\.git(\/|$)/i.test(relLit) && !GUARD.some(re => re.test(relLit)) && !isSecret(relLit);
          }
          if (safeInProject) continue;
          if (hasGlob || hasVar || inProject || !L.isScratch(abs + '/', input.scratchpad_dir)) allScratch = false;
        }
        if (!allScratch) ask('Recursive delete — confirm this is authorized.');
      }
    }
    // find -delete / -exec rm
    const fi = findCmd(toks, 'find');
    if (fi >= 0 && toks.slice(fi).some(x => x === '-delete' || (/^-exec(dir)?$/.test(x) && toks.some(y => baseName(y) === 'rm')))) ask('find with delete — confirm this is authorized.');
    // git (with global options; abbreviated long options are expanded, as git accepts unique prefixes)
    const gi = findCmd(toks, 'git');
    if (gi >= 0) {
      let i = gi + 1;
      while (i < toks.length && toks[i].startsWith('-')) {
        if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(toks[i])) i += 2; else i += 1;
      }
      const sub = toks[i]; const rest = toks.slice(i + 1);
      const shortHas = (ch) => rest.some(a => /^-[a-zA-Z]+$/.test(a) && a.includes(ch));
      const has = (...full) => rest.some(a => full.some(f => abbrev(a, f)));
      const all = rest.some(a => a === '.' || a === ':/' || a === '*' || a === ':/*');
      if (sub === 'push') {
        if (rest.some(a => /^\+/.test(a)) || shortHas('f') || has('--force', '--force-with-lease', '--force-if-includes', '--mirror')) deny('force push');
        // Owner decision 2026-12-09 (MG-060): the Team Lead pushes verified, gate-green work without asking;
        // subagents never push.
        if (isSub) deny('git push by a subagent — only the Team Lead pushes');
        // MG-060: the authorization covers only a whole command that is exactly
        // `git push [-u|--set-upstream|--follow-tags] [origin [ref|src:dst …]]`, run from the project root,
        // with no wrappers, env vars, expansions, other repositories or extra segments. The effective push
        // config is then read with `git config` (includes honoured). Everything else asks.
        const PUSH_FLAGS = new Set(['-u', '--set-upstream', '--follow-tags']);
        const REF = /^[A-Za-z0-9._\/-]+(:[A-Za-z0-9._\/-]+)?$/;
        const pargs = toks.slice(2);
        const firstPos = pargs.findIndex(a => !a.startsWith('-'));
        const plainPush = segs.length === 1 && toks === segs[0] && toks[0] === 'git' && toks[1] === 'push' && gi === 0 && i === 1 &&
          !/[{}$`*?\\'"<>|;&()~\n]/.test(raw.trim()) && PROJECT_ROOTS.some(r => path.resolve(cwd) === r) &&
          pargs.every((a, k) => a.startsWith('-') ? PUSH_FLAGS.has(a) && (firstPos < 0 || k < firstPos) : (k === firstPos ? a === 'origin' : REF.test(a) && !a.startsWith('-') && !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(a.split(':')[0])));
        if (!plainPush) ask('git push — confirm (only a plain `git push [origin <branch>]` from the project root runs without a prompt).');
        else {
          let cfg = null;
          try { cfg = execFileSync('git', ['config', '--includes', '--get-regexp', '^(remote\\.|push\\.|branch\\..*\\.(pushremote|remote)$|include|includeif)'], { cwd: ROOT, timeout: 5000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
          catch (e) { cfg = e && e.status === 1 ? '' : null; } // exit 1 = no matching keys
          if (cfg === null) ask('cannot read git push config — confirm.');
          else {
            for (const line of cfg.split('\n').filter(Boolean)) {
              const [k, ...v] = line.split(' '); const val = v.join(' ').trim(); const key = k.toLowerCase();
              if (/^remote\..*\.mirror$/.test(key) && !/^(false|no|off|0)$/i.test(val)) deny('git config makes this a mirror push');
              if (/^remote\..*\.push$/.test(key) && /^\+/.test(val)) deny('git config makes this a force push');
              else if (/^remote\..*\.push$/.test(key)) ask(`git push config remote push refspec ${L.clean(val, 60)} is set — confirm.`);
              if (/^(remote\.pushdefault|branch\..*\.pushremote|branch\..*\.remote)$/.test(key) && val !== 'origin') ask(`git push config points at "${L.clean(val, 60)}" — confirm.`);
              if (/^remote\..*\.(pushurl|receivepack)$/.test(key) || /^include/.test(key)) ask(`git push config ${L.clean(key, 60)} is set — confirm.`);
            }
          }
        }
      }
      // MG-060: config that turns a later plain push into a mirror/force push, or swaps the transport.
      const cfgKeys = /^(remote\.[^=\s]*\.(mirror|push|pushurl|receivepack|uploadpack|url)|remote\.pushdefault|branch\.[^=\s]*\.(pushremote|remote)|push\.[^=\s]*|core\.(sshcommand|fsmonitor|hookspath)|url\.[^=\s]*\.(insteadof|pushinsteadof)|include\.path|includeif\.[^=\s]*)(=|$)/i;
      const gopts = toks.slice(gi + 1, i);
      for (let k = 0; k < gopts.length; k++) if (gopts[k] === '-c' && cfgKeys.test(gopts[k + 1] || '')) deny('git -c override of push/remote config');
      if (sub === 'config' && rest.some(a => cfgKeys.test(a)) && !has('--get', '--get-all', '--list', '--get-regexp')) deny('git config write to push/remote settings');
      if (sub === 'remote' && ['add', 'set-url', 'rename'].includes(rest[0])) ask(`git remote ${rest[0]} — confirm.`);
      // MG-060: force-adding ignored files or adding secret paths, now that commit + push run without a prompt.
      if (sub === 'add') {
        if (shortHas('f') || has('--force')) ask('git add --force (ignored files) — confirm.');
        for (const a of rest.filter(x => !x.startsWith('-'))) {
          const r = a.replace(/^\.\//, '').replace(/\/$/, '');
          if (isSecret(r) || isSecret(r + '/x') || /^(\.data|media|backups-local|secrets)(\/|$)/i.test(r)) ask(`git add of a protected path (${L.clean(a, 60)}) — confirm.`);
        }
      }
      if (sub === 'reset' && has('--hard')) deny('git reset --hard');
      if (sub === 'clean' && (shortHas('f') || has('--force'))) deny('git clean --force');
      if (sub === 'checkout' && all) deny('discarding all working-tree changes');
      if (sub === 'restore' && all) {
        const staged = has('--staged') || shortHas('S');
        const worktree = has('--worktree') || shortHas('W');
        if (!staged || worktree) deny('discarding all working-tree changes'); // `git restore --staged .` only unstages
      }
      if ((sub === 'checkout' || sub === 'switch') && (shortHas('f') || has('--force', '--discard-changes'))) ask(`git ${sub} --force discards local changes — confirm.`);
      if (sub === 'worktree' && rest[0] === 'remove' && (shortHas('f') || has('--force'))) ask('git worktree remove --force — confirm.');
      if (sub === 'branch' && (rest.includes('-D') || ((rest.includes('-d') || has('--delete')) && (rest.includes('-f') || has('--force'))))) deny('force branch delete');
      if (sub === 'stash' && ['drop', 'clear'].includes(rest[0])) ask('git stash drop/clear — confirm.');
      if (sub === 'filter-branch' || sub === 'filter-repo' || (sub === 'update-ref' && rest.includes('-d'))) deny('history rewrite');
    }
    // other ask rules
    const at = (re, nextRe) => { const k = findCmd(toks, re); return k >= 0 && nextRe.test(toks[k + 1] || '') ? k : -1; };
    if (at(/^(npm|pnpm|yarn|bun)$/, /^publish$/) >= 0) ask('package publish — confirm.');
    const pm = findCmd(toks, /^(npm|pnpm|yarn|bun)$/);
    if (pm >= 0 && toks.slice(pm + 1).includes('audit') && toks.slice(pm + 1).some(a => a === 'fix' || abbrev(a, '--fix')))
      ask('package audit fix changes dependencies — route through security-engineer; confirm.');
    const di = at(/^docker$/, /^(system|volume|image|container|builder|network)$/);
    if (di >= 0 && toks[di + 2] === 'prune') ask('docker prune — confirm.');
    if (at(/^(terraform|tofu|pulumi)$/, /^(apply|destroy|up)$/) >= 0) ask('infrastructure change — confirm.');
    if (at(/^kubectl$/, /^(delete|apply|replace|scale|drain)$/) >= 0) ask('cluster change — confirm.');
  }
  // Generated/obfuscated code piped into an interpreter reading stdin cannot be analyzed (e.g. base64 -d | sh).
  if (/\|\s*(sudo\s+)?(env\s+)?((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby|php)(?:\s+(?!-c\b)-[\w-]*)*\s*(?:$|[;&|)\n])/m.test(bare) ||
      /\|\s*(source|\.)\s+\/dev\/stdin/.test(bare))
    ask('Piping data into a shell/interpreter — review the generated command manually.');
  // MG-074: a subagent never raises an owner prompt; it gets a deny and reports the need to the Team Lead.
  if (askWhy) decide(isSub ? 'deny' : 'ask', isSub ? `${L.clean(askWhy, 300)} Not run for subagents. Do not retry it in another form (script file, interpreter, find/xargs); report the exact command and why it is needed to the Team Lead.` : askWhy);
}

// ---------- formatting (cheap, per-file, only if the project has the tool) ----------
function formatFile(r) {
  if (!r || r.startsWith('..') || /^\.claude\//i.test(r) || /(^|\/)node_modules\//.test(r)) return;
  const abs = path.join(ROOT, r);
  const bin = (n) => { const p = path.join(ROOT, 'node_modules', '.bin', n); return fs.existsSync(p) ? p : null; };
  try {
    if (/\.(js|jsx|ts|tsx|mjs|cjs|css|scss|json|md|html|vue|svelte|astro|yaml|yml)$/.test(r)) {
      const prettier = bin('prettier');
      if (prettier) execFileSync(prettier, ['--write', '--log-level', 'silent', abs], { timeout: 15000, cwd: ROOT, stdio: 'ignore' });
      const eslint = bin('eslint');
      if (eslint && /\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte)$/.test(r)) execFileSync(eslint, ['--fix', '--quiet', abs], { timeout: 20000, cwd: ROOT, stdio: 'ignore' });
    } else if (/\.py$/.test(r) && fs.existsSync(path.join(ROOT, 'pyproject.toml'))) {
      execFileSync('ruff', ['format', '--quiet', abs], { timeout: 15000, cwd: ROOT, stdio: 'ignore' });
      execFileSync('ruff', ['check', '--fix', '--quiet', abs], { timeout: 15000, cwd: ROOT, stdio: 'ignore' });
    }
  } catch { /* formatting/lint failures never block; QA gate catches them */ }
}

// ---------- main ----------
try { run(); }
catch (e) {
  try { log('events.jsonl', { event: 'hook_error', mode: L.ident(MODE), error: L.clean(e && e.message, 200) }); } catch {}
  if (MODE.startsWith('pre-')) decide(isSub ? 'deny' : 'ask', `MAĞARA hook error in ${MODE}; failing closed. ${L.clean(e && e.message, 120)}`);
}
