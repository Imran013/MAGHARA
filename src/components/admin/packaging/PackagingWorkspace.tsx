'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  PACKAGING_STATUSES,
  type PackagingDto,
  type PackagingStatus,
} from '@/lib/packaging/contract';
import { failureKind, type AdminFailure } from '../admin-api';
import { buildSearch, cleanSearch } from '../admin-query';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { formatMinor } from '../catalog/money';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import {
  deletePackaging,
  packagingListPath,
  patchPackaging,
  type PackagingPage,
} from './packaging-api';
import { PackagingDialog, STATUS_KEY } from './PackagingDialog';
import { isInUse } from './packaging-form';
import styles from '../Admin.module.css';
import local from '../catalog/Products.module.css';
import own from './Packaging.module.css';

function parseStatus(value: string | null): PackagingStatus | null {
  return PACKAGING_STATUSES.find((s) => s === value) ?? null;
}

/**
 * Packaging options list (`/admin/qablasdirma`). Selection and filters live in the URL:
 * `?packaging=<id>|new`, `?q=`, `?status=`.
 */
export function PackagingWorkspace({
  canWrite,
  canSeeStock,
}: {
  canWrite: boolean;
  canSeeStock: boolean;
}) {
  const t = useTranslations('admin.catalog.packaging');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stepUp = useStepUp();

  const q = cleanSearch(params.get('q') ?? '');
  const statusFilter = parseStatus(params.get('status'));
  const selected = params.get('packaging');
  const list = useAdminQuery<PackagingPage>(packagingListPath(q, statusFilter));
  const items = list.result?.ok ? list.result.data.items : null;

  const [search, setSearch] = useState(q);
  const timer = useRef<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusId = useRef<string | null>(null);
  const focusHeading = useRef(false);
  const [status, setStatus] = useState('');
  const [deleting, setDeleting] = useState<PackagingDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);
  const [tableAlert, setTableAlert] = useState<string | null>(null);
  const [listConflict, setListConflict] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    if (focusId.current === null || items === null) return;
    const el = document.querySelector<HTMLElement>(`[data-packaging-link="${focusId.current}"]`);
    if (el) {
      el.focus();
      focusId.current = null;
    }
  }, [items]);

  useEffect(() => {
    if (focusHeading.current && deleting === null) {
      focusHeading.current = false;
      heading.current?.focus();
    }
  }, [deleting, items]);

  function go(updates: Record<string, string | null>) {
    router.push(`${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`, {
      scroll: false,
    });
  }

  function applySearch(value: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const live = new URLSearchParams(window.location.search);
    router.push(`${pathname}${buildSearch(live, { q: cleanSearch(value) })}`, { scroll: false });
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => applySearch(value), 300);
  }

  const editing =
    selected && selected !== 'new' ? (items?.find((p) => p.id === selected) ?? null) : null;
  const creating = selected === 'new' && canWrite;
  const dialogOpen = creating || editing !== null;
  const notFound = selected !== null && selected !== 'new' && items !== null && editing === null;

  function openHref(id: string): string {
    return `${pathname}${buildSearch(new URLSearchParams(params.toString()), { packaging: id })}`;
  }

  async function archive(item: PackagingDto) {
    setArchiveBusy(item.id);
    setTableAlert(null);
    // The builder flag needs an active option, so archiving clears it in the same request.
    const result = await stepUp(() =>
      patchPackaging(item.id, item.version, {
        status: 'archived',
        ...(item.builderVisible ? { builderVisible: false } : {}),
      }),
    );
    setArchiveBusy(null);
    if (result.ok) {
      setStatus(t('archived'));
      list.reload();
      return;
    }
    if (failureKind(result) === 'version') {
      setListConflict(true);
      list.reload();
      return;
    }
    setTableAlert(t('archiveFailed'));
  }

  async function confirmDelete() {
    if (deleting === null) return;
    setDeleteBusy(true);
    setDeleteFailure(null);
    const target = deleting;
    const result = await stepUp(() => deletePackaging(target.id, target.version));
    setDeleteBusy(false);
    if (result.ok) {
      setDeleting(null);
      setStatus(t('deleted'));
      setTableAlert(null);
      go({ packaging: null });
      list.reload();
      focusHeading.current = true;
      return;
    }
    if (isInUse(result)) {
      setDeleting(null);
      go({ packaging: null });
      setTableAlert(t('inUse'));
      return;
    }
    if (failureKind(result) === 'version') {
      setDeleting(null);
      setListConflict(true);
      go({ packaging: null });
      list.reload();
      return;
    }
    setDeleteFailure(result);
  }

  const filtered = q !== '' || statusFilter !== null;

  function clearFilters() {
    setSearch('');
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    go({ q: null, status: null });
  }

  return (
    <section className={styles.page} aria-labelledby="packaging-title">
      <div className={styles.header}>
        <h1 ref={heading} tabIndex={-1} id="packaging-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite && (
          <Link href={openHref('new')} className={`${styles.button} ${styles.primary}`}>
            {t('newPackaging')}
          </Link>
        )}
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
          <label className={styles.label} htmlFor="packaging-search">
            {t('searchLabel')}
          </label>
          <input
            id="packaging-search"
            type="search"
            className={styles.input}
            value={search}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </form>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="packaging-status-filter">
            {t('statusLabel')}
          </label>
          <select
            id="packaging-status-filter"
            className={styles.select}
            value={statusFilter ?? ''}
            onChange={(event) => go({ status: event.target.value || null })}
          >
            <option value="">{t('statusAll')}</option>
            {PACKAGING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(STATUS_KEY[s])}
              </option>
            ))}
          </select>
        </div>
        {(filtered || search !== '') && (
          <button type="button" className={styles.button} onClick={clearFilters}>
            {c('clear')}
          </button>
        )}
      </div>

      <p
        role="status"
        className={status !== '' ? styles.notice : items ? styles.hint : styles.srOnly}
      >
        {status || (items ? t('count', { count: items.length }) : '')}
      </p>

      {listConflict && (
        <ConflictBanner message={t('conflictList')} onShowServer={() => setListConflict(false)} />
      )}
      {tableAlert && (
        <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
          {tableAlert}
        </p>
      )}
      {notFound && <p className={styles.notice}>{t('notFound')}</p>}

      {list.result === null && <LoadingRows rows={6} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}

      {items && items.length === 0 && (
        <div className={styles.notice}>
          <p>{filtered ? t('emptySearch') : t('emptyFirst')}</p>
          {filtered ? (
            <button type="button" className={styles.button} onClick={clearFilters}>
              {c('clear')}
            </button>
          ) : (
            canWrite && (
              <Link href={openHref('new')} className={`${styles.button} ${styles.primary}`}>
                {t('newPackaging')}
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
          <table className={`${styles.table} ${styles.stackTable} ${own.table}`}>
            <caption className={styles.srOnly}>{t('tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colName')}</th>
                <th scope="col">{t('colSku')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colCapacity')}
                </th>
                <th scope="col" className={styles.numeric}>
                  {t('colPrice')}
                </th>
                <th scope="col" className={`${styles.numeric} ${own.stockCol}`}>
                  {t('colStock')}
                </th>
                {canWrite && <th scope="col">{t('colActions')}</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const name = item.translations.az?.name ?? item.sku;
                return (
                  <tr key={item.id}>
                    <th scope="row" data-label={t('colName')} className={styles.cellName}>
                      <Link
                        href={openHref(item.id)}
                        data-packaging-link={item.id}
                        className={styles.cellLink}
                      >
                        {name}
                      </Link>
                    </th>
                    <td data-label={t('colSku')} className={`${styles.mono} ${styles.nowrap}`}>
                      {item.sku}
                    </td>
                    <td data-label={t('colStatus')}>
                      <span className={styles.badge}>{t(STATUS_KEY[item.status])}</span>
                      {item.builderVisible && ` ${t('inBuilder')}`}
                    </td>
                    <td data-label={t('colCapacity')} className={styles.numeric}>
                      {item.capacitySlots}
                    </td>
                    <td data-label={t('colPrice')} className={`${styles.numeric} ${styles.nowrap}`}>
                      {formatMinor(item.priceMinor)}
                    </td>
                    <td data-label={t('colStock')} className={`${styles.numeric} ${own.stockCol}`}>
                      {item.stock === null ? '-' : item.stock.available}
                    </td>
                    {canWrite && (
                      <td data-label={t('colActions')} className={own.actionsCell}>
                        <div
                          className={styles.rowActions}
                          role="group"
                          aria-label={t('rowActions', { name })}
                        >
                          <Link href={openHref(item.id)} className={styles.rowButton}>
                            {t('edit')}
                          </Link>
                          {item.status !== 'archived' && (
                            <button
                              type="button"
                              className={styles.rowButton}
                              disabled={archiveBusy === item.id}
                              onClick={() => void archive(item)}
                            >
                              {t('archive')}
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.rowButton}
                            onClick={() => {
                              setDeleteFailure(null);
                              setDeleting(item);
                            }}
                          >
                            {t('delete')}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <PackagingDialog
        key={editing?.id ?? 'new'}
        open={dialogOpen}
        packaging={editing}
        canWrite={canWrite}
        canSeeStock={canSeeStock}
        onClose={() => go({ packaging: null })}
        onSaved={(item, created) => {
          setTableAlert(null);
          setListConflict(false);
          setStatus(created ? t('created') : t('saved'));
          if (created) focusId.current = item.id;
          go({ packaging: null });
          list.reload();
        }}
        onDelete={(item) => {
          setDeleteFailure(null);
          setDeleting(item);
        }}
      />

      <AdminDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => setDeleting(null)}
      >
        {deleting && (
          <div className={styles.dialogBody}>
            <p>{t('deleteBody', { name: deleting.translations.az?.name ?? deleting.sku })}</p>
            {deleteFailure && (
              <p role="alert" className={styles.error}>
                <FailureText failure={deleteFailure} />
              </p>
            )}
            <div className={styles.dialogActions}>
              <button
                data-autofocus
                type="button"
                className={styles.button}
                onClick={() => setDeleting(null)}
              >
                {c('cancel')}
              </button>
              <button
                type="button"
                className={`${styles.button} ${styles.danger}`}
                disabled={deleteBusy}
                onClick={confirmDelete}
              >
                {t('delete')}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>
    </section>
  );
}
