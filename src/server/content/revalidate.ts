import 'server-only';

/** Cache tags of the public content reads. Storefront fetches carry them; mutations invalidate them. */
export const CONTENT_TAGS = {
  page: (slug: string) => `content:page:${slug}`,
  pages: 'content:pages',
  home: 'content:home',
  navigation: 'content:navigation',
  settings: 'content:settings',
} as const;

export type Invalidate = (tags: readonly string[]) => Promise<void> | void;

/**
 * Default invalidation: `revalidateTag` from Next. It only works inside a Next request, and a
 * failure must never undo a change that already committed, so errors are swallowed here (the
 * tags expire on their own TTL).
 */
export const nextInvalidate: Invalidate = async (tags) => {
  try {
    const { revalidateTag } = await import('next/cache');
    for (const tag of new Set(tags)) revalidateTag(tag, 'max');
  } catch {
    // Outside a Next runtime (scripts, tests) there is nothing to invalidate.
  }
};
