import 'server-only';
import { asc, eq, inArray } from 'drizzle-orm';
import { navItemTranslations, navItems, navMenus } from '@/db/schema';
import type {
  AdminNavItemBody,
  AdminNavItemView,
  AdminNavLeafBody,
  AdminNavigationPutBody,
  AdminNavigationView,
} from '@/contracts/content';
import { writeAudit } from '../audit';
import { CONTENT_TAGS } from '../content';
import type { Db } from '../context';
import { AppError, sanitizeText } from '../shared';
import { invalidateAfter, mapViolation, notFound, type ContentActor } from './common';

type MenuKey = 'header' | 'footer';
type ItemRow = typeof navItems.$inferSelect;

const targetMissing = (pointer: string) =>
  new AppError('validation', 'Request validation failed.', [
    { pointer, code: 'not_found', message: 'The target page or category does not exist.' },
  ]);

export async function getNavigation(db: Db): Promise<AdminNavigationView> {
  const menus = await db.select().from(navMenus);
  const items = await db.select().from(navItems).orderBy(asc(navItems.position), asc(navItems.id));
  const labels = items.length
    ? await db
        .select()
        .from(navItemTranslations)
        .where(
          inArray(
            navItemTranslations.itemId,
            items.map((i) => i.id),
          ),
        )
    : [];
  const view = (row: ItemRow): AdminNavItemView => {
    const mine = labels.filter((l) => l.itemId === row.id);
    const az = mine.find((l) => l.locale === 'az')?.label;
    const en = mine.find((l) => l.locale === 'en')?.label;
    return {
      id: row.id,
      kind: row.kind as AdminNavItemView['kind'],
      pageId: row.targetPageId,
      categoryId: row.targetCategoryId,
      url: row.url,
      status: row.status as AdminNavItemView['status'],
      labels: { ...(az === undefined ? {} : { az }), ...(en === undefined ? {} : { en }) },
      children: items.filter((c) => c.parentId === row.id).map(view),
    };
  };
  const menu = (key: MenuKey): AdminNavItemView[] => {
    const m = menus.find((x) => x.key === key);
    return m ? items.filter((i) => i.menuId === m.id && i.parentId === null).map(view) : [];
  };
  return { header: menu('header'), footer: menu('footer') };
}

function itemValues(menuId: string, body: AdminNavLeafBody | AdminNavItemBody, position: number) {
  return {
    menuId,
    position,
    kind: body.kind,
    targetPageId: body.kind === 'page' ? body.pageId : null,
    targetCategoryId: body.kind === 'category' ? body.categoryId : null,
    url: body.kind === 'url' ? body.url : null,
    status: body.status,
  };
}

function labelRows(itemId: string, labels: { az: string; en?: string | undefined }) {
  const rows = [{ itemId, locale: 'az', label: sanitizeText(labels.az).trim() }];
  if (labels.en !== undefined)
    rows.push({ itemId, locale: 'en', label: sanitizeText(labels.en).trim() });
  return rows;
}

const count = (items: readonly AdminNavItemBody[]) =>
  items.reduce((n, i) => n + 1 + i.children.length, 0);

/**
 * Replaces the whole content of the given menus (the editor sends the tree it sees). One level of
 * children: the schema has no deeper key, and the `nav_items_tree_guard` trigger enforces it again.
 */
export async function putNavigation(
  db: Db,
  actor: ContentActor,
  body: AdminNavigationPutBody,
): Promise<AdminNavigationView> {
  try {
    await db.transaction(async (tx) => {
      for (const key of ['header', 'footer'] as const) {
        const tree = body[key];
        if (tree === undefined) continue;
        const [menu] = await tx.select().from(navMenus).where(eq(navMenus.key, key)).for('update');
        if (!menu) throw notFound();
        const beforeCount = (
          await tx.select({ id: navItems.id }).from(navItems).where(eq(navItems.menuId, menu.id))
        ).length;
        await tx.delete(navItems).where(eq(navItems.menuId, menu.id));
        if (tree.length > 0) {
          const parents = await tx
            .insert(navItems)
            .values(tree.map((item, index) => itemValues(menu.id, item, index)))
            .returning({ id: navItems.id });
          const labels = parents.flatMap((p, index) =>
            labelRows(p.id, (tree[index] as AdminNavItemBody).labels),
          );
          const childRows = parents.flatMap((p, index) =>
            (tree[index] as AdminNavItemBody).children.map((child, pos) => ({
              child,
              values: { ...itemValues(menu.id, child, pos), parentId: p.id },
            })),
          );
          if (childRows.length > 0) {
            const inserted = await tx
              .insert(navItems)
              .values(childRows.map((c) => c.values))
              .returning({ id: navItems.id });
            inserted.forEach((row, index) => {
              labels.push(
                ...labelRows(
                  row.id,
                  (childRows[index] as { child: AdminNavLeafBody }).child.labels,
                ),
              );
            });
          }
          await tx.insert(navItemTranslations).values(labels);
        }
        await tx.update(navMenus).set({ updatedAt: actor.now }).where(eq(navMenus.id, menu.id));
        await writeAudit(tx, {
          actor: { type: 'staff', id: actor.staffId },
          permission: 'content.write',
          action: 'content.navigation.replace',
          entityType: 'nav_menu',
          entityId: menu.id,
          before: { menu: key, items: beforeCount },
          after: { menu: key, items: count(tree) },
          request: actor.request,
        });
      }
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapViolation(error, { foreignKey: targetMissing('/') });
  }
  await invalidateAfter(actor, [CONTENT_TAGS.navigation]);
  return getNavigation(db);
}
