'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProductListItemDto } from '@/contracts/catalog-products';
import { adminFetch, type AdminFailure, type AdminResult } from '../admin-api';
import { buildSearch } from '../admin-query';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { BRANDS_PATH, type BrandsPage } from './brands-api';
import { CATEGORIES_PATH, type CategoriesPage } from './categories-api';
import { formatPriceRange } from './money';
import { ProductFilters } from './ProductFilters';
import type { ProductsPage } from './products-api';
import {
  EMPTY_FILTERS,
  filterUpdates,
  hasActiveFilters,
  mergePage,
  parseProductFilters,
  productsListPath,
  type ProductFilters as Filters,
} from './products-query';
import styles from '../Admin.module.css';
import local from './Products.module.css';

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

/** Extra pages appended to one first-page result; dropped as soon as the first page reloads. */
interface MorePages {
  base: AdminResult<ProductsPage>;
  items: ProductListItemDto[];
  nextCursor: string | null;
}

/**
 * Products list (`/admin/mehsullar`). Filters live in the URL (`?q=&status=&kind=&categoryId=&brandId=
 * &missingEn=&sort=`); paging is a "Daha çox yüklə" button with the API cursor, never infinite scroll.
 */
export function ProductsWorkspace({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.catalog.products');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const paramsText = params.toString();
  const filters = useMemo(() => parseProductFilters(new URLSearchParams(paramsText)), [paramsText]);
  const list = useAdminQuery<ProductsPage>(productsListPath(filters));
  const brands = useAdminQuery<BrandsPage>(BRANDS_PATH);
  const categories = useAdminQuery<CategoriesPage>(CATEGORIES_PATH);

  const [search, setSearch] = useState(filters.q);
  const timer = useRef<number | null>(null);
  const [more, setMore] = useState<MorePages | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreFailure, setMoreFailure] = useState<AdminFailure | null>(null);
  // Arriving from a product delete (`?deleted=1`): announce it once, focus the heading, drop the param.
  const [status, setStatus] = useState(() =>
    params.get('deleted') === '1' ? t('deletedNote') : '',
  );
  const focusId = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    const live = new URLSearchParams(window.location.search);
    if (live.get('deleted') !== '1') return;
    document.getElementById('products-title')?.focus();
    router.replace(`${pathname}${buildSearch(live, { deleted: null })}`, { scroll: false });
  }, [pathname, router]);

  // Keep the search box in step with the URL (back/forward, "Filtrləri təmizlə").
  const [syncedQ, setSyncedQ] = useState(filters.q);
  if (syncedQ !== filters.q) {
    setSyncedQ(filters.q);
    setSearch(filters.q);
  }

  const first = list.result?.ok ? list.result.data : null;
  const extra = more !== null && more.base === list.result ? more : null;
  const items: readonly ProductListItemDto[] | null = first
    ? extra
      ? extra.items
      : first.items
    : null;
  const nextCursor = first ? (extra ? extra.nextCursor : first.nextCursor) : null;

  // After "Daha çox yüklə" the button may disappear (last page): put focus on the first new row.
  useEffect(() => {
    if (focusId.current === null) return;
    const el = document.querySelector<HTMLElement>(`[data-product-link="${focusId.current}"]`);
    if (el) {
      el.focus();
      focusId.current = null;
    }
  }, [items]);

  const brandNames = useMemo(() => {
    const map = new Map<string, string>();
    if (brands.result?.ok) for (const b of brands.result.data.items) map.set(b.id, b.name);
    return map;
  }, [brands.result]);

  function go(updates: Record<string, string | null>) {
    const live = new URLSearchParams(window.location.search);
    router.push(`${pathname}${buildSearch(live, updates)}`, { scroll: false });
  }

  function change(patch: Partial<Filters>) {
    setStatus('');
    go(filterUpdates(patch));
  }

  function applySearch(value: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    change({ q: value });
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => applySearch(value), 300);
  }

  function clearAll() {
    setSearch('');
    setStatus('');
    go(
      filterUpdates({
        ...EMPTY_FILTERS,
      }),
    );
  }

  async function loadMore() {
    if (first === null || items === null || nextCursor === null || moreBusy) return;
    setMoreBusy(true);
    setMoreFailure(null);
    const result = await adminFetch<ProductsPage>('GET', productsListPath(filters, nextCursor));
    setMoreBusy(false);
    if (!result.ok) {
      setMoreFailure(result);
      return;
    }
    const merged = mergePage({ items, nextCursor }, result.data);
    if (list.result !== null) {
      setMore({
        base: list.result as AdminResult<ProductsPage>,
        items: merged.items,
        nextCursor: merged.nextCursor,
      });
    }
    setStatus(t('loadedRows', { count: merged.added }));
    const firstNew = result.data.items.find((item) => !items.some((old) => old.id === item.id));
    if (merged.nextCursor === null && firstNew) focusId.current = firstNew.id;
  }

  const filtered = hasActiveFilters(filters);
  const countText = items
    ? t(nextCursor === null ? 'count' : 'countMore', { count: items.length })
    : '';

  return (
    <section className={styles.page} aria-labelledby="products-title">
      <div className={styles.header}>
        <h1 tabIndex={-1} id="products-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite && (
          <Link href="/admin/mehsullar/yeni" className={`${styles.button} ${styles.primary}`}>
            {t('newProduct')}
          </Link>
        )}
      </div>

      <ProductFilters
        filters={filters}
        search={search}
        categories={categories.result?.ok ? categories.result.data.items : []}
        brands={brands.result?.ok ? brands.result.data.items : []}
        onSearchChange={onSearchChange}
        onSearchSubmit={applySearch}
        onChange={change}
        onClear={clearAll}
      />

      <p
        role="status"
        className={status !== '' ? styles.notice : items ? styles.hint : styles.srOnly}
      >
        {status || countText}
      </p>

      {list.result === null && <LoadingRows rows={6} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}

      {items && items.length === 0 && (
        <div className={styles.notice}>
          {filtered ? (
            <>
              <p>{t('emptyFilter')}</p>
              <button type="button" className={styles.button} onClick={clearAll}>
                {t('clearFilters')}
              </button>
            </>
          ) : (
            <>
              <p className={styles.emptyTitle}>{t('emptyFirst')}</p>
              <p>{t('emptyFirstHint')}</p>
              {canWrite && (
                <Link href="/admin/mehsullar/yeni" className={`${styles.button} ${styles.primary}`}>
                  {t('newProduct')}
                </Link>
              )}
            </>
          )}
        </div>
      )}

      {items && items.length > 0 && (
        <div
          className={`${styles.scroll} ${local.scrollBox}`}
          role="region"
          aria-label={t('tableLabel')}
          tabIndex={0}
        >
          <table className={`${styles.table} ${styles.stackTable}`}>
            <caption className={styles.srOnly}>{t('tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colName')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colVariants')}
                </th>
                <th scope="col">{t('colPrice')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col" className={local.hideCard}>
                  {t('colBrand')}
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  {t('colSlug')}
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  {t('colUpdated')}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((product) => (
                <tr key={product.id}>
                  <th scope="row" data-label={t('colName')} className={styles.cellName}>
                    <div className={local.nameCell}>
                      <Link
                        href={`/admin/mehsullar/${product.id}`}
                        data-product-link={product.id}
                        className={styles.cellLink}
                      >
                        {product.name ?? t('unnamed')}
                      </Link>
                      <span className={styles.chipRow}>
                        {!product.hasEn && <span className={styles.chip}>{t('noEn')}</span>}
                        {product.kind === 'gift_box' && (
                          <span className={styles.chip}>{t('giftBox')}</span>
                        )}
                      </span>
                    </div>
                  </th>
                  <td data-label={t('colVariants')} className={styles.numeric}>
                    {product.variantCount}
                  </td>
                  <td data-label={t('colPrice')} className={local.priceCell}>
                    {formatPriceRange(product.priceFromMinor, product.priceToMinor)}
                  </td>
                  <td data-label={t('colStatus')}>
                    <span className={styles.chip}>{t(STATUS_KEY[product.status])}</span>
                  </td>
                  <td data-label={t('colBrand')} className={local.hideCard}>
                    {(product.brandId !== null && brandNames.get(product.brandId)) || '-'}
                  </td>
                  <td data-label={t('colSlug')} className={`${styles.mono} ${styles.hideNarrow}`}>
                    {product.slug ?? '-'}
                  </td>
                  <td
                    data-label={t('colUpdated')}
                    className={`${styles.nowrap} ${styles.hideNarrow}`}
                  >
                    {formatDateTime(product.updatedAt, false)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {moreFailure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={moreFailure} />
        </p>
      )}
      {nextCursor !== null && (
        <div className={local.loadMore}>
          <button
            type="button"
            className={styles.button}
            aria-disabled={moreBusy}
            onClick={loadMore}
          >
            {moreBusy ? t('loadingMore') : t('loadMore')}
          </button>
        </div>
      )}
    </section>
  );
}
