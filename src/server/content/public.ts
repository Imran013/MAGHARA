import 'server-only';
import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import {
  categories,
  categoryTranslations,
  contentPages,
  contentPageTranslations,
  homeBlocks,
  homeBlockTranslations,
  navItemTranslations,
  navItems,
  navMenus,
  siteSettings,
} from '@/db/schema';
import {
  CONTACT_DEFAULTS,
  contactSettingsSchema,
  storedBlockSchema,
  type ContactSettings,
  type PublicHomeBlock,
  type PublicHomeView,
  type PublicNavItem,
  type PublicNavTarget,
  type PublicNavigationView,
  type PublicPageView,
} from '@/contracts/content';
import { isLocale, type Locale } from '@/contracts/locales';
import type { Db } from '../context';
import { AppError } from '../shared';
import { renderMarkdown } from './markdown';

const notFound = () => new AppError('not-found', 'Not found.');
const asLocale = (value: string): Locale | null => (isLocale(value) ? value : null);

/**
 * One block as the storefront receives it, or null when the stored data is invalid. Content comes
 * from the requested locale, else from `az` (the canonical language). Invalid config is skipped by
 * the caller, never a 500 (the editor can fix it; visitors keep a working homepage).
 */
export function renderBlock(
  row: { id: string; type: string; position: number; config: unknown },
  contents: ReadonlyMap<string, unknown>,
  locale: Locale,
): PublicHomeBlock | null {
  const order: Locale[] = locale === 'az' ? ['az'] : [locale, 'az'];
  for (const contentLocale of order) {
    if (!contents.has(contentLocale)) continue;
    const parsed = storedBlockSchema.safeParse({
      type: row.type,
      config: row.config,
      content: contents.get(contentLocale),
    });
    if (!parsed.success) continue;
    const block = parsed.data;
    const content: Record<string, unknown> =
      block.type === 'rich_text'
        ? { body: renderMarkdown(block.content.bodyMarkdown) }
        : { ...block.content };
    return {
      id: row.id,
      type: block.type,
      position: row.position,
      config: { ...block.config },
      content,
      contentLocale,
    };
  }
  return null;
}

export async function loadBlockContents(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, Map<string, unknown>>> {
  const out = new Map<string, Map<string, unknown>>();
  if (ids.length === 0) return out;
  const rows = await db
    .select()
    .from(homeBlockTranslations)
    .where(inArray(homeBlockTranslations.blockId, [...ids]));
  for (const r of rows) {
    const m = out.get(r.blockId) ?? new Map<string, unknown>();
    m.set(r.locale, r.content);
    out.set(r.blockId, m);
  }
  return out;
}

export async function getPublicHome(db: Db, now: Date, locale: Locale): Promise<PublicHomeView> {
  const rows = await db
    .select()
    .from(homeBlocks)
    .where(
      and(
        eq(homeBlocks.status, 'published'),
        or(isNull(homeBlocks.startsAt), lte(homeBlocks.startsAt, now)),
        or(isNull(homeBlocks.endsAt), gt(homeBlocks.endsAt, now)),
      ),
    )
    .orderBy(asc(homeBlocks.position), asc(homeBlocks.id));
  const contents = await loadBlockContents(
    db,
    rows.map((r) => r.id),
  );
  const blocks = rows.flatMap((r) => {
    const b = renderBlock(r, contents.get(r.id) ?? new Map(), locale);
    return b ? [b] : [];
  });
  return { locale, blocks };
}

export async function getPublicPage(db: Db, slug: string, locale: Locale): Promise<PublicPageView> {
  const [row] = await db
    .select({ page: contentPages, tr: contentPageTranslations })
    .from(contentPageTranslations)
    .innerJoin(contentPages, eq(contentPages.id, contentPageTranslations.pageId))
    .where(
      and(
        eq(contentPageTranslations.locale, locale),
        eq(contentPageTranslations.slug, slug),
        eq(contentPages.status, 'published'),
      ),
    );
  if (!row?.page.publishedAt) throw notFound();
  const all = await db
    .select({ locale: contentPageTranslations.locale, slug: contentPageTranslations.slug })
    .from(contentPageTranslations)
    .where(eq(contentPageTranslations.pageId, row.page.id));
  return {
    slug: row.tr.slug,
    locale,
    title: row.tr.title,
    body: renderMarkdown(row.tr.bodyMarkdown),
    seoTitle: row.tr.seoTitle,
    seoDescription: row.tr.seoDescription,
    noindex: row.tr.noindex,
    publishedAt: row.page.publishedAt.toISOString(),
    alternates: all.flatMap((a) => {
      const l = asLocale(a.locale);
      return l && l !== locale ? [{ locale: l, slug: a.slug }] : [];
    }),
  };
}

interface SlugRow {
  id: string;
  locale: string;
  slug: string;
}

/** Slug in the requested locale, else `az`. */
function pickSlugs(ids: readonly string[], rows: readonly SlugRow[], locale: Locale) {
  const out = new Map<string, string>();
  for (const id of new Set(ids)) {
    const mine = rows.filter((r) => r.id === id);
    const slug = (mine.find((r) => r.locale === locale) ?? mine.find((r) => r.locale === 'az'))
      ?.slug;
    if (slug) out.set(id, slug);
  }
  return out;
}

export async function getPublicNavigation(db: Db, locale: Locale): Promise<PublicNavigationView> {
  const menus = await db.select().from(navMenus);
  const items = await db
    .select()
    .from(navItems)
    .where(eq(navItems.status, 'published'))
    .orderBy(asc(navItems.position), asc(navItems.id));
  const itemIds = items.map((i) => i.id);
  const labels = itemIds.length
    ? await db
        .select()
        .from(navItemTranslations)
        .where(inArray(navItemTranslations.itemId, itemIds))
    : [];
  const labelOf = (id: string): string | null => {
    const mine = labels.filter((l) => l.itemId === id);
    return (
      mine.find((l) => l.locale === locale)?.label ??
      mine.find((l) => l.locale === 'az')?.label ??
      null
    );
  };

  const pageIds = items.flatMap((i) => (i.targetPageId ? [i.targetPageId] : []));
  const catIds = items.flatMap((i) => (i.targetCategoryId ? [i.targetCategoryId] : []));
  const pageRows = pageIds.length
    ? await db
        .select({
          id: contentPages.id,
          locale: contentPageTranslations.locale,
          slug: contentPageTranslations.slug,
        })
        .from(contentPages)
        .innerJoin(contentPageTranslations, eq(contentPageTranslations.pageId, contentPages.id))
        .where(and(inArray(contentPages.id, pageIds), eq(contentPages.status, 'published')))
    : [];
  const catRows = catIds.length
    ? await db
        .select({
          id: categories.id,
          locale: categoryTranslations.locale,
          slug: categoryTranslations.slug,
        })
        .from(categories)
        .innerJoin(categoryTranslations, eq(categoryTranslations.categoryId, categories.id))
        .where(and(inArray(categories.id, catIds), eq(categories.status, 'published')))
    : [];
  const pageSlugs = pickSlugs(pageIds, pageRows, locale);
  const catSlugs = pickSlugs(catIds, catRows, locale);

  const build = (row: (typeof items)[number]): PublicNavItem | null => {
    const label = labelOf(row.id);
    let target: PublicNavTarget | null = null;
    if (row.kind === 'page' && row.targetPageId) {
      const slug = pageSlugs.get(row.targetPageId);
      if (slug) target = { kind: 'page', slug };
    } else if (row.kind === 'category' && row.targetCategoryId) {
      const slug = catSlugs.get(row.targetCategoryId);
      if (slug) target = { kind: 'category', slug };
    } else if (row.kind === 'url' && row.url) {
      target = { kind: 'url', url: row.url };
    }
    if (!label || !target) return null;
    return {
      id: row.id,
      label,
      target,
      children: items
        .filter((c) => c.parentId === row.id)
        .flatMap((c) => {
          const built = build(c);
          return built ? [built] : [];
        }),
    };
  };

  const menu = (key: 'header' | 'footer'): PublicNavItem[] => {
    const menuRow = menus.find((m) => m.key === key);
    if (!menuRow) return [];
    return items
      .filter((i) => i.menuId === menuRow.id && i.parentId === null)
      .flatMap((i) => {
        const built = build(i);
        return built ? [built] : [];
      });
  };
  return { locale, menus: { header: menu('header'), footer: menu('footer') } };
}

/** Stored contact settings merged over the `[DEMO]` defaults; a corrupt stored value falls back. */
export async function readContactSettings(
  db: Db,
): Promise<{ value: ContactSettings; updatedAt: Date | null }> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, 'contact'));
  if (!row) return { value: CONTACT_DEFAULTS, updatedAt: null };
  const parsed = contactSettingsSchema.safeParse({
    ...CONTACT_DEFAULTS,
    ...(row.value as Record<string, unknown>),
  });
  return { value: parsed.success ? parsed.data : CONTACT_DEFAULTS, updatedAt: row.updatedAt };
}

export async function getPublicContact(db: Db): Promise<ContactSettings> {
  return (await readContactSettings(db)).value;
}
