'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { BrandDto } from '@/contracts/catalog-taxonomy';
import { failureKind, type AdminFailure } from '../admin-api';
import { buildSearch, cleanSearch } from '../admin-query';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import { isInUse } from './brand-form';
import { BrandDialog } from './BrandDialog';
import { brandsListPath, deleteBrand, type BrandsPage } from './brands-api';
import { ConflictBanner } from './ConflictBanner';
import styles from '../Admin.module.css';
import local from './Products.module.css';

/** Brands list (`/admin/brendler`). Selection and search live in the URL: `?brand=<id>|new`, `?q=`. */
export function BrandsWorkspace({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.catalog.brands');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stepUp = useStepUp();

  const q = cleanSearch(params.get('q') ?? '');
  const selected = params.get('brand');
  const list = useAdminQuery<BrandsPage>(brandsListPath(q));
  const items = list.result?.ok ? list.result.data.items : null;

  const [search, setSearch] = useState(q);
  const timer = useRef<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusId = useRef<string | null>(null);
  const focusHeading = useRef(false);
  const [status, setStatus] = useState('');
  const [deleting, setDeleting] = useState<BrandDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);
  const [tableAlert, setTableAlert] = useState<string | null>(null);
  const [listConflict, setListConflict] = useState(false);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  // Focus the row that was just created once the reloaded list contains it.
  useEffect(() => {
    if (focusId.current === null || items === null) return;
    const el = document.querySelector<HTMLElement>(`[data-brand-link="${focusId.current}"]`);
    if (el) {
      el.focus();
      focusId.current = null;
    }
  }, [items]);

  // The deleted row's opener is gone: once the dialogs have closed, focus goes to the list heading.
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
    selected && selected !== 'new' ? (items?.find((b) => b.id === selected) ?? null) : null;
  const creating = selected === 'new' && canWrite;
  const dialogOpen = creating || editing !== null;
  const notFound = selected !== null && selected !== 'new' && items !== null && editing === null;

  function openHref(id: string): string {
    return `${pathname}${buildSearch(new URLSearchParams(params.toString()), { brand: id })}`;
  }

  async function confirmDelete() {
    if (deleting === null) return;
    setDeleteBusy(true);
    setDeleteFailure(null);
    const target = deleting;
    const result = await stepUp(() => deleteBrand(target.id, target.version));
    setDeleteBusy(false);
    if (result.ok) {
      setDeleting(null);
      setStatus(t('deleted'));
      setTableAlert(null);
      go({ brand: null });
      list.reload();
      focusHeading.current = true;
      return;
    }
    if (isInUse(result)) {
      setDeleting(null);
      go({ brand: null });
      setTableAlert(
        target.productCount > 0 ? t('inUse', { count: target.productCount }) : t('inUseZero'),
      );
      return;
    }
    if (failureKind(result) === 'version') {
      setDeleting(null);
      setListConflict(true);
      go({ brand: null });
      list.reload();
      return;
    }
    setDeleteFailure(result);
  }

  const filtered = q !== '';

  return (
    <section className={styles.page} aria-labelledby="brands-title">
      <div className={styles.header}>
        <h1 ref={heading} tabIndex={-1} id="brands-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite && (
          <Link href={openHref('new')} className={`${styles.button} ${styles.primary}`}>
            {t('newBrand')}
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
          <label className={styles.label} htmlFor="brand-search">
            {t('searchLabel')}
          </label>
          <input
            id="brand-search"
            type="search"
            className={styles.input}
            value={search}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </form>
        {(filtered || search !== '') && (
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              setSearch('');
              applySearch('');
            }}
          >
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
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setSearch('');
                applySearch('');
              }}
            >
              {c('clear')}
            </button>
          ) : (
            canWrite && (
              <Link href={openHref('new')} className={`${styles.button} ${styles.primary}`}>
                {t('newBrand')}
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
                <th scope="col">{t('colSlug')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colProducts')}
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  {t('colUpdated')}
                </th>
                {canWrite && <th scope="col">{t('colActions')}</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((brand) => (
                <tr key={brand.id}>
                  <th scope="row" data-label={t('colName')} className={styles.cellName}>
                    <Link
                      href={openHref(brand.id)}
                      data-brand-link={brand.id}
                      className={styles.cellLink}
                    >
                      {brand.name}
                    </Link>
                  </th>
                  <td data-label={t('colSlug')} className={styles.mono}>
                    {brand.slug}
                  </td>
                  <td data-label={t('colProducts')} className={styles.numeric}>
                    {brand.productCount}
                  </td>
                  <td
                    data-label={t('colUpdated')}
                    className={`${styles.nowrap} ${styles.hideNarrow}`}
                  >
                    {formatDateTime(brand.updatedAt, false)}
                  </td>
                  {canWrite && (
                    <td data-label={t('colActions')}>
                      <div
                        className={styles.rowActions}
                        role="group"
                        aria-label={t('rowActions', { name: brand.name })}
                      >
                        <Link href={openHref(brand.id)} className={styles.rowButton}>
                          {t('edit')}
                        </Link>
                        <button
                          type="button"
                          className={styles.rowButton}
                          onClick={() => {
                            setDeleteFailure(null);
                            setDeleting(brand);
                          }}
                        >
                          {t('delete')}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BrandDialog
        key={editing?.id ?? 'new'}
        open={dialogOpen}
        brand={editing}
        canWrite={canWrite}
        onClose={() => go({ brand: null })}
        onSaved={(brand, created) => {
          setTableAlert(null);
          setListConflict(false);
          setStatus(created ? t('created') : t('saved'));
          if (created) focusId.current = brand.id;
          go({ brand: null });
          list.reload();
        }}
        onDelete={(brand) => {
          setDeleteFailure(null);
          setDeleting(brand);
        }}
      />

      <AdminDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => setDeleting(null)}
      >
        {deleting && (
          <DeleteBody
            name={deleting.name}
            busy={deleteBusy}
            failure={deleteFailure}
            onCancel={() => setDeleting(null)}
            onConfirm={confirmDelete}
          />
        )}
      </AdminDialog>
    </section>
  );
}

function DeleteBody({
  name,
  busy,
  failure,
  onCancel,
  onConfirm,
}: {
  name: string;
  busy: boolean;
  failure: AdminFailure | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('admin.catalog.brands');
  const c = useTranslations('admin.common');
  // The safe choice has focus (data-autofocus); the destructive button is never the default.
  return (
    <div className={styles.dialogBody}>
      <p>{t('deleteBody', { name })}</p>
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      <div className={styles.dialogActions}>
        <button data-autofocus type="button" className={styles.button} onClick={onCancel}>
          {c('cancel')}
        </button>
        <button
          type="button"
          className={`${styles.button} ${styles.danger}`}
          disabled={busy}
          onClick={onConfirm}
        >
          {t('delete')}
        </button>
      </div>
    </div>
  );
}
