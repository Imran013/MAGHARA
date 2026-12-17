'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { AdminOrderListItem } from '@/contracts/orders';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminFailure } from '../admin-api';
import { buildSearch } from '../admin-query';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatMinor } from '../catalog/money';
import { formatDateTime } from '../format-date';
import {
  DELIVERY_FILTER_STATUSES,
  EMPTY_FILTERS,
  filterUpdates,
  hasFilters,
  ORDER_FILTER_STATUSES,
  ordersListPath,
  parseOrderFilters,
  PAYMENT_FILTER_STATUSES,
  type OrderFilters,
} from './orders-view';
import styles from '../Admin.module.css';
import local from './Orders.module.css';

interface Loaded {
  key: string;
  items: AdminOrderListItem[];
  next: string | null;
}

/** Orders, newest first. Filters live in the URL; "load more" appends the next cursor page. */
export function OrdersList() {
  const t = useTranslations('admin.orders');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = parseOrderFilters(params);
  const key = ordersListPath(filters, null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<{ key: string; failure: AdminFailure } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [more, setMore] = useState<{ busy: boolean; failure: AdminFailure | null }>({
    busy: false,
    failure: null,
  });

  useEffect(() => {
    let active = true;
    void adminFetch<Page<AdminOrderListItem>>('GET', key).then((result) => {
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
    const result = await adminFetch<Page<AdminOrderListItem>>(
      'GET',
      ordersListPath(filters, page.next),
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

  function apply(next: OrderFilters) {
    router.push(
      `${pathname}${buildSearch(new URLSearchParams(params.toString()), filterUpdates(next))}`,
      { scroll: false },
    );
  }

  return (
    <section className={styles.page} aria-labelledby="orders-title">
      <div className={styles.header}>
        <h1 id="orders-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>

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
                <th scope="col">{t('colOrder')}</th>
                <th scope="col">{t('colCustomer')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col">{t('colPayment')}</th>
                <th scope="col">{t('colDelivery')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colTotal')}
                </th>
                <th scope="col">{t('colPlaced')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link
                      href={`${pathname}/${item.id}`}
                      className={`${styles.cellLink} ${styles.nowrap}`}
                    >
                      {item.orderNumber}
                    </Link>
                    {item.reviewOpen && (
                      <div>
                        <span className={styles.chip}>{t('reviewOpen')}</span>
                      </div>
                    )}
                  </th>
                  <td data-label={t('colCustomer')}>{item.customerName ?? t('anonymised')}</td>
                  <td data-label={t('colStatus')}>{t(`status.${item.status}`)}</td>
                  <td data-label={t('colPayment')}>{t(`paymentStatus.${item.paymentStatus}`)}</td>
                  <td data-label={t('colDelivery')}>
                    {t(`deliveryStatus.${item.deliveryStatus}`)}
                  </td>
                  <td data-label={t('colTotal')} className={styles.numeric}>
                    {formatMinor(item.total.amountMinor)}
                  </td>
                  <td data-label={t('colPlaced')}>{formatDateTime(item.placedAt, false)}</td>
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
  filters: OrderFilters;
  onApply: (next: OrderFilters) => void;
}) {
  const t = useTranslations('admin.orders');
  const c = useTranslations('admin.common');
  const uid = useId();
  const [draft, setDraft] = useState(filters);
  const [errors, setErrors] = useState<{ customer?: boolean; range?: boolean }>({});
  const set = <K extends keyof OrderFilters>(name: K, value: OrderFilters[K]) =>
    setDraft((d) => ({ ...d, [name]: value }));

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customer = draft.customer?.trim() ?? '';
    const next = {
      ...draft,
      orderNumber: draft.orderNumber?.trim() || null,
      customer: customer || null,
    };
    const bad = {
      customer: customer.length === 1,
      range: next.from !== null && next.to !== null && next.from > next.to,
    };
    setErrors(bad);
    if (bad.customer || bad.range) return;
    onApply(next);
  }

  const select = (
    name: 'status' | 'payment' | 'delivery',
    options: readonly string[],
    label: string,
    prefix: string,
  ) => (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={`${uid}-${name}`}>
        {label}
      </label>
      <select
        id={`${uid}-${name}`}
        className={styles.select}
        value={draft[name] ?? ''}
        onChange={(e) => setDraft((d) => ({ ...d, [name]: e.target.value || null }))}
      >
        <option value="">{t('all')}</option>
        {options.map((value) => (
          <option key={value} value={value}>
            {t(`${prefix}.${value}` as 'status.confirmed')}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <form className={`${styles.toolbar} ${local.filters}`} onSubmit={apply} noValidate>
      {select('status', ORDER_FILTER_STATUSES, t('filterStatus'), 'status')}
      {select('payment', PAYMENT_FILTER_STATUSES, t('filterPayment'), 'paymentStatus')}
      {select('delivery', DELIVERY_FILTER_STATUSES, t('filterDelivery'), 'deliveryStatus')}
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-from`}>
          {t('filterFrom')}
        </label>
        <input
          id={`${uid}-from`}
          type="date"
          className={styles.input}
          value={draft.from ?? ''}
          aria-invalid={errors.range || undefined}
          aria-describedby={errors.range ? `${uid}-range-error` : undefined}
          onChange={(e) => set('from', e.target.value || null)}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-to`}>
          {t('filterTo')}
        </label>
        <input
          id={`${uid}-to`}
          type="date"
          className={styles.input}
          value={draft.to ?? ''}
          aria-invalid={errors.range || undefined}
          aria-describedby={errors.range ? `${uid}-range-error` : undefined}
          onChange={(e) => set('to', e.target.value || null)}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-number`}>
          {t('filterNumber')}
        </label>
        <input
          id={`${uid}-number`}
          className={styles.input}
          value={draft.orderNumber ?? ''}
          maxLength={40}
          autoComplete="off"
          onChange={(e) => set('orderNumber', e.target.value.toUpperCase() || null)}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-customer`}>
          {t('filterCustomer')}
        </label>
        <input
          id={`${uid}-customer`}
          className={styles.input}
          value={draft.customer ?? ''}
          maxLength={100}
          autoComplete="off"
          aria-invalid={errors.customer || undefined}
          aria-describedby={errors.customer ? `${uid}-customer-error` : undefined}
          onChange={(e) => set('customer', e.target.value || null)}
        />
      </div>
      <div className={`${styles.checkRow} ${local.reviewCheck}`}>
        <input
          id={`${uid}-review`}
          type="checkbox"
          checked={draft.review}
          onChange={(e) => set('review', e.target.checked)}
        />
        <label htmlFor={`${uid}-review`}>{t('filterReview')}</label>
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
            setErrors({});
            onApply(EMPTY_FILTERS);
          }}
        >
          {c('clear')}
        </button>
      </div>
      {errors.customer && (
        <p id={`${uid}-customer-error`} role="alert" className={`${styles.error} ${local.span}`}>
          {t('customerShort')}
        </p>
      )}
      {errors.range && (
        <p id={`${uid}-range-error`} role="alert" className={`${styles.error} ${local.span}`}>
          {t('rangeInvalid')}
        </p>
      )}
    </form>
  );
}
