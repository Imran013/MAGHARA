'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { Cart, CartLine } from '@/contracts/cart';
import { Link } from '@/i18n/navigation';
import { getCart, issueMessageKey, removeLine, setQuantity, type Result } from '@/lib/cart-ui/api';
import styles from './Cart.module.css';
import { LineDetails, useMoney } from './LineSummary';

export function CartView() {
  const t = useTranslations('cart');
  const locale = useLocale();
  const money = useMoney();
  const [cart, setCart] = useState<Cart | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    const res = await getCart(locale);
    if (res.ok) setCart(res.data);
    setFailed(!res.ok);
  }, [locale]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  async function change(line: CartLine, run: () => Promise<Result<Cart>>, done: string) {
    if (busy) return false;
    setBusy(line.id);
    setError('');
    setStatus('');
    const res = await run();
    if (res.ok) {
      setCart(res.data);
      setStatus(done);
    } else {
      // A refused write carries no stock figure; only the line limit is known here.
      const figures = { max: cart?.limits.maxQuantityPerLine ?? 0 };
      setError(
        res.status === 422
          ? t(`issue.${issueMessageKey(res.errors[0]?.code, figures)}`, figures)
          : res.status === 429
            ? t('rateLimited')
            : t('updateFailed'),
      );
      // A line another tab removed, or a changed cart: show what the server has now.
      if (res.status === 404) await load();
    }
    setBusy(null);
    return res.ok;
  }

  const nameOf = (line: CartLine) =>
    line.name ?? (line.type === 'custom_box' ? t('customBox') : t('gone'));
  const hrefOf = (line: CartLine) => {
    if (!line.slug || line.type === 'custom_box') return null;
    const en = locale === 'en';
    const base =
      line.type === 'gift_box'
        ? en
          ? '/en/gift-boxes'
          : '/hediyye-qutulari'
        : en
          ? '/en/product'
          : '/mehsul';
    return `${base}/${encodeURIComponent(line.slug)}`;
  };

  if (!cart) {
    return (
      <div className={styles.page}>
        <h1>{t('title')}</h1>
        {failed ? (
          <div className={styles.alert} role="alert">
            <p>{t('loadFailed')}</p>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setFailed(false);
                void load();
              }}
            >
              {t('retry')}
            </button>
          </div>
        ) : (
          <div aria-busy="true">
            <p className={styles.vh} role="status">
              {t('loading')}
            </p>
            <div className={styles.skeleton} aria-hidden="true" />
            <div className={styles.skeleton} aria-hidden="true" />
          </div>
        )}
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <div className={styles.page}>
        <h1 ref={heading} tabIndex={-1}>
          {t('emptyTitle')}
        </h1>
        <p>{t('emptyText')}</p>
        <div className={styles.row}>
          <Link href="/hediyye-tap" prefetch={false} className={styles.primary}>
            {t('findGift')}
          </Link>
          <Link href="/kataloq" prefetch={false} className={styles.secondary}>
            {t('browse')}
          </Link>
        </div>
        <p className={styles.vh} role="status">
          {status}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <h1 ref={heading} tabIndex={-1}>
        {t('title')} <span className={styles.count}>{t('count', { count: cart.itemCount })}</span>
      </h1>
      <p className={styles.vh} role="status">
        {status}
      </p>
      {error ? (
        <div className={styles.alert} role="alert">
          <p>{error}</p>
        </div>
      ) : null}
      <div className={styles.layout}>
        <ul className={styles.lines}>
          {cart.lines.map((line) => {
            const name = nameOf(line);
            const href = hrefOf(line);
            const max = cart.limits.maxQuantityPerLine;
            const set = (q: number) =>
              change(line, () => setQuantity(locale, line.id, q), t('updated', { name }));
            return (
              <li key={line.id} className={styles.line} aria-busy={busy === line.id}>
                <div className={styles.lineMain}>
                  <h2 className={styles.lineName}>
                    {href ? (
                      <a href={href} className={styles.link}>
                        {name}
                      </a>
                    ) : (
                      name
                    )}
                  </h2>
                  {line.unitPrice ? (
                    <p className={styles.muted}>
                      {t('each', { price: money(line.unitPrice.amountMinor) })}
                    </p>
                  ) : null}
                  {line.ageRestricted ? <p className={styles.muted}>{t('age')}</p> : null}
                  <LineDetails line={line} />
                </div>
                <p className={`${styles.num} ${styles.lineTotal}`}>
                  {line.lineTotal ? money(line.lineTotal.amountMinor) : '—'}
                </p>
                <div className={styles.lineActions}>
                  <div className={styles.stepper} role="group" aria-label={t('quantity', { name })}>
                    <button
                      type="button"
                      aria-label={t('decrease', { name })}
                      aria-disabled={busy !== null || line.quantity <= 1}
                      onClick={() => line.quantity > 1 && void set(line.quantity - 1)}
                    >
                      {'−'}
                    </button>
                    <span className={styles.num}>{line.quantity}</span>
                    <button
                      type="button"
                      aria-label={t('increase', { name })}
                      aria-disabled={busy !== null || line.quantity >= max}
                      onClick={() => line.quantity < max && void set(line.quantity + 1)}
                    >
                      {'+'}
                    </button>
                  </div>
                  <button
                    type="button"
                    className={styles.textButton}
                    aria-label={t('removeNamed', { name })}
                    aria-disabled={busy !== null}
                    onClick={async () => {
                      const ok = await change(
                        line,
                        () => removeLine(locale, line.id),
                        t('removed', { name }),
                      );
                      // The row is gone: focus must not fall back to the document.
                      if (ok) requestAnimationFrame(() => heading.current?.focus());
                    }}
                  >
                    {t('remove')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <dl className={styles.summary} aria-live="polite">
          <div className={styles.total}>
            <dt>{t('subtotal')}</dt>
            <dd>{money(cart.subtotal.amountMinor)}</dd>
          </div>
          <div>
            <dt>{t('delivery')}</dt>
            <dd>{t('deliveryLater')}</dd>
          </div>
        </dl>
        <div className={styles.cta}>
          {cart.hasIssues ? (
            <>
              <button
                type="button"
                className={styles.primary}
                aria-disabled="true"
                aria-describedby="cart-blocked"
              >
                {t('checkout')}
              </button>
              <p id="cart-blocked" className={styles.error}>
                {t('blocked')}
              </p>
            </>
          ) : (
            <Link href="/sifaris" prefetch={false} className={styles.primary}>
              {t('checkout')}
            </Link>
          )}
          <Link href="/kataloq" prefetch={false} className={styles.link}>
            {t('keepShopping')}
          </Link>
        </div>
      </div>
    </div>
  );
}
