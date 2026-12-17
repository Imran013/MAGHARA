'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import type { AdminPromotionListItem } from '@/contracts/admin-promotions';
import { buildSearch } from '../admin-query';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import {
  EMPTY_FILTERS,
  filterUpdates,
  hasFilters,
  PAGE_SIZE,
  parsePromotionFilters,
  PROMOTION_STATUSES,
  promotionsListPath,
  type PromotionFilters,
} from './promotions-view';
import styles from '../Admin.module.css';
import local from './Promotions.module.css';

interface ListBody {
  items: AdminPromotionListItem[];
  offset: number;
  hasMore: boolean;
}

/** Promotions, newest first. Filters and the page offset live in the URL. */
export function PromotionsList({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.promotions');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = parsePromotionFilters(params);
  const key = promotionsListPath(filters);
  const query = useAdminQuery<ListBody>(key);
  const result = query.result;
  const page = result?.ok ? result.data : null;

  function apply(next: PromotionFilters) {
    router.push(
      `${pathname}${buildSearch(new URLSearchParams(params.toString()), filterUpdates(next))}`,
      { scroll: false },
    );
  }

  return (
    <section className={styles.page} aria-labelledby="promotions-title">
      <div className={styles.header}>
        <h1 id="promotions-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite && (
          <Link href={`${pathname}/yeni`} className={`${styles.button} ${styles.primary}`}>
            {t('create')}
          </Link>
        )}
      </div>

      {/* Remounted when the URL changes, so back/forward and "clear" reset the draft. */}
      <FilterForm key={key} filters={filters} onApply={apply} />

      {result === null && <LoadingRows rows={6} />}
      {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
      {page && page.items.length === 0 && (
        <p role="status" className={styles.notice}>
          {hasFilters(filters) ? t('emptyFilter') : t('empty')}
        </p>
      )}
      {page && page.items.length > 0 && (
        <div className={styles.scroll} role="region" aria-label={t('tableLabel')} tabIndex={0}>
          <table className={`${styles.table} ${styles.stackTable} ${local.list}`}>
            <caption className={styles.srOnly}>{t('tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colName')}</th>
                <th scope="col">{t('colKind')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col">{t('colMode')}</th>
                <th scope="col">{t('colWindow')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link href={`${pathname}/${item.id}`} className={styles.cellLink}>
                      {item.name}
                    </Link>
                  </th>
                  <td data-label={t('colKind')}>{t(`kind.${item.kind}`)}</td>
                  <td data-label={t('colStatus')}>
                    <span className={styles.badge}>{t(`status.${item.status}`)}</span>
                  </td>
                  <td data-label={t('colMode')}>
                    {item.isAutomatic ? t('automatic') : t('coupon')}
                  </td>
                  <td data-label={t('colWindow')}>
                    {formatDateTime(item.startsAt, false)}
                    {' – '}
                    {item.endsAt ? formatDateTime(item.endsAt, false) : t('noEnd')}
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
            onClick={() => apply({ ...filters, offset: Math.max(0, filters.offset - PAGE_SIZE) })}
          >
            {t('prev')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={!page.hasMore}
            onClick={() => apply({ ...filters, offset: filters.offset + PAGE_SIZE })}
          >
            {t('next')}
          </button>
        </div>
      )}
    </section>
  );
}

function FilterForm({
  filters,
  onApply,
}: {
  filters: PromotionFilters;
  onApply: (next: PromotionFilters) => void;
}) {
  const t = useTranslations('admin.promotions');
  const c = useTranslations('admin.common');
  const uid = useId();
  const [draft, setDraft] = useState(filters);
  const [short, setShort] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = draft.q?.trim() ?? '';
    if (q.length === 1) {
      setShort(true);
      return;
    }
    setShort(false);
    onApply({ ...draft, q: q || null, offset: 0 });
  }

  return (
    <form className={`${styles.toolbar} ${local.filters}`} onSubmit={submit} noValidate>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-q`}>
          {t('filterSearch')}
        </label>
        <input
          id={`${uid}-q`}
          className={styles.input}
          value={draft.q ?? ''}
          maxLength={100}
          autoComplete="off"
          aria-invalid={short || undefined}
          aria-describedby={short ? `${uid}-q-error` : undefined}
          onChange={(e) => setDraft((d) => ({ ...d, q: e.target.value || null }))}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-status`}>
          {t('filterStatus')}
        </label>
        <select
          id={`${uid}-status`}
          className={styles.select}
          value={draft.status ?? ''}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              status: PROMOTION_STATUSES.find((s) => s === e.target.value) ?? null,
            }))
          }
        >
          <option value="">{t('all')}</option>
          {PROMOTION_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(`status.${value}`)}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.actions}>
        <button type="submit" className={`${styles.button} ${styles.primary}`}>
          {c('apply')}
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            setDraft(EMPTY_FILTERS);
            setShort(false);
            onApply(EMPTY_FILTERS);
          }}
        >
          {c('clear')}
        </button>
      </div>
      {short && (
        <p id={`${uid}-q-error`} role="alert" className={`${styles.error} ${local.span}`}>
          {t('searchShort')}
        </p>
      )}
    </form>
  );
}
