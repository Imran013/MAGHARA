'use client';
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { useMoney } from '@/components/cart/LineSummary';
import type { OrderDetailView } from '@/contracts/orders';
import { formatDate, formatDateTime, statusLabel } from './status';
import styles from './Orders.module.css';

/** Read-only order: statuses, timeline, lines, totals, delivery and contact. Masked fields arrive as `null` and are not shown. */
export function OrderDetail({ order }: { order: OrderDetailView }) {
  const t = useTranslations('orders');
  const d = useTranslations('orders.detail');
  const money = useMoney();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const { contact, address, delivery } = order;
  const contactRows = [
    [d('name'), contact.name],
    [d('email'), contact.email],
    [d('phone'), contact.phone],
  ].filter((row): row is [string, string] => row[1] !== null);
  const addressText = address
    ? [
        address.recipientName,
        address.city,
        address.district,
        address.streetLine,
        address.building,
        address.apartment,
      ]
        .filter((part): part is string => Boolean(part))
        .join(', ')
    : '';
  const deliveryText = delivery
    ? [
        delivery.type === 'pickup' ? d('pickup') : d('courier'),
        delivery.method,
        delivery.pickupPoint?.name,
        delivery.pickupPoint?.address,
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <div className={styles.detail}>
      <p className={styles.muted}>{d('placed', { date: formatDate(order.placedAt) })}</p>
      {order.masked ? (
        <p className={styles.notice} role="note">
          {d('masked')}
        </p>
      ) : null}

      <section className={styles.block} aria-labelledby={id('status')}>
        <h2 id={id('status')}>{d('statusHeading')}</h2>
        <dl className={styles.facts}>
          <div>
            <dt>{d('order')}</dt>
            <dd>{statusLabel(t, 'order', order.status)}</dd>
          </div>
          <div>
            <dt>{d('payment')}</dt>
            <dd>{statusLabel(t, 'payment', order.paymentStatus)}</dd>
          </div>
          <div>
            <dt>{d('delivery')}</dt>
            <dd>{statusLabel(t, 'delivery', order.deliveryStatus)}</dd>
          </div>
        </dl>
        {delivery?.trackingNote ? (
          <p className={styles.trackingNote}>
            <span className={styles.muted}>{`${d('trackingNote')}: `}</span>
            {delivery.trackingNote}
          </p>
        ) : null}
      </section>

      <section className={styles.block} aria-labelledby={id('timeline')}>
        <h2 id={id('timeline')}>{d('timeline')}</h2>
        {order.timeline.length === 0 ? (
          <p className={styles.muted}>{d('timelineEmpty')}</p>
        ) : (
          <ol className={styles.timeline}>
            {order.timeline.map((event, index) => (
              <li
                key={`${event.kind}-${event.status}-${event.at}-${index}`}
                data-current={index === order.timeline.length - 1}
              >
                <span>{`${t(`kind.${event.kind}`)}: ${statusLabel(t, event.kind, event.status)}`}</span>
                <time className={styles.muted} dateTime={event.at}>
                  {formatDateTime(event.at)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className={styles.block} aria-labelledby={id('items')}>
        <h2 id={id('items')}>{d('items')}</h2>
        <ul className={styles.lines}>
          {order.lines.map((line, index) => (
            <li key={`${line.sku}-${index}`} className={styles.line}>
              <strong>{line.name}</strong>
              <span className={styles.muted}>
                {`${d('quantity')}: ${line.quantity} × ${money(line.unitPrice.amountMinor)}`}
              </span>
              <span>{`${d('lineTotal')}: ${money(line.lineTotal.amountMinor)}`}</span>
              {line.children.length > 0 ? (
                <ul className={styles.sub}>
                  {line.children.map((child, i) => (
                    <li key={`${child.sku}-${i}`}>{`${child.name} × ${child.quantity}`}</li>
                  ))}
                </ul>
              ) : null}
              {line.giftMessage ? (
                <span className={styles.muted}>{`${d('giftMessage')}: “${line.giftMessage}”`}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.block} aria-labelledby={id('totals')}>
        <h2 id={id('totals')}>{d('totals')}</h2>
        <dl className={styles.totals}>
          <div>
            <dt>{d('subtotal')}</dt>
            <dd>{money(order.totals.subtotal.amountMinor)}</dd>
          </div>
          {order.totals.discount.amountMinor > 0 ? (
            <div>
              <dt>{d('discount')}</dt>
              <dd>{`-${money(order.totals.discount.amountMinor)}`}</dd>
            </div>
          ) : null}
          <div>
            <dt>{d('deliveryFee')}</dt>
            <dd>{money(order.totals.delivery.amountMinor)}</dd>
          </div>
          <div>
            <dt>{d('tax')}</dt>
            <dd>{money(order.totals.tax.amountMinor)}</dd>
          </div>
          <div className={styles.grand}>
            <dt>{d('total')}</dt>
            <dd>{money(order.totals.total.amountMinor)}</dd>
          </div>
        </dl>
      </section>

      {deliveryText || addressText || contactRows.length > 0 ? (
        <section className={styles.block} aria-labelledby={id('delivery')}>
          <h2 id={id('delivery')}>{d('deliveryHeading')}</h2>
          <dl className={styles.facts}>
            {deliveryText ? (
              <div>
                <dt>{d('delivery')}</dt>
                <dd>{deliveryText}</dd>
              </div>
            ) : null}
            {addressText ? (
              <div>
                <dt>{d('address')}</dt>
                <dd>{addressText}</dd>
              </div>
            ) : null}
            {contactRows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
