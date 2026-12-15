// Pure helpers for the options list (docs/design/admin-catalog.md 4.3): ordering, the 500 limit and
// the request body of `PUT /admin/attributes/{id}/options/order`.
import type { AttributeOptionDto } from '@/contracts/catalog-attributes';

/** `optionOrderBody` accepts at most 500 ids. */
export const MAX_OPTIONS = 500;

export function atOptionLimit(count: number): boolean {
  return count >= MAX_OPTIONS;
}

/** Server order (position, then insertion) without mutating the input. */
export function sortedOptions(options: readonly AttributeOptionDto[]): AttributeOptionDto[] {
  return options
    .map((option, index) => ({ option, index }))
    .sort((a, b) => a.option.position - b.option.position || a.index - b.index)
    .map(({ option }) => option);
}

/** Display name of an option: the Azerbaijani label, falling back to the code. */
export function optionName(option: AttributeOptionDto): string {
  return option.translations.az?.label ?? option.code;
}

/**
 * Body for the order endpoint. Every saved option id exactly once; null when the staged order is not
 * a permutation of the saved ids (the list changed underneath it) or exceeds the limit.
 */
export function orderBody(
  saved: readonly AttributeOptionDto[],
  staged: readonly string[],
): { optionIds: string[] } | null {
  if (staged.length === 0 || staged.length > MAX_OPTIONS || staged.length !== saved.length) {
    return null;
  }
  const known = new Set(saved.map((o) => o.id));
  const seen = new Set(staged);
  if (seen.size !== staged.length || staged.some((id) => !known.has(id))) return null;
  return { optionIds: [...staged] };
}
