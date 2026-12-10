import 'server-only';
import { and, eq } from 'drizzle-orm';
import { slugRedirects } from '@/db/schema';
import type { Locale } from '@/contracts/locales';
import type { Db } from '../../context';
import { AppError, slugifyAz } from '../../shared';

/** The slug to use: the explicit one, else the slugified name; an empty result is a 422. */
export function resolveSlug(explicit: string | undefined, name: string, pointer: string): string {
  const slug = explicit ?? slugifyAz(name);
  if (slug === '') {
    throw new AppError('validation', 'A slug cannot be derived from this name.', [
      { pointer, code: 'slug-required', message: 'Slug yaradılmadı, əl ilə daxil edin.' },
    ]);
  }
  return slug;
}

/**
 * Called before a category translation takes `slug`: a retired redirect with that slug of the same
 * category and locale is dropped (A -> B -> A leaves no redirect for A), which also satisfies the
 * `slug_redirects_not_live` trigger. The registry row stays, the entity keeps owning the slug.
 */
export async function releaseCategoryRedirect(
  tx: Db,
  categoryId: string,
  locale: Locale,
  slug: string,
): Promise<void> {
  await tx
    .delete(slugRedirects)
    .where(
      and(
        eq(slugRedirects.entityType, 'category'),
        eq(slugRedirects.categoryId, categoryId),
        eq(slugRedirects.locale, locale),
        eq(slugRedirects.oldSlug, slug),
      ),
    );
}

/**
 * Records a retired category slug as a permanent redirect (the slug stays claimed in the registry).
 * Call after the live row stopped using `oldSlug` (slug change, or the translation was deleted).
 */
export async function retireCategorySlug(
  tx: Db,
  categoryId: string,
  locale: Locale,
  oldSlug: string,
): Promise<void> {
  await tx
    .insert(slugRedirects)
    .values({ entityType: 'category', locale, oldSlug, categoryId })
    .onConflictDoNothing();
}
