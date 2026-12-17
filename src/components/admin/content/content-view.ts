import { CONTENT_SLUG_RULE, isSafeHref } from '@/contracts/content';

export const PAGES_API = '/api/v1/admin/pages';
export const BLOCKS_API = '/api/v1/admin/home-blocks';
export const NAV_API = '/api/v1/admin/navigation';
export const SETTINGS_API = '/api/v1/admin/settings';
export const PAGES_ROUTE = '/admin/sehifeler';
export const PAGES_PAGE_SIZE = 24;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string): boolean => UUID.test(value.trim());
export const isSlug = (value: string): boolean =>
  value.length <= 80 && CONTENT_SLUG_RULE.test(value);
export { isSafeHref };

/** One ID per line; blanks dropped. */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** `a-b` slug from a title: lower-case Latin letters and digits, with Azerbaijani letters folded. */
export function slugify(title: string): string {
  const folded = title
    .toLowerCase()
    .replace(/ə/g, 'e')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ç/g, 'c')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g');
  return folded
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export type BlockWindow = 'hidden' | 'live' | 'scheduled' | 'expired';

/** Where a block sits relative to `now`: only published blocks inside their window are live. */
export function blockWindow(
  block: { status: 'draft' | 'published'; startsAt: string | null; endsAt: string | null },
  now: number,
): BlockWindow {
  if (block.status !== 'published') return 'hidden';
  if (block.startsAt && Date.parse(block.startsAt) > now) return 'scheduled';
  if (block.endsAt && Date.parse(block.endsAt) <= now) return 'expired';
  return 'live';
}

/** Move one element; returns the same array when the move is out of range. */
export function moveAt<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item as T);
  return next;
}
