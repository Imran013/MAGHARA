'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { addLine, issueMessageKey } from '@/lib/cart-ui/api';
import styles from './Cart.module.css';

/** Adds one unit of a variant (product or gift box). The server decides whether it can be sold. */
export function AddToCart({ variantId, available }: { variantId: string; available: boolean }) {
  const t = useTranslations('cart');
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  // Keyed by variant so a message never follows the buyer to another choice.
  const [note, setNote] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const mine = note?.id === variantId ? note : null;

  async function add() {
    if (busy || !available) return;
    setBusy(true);
    setNote(null);
    const res = await addLine(locale, { variantId, quantity: 1 });
    setBusy(false);
    if (res.ok) setNote({ id: variantId, ok: true, text: t('added') });
    else {
      // A refused write carries no quantities, so the message must not quote any.
      const text =
        res.status === 422
          ? t(`issue.${issueMessageKey(res.errors[0]?.code)}`)
          : res.status === 429
            ? t('rateLimited')
            : t('addFailed');
      setNote({ id: variantId, ok: false, text });
    }
  }

  return (
    <div className={styles.add}>
      <button
        type="button"
        className={styles.primary}
        aria-disabled={busy || !available}
        onClick={add}
      >
        {busy ? t('adding') : t('add')}
      </button>
      <div role="status" className={styles.addNote}>
        {mine ? (
          <>
            <p className={mine.ok ? undefined : styles.error}>{mine.text}</p>
            {mine.ok ? (
              <Link href="/sebet" prefetch={false} className={styles.link}>
                {t('viewCart')}
              </Link>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
