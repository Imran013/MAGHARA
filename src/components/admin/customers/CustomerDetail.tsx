'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { AdminCustomerDetailView } from '@/contracts/admin-customers';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatMinor } from '../catalog/money';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { CustomerActionDialog, type CustomerAction } from './CustomerActionDialog';
import { availableActions, CUSTOMERS_PATH } from './customers-view';
import styles from '../Admin.module.css';
import local from './Customers.module.css';

export interface CustomerPermissions {
  write: boolean;
  orders: boolean;
}

/** One customer: profile, status and order summaries, with permission-gated actions. */
export function CustomerDetail({ id, can }: { id: string; can: CustomerPermissions }) {
  const t = useTranslations('admin.customers');
  const query = useAdminQuery<AdminCustomerDetailView>(`${CUSTOMERS_PATH}/${id}`);
  const [action, setAction] = useState<CustomerAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);

  // The button that started an action may be gone after the reload: land on the result message.
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const result = query.result;
  const customer = result?.ok ? result.data : null;

  return (
    <section className={styles.page} aria-labelledby="customer-title">
      <div>
        <Link href="/admin/musteriler" className={styles.cellLink}>
          {t('back')}
        </Link>
      </div>

      {result === null && <LoadingRows rows={6} />}
      {result && !result.ok && result.status === 404 && (
        <>
          <h1 id="customer-title" className={styles.title}>
            {t('notFoundTitle')}
          </h1>
          <p role="status" className={styles.notice}>
            {t('notFound')}
          </p>
        </>
      )}
      {result && !result.ok && result.status !== 404 && (
        <ErrorState failure={result} onRetry={query.reload} />
      )}

      {message && (
        <p ref={messageRef} role="status" tabIndex={-1} className={styles.notice}>
          {message}
        </p>
      )}

      {customer && (
        <>
          <div className={styles.header}>
            <h1 id="customer-title" className={styles.title}>
              {customer.fullName ?? t('anonymisedName')}
            </h1>
          </div>
          {customer.status === 'anonymised' && (
            <p role="status" className={styles.notice}>
              {t('anonymisedNotice')}
            </p>
          )}
          {customer.status === 'disabled' && (
            <p role="status" className={styles.notice}>
              {t('disabledNotice')}
            </p>
          )}
          <Profile customer={customer} />
          {can.write && <Actions customer={customer} onAction={setAction} />}
          <Orders customer={customer} canOpen={can.orders} />
          <CustomerActionDialog
            action={action}
            customerId={customer.id}
            onClose={() => setAction(null)}
            onStale={query.reload}
            onDone={(finished) => {
              setAction(null);
              setMessage(t(`done.${finished}`));
              query.reload();
            }}
          />
        </>
      )}
    </section>
  );
}

function Profile({ customer }: { customer: AdminCustomerDetailView }) {
  const t = useTranslations('admin.customers');
  const none = t('none');
  const yes = (value: boolean) => (value ? t('yes') : t('no'));
  return (
    <div className={local.panel}>
      <h2>{t('profile')}</h2>
      <dl className={local.facts}>
        <div>
          <dt>{t('colStatus')}</dt>
          <dd>{t(`status.${customer.status}`)}</dd>
        </div>
        <div>
          <dt>{t('colEmail')}</dt>
          <dd>{customer.email ?? none}</dd>
        </div>
        <div>
          <dt>{t('colPhone')}</dt>
          <dd>{customer.phone ?? none}</dd>
        </div>
        <div>
          <dt>{t('emailVerified')}</dt>
          <dd>{yes(customer.emailVerified)}</dd>
        </div>
        <div>
          <dt>{t('marketingConsent')}</dt>
          <dd>{yes(customer.marketingConsent)}</dd>
        </div>
        <div>
          <dt>{t('locale')}</dt>
          <dd>{customer.preferredLocale}</dd>
        </div>
        <div>
          <dt>{t('colCreated')}</dt>
          <dd>{formatDateTime(customer.createdAt, false)}</dd>
        </div>
        <div>
          <dt>{t('colLastLogin')}</dt>
          <dd>{customer.lastLoginAt ? formatDateTime(customer.lastLoginAt, false) : t('never')}</dd>
        </div>
        <div>
          <dt>{t('termsAccepted')}</dt>
          <dd>{formatDateTime(customer.termsAcceptedAt, false)}</dd>
        </div>
        {customer.anonymisedAt && (
          <div>
            <dt>{t('anonymisedAt')}</dt>
            <dd>{formatDateTime(customer.anonymisedAt, false)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function Actions({
  customer,
  onAction,
}: {
  customer: AdminCustomerDetailView;
  onAction: (action: CustomerAction) => void;
}) {
  const t = useTranslations('admin.customers');
  const allowed = availableActions(customer.status);
  if (!allowed.disable && !allowed.erasure) return null;
  return (
    <div className={styles.actions}>
      {allowed.disable && (
        <button
          type="button"
          className={`${styles.button} ${styles.danger}`}
          onClick={() => onAction('disable')}
        >
          {t('action.disable.title')}
        </button>
      )}
      {allowed.erasure && (
        <button type="button" className={styles.button} onClick={() => onAction('erasure')}>
          {t('action.erasure.title')}
        </button>
      )}
    </div>
  );
}

function Orders({ customer, canOpen }: { customer: AdminCustomerDetailView; canOpen: boolean }) {
  const t = useTranslations('admin.customers');
  const o = useTranslations('admin.orders');
  return (
    <div className={local.panel}>
      <h2>{t('ordersTitle', { count: customer.orderCount })}</h2>
      {customer.orders.length === 0 ? (
        <p className={local.muted}>{t('noOrders')}</p>
      ) : (
        <div className={styles.scroll} role="region" aria-label={t('ordersLabel')} tabIndex={0}>
          <table className={`${styles.table} ${styles.stackTable} ${local.list}`}>
            <caption className={styles.srOnly}>{t('ordersLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{o('colOrder')}</th>
                <th scope="col">{o('colStatus')}</th>
                <th scope="col">{o('colPayment')}</th>
                <th scope="col">{o('colDelivery')}</th>
                <th scope="col" className={styles.numeric}>
                  {o('colTotal')}
                </th>
                <th scope="col">{o('colPlaced')}</th>
              </tr>
            </thead>
            <tbody>
              {customer.orders.map((order) => (
                <tr key={order.id}>
                  <th scope="row">
                    {canOpen ? (
                      <Link
                        href={`/admin/siferisler/${order.id}`}
                        className={`${styles.cellLink} ${styles.nowrap}`}
                      >
                        {order.orderNumber}
                      </Link>
                    ) : (
                      order.orderNumber
                    )}
                  </th>
                  <td data-label={o('colStatus')}>{o(`status.${order.status}`)}</td>
                  <td data-label={o('colPayment')}>{o(`paymentStatus.${order.paymentStatus}`)}</td>
                  <td data-label={o('colDelivery')}>
                    {o(`deliveryStatus.${order.deliveryStatus}`)}
                  </td>
                  <td data-label={o('colTotal')} className={styles.numeric}>
                    {formatMinor(order.total.amountMinor)}
                  </td>
                  <td data-label={o('colPlaced')}>{formatDateTime(order.placedAt, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {customer.orderCount > customer.orders.length && (
        <p className={local.muted}>{t('ordersTruncated', { shown: customer.orders.length })}</p>
      )}
    </div>
  );
}
