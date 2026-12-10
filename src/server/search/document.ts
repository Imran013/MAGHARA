import 'server-only';
import type { Locale } from '@/contracts/locales';
import { normalizeSearchText } from '../shared';

/**
 * Search columns of a translated catalog entity (ADR-007, repo-structure rule 6: only `search/`
 * derives them). M2 writes `search_name` only; M3 extends this with `search_text` and the reindex job.
 */
export function buildSearchDocument(input: { locale: Locale; name: string }): {
  searchName: string;
} {
  return { searchName: normalizeSearchText(input.name, input.locale) };
}
