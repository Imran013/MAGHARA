import 'server-only';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { contentPages, contentPageTranslations } from '@/db/schema';
import type {
  AdminPageCreateBody,
  AdminPageListItem,
  AdminPageListQuery,
  AdminPageTranslationBody,
  AdminPageTranslationView,
  AdminPageUpdateBody,
  AdminPageView,
} from '@/contracts/content';
import { isLocale, type Locale } from '@/contracts/locales';
import { writeAudit } from '../audit';
import { CONTENT_TAGS } from '../content';
import type { Db } from '../context';
import { AppError, escapeLike, sanitizeText, slugifyAz } from '../shared';
import {
  invalid,
  invalidateAfter,
  mapViolation,
  notFound,
  versionMismatch,
  type ContentActor,
} from './common';

type PageRow = typeof contentPages.$inferSelect;
type TrRow = typeof contentPageTranslations.$inferSelect;

const slugTaken = (locale: Locale) =>
  new AppError('conflict', 'This slug is already used by another page.', [
    {
      pointer: `/translations/${locale}/slug`,
      code: 'slug_taken',
      message: 'Slug already in use for this language.',
    },
  ]);

const trView = (t: TrRow): AdminPageTranslationView => ({
  slug: t.slug,
  title: t.title,
  bodyMarkdown: t.bodyMarkdown,
  seoTitle: t.seoTitle,
  seoDescription: t.seoDescription,
  noindex: t.noindex,
});

function toView(page: PageRow, trs: readonly TrRow[]): AdminPageView {
  const translations: AdminPageView['translations'] = {};
  for (const t of trs) {
    if (t.locale === 'az') translations.az = trView(t);
    else if (t.locale === 'en') translations.en = trView(t);
  }
  return {
    id: page.id,
    key: page.key,
    status: page.status as AdminPageView['status'],
    publishedAt: page.publishedAt?.toISOString() ?? null,
    version: page.version,
    translations,
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString(),
  };
}

const snapshot = (page: PageRow, trs: readonly TrRow[]) => ({
  key: page.key,
  status: page.status,
  version: page.version,
  slugs: Object.fromEntries(trs.map((t) => [t.locale, t.slug])),
  titles: Object.fromEntries(trs.map((t) => [t.locale, t.title])),
});

async function loadTrs(db: Db, id: string): Promise<TrRow[]> {
  return db.select().from(contentPageTranslations).where(eq(contentPageTranslations.pageId, id));
}

export async function listPages(
  db: Db,
  query: AdminPageListQuery,
): Promise<{ items: AdminPageListItem[]; limit: number; offset: number; hasMore: boolean }> {
  const limit = query.limit ?? 50;
  const offset = query.offset ?? 0;
  const like = query.q === undefined ? undefined : `%${escapeLike(query.q)}%`;
  const matching =
    like === undefined
      ? undefined
      : sql`${contentPages.id} IN (SELECT page_id FROM content_page_translations WHERE title ILIKE ${like} OR slug ILIKE ${like})`;
  const rows = await db
    .select()
    .from(contentPages)
    .where(and(query.status ? eq(contentPages.status, query.status) : undefined, matching))
    .orderBy(desc(contentPages.updatedAt), desc(contentPages.id))
    .limit(limit + 1)
    .offset(offset);
  const page = rows.slice(0, limit);
  const trs = page.length
    ? await db
        .select()
        .from(contentPageTranslations)
        .where(
          inArray(
            contentPageTranslations.pageId,
            page.map((p) => p.id),
          ),
        )
    : [];
  const items = page.map((p): AdminPageListItem => {
    const mine = trs.filter((t) => t.pageId === p.id);
    const az = mine.find((t) => t.locale === 'az');
    return {
      id: p.id,
      key: p.key,
      status: p.status as AdminPageListItem['status'],
      title: az?.title ?? null,
      slug: az?.slug ?? null,
      locales: mine.flatMap((t) => (isLocale(t.locale) ? [t.locale] : [])),
      publishedAt: p.publishedAt?.toISOString() ?? null,
      version: p.version,
      updatedAt: p.updatedAt.toISOString(),
    };
  });
  return { items, limit, offset, hasMore: rows.length > limit };
}

export async function getPage(db: Db, id: string): Promise<AdminPageView> {
  const [row] = await db.select().from(contentPages).where(eq(contentPages.id, id));
  if (!row) throw notFound();
  return toView(row, await loadTrs(db, id));
}

function resolveFields(body: AdminPageTranslationBody, fallbackSlug?: string) {
  const title = sanitizeText(body.title).trim();
  if (title === '') throw invalid('/title', 'Title is required.', 'required');
  const slug = body.slug ?? fallbackSlug ?? slugifyAz(title, { fallback: 'sehife' });
  return {
    slug,
    title,
    bodyMarkdown: sanitizeText(body.bodyMarkdown, { multiline: true }),
    seoTitle: body.seoTitle === null ? null : sanitizeText(body.seoTitle).trim(),
    seoDescription: body.seoDescription === null ? null : sanitizeText(body.seoDescription).trim(),
    noindex: body.noindex,
  };
}

async function assertSlugFree(tx: Db, locale: Locale, slug: string, pageId: string | null) {
  const [hit] = await tx
    .select({ pageId: contentPageTranslations.pageId })
    .from(contentPageTranslations)
    .where(
      and(
        eq(contentPageTranslations.locale, locale),
        eq(contentPageTranslations.slug, slug),
        pageId === null ? undefined : ne(contentPageTranslations.pageId, pageId),
      ),
    );
  if (hit) throw slugTaken(locale);
}

export async function createPage(
  db: Db,
  actor: ContentActor,
  body: AdminPageCreateBody,
): Promise<AdminPageView> {
  const entries = (['az', 'en'] as const).flatMap((locale) => {
    const t = body.translations[locale];
    return t ? [[locale, resolveFields(t)] as const] : [];
  });
  try {
    const view = await db.transaction(async (tx) => {
      for (const [locale, f] of entries) await assertSlugFree(tx, locale, f.slug, null);
      const [page] = await tx
        .insert(contentPages)
        .values({
          status: 'draft',
          createdByStaffId: actor.staffId,
          updatedByStaffId: actor.staffId,
          createdAt: actor.now,
          updatedAt: actor.now,
        })
        .returning();
      if (!page) throw new Error('page insert returned no row');
      const trs = await tx
        .insert(contentPageTranslations)
        .values(entries.map(([locale, f]) => ({ pageId: page.id, locale, ...f })))
        .returning();
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.staffId },
        permission: 'content.write',
        action: 'content.page.create',
        entityType: 'content_page',
        entityId: page.id,
        after: snapshot(page, trs),
        request: actor.request,
      });
      return toView(page, trs);
    });
    await invalidateAfter(actor, [CONTENT_TAGS.pages]);
    return view;
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapViolation(error, { unique: slugTaken('az') });
  }
}

async function lock(tx: Db, id: string, version: number): Promise<PageRow> {
  const [row] = await tx.select().from(contentPages).where(eq(contentPages.id, id)).for('update');
  if (!row) throw notFound();
  if (row.version !== version) throw versionMismatch('page');
  return row;
}

export async function updatePage(
  db: Db,
  actor: ContentActor,
  id: string,
  body: AdminPageUpdateBody,
): Promise<AdminPageView> {
  const { az, en } = body.translations;
  if (az === undefined && en === undefined) {
    throw invalid('/translations', 'Provide at least one translation change.', 'required');
  }
  try {
    const { view, tags } = await db.transaction(async (tx) => {
      const cur = await lock(tx, id, body.version);
      const before = await loadTrs(tx, id);
      const existing = (l: Locale) => before.find((t) => t.locale === l);

      const changes: [Locale, ReturnType<typeof resolveFields> | null][] = [];
      if (az !== undefined) changes.push(['az', resolveFields(az, existing('az')?.slug)]);
      if (en !== undefined)
        changes.push(['en', en === null ? null : resolveFields(en, existing('en')?.slug)]);
      for (const [locale, f] of changes) {
        if (f) await assertSlugFree(tx, locale, f.slug, id);
      }
      for (const [locale, f] of changes) {
        if (f === null) {
          await tx
            .delete(contentPageTranslations)
            .where(
              and(
                eq(contentPageTranslations.pageId, id),
                eq(contentPageTranslations.locale, locale),
              ),
            );
        } else {
          await tx
            .insert(contentPageTranslations)
            .values({ pageId: id, locale, ...f })
            .onConflictDoUpdate({
              target: [contentPageTranslations.pageId, contentPageTranslations.locale],
              set: f,
            });
        }
      }
      const [row] = await tx
        .update(contentPages)
        .set({ version: cur.version + 1, updatedByStaffId: actor.staffId, updatedAt: actor.now })
        .where(eq(contentPages.id, id))
        .returning();
      if (!row) throw notFound();
      const after = await loadTrs(tx, id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.staffId },
        permission: 'content.write',
        action: 'content.page.update',
        entityType: 'content_page',
        entityId: id,
        before: snapshot(cur, before),
        after: snapshot(row, after),
        request: actor.request,
      });
      return {
        view: toView(row, after),
        tags: [...before, ...after].map((t) => CONTENT_TAGS.page(t.slug)),
      };
    });
    await invalidateAfter(actor, [CONTENT_TAGS.pages, CONTENT_TAGS.navigation, ...tags]);
    return view;
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapViolation(error, { unique: slugTaken('az') });
  }
}

/** Publish (`published`) or take back to draft (`draft`). */
export async function setPageStatus(
  db: Db,
  actor: ContentActor,
  id: string,
  version: number,
  status: 'published' | 'draft',
): Promise<AdminPageView> {
  const { view, tags } = await db.transaction(async (tx) => {
    const cur = await lock(tx, id, version);
    if (cur.status === status) {
      throw new AppError('invalid-state-transition', `The page is already ${status}.`);
    }
    if (status === 'published') {
      const trs = await loadTrs(tx, id);
      if (!trs.some((t) => t.locale === 'az')) {
        throw new AppError(
          'invalid-state-transition',
          'A page needs an az translation to publish.',
        );
      }
    }
    const [row] = await tx
      .update(contentPages)
      .set({
        status,
        publishedAt: status === 'published' ? actor.now : null,
        version: cur.version + 1,
        updatedByStaffId: actor.staffId,
        updatedAt: actor.now,
      })
      .where(eq(contentPages.id, id))
      .returning();
    if (!row) throw notFound();
    const trs = await loadTrs(tx, id);
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.staffId },
      permission: 'content.write',
      action: status === 'published' ? 'content.page.publish' : 'content.page.unpublish',
      entityType: 'content_page',
      entityId: id,
      before: snapshot(cur, trs),
      after: snapshot(row, trs),
      request: actor.request,
    });
    return { view: toView(row, trs), tags: trs.map((t) => CONTENT_TAGS.page(t.slug)) };
  });
  await invalidateAfter(actor, [CONTENT_TAGS.pages, CONTENT_TAGS.navigation, ...tags]);
  return view;
}

/** Custom pages only. The six seeded pages (`key` set) are edited, never removed. */
export async function deletePage(db: Db, actor: ContentActor, id: string): Promise<void> {
  try {
    const tags = await db.transaction(async (tx) => {
      const [cur] = await tx
        .select()
        .from(contentPages)
        .where(eq(contentPages.id, id))
        .for('update');
      if (!cur) throw notFound();
      if (cur.key !== null) {
        throw new AppError('invalid-state-transition', 'A built-in page cannot be deleted.');
      }
      const trs = await loadTrs(tx, id);
      await tx.delete(contentPages).where(eq(contentPages.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.staffId },
        permission: 'content.write',
        action: 'content.page.delete',
        entityType: 'content_page',
        entityId: id,
        before: snapshot(cur, trs),
        request: actor.request,
      });
      return trs.map((t) => CONTENT_TAGS.page(t.slug));
    });
    await invalidateAfter(actor, [CONTENT_TAGS.pages, ...tags]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapViolation(error, {
      foreignKey: new AppError(
        'conflict',
        'The page is used by a navigation item; remove it there first.',
      ),
    });
  }
}
