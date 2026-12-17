'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { AdminCustomerListItem } from '@/contracts/admin-customers';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminFailure } from '../admin-api';
import { buildSearch } from '../admin-query';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import { ExportControl } from './ExportControl';
import {
  CUSTOMER_STATUSES,
  customersListPath,
  EMPTY_FILTERS,
  filterUpdates,
  hasFilters,
  parseCustomerFilters,
  type CustomerFilters,
} from './customers-view';
import styles from '../Admin.module.css';
import local from './Customers.module.css';

interface Loaded {
  key: string;
  items: AdminCustomerListItem[];
  next: string | null;
}

/** Customers, newest first. Filters live in the URL; "load more" appends the next cursor page. */
export function CustomersList({ canExport }: { canExport: boolean }) {
  const t = useTranslations('admin.customers');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = parseCustomerFilters(params);
  const key = customersListPath(filters, null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<{ key: string; failure: AdminFailure } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [more, setMore] = useState<{ busy: boolean; failure: AdminFailure | null }>({
    busy: false,
    failure: null,
  });
  const run = useStepUp();

  useEffect(() => {
    let active = true;
    void adminFetch<Page<AdminCustomerListItem>>('GET', key).then((result) => {
      if (!active) return;
      if (result.ok) {
        setFailed(null);
        setLoaded({ key, items: result.data.items, next: result.data.nextCursor });
      } else {
        setFailed({ key, failure: result });
      }
    });
    return () => {
      active = false;
    };
  }, [key, attempt]);

  const page = loaded?.key === key ? loaded : null;
  const failure = failed?.key === key ? failed.failure : null;

  async function loadMore() {
    if (!page?.next || more.busy) return;
    setMore({ busy: true, failure: null });
    const result = await adminFetch<Page<AdminCustomerListItem>>(
      'GET',
      customersListPath(filters, page.next),
    );
    if (!result.ok) {
      setMore({ busy: false, failure: result });
      return;
    }
    setMore({ busy: false, failure: null });
    setLoaded((prev) =>
      prev?.key === key
        ? { key, items: [...prev.items, ...result.data.items], next: result.data.nextCursor }
        : prev,
    );
  }

  function apply(next: CustomerFilters) {
    router.push(
      `${pathname}${buildSearch(new URLSearchParams(params.toString()), filterUpdates(next))}`,
      { scroll: false },
    );
  }

  return (
    <section className={styles.page} aria-labelledby="customers-title">
      <div className={styles.header}>
        <h1 id="customers-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>

      {canExport && <ExportControl run={run} />}

      {/* Remounted when the URL changes, so back/forward and "clear" reset the draft. */}
      <FilterForm key={key} filters={filters} onApply={apply} />

      {page === null && failure === null && <LoadingRows rows={6} />}
      {page === null && failure && (
        <ErrorState failure={failure} onRetry={() => setAttempt((n) => n + 1)} />
      )}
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
                <th scope="col">{t('colEmail')}</th>
                <th scope="col">{t('colPhone')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col">{t('colCreated')}</th>
                <th scope="col">{t('colLastLogin')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link href={`${pathname}/${item.id}`} className={styles.cellLink}>
                      {item.fullName ?? t('anonymisedName')}
                    </Link>
                  </th>
                  <td data-label={t('colEmail')}>{item.email ?? t('none')}</td>
                  <td data-label={t('colPhone')}>{item.phone ?? t('none')}</td>
                  <td data-label={t('colStatus')}>{t(`status.${item.status}`)}</td>
                  <td data-label={t('colCreated')}>{formatDateTime(item.createdAt, false)}</td>
                  <td data-label={t('colLastLogin')}>
                    {item.lastLoginAt ? formatDateTime(item.lastLoginAt, false) : t('never')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page && page.next !== null && (
        <div className={styles.pager}>
          <button
            type="button"
            className={styles.button}
            aria-disabled={more.busy}
            onClick={() => void loadMore()}
          >
            {more.busy ? t('loadingMore') : t('loadMore')}
          </button>
          {more.failure && (
            <p role="alert" className={styles.error}>
              <FailureText failure={more.failure} />
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function FilterForm({
  filters,
  onApply,
}: {
  filters: CustomerFilters;
  onApply: (next: CustomerFilters) => void;
}) {
  const t = useTranslations('admin.customers');
  const c = useTranslations('admin.common');
  const uid = useId();
  const [draft, setDraft] = useState(filters);
  const [short, setShort] = useState(false);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = draft.q?.trim() ?? '';
    if (q.length === 1) {
      setShort(true);
      return;
    }
    setShort(false);
    onApply({ ...draft, q: q || null });
  }

  return (
    <form className={`${styles.toolbar} ${local.filters}`} onSubmit={apply} noValidate>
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
              status: CUSTOMER_STATUSES.find((s) => s === e.target.value) ?? null,
            }))
          }
        >
          <option value="">{t('all')}</option>
          {CUSTOMER_STATUSES.map((value) => (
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
