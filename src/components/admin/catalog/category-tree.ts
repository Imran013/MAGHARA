// Pure helpers for the category tree (docs/design/admin-catalog.md section 2): building the tree from
// the flat API list, the parent select (excluding the subtree), filtering and the order request body.
import type { CategoryDto, CategoryOrderBody } from '@/contracts/catalog-taxonomy';

export interface CategoryNode {
  category: CategoryDto;
  depth: number;
  children: CategoryNode[];
}

/** Display name: the Azerbaijani name, falling back to the English one or the id. */
export function categoryName(category: CategoryDto): string {
  return category.translations.az?.name ?? category.translations.en?.name ?? category.id;
}

function bySiblingOrder(a: CategoryDto, b: CategoryDto): number {
  return a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Builds the forest. Siblings sort by `position`. A category whose parent is missing from the list is
 * treated as a root so nothing silently disappears.
 */
export function buildTree(categories: readonly CategoryDto[]): CategoryNode[] {
  const ids = new Set(categories.map((c) => c.id));
  const byParent = new Map<string | null, CategoryDto[]>();
  for (const category of categories) {
    const key = category.parentId !== null && ids.has(category.parentId) ? category.parentId : null;
    byParent.set(key, [...(byParent.get(key) ?? []), category]);
  }
  const build = (parentId: string | null, depth: number): CategoryNode[] =>
    (byParent.get(parentId) ?? []).sort(bySiblingOrder).map((category) => ({
      category,
      depth,
      children: build(category.id, depth + 1),
    }));
  return build(null, 0);
}

/** Every node in document order (parents before children). */
export function flattenTree(nodes: readonly CategoryNode[]): CategoryNode[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children)]);
}

/** Ids of `id` and all its descendants. */
export function subtreeIds(categories: readonly CategoryDto[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const category of categories) {
    if (category.parentId !== null) {
      children.set(category.parentId, [...(children.get(category.parentId) ?? []), category.id]);
    }
  }
  const out = new Set<string>([id]);
  const queue = [id];
  while (queue.length > 0) {
    for (const child of children.get(queue.shift() as string) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        queue.push(child);
      }
    }
  }
  return out;
}

export interface ParentOption {
  id: string;
  depth: number;
  name: string;
}

/** Options for the "Üst kateqoriya" select: the tree in order, minus the edited category's subtree. */
export function parentOptions(
  categories: readonly CategoryDto[],
  editingId: string | null,
): ParentOption[] {
  const excluded = editingId === null ? new Set<string>() : subtreeIds(categories, editingId);
  return flattenTree(buildTree(categories))
    .filter((node) => !excluded.has(node.category.id))
    .map((node) => ({
      id: node.category.id,
      depth: node.depth,
      name: categoryName(node.category),
    }));
}

export type RestrictionLabel = 'direct' | 'inherited' | null;

/**
 * Age-restriction chip: `direct` when the category carries the flag, `inherited` when it is
 * restricted only through an ancestor, null when not restricted at all.
 */
export function restrictionLabel(category: CategoryDto): RestrictionLabel {
  if (category.ageRestricted) return 'direct';
  return category.effective.isRestricted ? 'inherited' : null;
}

/** Ids whose name matches `query` plus all their ancestors (so the match is reachable). */
export function filterTree(
  categories: readonly CategoryDto[],
  query: string,
): { visible: Set<string>; matches: number } {
  const needle = query.trim().toLocaleLowerCase('az');
  const visible = new Set<string>();
  if (needle === '') return { visible, matches: 0 };
  const byId = new Map(categories.map((c) => [c.id, c]));
  let matches = 0;
  for (const category of categories) {
    const names = [category.translations.az?.name, category.translations.en?.name];
    if (!names.some((n) => n?.toLocaleLowerCase('az').includes(needle))) continue;
    matches += 1;
    let cursor: CategoryDto | undefined = category;
    while (cursor && !visible.has(cursor.id)) {
      visible.add(cursor.id);
      cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
    }
  }
  return { visible, matches };
}

/** Default expansion: every root that has children is open (one level). */
export function defaultExpanded(roots: readonly CategoryNode[]): Set<string> {
  return new Set(roots.filter((n) => n.children.length > 0).map((n) => n.category.id));
}

/** Body of `PUT /admin/categories/order`: the whole sibling group in `orderedIds` order. */
export function orderBody(
  categories: readonly CategoryDto[],
  parentId: string | null,
  orderedIds: readonly string[],
): CategoryOrderBody | null {
  const siblings = categories.filter((c) => c.parentId === parentId);
  const byId = new Map(siblings.map((c) => [c.id, c]));
  if (orderedIds.length === 0 || orderedIds.length !== siblings.length) return null;
  if (new Set(orderedIds).size !== orderedIds.length) return null;
  const items: { id: string; version: number }[] = [];
  for (const id of orderedIds) {
    const category = byId.get(id);
    if (!category) return null;
    items.push({ id, version: category.version });
  }
  return { parentId, items };
}
