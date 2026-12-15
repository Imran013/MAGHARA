'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { InventoryItemDto } from '@/contracts/inventory-admin';
import { adminFetch, type AdminFailure, type AdminResult } from '../admin-api';
import { buildSearch, cleanSearch } from '../admin-query';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { mergePage } from '../catalog/products-query';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { AdjustDialog } from './AdjustDialog';
import { inventoryListPath, type InventoryPage } from './inventory-api';
import { MovementsDrawer } from './MovementsDrawer';
import styles from '../Admin.module.css';
import local from './Inventory.module.css';

interface MorePages {
  base: AdminResult<InventoryPage>;
  items: InventoryItemDto[];
  nextCursor: string | null;
}

/**
 * Stock list (`/admin/stok`). Search and "only low" live in the URL (`?q=&lowStock=true`); paging is a
 * "Daha çox yüklə" button with the API cursor. Adjusting and the movements drawer open over the list.
 */
export function InventoryWorkspace({ canAdjust }: { canAdjust: boolean }) {
  const t = useTranslations('admin.inventory');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const uid = useId();

  const q = cleanSearch(params.get('q') ?? '');
  const lowStock = params.get('lowStock') === 'true';
  const path = inventoryListPath({ q, lowStock });
  const list = useAdminQuery<InventoryPage>(path);

  const [search, setSearch] = useState(q);
  const timer = useRef<number | null>(null);
  const [more, setMore] = useState<MorePages | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreFailure, setMoreFailure] = useState<AdminFailure | null>(null);
  const [status, setStatus] = useState('');
  // Rows changed by an adjustment stay as they are (even if they leave the low-stock filter) until the list reloads.
  const [patched, setPatched] = useState<{ base: unknown; rows: Map<string, InventoryItemDto> }>({
    base: null,
    rows: new Map(),
  });
  // The dialogs stay mounted once used so the browser can return focus to the row button that opened them.
  const [adjust, setAdjust] = useState<{ row: InventoryItemDto; open: boolean } | null>(null);
  const [moves, setMoves] = useState<{ row: InventoryItemDto; open: boolean } | null>(null);
  const focusId = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const [syncedQ, setSyncedQ] = useState(q);
  if (syncedQ !== q) {
    setSyncedQ(q);
    setSearch(q);
  }

  const first = list.result?.ok ? list.result.data : null;
  const extra = more !== null && more.base === list.result ? more : null;
  const baseItems = first ? (extra ? extra.items : first.items) : null;
  const nextCursor = first ? (extra ? extra.nextCursor : first.nextCursor) : null;
  const rows = patched.base === list.result ? patched.rows : null;
  const items = useMemo(
    () => baseItems?.map((row) => rows?.get(row.id) ?? row) ?? null,
    [baseItems, rows],
  );

  useEffect(() => {
    if (focusId.current === null) return;
    const el = document.querySelector<HTMLElement>(`[data-stock-row="${focusId.current}"]`);
    if (el) {
      el.focus();
      focusId.current = null;
    }
  }, [items]);

  function go(updates: Record<string, string | null>) {
    const live = new URLSearchParams(window.location.search);
    router.push(`${pathname}${buildSearch(live, updates)}`, { scroll: false });
  }

  function applySearch(value: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setStatus('');
    go({ q: cleanSearch(value) });
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => applySearch(value), 300);
  }

  function clearAll() {
    setSearch('');
    setStatus('');
    go({ q: null, lowStock: null });
  }

  function patch(item: InventoryItemDto) {
    setPatched((prev) => {
      const next = new Map(prev.base === list.result ? prev.rows : []);
      next.set(item.id, item);
      return { base: list.result, rows: next };
    });
  }

  function adjusted(item: InventoryItemDto) {
    patch(item);
    setStatus(t('adjustedStatus', { onHand: item.onHand, available: item.available }));
  }

  async function loadMore() {
    if (first === null || baseItems === null || nextCursor === null || busy) return;
    setBusy(true);
    setMoreFailure(null);
    const result = await adminFetch<InventoryPage>(
      'GET',
      inventoryListPath({ q, lowStock, cursor: nextCursor }),
    );
    setBusy(false);
    if (!result.ok) {
      setMoreFailure(result);
      return;
    }
    const merged = mergePage({ items: baseItems, nextCursor }, result.data);
    if (list.result !== null) {
      setMore({ base: list.result as AdminResult<InventoryPage>, ...merged });
    }
    setStatus(t('loadedRows', { count: merged.added }));
    const firstNew = result.data.items.find((row) => !baseItems.some((old) => old.id === row.id));
    if (merged.nextCursor === null && firstNew) focusId.current = firstNew.id;
  }

  const filtered = q !== '' || lowStock;
  const countText = items
    ? t(nextCursor === null ? 'count' : 'countMore', { count: items.length })
    : '';

  return (
    <section className={styles.page} aria-labelledby="inventory-title">
      <div className={styles.header}>
        <h1 tabIndex={-1} id="inventory-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>

      <div className={styles.toolbar}>
        <form
          role="search"
          className={styles.field}
          onSubmit={(event) => {
            event.preventDefault();
            applySearch(search);
          }}
        >
          <label className={styles.label} htmlFor={`${uid}-q`}>
            {t('searchLabel')}
          </label>
          <input
            id={`${uid}-q`}
            type="search"
            className={styles.input}
            value={search}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </form>
        <div className={styles.checkField}>
          <label className={styles.checkRow} htmlFor={`${uid}-low`}>
            <input
              id={`${uid}-low`}
              type="checkbox"
              checked={lowStock}
              onChange={(event) => {
                setStatus('');
                go({ lowStock: event.target.checked ? 'true' : null });
              }}
            />
            <span>{t('lowOnly')}</span>
          </label>
        </div>
        {filtered && (
          <button type="button" className={styles.button} onClick={clearAll}>
            {c('clear')}
          </button>
        )}
      </div>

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
              <p>{lowStock && q === '' ? t('emptyLow') : t('emptyFilter')}</p>
              <button type="button" className={styles.button} onClick={clearAll}>
                {c('clear')}
              </button>
            </>
          ) : (
            <>
              <p className={styles.emptyTitle}>{t('emptyFirst')}</p>
              <p>{t('emptyFirstHint')}</p>
            </>
          )}
        </div>
      )}

      {items && items.length > 0 && (
        <div className={styles.scroll} role="region" aria-label={t('tableLabel')} tabIndex={0}>
          <table className={`${styles.table} ${styles.stackTable}`}>
            <caption className={styles.srOnly}>{t('tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colProduct')}</th>
                <th scope="col">{t('colSku')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colOnHand')}
                </th>
                <th scope="col" className={styles.numeric}>
                  {t('colReserved')}
                </th>
                <th scope="col" className={styles.numeric}>
                  {t('colAvailable')}
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  {t('colThreshold')}
                </th>
                <th scope="col">{t('colState')}</th>
                <th scope="col" className={styles.hideNarrow}>
                  {t('colUpdated')}
                </th>
                <th scope="col">{t('colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id}>
                  <th scope="row" data-label={t('colProduct')} className={styles.cellName}>
                    <Link
                      href={
                        row.productId === null
                          ? `/admin/qablasdirma?q=${encodeURIComponent(row.sku)}`
                          : `/admin/mehsullar/${row.productId}`
                      }
                      data-stock-row={row.id}
                      className={styles.cellLink}
                    >
                      {row.productName ?? (row.productId === null ? row.sku : t('unnamed'))}
                    </Link>
                  </th>
                  <td data-label={t('colSku')} className={styles.mono}>
                    {row.sku}
                  </td>
                  <td data-label={t('colOnHand')} className={`${styles.numeric} ${local.num}`}>
                    {row.onHand}
                  </td>
                  <td data-label={t('colReserved')} className={`${styles.numeric} ${local.num}`}>
                    {row.reserved}
                  </td>
                  <td
                    data-label={t('colAvailable')}
                    className={`${styles.numeric} ${local.num} ${local.strong}`}
                  >
                    {row.available}
                  </td>
                  <td data-label={t('colThreshold')} className={styles.hideNarrow}>
                    <span className={local.num}>{row.effectiveLowStockThreshold}</span>
                    <span className={local.note}>
                      {row.lowStockThreshold === null ? t('thresholdGlobal') : t('thresholdOwn')}
                    </span>
                  </td>
                  <td data-label={t('colState')}>
                    <span className={styles.chip}>
                      {row.available <= 0
                        ? t('stateOut')
                        : row.lowStock
                          ? t('stateLow')
                          : t('stateNormal')}
                    </span>
                  </td>
                  <td
                    data-label={t('colUpdated')}
                    className={`${styles.nowrap} ${styles.hideNarrow}`}
                  >
                    {formatDateTime(row.updatedAt, false)}
                  </td>
                  <td data-label={t('colActions')}>
                    <div className={styles.rowActions}>
                      {canAdjust && (
                        <button
                          type="button"
                          className={`${styles.button} ${styles.rowButton}`}
                          aria-label={t('adjustFor', { sku: row.sku })}
                          onClick={() => setAdjust({ row, open: true })}
                        >
                          {t('adjust')}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`${styles.button} ${styles.rowButton}`}
                        aria-label={t('movementsFor', { sku: row.sku })}
                        onClick={() => setMoves({ row, open: true })}
                      >
                        {t('movements')}
                      </button>
                    </div>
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
          <button type="button" className={styles.button} aria-disabled={busy} onClick={loadMore}>
            {busy ? t('loadingMore') : t('loadMore')}
          </button>
        </div>
      )}

      {adjust && (
        <AdjustDialog
          open={adjust.open}
          item={adjust.row}
          onClose={() => setAdjust((prev) => prev && { ...prev, open: false })}
          onMissing={() => {
            setAdjust((prev) => prev && { ...prev, open: false });
            list.reload();
          }}
          onRefreshed={patch}
          onAdjusted={(fresh) => {
            setAdjust((prev) => prev && { ...prev, open: false });
            adjusted(fresh);
          }}
        />
      )}
      {moves && (
        <MovementsDrawer
          open={moves.open}
          item={moves.row}
          canAdjust={canAdjust}
          onClose={() => setMoves((prev) => prev && { ...prev, open: false })}
          onAdjusted={adjusted}
        />
      )}
    </section>
  );
}
