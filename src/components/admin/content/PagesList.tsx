'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import type { AdminPageListItem } from '@/contracts/content';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { PAGES_API, PAGES_PAGE_SIZE, PAGES_ROUTE } from './content-view';
import styles from '../Admin.module.css';
import local from './Content.module.css';

interface ListBody {
  items: AdminPageListItem[];
  offset: number;
  hasMore: boolean;
}
interface Filters {
  q: string;
  status: '' | 'draft' | 'published' | 'archived';
  offset: number;
}
const STATUSES = ['draft', 'published', 'archived'] as const;

function listPath(f: Filters): string {
  const params = new URLSearchParams({ limit: String(PAGES_PAGE_SIZE), offset: String(f.offset) });
  if (f.q) params.set('q', f.q);
  if (f.status) params.set('status', f.status);
  return `${PAGES_API}?${params.toString()}`;
}

/** Content pages with a status filter and search; legal placeholders are marked as not legal text. */
export function PagesList({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.content');
  const uid = useId();
  const [filters, setFilters] = useState<Filters>({ q: '', status: '', offset: 0 });
  const [draftQ, setDraftQ] = useState('');
  const [draftStatus, setDraftStatus] = useState<Filters['status']>('');
  const [short, setShort] = useState(false);
  const query = useAdminQuery<ListBody>(listPath(filters));
  const result = query.result;
  const page = result?.ok ? result.data : null;
  const filtered = filters.q !== '' || filters.status !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = draftQ.trim();
    if (q.length === 1) {
      setShort(true);
      return;
    }
    setShort(false);
    setFilters({ q, status: draftStatus, offset: 0 });
  }

  return (
    <section className={styles.page} aria-labelledby="pages-title">
      <div className={styles.header}>
        <h1 id="pages-title" className={styles.title}>
          {t('pages.title')}
        </h1>
        {canWrite && (
          <Link href={`${PAGES_ROUTE}/yeni`} className={`${styles.button} ${styles.primary}`}>
            {t('pages.create')}
          </Link>
        )}
      </div>

      <form className={`${styles.toolbar} ${local.filters}`} onSubmit={submit} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-q`}>
            {t('pages.filterSearch')}
          </label>
          <input
            id={`${uid}-q`}
            className={styles.input}
            value={draftQ}
            maxLength={100}
            autoComplete="off"
            aria-invalid={short || undefined}
            aria-describedby={short ? `${uid}-q-error` : undefined}
            onChange={(e) => setDraftQ(e.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-status`}>
            {t('pages.filterStatus')}
          </label>
          <select
            id={`${uid}-status`}
            className={styles.select}
            value={draftStatus}
            onChange={(e) => setDraftStatus(STATUSES.find((s) => s === e.target.value) ?? '')}
          >
            <option value="">{t('all')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.actions}>
          <button type="submit" className={`${styles.button} ${styles.primary}`}>
            {t('pages.filterSearch')}
          </button>
        </div>
        {short && (
          <p id={`${uid}-q-error`} role="alert" className={`${styles.error} ${local.span}`}>
            {t('pages.searchShort')}
          </p>
        )}
      </form>

      {result === null && <LoadingRows rows={6} />}
      {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
      {page && page.items.length === 0 && (
        <p role="status" className={styles.notice}>
          {filtered ? t('pages.emptyFilter') : t('pages.empty')}
        </p>
      )}
      {page && page.items.length > 0 && (
        <div
          className={styles.scroll}
          role="region"
          aria-label={t('pages.tableLabel')}
          tabIndex={0}
        >
          <table className={`${styles.table} ${styles.stackTable}`}>
            <caption className={styles.srOnly}>{t('pages.tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('pages.colTitle')}</th>
                <th scope="col">{t('pages.colSlug')}</th>
                <th scope="col">{t('pages.colStatus')}</th>
                <th scope="col">{t('pages.colLocales')}</th>
                <th scope="col">{t('pages.colUpdated')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link href={`${PAGES_ROUTE}/${item.id}`} className={styles.cellLink}>
                      {item.title ?? item.slug ?? item.id}
                    </Link>
                  </th>
                  <td data-label={t('pages.colSlug')}>{item.slug ?? '-'}</td>
                  <td data-label={t('pages.colStatus')}>
                    <span className={styles.badge}>{t(`status.${item.status}`)}</span>
                    {item.key !== null && item.status === 'draft' && (
                      <>
                        {' '}
                        <span className={styles.badge}>{t('pages.legalDraft')}</span>
                      </>
                    )}
                  </td>
                  <td data-label={t('pages.colLocales')}>
                    {item.locales.map((l) => l.toUpperCase()).join(', ')}
                  </td>
                  <td data-label={t('pages.colUpdated')}>
                    {formatDateTime(item.updatedAt, false)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page && (filters.offset > 0 || page.hasMore) && (
        <div className={styles.pager}>
          <button
            type="button"
            className={styles.button}
            disabled={filters.offset === 0}
            onClick={() =>
              setFilters((f) => ({ ...f, offset: Math.max(0, f.offset - PAGES_PAGE_SIZE) }))
            }
          >
            {t('pages.prev')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={!page.hasMore}
            onClick={() => setFilters((f) => ({ ...f, offset: f.offset + PAGES_PAGE_SIZE }))}
          >
            {t('pages.next')}
          </button>
        </div>
      )}
    </section>
  );
}
