'use client';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import type { AdminPromotionUsageView } from '@/contracts/admin-promotions';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatMinor } from '../catalog/money';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { displayCode, PROMOTIONS_PATH } from './promotions-view';
import styles from '../Admin.module.css';
import local from './Promotions.module.css';

/** Redemption totals and the newest orders that used the promotion. Carries no customer data. */
export function UsagePanel({ id, limitTotal }: { id: string; limitTotal: number | null }) {
  const t = useTranslations('admin.promotions');
  const uid = useId();
  const query = useAdminQuery<AdminPromotionUsageView>(`${PROMOTIONS_PATH}/${id}/usage`);
  const result = query.result;
  const usage = result?.ok ? result.data : null;

  return (
    <section className={local.panel} aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{t('usageTitle')}</h2>
      {result === null && <LoadingRows rows={3} />}
      {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
      {usage && (
        <>
          <dl className={local.facts}>
            <div>
              <dt>{t('usageUsed')}</dt>
              <dd>
                {limitTotal === null
                  ? usage.counted + usage.reserved
                  : `${usage.counted + usage.reserved} / ${limitTotal}`}
              </dd>
            </div>
            <div>
              <dt>{t('usageCounted')}</dt>
              <dd>{usage.counted}</dd>
            </div>
            <div>
              <dt>{t('usageReserved')}</dt>
              <dd>{usage.reserved}</dd>
            </div>
            <div>
              <dt>{t('usageReleased')}</dt>
              <dd>{usage.released}</dd>
            </div>
            <div>
              <dt>{t('usageDiscountCounted')}</dt>
              <dd>{formatMinor(usage.discountCounted.amountMinor)}</dd>
            </div>
            <div>
              <dt>{t('usageDiscountReserved')}</dt>
              <dd>{formatMinor(usage.discountReserved.amountMinor)}</dd>
            </div>
          </dl>
          {usage.orders.length === 0 ? (
            <p role="status" className={local.muted}>
              {t('usageEmpty')}
            </p>
          ) : (
            <div className={styles.scroll} role="region" aria-label={t('usageOrders')} tabIndex={0}>
              <table className={`${styles.table} ${styles.stackTable} ${local.list}`}>
                <caption className={styles.srOnly}>{t('usageOrders')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('colOrder')}</th>
                    <th scope="col">{t('colDate')}</th>
                    <th scope="col">{t('colState')}</th>
                    <th scope="col">{t('colCode')}</th>
                    <th scope="col" className={styles.numeric}>
                      {t('colDiscount')}
                    </th>
                    <th scope="col" className={styles.numeric}>
                      {t('colTotal')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {usage.orders.map((order) => (
                    <tr key={order.orderNumber}>
                      <th scope="row">{order.orderNumber}</th>
                      <td data-label={t('colDate')}>{formatDateTime(order.placedAt, false)}</td>
                      <td data-label={t('colState')}>{t(`redemption.${order.state}`)}</td>
                      <td data-label={t('colCode')}>
                        {order.couponCode ? (
                          <span className={local.code}>{displayCode(order.couponCode)}</span>
                        ) : (
                          t('none')
                        )}
                      </td>
                      <td data-label={t('colDiscount')} className={styles.numeric}>
                        {formatMinor(order.discount.amountMinor)}
                      </td>
                      <td data-label={t('colTotal')} className={styles.numeric}>
                        {formatMinor(order.total.amountMinor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {usage.ordersCapped && <p className={local.muted}>{t('usageCapped')}</p>}
        </>
      )}
    </section>
  );
}
