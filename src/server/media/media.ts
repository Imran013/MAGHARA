import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { mediaAssetTranslations, mediaAssets, mediaVariants } from '@/db/schema';
import type {
  MediaDto,
  MediaPatchBody,
  MediaUploadFields,
  MediaVariantFormat,
} from '@/contracts/media-admin';
import { writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { AppError, pgViolation, sanitizeText } from '../shared';
import type { AuthRequest } from '../staff';
import { processImage } from './processor';
import type { MediaStore } from './storage';

const iso = (d: Date) => d.toISOString();
const notFound = () => new AppError('not-found', 'Not found.');
const clean = (v: string) => sanitizeText(v).trim();
const EXT: Readonly<Record<MediaVariantFormat, string>> = { avif: 'avif', webp: 'webp', jpeg: 'jpg' };
const FORMAT_ORDER: Readonly<Record<string, number>> = { avif: 0, webp: 1, jpeg: 2 };
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

const inUse = () =>
  new AppError('conflict', 'The media asset is used by other records.', [
    { pointer: '/params/id', code: 'in-use', message: 'Bu fayl istifadə olunur.' },
  ]);

/** FK RESTRICT / NO ACTION from a record that still references the asset. */
function isReferenced(error: unknown): boolean {
  const code = pgViolation(error)?.code;
  return code === '23503' || code === '23001';
}

// ---- Reads -----------------------------------------------------------------------------------

export async function getMedia(db: Db, id: string): Promise<MediaDto | null> {
  const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
  if (!asset) return null;
  const [alts, variants] = await Promise.all([
    db.select().from(mediaAssetTranslations).where(eq(mediaAssetTranslations.assetId, id)),
    db.select().from(mediaVariants).where(eq(mediaVariants.assetId, id)).orderBy(asc(mediaVariants.width)),
  ]);
  const alt = (locale: string) => alts.find((a) => a.locale === locale)?.alt ?? null;
  return {
    id: asset.id,
    mime: asset.mime,
    width: asset.width,
    height: asset.height,
    bytes: asset.bytes,
    alt: { az: alt('az') ?? '', en: alt('en') },
    variants: variants
      .map((v) => ({
        width: v.width,
        format: v.format as MediaVariantFormat,
        bytes: v.bytes,
        url: `/media/${v.storageKey}`,
      }))
      .sort((a, b) => a.width - b.width || (FORMAT_ORDER[a.format] ?? 9) - (FORMAT_ORDER[b.format] ?? 9)),
    createdAt: iso(asset.createdAt),
    updatedAt: iso(asset.updatedAt),
  };
}

// ---- Upload ----------------------------------------------------------------------------------

/**
 * Validates and re-encodes the image, writes the variants to temp files, then in one transaction
 * inserts the rows, writes the audit entry and moves the files to their final keys. If anything
 * fails, the transaction rolls back and every temp and final file is removed. The original upload
 * is never stored.
 */
export async function uploadMedia(
  db: Db,
  store: MediaStore,
  req: AuthRequest,
  actor: StaffPrincipal,
  input: { bytes: Uint8Array; fields: MediaUploadFields },
): Promise<MediaDto> {
  const image = await processImage(input.bytes);
  const stem = randomUUID();
  const files = image.variants.map((v) => ({
    ...v,
    key: `${stem.slice(0, 2)}/${stem}-${v.width}.${EXT[v.format]}`,
  }));
  const sha256 = createHash('sha256').update(input.bytes).digest();
  const staged = await store.stage(files.map((f) => ({ key: f.key, data: f.data })));
  try {
    const id = await db.transaction(async (tx) => {
      const [asset] = await tx
        .insert(mediaAssets)
        .values({
          mime: image.mime,
          width: image.width,
          height: image.height,
          bytes: input.bytes.byteLength,
          sha256,
          uploadedByStaffId: actor.userId,
        })
        .returning({ id: mediaAssets.id });
      if (!asset) throw new Error('media insert returned no row');
      await tx.insert(mediaAssetTranslations).values([
        { assetId: asset.id, locale: 'az', alt: clean(input.fields.altAz) },
        ...(input.fields.altEn === undefined
          ? []
          : [{ assetId: asset.id, locale: 'en', alt: clean(input.fields.altEn) }]),
      ]);
      await tx.insert(mediaVariants).values(
        files.map((f) => ({
          assetId: asset.id,
          width: f.width,
          format: f.format,
          storageKey: f.key,
          bytes: f.data.byteLength,
        })),
      );
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'media.write',
        action: 'media.upload',
        entityType: 'media',
        entityId: asset.id,
        after: {
          bytes: input.bytes.byteLength,
          mime: image.mime,
          width: image.width,
          height: image.height,
          sha256: hex(sha256),
          variants: files.length,
        },
        request: req,
      });
      await store.publish(staged);
      return asset.id;
    });
    const dto = await getMedia(db, id);
    if (!dto) throw new Error('media vanished after insert');
    return dto;
  } catch (error) {
    await store.discard(staged);
    throw error;
  }
}

// ---- Alt text --------------------------------------------------------------------------------

/** Last-write-wins alt edit (decision D3): no version column, so no `If-Match`. */
export async function updateMediaAlt(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  patch: MediaPatchBody,
): Promise<MediaDto> {
  await db.transaction(async (tx) => {
    const [asset] = await tx
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .for('update');
    if (!asset) throw notFound();
    const az = clean(patch.alt.az);
    await tx
      .insert(mediaAssetTranslations)
      .values({ assetId: id, locale: 'az', alt: az })
      .onConflictDoUpdate({
        target: [mediaAssetTranslations.assetId, mediaAssetTranslations.locale],
        set: { alt: az },
      });
    if (patch.alt.en === null) {
      await tx
        .delete(mediaAssetTranslations)
        .where(and(eq(mediaAssetTranslations.assetId, id), eq(mediaAssetTranslations.locale, 'en')));
    } else if (patch.alt.en !== undefined) {
      const en = clean(patch.alt.en);
      await tx
        .insert(mediaAssetTranslations)
        .values({ assetId: id, locale: 'en', alt: en })
        .onConflictDoUpdate({
          target: [mediaAssetTranslations.assetId, mediaAssetTranslations.locale],
          set: { alt: en },
        });
    }
    await tx.update(mediaAssets).set({ updatedAt: new Date() }).where(eq(mediaAssets.id, id));
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.userId },
      permission: 'media.write',
      action: 'media.update',
      entityType: 'media',
      entityId: id,
      // Alt text is content, not audit data: record only what kind of change happened.
      after: {
        altChanged: true,
        locales: [
          'az',
          ...(patch.alt.en === undefined ? [] : ['en']),
        ],
      },
      request: req,
    });
  });
  const dto = await getMedia(db, id);
  if (!dto) throw notFound();
  return dto;
}

// ---- Delete ----------------------------------------------------------------------------------

/**
 * Deletes the asset (variants and translations cascade). Records that reference it block the
 * delete (409 `in-use`). Files go after the commit, best effort; a later sweep removes orphans.
 */
export async function deleteMedia(
  db: Db,
  store: MediaStore,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
): Promise<void> {
  let keys: string[];
  try {
    keys = await db.transaction(async (tx) => {
      const [asset] = await tx.select().from(mediaAssets).where(eq(mediaAssets.id, id)).for('update');
      if (!asset) throw notFound();
      const variants = await tx.select().from(mediaVariants).where(eq(mediaVariants.assetId, id));
      await tx.delete(mediaAssets).where(eq(mediaAssets.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'media.write',
        action: 'media.delete',
        entityType: 'media',
        entityId: id,
        before: {
          bytes: asset.bytes,
          mime: asset.mime,
          width: asset.width,
          height: asset.height,
          sha256: hex(asset.sha256),
          variants: variants.length,
        },
        request: req,
      });
      return variants.map((v) => v.storageKey);
    });
  } catch (error) {
    if (isReferenced(error)) throw inUse();
    throw error;
  }
  await store.removeKeys(keys);
}
