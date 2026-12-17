import 'server-only';
import { DEFAULT_LOCALE, type Locale } from '@/contracts/locales';
import { routing } from '@/i18n/routing';

/** Entity route bases per locale (ADR-022 section 1.1: az unprefixed, en under /en). */
const ENTITY_BASE = {
  product: { az: '/mehsul', en: '/en/product' },
  giftBox: { az: '/hediyye-qutulari', en: '/en/gift-boxes' },
  category: { az: '/kataloq', en: '/en/catalog' },
} as const;

export type EntityKind = keyof typeof ENTITY_BASE;

export const entityPath = (kind: EntityKind, locale: Locale, slugs: readonly string[]): string =>
  [ENTITY_BASE[kind][locale], ...slugs].join('/');

/** Path of a fixed page (a key of `routing.pathnames` without params) in a locale. */
export function fixedPath(pathname: string, locale: Locale): string {
  const entry = (routing.pathnames as Record<string, string | Record<string, string>>)[pathname];
  const own = typeof entry === 'string' ? entry : (entry?.[locale] ?? pathname);
  if (locale === DEFAULT_LOCALE) return own;
  return own === '/' ? `/${locale}` : `/${locale}${own}`;
}

/** Absolute URL from the configured origin; the request host is never consulted. */
export const absoluteUrl = (origin: string, path: string): string =>
  new URL(path, origin).toString();
