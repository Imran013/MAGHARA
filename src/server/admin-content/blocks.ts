import 'server-only';
import { and, asc, eq, sql } from 'drizzle-orm';
import { homeBlocks, homeBlockTranslations } from '@/db/schema';
import {
  storedBlockSchema,
  type AdminBlockCreateBody,
  type AdminBlockPreviewItem,
  type AdminBlockPreviewQuery,
  type AdminBlockUpdateBody,
  type AdminBlockView,
  type BlockType,
} from '@/contracts/content';
import type { Locale } from '@/contracts/locales';
import { writeAudit } from '../audit';
import { CONTENT_TAGS, loadBlockContents, renderBlock } from '../content';
import type { Db } from '../context';
import type { FieldError } from '../shared';
import { AppError, sanitizeText } from '../shared';
import { invalid, invalidateAfter, notFound, versionMismatch, type ContentActor } from './common';

type BlockRow = typeof homeBlocks.$inferSelect;

const TAGS = [CONTENT_TAGS.home];

function toView(row: BlockRow, contents: ReadonlyMap<string, unknown>): AdminBlockView {
  const translations: AdminBlockView['translations'] = {};
  const az = contents.get('az');
  const en = contents.get('en');
  if (az !== undefined) translations.az = az as Record<string, unknown>;
  if (en !== undefined) translations.en = en as Record<string, unknown>;
  return {
    id: row.id,
    type: row.type as BlockType,
    position: row.position,
    status: row.status as AdminBlockView['status'],
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    config: row.config as Record<string, unknown>,
    translations,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const snapshot = (row: BlockRow) => ({
  type: row.type,
  position: row.position,
  status: row.status,
  startsAt: row.startsAt?.toISOString() ?? null,
  endsAt: row.endsAt?.toISOString() ?? null,
  version: row.version,
});

/**
 * Validates one block for every locale it carries and returns the normalised config and content.
 * Field errors use request pointers (`/config/...`, `/translations/<locale>/...`).
 */
function validateBlock(
  type: BlockType,
  config: unknown,
  translations: ReadonlyMap<Locale, unknown>,
): { config: Record<string, unknown>; contents: Map<Locale, Record<string, unknown>> } {
  const errors: FieldError[] = [];
  const contents = new Map<Locale, Record<string, unknown>>();
  let normalisedConfig: Record<string, unknown> = {};
  for (const [locale, content] of translations) {
    const parsed = storedBlockSchema.safeParse({ type, config, content });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [head, ...rest] = issue.path.map(String);
        const tail = rest.map((p) => `/${p.replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
        if (head === 'config') {
          if (!errors.some((e) => e.pointer === `/config${tail}` && e.code === issue.code)) {
            errors.push({ pointer: `/config${tail}`, code: issue.code, message: issue.message });
          }
        } else {
          errors.push({
            pointer: `/translations/${locale}${tail}`,
            code: issue.code,
            message: issue.message,
          });
        }
      }
      continue;
    }
    normalisedConfig = { ...parsed.data.config };
    const content2: Record<string, unknown> = { ...parsed.data.content };
    if (parsed.data.type === 'rich_text') {
      content2.bodyMarkdown = sanitizeText(parsed.data.content.bodyMarkdown, { multiline: true });
    }
    contents.set(locale, content2);
  }
  if (errors.length > 0) {
    throw new AppError('validation', 'Request validation failed.', errors);
  }
  return { config: normalisedConfig, contents };
}

function checkSchedule(startsAt: Date | null, endsAt: Date | null) {
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw invalid('/endsAt', 'Must be after startsAt.');
  }
}

async function nextPosition(tx: Db): Promise<number> {
  const [r] = await tx
    .select({ max: sql<number | null>`max(${homeBlocks.position})` })
    .from(homeBlocks);
  return r?.max === null || r?.max === undefined ? 0 : r.max + 1;
}

export async function listBlocks(db: Db): Promise<{ items: AdminBlockView[] }> {
  const rows = await db
    .select()
    .from(homeBlocks)
    .orderBy(asc(homeBlocks.position), asc(homeBlocks.id));
  const contents = await loadBlockContents(
    db,
    rows.map((r) => r.id),
  );
  return { items: rows.map((r) => toView(r, contents.get(r.id) ?? new Map())) };
}

export async function getBlock(db: Db, id: string): Promise<AdminBlockView> {
  const [row] = await db.select().from(homeBlocks).where(eq(homeBlocks.id, id));
  if (!row) throw notFound();
  return toView(row, (await loadBlockContents(db, [id])).get(id) ?? new Map());
}

export async function createBlock(
  db: Db,
  actor: ContentActor,
  body: AdminBlockCreateBody,
): Promise<AdminBlockView> {
  const startsAt = body.startsAt === null ? null : new Date(body.startsAt);
  const endsAt = body.endsAt === null ? null : new Date(body.endsAt);
  checkSchedule(startsAt, endsAt);
  const translations = new Map<Locale, unknown>([['az', body.translations.az]]);
  if (body.translations.en) translations.set('en', body.translations.en);
  const checked = validateBlock(body.type, body.config, translations);
  const view = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(homeBlocks)
      .values({
        type: body.type,
        position: await nextPosition(tx),
        status: body.status,
        startsAt,
        endsAt,
        config: checked.config,
        createdByStaffId: actor.staffId,
        updatedByStaffId: actor.staffId,
        createdAt: actor.now,
        updatedAt: actor.now,
      })
      .returning();
    if (!row) throw new Error('block insert returned no row');
    await tx
      .insert(homeBlockTranslations)
      .values(
        [...checked.contents].map(([locale, content]) => ({ blockId: row.id, locale, content })),
      );
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.staffId },
      permission: 'content.write',
      action: 'content.home_block.create',
      entityType: 'home_block',
      entityId: row.id,
      after: snapshot(row),
      request: actor.request,
    });
    return toView(row, checked.contents);
  });
  await invalidateAfter(actor, TAGS);
  return view;
}

export async function updateBlock(
  db: Db,
  actor: ContentActor,
  id: string,
  body: AdminBlockUpdateBody,
): Promise<AdminBlockView> {
  const view = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(homeBlocks).where(eq(homeBlocks.id, id)).for('update');
    if (!cur) throw notFound();
    if (cur.version !== body.version) throw versionMismatch('block');
    const stored = (await loadBlockContents(tx, [id])).get(id) ?? new Map<string, unknown>();
    const merged = new Map<Locale, unknown>();
    for (const l of ['az', 'en'] as const) if (stored.has(l)) merged.set(l, stored.get(l));
    if (body.translations?.az !== undefined) merged.set('az', body.translations.az);
    if (body.translations?.en === null) merged.delete('en');
    else if (body.translations?.en !== undefined) merged.set('en', body.translations.en);

    const startsAt =
      body.startsAt === undefined
        ? cur.startsAt
        : body.startsAt === null
          ? null
          : new Date(body.startsAt);
    const endsAt =
      body.endsAt === undefined ? cur.endsAt : body.endsAt === null ? null : new Date(body.endsAt);
    checkSchedule(startsAt, endsAt);
    const checked = validateBlock(cur.type as BlockType, body.config ?? cur.config, merged);

    const [row] = await tx
      .update(homeBlocks)
      .set({
        status: body.status ?? cur.status,
        startsAt,
        endsAt,
        config: checked.config,
        version: cur.version + 1,
        updatedByStaffId: actor.staffId,
        updatedAt: actor.now,
      })
      .where(eq(homeBlocks.id, id))
      .returning();
    if (!row) throw notFound();
    for (const [locale, content] of checked.contents) {
      await tx
        .insert(homeBlockTranslations)
        .values({ blockId: id, locale, content })
        .onConflictDoUpdate({
          target: [homeBlockTranslations.blockId, homeBlockTranslations.locale],
          set: { content },
        });
    }
    if (body.translations?.en === null) {
      await tx
        .delete(homeBlockTranslations)
        .where(and(eq(homeBlockTranslations.blockId, id), eq(homeBlockTranslations.locale, 'en')));
    }
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.staffId },
      permission: 'content.write',
      action: 'content.home_block.update',
      entityType: 'home_block',
      entityId: id,
      before: snapshot(cur),
      after: snapshot(row),
      request: actor.request,
    });
    return toView(row, checked.contents);
  });
  await invalidateAfter(actor, TAGS);
  return view;
}

export async function deleteBlock(db: Db, actor: ContentActor, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(homeBlocks).where(eq(homeBlocks.id, id)).for('update');
    if (!cur) throw notFound();
    await tx.delete(homeBlocks).where(eq(homeBlocks.id, id));
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.staffId },
      permission: 'content.write',
      action: 'content.home_block.delete',
      entityType: 'home_block',
      entityId: id,
      before: snapshot(cur),
      request: actor.request,
    });
  });
  await invalidateAfter(actor, TAGS);
}

/** Sets positions 0..n-1 in the given order. `ids` must be exactly the current set of blocks. */
export async function reorderBlocks(
  db: Db,
  actor: ContentActor,
  ids: readonly string[],
): Promise<{ items: AdminBlockView[] }> {
  if (new Set(ids).size !== ids.length) throw invalid('/ids', 'Duplicate ids.', 'duplicate');
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(homeBlocks).for('update');
    const have = new Set(rows.map((r) => r.id));
    if (have.size !== ids.length || ids.some((id) => !have.has(id))) {
      throw new AppError('conflict', 'The list of blocks changed; reload and retry.');
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const moved = ids.filter((id, index) => byId.get(id)?.position !== index);
    for (const id of moved) {
      await tx
        .update(homeBlocks)
        .set({
          position: ids.indexOf(id),
          version: sql`${homeBlocks.version} + 1`,
          updatedByStaffId: actor.staffId,
          updatedAt: actor.now,
        })
        .where(eq(homeBlocks.id, id));
    }
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.staffId },
      permission: 'content.write',
      action: 'content.home_block.reorder',
      entityType: 'home_block',
      metadata: { order: [...ids], moved: moved.length },
      request: actor.request,
    });
  });
  await invalidateAfter(actor, TAGS);
  return listBlocks(db);
}

/** Every block, drafts included, as the storefront would render it at `at` (default: now). */
export async function previewBlocks(
  db: Db,
  now: Date,
  query: AdminBlockPreviewQuery,
): Promise<{ locale: Locale; at: string; items: AdminBlockPreviewItem[] }> {
  const at = query.at ? new Date(query.at) : now;
  const rows = await db
    .select()
    .from(homeBlocks)
    .orderBy(asc(homeBlocks.position), asc(homeBlocks.id));
  const contents = await loadBlockContents(
    db,
    rows.map((r) => r.id),
  );
  const items = rows.map((r): AdminBlockPreviewItem => {
    const inWindow =
      (r.startsAt === null || r.startsAt.getTime() <= at.getTime()) &&
      (r.endsAt === null || r.endsAt.getTime() > at.getTime());
    return {
      id: r.id,
      type: r.type as BlockType,
      position: r.position,
      status: r.status as AdminBlockPreviewItem['status'],
      startsAt: r.startsAt?.toISOString() ?? null,
      endsAt: r.endsAt?.toISOString() ?? null,
      visible: r.status === 'published' && inWindow,
      block: renderBlock(r, contents.get(r.id) ?? new Map(), query.locale),
    };
  });
  return { locale: query.locale, at: at.toISOString(), items };
}
