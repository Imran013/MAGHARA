// Category tree helpers (MG-137). Pure: operate on the public `GET /categories` tree.
import type { PublicCategoryNode } from '@/contracts/catalog-public';

/** Nodes from the root to the one addressed by `slugs`, or null when any step does not exist. */
export function resolvePath(
  items: readonly PublicCategoryNode[],
  slugs: readonly string[],
): PublicCategoryNode[] | null {
  const out: PublicCategoryNode[] = [];
  let level = items;
  for (const slug of slugs) {
    const hit = level.find((n) => n.slug === slug);
    if (!hit) return null;
    out.push(hit);
    level = hit.children;
  }
  return out;
}

/** Root-to-node path of a category id, or null. Used to find the other locale's URL. */
export function pathById(
  items: readonly PublicCategoryNode[],
  id: string,
): PublicCategoryNode[] | null {
  for (const n of items) {
    if (n.id === id) return [n];
    const below = pathById(n.children, id);
    if (below) return [n, ...below];
  }
  return null;
}

/** `/kataloq` + `a/b` segments, each encoded. */
export function joinPath(base: string, slugs: readonly string[]): string {
  return slugs.length === 0 ? base : `${base}/${slugs.map(encodeURIComponent).join('/')}`;
}
