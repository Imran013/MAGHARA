// Discovery URL state (MG-161). Pure and client-safe: `?step=N|result&option=<id>&relax=false`.
import type { PublicDiscoveryStep } from '@/contracts/discovery';

/** Cards per results request; "load more" follows the cursor. */
export const RESULT_PAGE_SIZE = 24;

export interface DiscoveryState {
  /** 0-based step index, or the result view. */
  readonly view: number | 'result';
  readonly ids: readonly string[];
  readonly relax: boolean;
}

/** Known option ids only, in flow order; a single-choice step keeps one. */
export function cleanIds(steps: readonly PublicDiscoveryStep[], ids: readonly string[]): string[] {
  return steps.flatMap((s) => {
    const own = s.options.filter((o) => ids.includes(o.id)).map((o) => o.id);
    return s.selection === 'single' ? own.slice(0, 1) : own;
  });
}

export function parseState(
  steps: readonly PublicDiscoveryStep[],
  q: { get(name: string): string | null; getAll(name: string): string[] },
): DiscoveryState {
  const raw = q.get('step');
  const n = raw !== null && /^\d{1,2}$/.test(raw) ? Number(raw) : 1;
  return {
    view: raw === 'result' ? 'result' : Math.max(Math.min(n, steps.length), 1) - 1,
    ids: cleanIds(steps, q.getAll('option')),
    relax: q.get('relax') !== 'false',
  };
}

/** Query string for a state; empty for the bare landing page. */
export function stateSearch(s: DiscoveryState): string {
  const q = new URLSearchParams();
  if (s.view === 'result') q.set('step', 'result');
  else if (s.view > 0 || s.ids.length > 0) q.set('step', String(s.view + 1));
  for (const id of s.ids) q.append('option', id);
  if (s.view === 'result' && !s.relax) q.set('relax', 'false');
  const out = q.toString();
  return out === '' ? '' : `?${out}`;
}

export function resultsUrl(
  locale: string,
  ids: readonly string[],
  relax: boolean,
  limit: number,
  cursor: string | null = null,
): string {
  const q = new URLSearchParams({ locale, limit: String(limit), relax: String(relax) });
  for (const id of ids) q.append('option', id);
  if (cursor) q.set('cursor', cursor);
  return `/api/v1/discovery/results?${q.toString()}`;
}
