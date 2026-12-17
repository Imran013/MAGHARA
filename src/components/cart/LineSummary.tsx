'use client';
import { useLocale, useTranslations } from 'next-intl';
import type { CartLine } from '@/contracts/cart';
import { formatMinor } from '@/lib/box-builder-ui/format';
import { issueMessageKey } from '@/lib/cart-ui/api';
import type { ViewCart } from './promotion';
import styles from './Cart.module.css';

export function useMoney() {
  const locale = useLocale();
  return (minor: number) => formatMinor(minor, locale);
}

/** Box contents, card text and problems of one cart line. */
export function LineDetails({ line }: { line: CartLine }) {
  const t = useTranslations('cart');
  return (
    <>
      {line.items.length > 0 ? (
        <details className={styles.contents}>
          <summary>{t('contents')}</summary>
          <ul>
            {line.items.map((i) => (
              <li key={i.variantId}>{`${i.name ?? t('gone')} × ${i.quantity}`}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {line.giftMessage ? (
        <p className={styles.muted}>{`${t('message')}: “${line.giftMessage}”`}</p>
      ) : null}
      {line.issues.map((issue, i) => (
        <p key={i} className={styles.error}>
          {t(`issue.${issueMessageKey(issue.code, issue)}`, {
            ...(issue.available === undefined ? {} : { available: issue.available }),
            ...(issue.max === undefined ? {} : { max: issue.max }),
          })}
        </p>
      ))}
    </>
  );
}

/** Read-only recap of the lines, used beside the checkout form. */
export function LineList({ lines }: { lines: ViewCart['lines'] }) {
  const t = useTranslations('cart');
  const money = useMoney();
  return (
    <ul className={styles.recap}>
      {lines.map((line) => (
        <li key={line.id}>
          <div className={styles.recapRow}>
            <span>{`${line.name ?? (line.type === 'custom_box' ? t('customBox') : t('gone'))} × ${line.quantity}`}</span>
            <span className={styles.num}>
              {line.lineTotal &&
              line.discountedTotalMinor != null &&
              (line.savingsMinor ?? 0) > 0 ? (
                <>
                  <s className={styles.was}>
                    <span className={styles.vh}>{`${t('wasPrice')}: `}</span>
                    {money(line.lineTotal.amountMinor)}
                  </s>{' '}
                  <span className={styles.vh}>{`${t('nowPrice')}: `}</span>
                  {money(line.discountedTotalMinor)}
                </>
              ) : line.lineTotal ? (
                money(line.lineTotal.amountMinor)
              ) : (
                '—'
              )}
            </span>
          </div>
          <LineDetails line={line} />
        </li>
      ))}
    </ul>
  );
}
