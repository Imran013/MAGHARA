'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { AdminPaymentListItem } from '@/contracts/payments';
import type { Page } from '@/contracts/staff-admin';
import { buildSearch, parseTrail, stepBack, trailForNext } from '../admin-query';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatMinor } from '../catalog/money';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import {
  FILTER_STATUSES,
  parsePaymentFilters,
  paymentsListPath,
  type PaymentFilters,
} from './payments-view';
import styles from '../Admin.module.css';
import local from './Payments.module.css';

/** Payment attempts, newest first. Filters and cursor paging live in the URL. */
export function PaymentsList() {
  const t = useTranslations('admin.payments');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = parsePaymentFilters(params);
  const cursor = params.get('cursor');
  const trail = parseTrail(params.get('trail'));
  const list = useAdminQuery<Page<AdminPaymentListItem>>(paymentsListPath(filters, cursor));
  const page = list.result?.ok ? list.result.data : null;
  const filtered = Object.values(filters).some((value) => value !== null);

  function go(updates: Record<string, string | null>) {
    router.push(`${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`, {
      scroll: false,
    });
  }

  return (
    <section className={styles.page} aria-labelledby="payments-title">
      <div className={styles.header}>
        <h1 id="payments-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>

      {/* Remounted when the URL changes, so back/forward and "clear" reset the draft. */}
      <FilterForm
        key={`${filters.status}|${filters.review}|${filters.orderNumber}`}
        filters={filters}
        onApply={(next) =>
          go({
            status: next.status,
            reviewFlagged: next.review,
            orderNumber: next.orderNumber,
            cursor: null,
            trail: null,
          })
        }
      />

      {list.result === null && <LoadingRows rows={6} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}
      {page && page.items.length === 0 && (
        <p role="status" className={styles.notice}>
          {filtered ? t('emptyFilter') : t('empty')}
        </p>
      )}
      {page && page.items.length > 0 && (
        <div className={styles.scroll} role="region" aria-label={t('tableLabel')} tabIndex={0}>
          <table className={`${styles.table} ${styles.stackTable} ${local.list}`}>
            <caption className={styles.srOnly}>{t('tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colOrder')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colAmount')}
                </th>
                <th scope="col" className={styles.numeric}>
                  {t('colRefunded')}
                </th>
                <th scope="col">{t('colOrderStatus')}</th>
                <th scope="col">{t('colInitiated')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link
                      href={`${pathname}/${item.orderNumber}`}
                      className={`${styles.cellLink} ${styles.nowrap}`}
                    >
                      {item.orderNumber}
                    </Link>
                  </th>
                  <td data-label={t('colStatus')}>
                    <span className={styles.chipRow}>
                      <span className={styles.chip}>{t(`status.${item.status}`)}</span>
                      {item.isTest && <span className={styles.chip}>{t('test')}</span>}
                    </span>
                  </td>
                  <td data-label={t('colAmount')} className={styles.numeric}>
                    {formatMinor(item.amount.amountMinor)}
                  </td>
                  <td data-label={t('colRefunded')} className={styles.numeric}>
                    {formatMinor(item.refunded.amountMinor)}
                  </td>
                  <td data-label={t('colOrderStatus')}>
                    {t(`orderStatus.${item.orderStatus}`)}
                    {item.reviewReason && (
                      <div>
                        <span className={styles.chip}>{t(`review.${item.reviewReason}`)}</span>
                      </div>
                    )}
                  </td>
                  <td data-label={t('colInitiated')}>{formatDateTime(item.initiatedAt, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page && (cursor !== null || page.nextCursor !== null) && (
        <div className={styles.pager}>
          <button
            type="button"
            className={styles.button}
            disabled={cursor === null}
            onClick={() => {
              const back = stepBack(trail);
              go({ cursor: back.cursor, trail: back.trail.join(',') || null });
            }}
          >
            {c('previous')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={page.nextCursor === null}
            onClick={() =>
              go({ cursor: page.nextCursor, trail: trailForNext(trail, cursor).join(',') || null })
            }
          >
            {c('next')}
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
  filters: PaymentFilters;
  onApply: (next: PaymentFilters) => void;
}) {
  const t = useTranslations('admin.payments');
  const c = useTranslations('admin.common');
  const [status, setStatus] = useState<string>(filters.status ?? '');
  const [review, setReview] = useState<string>(filters.review ?? '');
  const [order, setOrder] = useState(filters.orderNumber ?? '');
  const [invalid, setInvalid] = useState(false);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const orderNumber = order.trim().toUpperCase();
    const next = parsePaymentFilters(
      new URLSearchParams({ status, reviewFlagged: review, orderNumber }),
    );
    if (orderNumber !== '' && next.orderNumber === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onApply(next);
  }

  return (
    <>
      <form className={styles.toolbar} onSubmit={apply} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="pay-status">
            {t('filterStatus')}
          </label>
          <select
            id="pay-status"
            className={styles.select}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">{t('all')}</option>
            {FILTER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`status.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="pay-review">
            {t('filterReview')}
          </label>
          <select
            id="pay-review"
            className={styles.select}
            value={review}
            onChange={(e) => setReview(e.target.value)}
          >
            <option value="">{t('all')}</option>
            <option value="true">{t('reviewOpen')}</option>
            <option value="false">{t('reviewNone')}</option>
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="pay-order">
            {t('filterOrder')}
          </label>
          <input
            id="pay-order"
            className={styles.input}
            value={order}
            maxLength={40}
            autoComplete="off"
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? 'pay-order-error' : undefined}
            onChange={(e) => setOrder(e.target.value)}
          />
        </div>
        <div className={styles.actions}>
          <button type="submit" className={`${styles.button} ${styles.primary}`}>
            {c('apply')}
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              setStatus('');
              setReview('');
              setOrder('');
              setInvalid(false);
              onApply({ status: null, review: null, orderNumber: null });
            }}
          >
            {c('clear')}
          </button>
        </div>
      </form>
      {invalid && (
        <p id="pay-order-error" role="alert" className={styles.error}>
          {t('orderInvalid')}
        </p>
      )}
    </>
  );
}
