import 'server-only';
import { asc, inArray } from 'drizzle-orm';
import { mediaAssetTranslations, mediaAssets, mediaVariants } from '@/db/schema';
import type { PublicImage, PublicMoney } from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';
import type { Db } from '../context';
import { AppError } from '../shared';

export const notFound = () => new AppError('not-found', 'Not found.');

export const azn = (amountMinor: number): PublicMoney => ({ amountMinor, currency: 'AZN' });

export const validation = (pointer: string, code: string, message: string) =>
  new AppError('validation', 'Request validation failed.', [{ pointer, code, message }]);

/** Images with variants and alt text (requested locale, per-field `az` fallback). */
export async function loadImages(
  db: Db,
  mediaIds: readonly string[],
  locale: Locale,
): Promise<Map<string, PublicImage>> {
  const out = new Map<string, PublicImage>();
  const ids = [...new Set(mediaIds)];
  if (ids.length === 0) return out;
  const [assets, alts, variants] = await Promise.all([
    db.select().from(mediaAssets).where(inArray(mediaAssets.id, ids)),
    db.select().from(mediaAssetTranslations).where(inArray(mediaAssetTranslations.assetId, ids)),
    db
      .select()
      .from(mediaVariants)
      .where(inArray(mediaVariants.assetId, ids))
      .orderBy(asc(mediaVariants.width), asc(mediaVariants.format)),
  ]);
  for (const a of assets) {
    const rows = alts.filter((t) => t.assetId === a.id);
    const alt =
      rows.find((t) => t.locale === locale)?.alt ??
      rows.find((t) => t.locale === 'az')?.alt ??
      null;
    out.set(a.id, {
      mediaId: a.id,
      alt,
      width: a.width,
      height: a.height,
      variants: variants
        .filter((v) => v.assetId === a.id)
        .map((v) => ({
          width: v.width,
          format: v.format as 'avif' | 'webp' | 'jpeg',
          url: `/media/${v.storageKey}`,
        })),
    });
  }
  return out;
}
