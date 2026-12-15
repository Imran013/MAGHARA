// Pure helpers shared by the catalog screens: code folding, text limits and list ordering.

const FOLD: Record<string, string> = {
  ə: 'e',
  ı: 'i',
  ö: 'o',
  ü: 'u',
  ş: 's',
  ç: 'c',
  ğ: 'g',
};

/** Same slug rule as `zCatalogSlug` (contracts/catalog-admin-common.ts). */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Suggests an option code from an Azerbaijani label: lowercase, ASCII fold (ə->e, ı->i, ö->o, ü->u,
 * ş->s, ç->c, ğ->g), spaces to `-`, anything else dropped. Result matches `^[a-z0-9][a-z0-9_-]{0,60}$`
 * or is empty.
 */
export function foldToCode(label: string): string {
  const lower = label.normalize('NFC').replace(/İ/g, 'i').toLowerCase();
  let out = '';
  for (const ch of lower) out += FOLD[ch] ?? ch;
  return out
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+/, '')
    .slice(0, 61)
    .replace(/-+$/, '');
}

/** Length in code points (matches `zLine`, so an emoji counts once). */
export function codePointLength(value: string): number {
  return [...value].length;
}

/** The character counter shows only inside the last 20 percent of the limit. */
export function showCounter(value: string, max: number): boolean {
  return codePointLength(value) >= Math.floor(max * 0.8);
}

/** Moves the item at `index` by `delta` places. Returns the same array when the move is impossible. */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): readonly T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved as T);
  return next;
}

/** True when the staged id order differs from the saved one. */
export function orderChanged(saved: readonly string[], staged: readonly string[]): boolean {
  return saved.length !== staged.length || saved.some((id, i) => id !== staged[i]);
}
