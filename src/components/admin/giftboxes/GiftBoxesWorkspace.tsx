'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { PRODUCT_STATUSES } from '@/contracts/catalog-products';
import type { GiftBoxListItemDto } from '@/lib/giftboxes/contract';
import { adminFetch, type AdminFailure, type AdminResult } from '../admin-api';
import { buildSearch, cleanSearch } from '../admin-query';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatPriceRange } from '../catalog/money';
import { mergePage } from '../catalog/products-query';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { giftBoxesListPath, type GiftBoxesPage } from './giftboxes-api';
import styles from '../Admin.module.css';
import local from '../catalog/Products.module.css';

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

interface MorePages {
  base: AdminResult<GiftBoxesPage>;
  items: GiftBoxListItemDto[];
  nextCursor: string | null;
}

/** Gift box list (`/admin/hediyye-qutulari`). Filters live in the URL; paging is a button, never infinite scroll. */
export function GiftBoxesWorkspace({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const q = cleanSearch(params.get('q') ?? '');
  const statusParam = params.get('status');
  const status = PRODUCT_STATUSES.find((s) => s === statusParam) ?? null;
  const list = useAdminQuery<GiftBoxesPage>(giftBoxesListPath({ q, status }));

  const [search, setSearch] = useState(q);
  const [syncedQ, setSyncedQ] = useState(q);
  if (syncedQ !== q) {
    setSyncedQ(q);
    setSearch(q);
  }
  const timer = useRef<number | null>(null);
  const [more, setMore] = useState<MorePages | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreFailure, setMoreFailure] = useState<AdminFailure | null>(null);
  const [note, setNote] = useState(() => (params.get('deleted') === '1' ? t('deletedNote') : ''));

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    const live = new URLSearchParams(window.location.search);
    if (live.get('deleted') !== '1') return;
    document.getElementById('boxes-title')?.focus();
    router.replace(`${pathname}${buildSearch(live, { deleted: null })}`, { scroll: false });
  }, [pathname, router]);

  const first = list.result?.ok ? list.result.data : null;
  const extra = more !== null && more.base === list.result ? more : null;
  const items = first ? (extra ? extra.items : first.items) : null;
  const nextCursor = first ? (extra ? extra.nextCursor : first.nextCursor) : null;

  function go(updates: Record<string, string | null>) {
    const live = new URLSearchParams(window.location.search);
    router.push(`${pathname}${buildSearch(live, updates)}`, { scroll: false });
  }
  function applySearch(value: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setNote('');
    go({ q: cleanSearch(value) || null });
  }
  function onSearchChange(value: string) {
    setSearch(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => applySearch(value), 300);
  }
  function clearAll() {
    setSearch('');
    setNote('');
    go({ q: null, status: null });
  }

  async function loadMore() {
    if (first === null || items === null || nextCursor === null || moreBusy) return;
    setMoreBusy(true);
    setMoreFailure(null);
    const sep = giftBoxesListPath({ q, status }).includes('?') ? '&' : '?';
    const result = await adminFetch<GiftBoxesPage>(
      'GET',
      `${giftBoxesListPath({ q, status })}${sep}cursor=${encodeURIComponent(nextCursor)}`,
    );
    setMoreBusy(false);
    if (!result.ok) {
      setMoreFailure(result);
      return;
    }
    const merged = mergePage({ items, nextCursor }, result.data);
    if (list.result !== null) {
      setMore({
        base: list.result as AdminResult<GiftBoxesPage>,
        items: merged.items,
        nextCursor: merged.nextCursor,
      });
    }
    setNote(t('loadedRows', { count: merged.added }));
  }

  const filtered = q !== '' || status !== null;

  return (
    <section className={styles.page} aria-labelledby="boxes-title">
      <div className={styles.header}>
        <h1 tabIndex={-1} id="boxes-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite && (
          <Link
            href="/admin/hediyye-qutulari/yeni"
            className={`${styles.button} ${styles.primary}`}
          >
            {t('newBox')}
          </Link>
        )}
      </div>

      <div className={styles.toolbar}>
        <form
          role="search"
          className={styles.field}
          onSubmit={(ev) => {
            ev.preventDefault();
            applySearch(search);
          }}
        >
          <label className={styles.label} htmlFor="boxes-search">
            {t('searchLabel')}
          </label>
          <input
            id="boxes-search"
            type="search"
            className={styles.input}
            value={search}
            maxLength={100}
            autoComplete="off"
            onChange={(ev) => onSearchChange(ev.target.value)}
          />
        </form>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="boxes-status">
            {t('statusLabel')}
          </label>
          <select
            id="boxes-status"
            className={styles.select}
            value={status ?? ''}
            onChange={(ev) => {
              setNote('');
              go({ status: ev.target.value || null });
            }}
          >
            <option value="">{t('statusAll')}</option>
            {PRODUCT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(STATUS_KEY[s])}
              </option>
            ))}
          </select>
        </div>
        {(filtered || search !== '') && (
          <button type="button" className={styles.button} onClick={clearAll}>
            {c('clear')}
          </button>
        )}
      </div>

      <p
        role="status"
        className={note !== '' ? styles.notice : items ? styles.hint : styles.srOnly}
      >
        {note ||
          (items ? t(nextCursor === null ? 'count' : 'countMore', { count: items.length }) : '')}
      </p>

      {list.result === null && <LoadingRows rows={6} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}

      {items && items.length === 0 && (
        <div className={styles.notice}>
          <p>{filtered ? t('emptySearch') : t('emptyFirst')}</p>
          {filtered ? (
            <button type="button" className={styles.button} onClick={clearAll}>
              {c('clear')}
            </button>
          ) : (
            canWrite && (
              <Link
                href="/admin/hediyye-qutulari/yeni"
                className={`${styles.button} ${styles.primary}`}
              >
                {t('newBox')}
              </Link>
            )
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
                <th scope="col">{t('colStatus')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colComponents')}
                </th>
                <th scope="col">{t('colPrice')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colAvailable')}
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  {t('colUpdated')}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((box) => (
                <tr key={box.id}>
                  <th scope="row" data-label={t('colName')} className={styles.cellName}>
                    <Link href={`/admin/hediyye-qutulari/${box.id}`} className={styles.cellLink}>
                      {box.name ?? t('unnamed')}
                    </Link>
                  </th>
                  <td data-label={t('colStatus')}>
                    <span className={styles.chip}>{t(STATUS_KEY[box.status])}</span>
                  </td>
                  <td data-label={t('colComponents')} className={styles.numeric}>
                    {box.componentCount}
                  </td>
                  <td data-label={t('colPrice')} className={local.priceCell}>
                    {formatPriceRange(box.priceFromMinor, box.priceToMinor)}
                  </td>
                  <td data-label={t('colAvailable')} className={styles.numeric}>
                    {box.availableUnits ?? '-'}
                  </td>
                  <td
                    data-label={t('colUpdated')}
                    className={`${styles.nowrap} ${styles.hideNarrow}`}
                  >
                    {formatDateTime(box.updatedAt, false)}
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
