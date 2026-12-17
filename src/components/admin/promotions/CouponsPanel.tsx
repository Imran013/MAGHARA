'use client';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import type { AdminCouponView, AdminPromotionView } from '@/contracts/admin-promotions';
import { adminFetch, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { displayCode, parseLimit, PROMOTIONS_PATH } from './promotions-view';
import styles from '../Admin.module.css';
import local from './Promotions.module.css';

const CODE_PATTERN = /^[A-Za-z0-9_-]{3,40}$/;

/** Coupon codes of one promotion: add, copy and disable. Codes are shown upper-case. */
export function CouponsPanel({
  promotion,
  canWrite,
  onChanged,
}: {
  promotion: AdminPromotionView;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('admin.promotions');
  const uid = useId();
  const run = useStepUp();
  const [code, setCode] = useState('');
  const [total, setTotal] = useState('');
  const [perCustomer, setPerCustomer] = useState('');
  const [errors, setErrors] = useState<{ code?: string; total?: string; per?: string }>({});
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [rowFailure, setRowFailure] = useState<{ id: string; failure: AdminFailure } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const archived = promotion.status === 'archived';

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    setMessage(null);
    const next: { code?: string; total?: string; per?: string } = {};
    const trimmed = code.trim();
    if (trimmed !== '' && !CODE_PATTERN.test(trimmed)) next.code = t('errors.codeInvalid');
    const usageLimitTotal = parseLimit(total);
    if (usageLimitTotal === 'invalid') next.total = t('errors.limitInvalid');
    const usageLimitPerCustomer = parseLimit(perCustomer);
    if (usageLimitPerCustomer === 'invalid') next.per = t('errors.limitInvalid');
    setErrors(next);
    if (next.code || next.total || next.per) return;
    setBusy('add');
    const result = await run(() =>
      adminFetch<AdminCouponView>('POST', `${PROMOTIONS_PATH}/${promotion.id}/coupons`, {
        body: {
          ...(trimmed === '' ? {} : { code: trimmed }),
          usageLimitTotal: usageLimitTotal === 'invalid' ? null : usageLimitTotal,
          usageLimitPerCustomer: usageLimitPerCustomer === 'invalid' ? null : usageLimitPerCustomer,
        },
      }),
    );
    setBusy(null);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setCode('');
    setTotal('');
    setPerCustomer('');
    setMessage(t('couponAdded', { code: displayCode(result.data.code) }));
    onChanged();
  }

  async function disable(coupon: AdminCouponView) {
    if (busy) return;
    setRowFailure(null);
    setMessage(null);
    setBusy(coupon.id);
    const result = await run(() =>
      adminFetch<AdminCouponView>(
        'POST',
        `${PROMOTIONS_PATH}/${promotion.id}/coupons/${coupon.id}/disable`,
        { body: {} },
      ),
    );
    setBusy(null);
    if (!result.ok) {
      setRowFailure({ id: coupon.id, failure: result });
      return;
    }
    setMessage(t('couponDisabled', { code: displayCode(coupon.code) }));
    onChanged();
  }

  async function copy(coupon: AdminCouponView) {
    try {
      await navigator.clipboard.writeText(displayCode(coupon.code));
      setMessage(t('copied', { code: displayCode(coupon.code) }));
    } catch {
      setMessage(t('copyFailed'));
    }
  }

  const limit = (n: number | null) => (n === null ? t('unlimited') : String(n));

  return (
    <section className={local.panel} aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{t('couponsTitle')}</h2>
      {promotion.isAutomatic && <p className={local.muted}>{t('couponsAutomaticNote')}</p>}

      {promotion.coupons.length === 0 ? (
        <p className={local.muted}>{t('couponsEmpty')}</p>
      ) : (
        <div className={styles.scroll} role="region" aria-label={t('couponsTitle')} tabIndex={0}>
          <table className={`${styles.table} ${styles.stackTable} ${local.list}`}>
            <caption className={styles.srOnly}>{t('couponsTitle')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colCode')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col">{t('fieldLimitTotal')}</th>
                <th scope="col">{t('fieldLimitPerCustomer')}</th>
                <th scope="col">{t('colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {promotion.coupons.map((coupon) => (
                <tr key={coupon.id}>
                  <th scope="row">
                    <span className={local.code}>{displayCode(coupon.code)}</span>
                  </th>
                  <td data-label={t('colStatus')}>
                    <span className={styles.badge}>{t(`couponStatus.${coupon.status}`)}</span>
                  </td>
                  <td data-label={t('fieldLimitTotal')}>{limit(coupon.usageLimitTotal)}</td>
                  <td data-label={t('fieldLimitPerCustomer')}>
                    {limit(coupon.usageLimitPerCustomer)}
                  </td>
                  <td data-label={t('colActions')}>
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.button}
                        aria-label={t('copyCode', { code: displayCode(coupon.code) })}
                        onClick={() => void copy(coupon)}
                      >
                        {t('copy')}
                      </button>
                      {canWrite && coupon.status === 'active' && (
                        <button
                          type="button"
                          className={styles.button}
                          aria-disabled={busy === coupon.id}
                          aria-label={t('disableCode', { code: displayCode(coupon.code) })}
                          onClick={() => void disable(coupon)}
                        >
                          {t('disable')}
                        </button>
                      )}
                    </div>
                    {rowFailure?.id === coupon.id && (
                      <p role="alert" className={styles.error}>
                        <FailureText failure={rowFailure.failure} />
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {message && (
        <p role="status" className={styles.notice}>
          {message}
        </p>
      )}

      {canWrite && !archived && (
        <form className={local.form} onSubmit={add} noValidate aria-label={t('couponAddLabel')}>
          <div className={styles.fieldPair}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-code`}>
                {t('fieldCode')}
              </label>
              <input
                id={`${uid}-code`}
                className={`${styles.input} ${local.codeInput}`}
                value={code}
                maxLength={40}
                autoComplete="off"
                autoCapitalize="characters"
                aria-invalid={errors.code ? true : undefined}
                aria-describedby={`${uid}-code-hint${errors.code ? ` ${uid}-code-error` : ''}`}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
              <span id={`${uid}-code-hint`} className={styles.hint}>
                {t('codeHint')}
              </span>
              {errors.code && (
                <p id={`${uid}-code-error`} role="alert" className={styles.error}>
                  {errors.code}
                </p>
              )}
            </div>
          </div>
          <div className={styles.fieldPair}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-total`}>
                {t('fieldLimitTotal')}
              </label>
              <input
                id={`${uid}-total`}
                className={styles.input}
                inputMode="numeric"
                autoComplete="off"
                value={total}
                aria-invalid={errors.total ? true : undefined}
                aria-describedby={errors.total ? `${uid}-total-error` : undefined}
                onChange={(e) => setTotal(e.target.value)}
              />
              {errors.total && (
                <p id={`${uid}-total-error`} role="alert" className={styles.error}>
                  {errors.total}
                </p>
              )}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-per`}>
                {t('fieldLimitPerCustomer')}
              </label>
              <input
                id={`${uid}-per`}
                className={styles.input}
                inputMode="numeric"
                autoComplete="off"
                value={perCustomer}
                aria-invalid={errors.per ? true : undefined}
                aria-describedby={errors.per ? `${uid}-per-error` : undefined}
                onChange={(e) => setPerCustomer(e.target.value)}
              />
              {errors.per && (
                <p id={`${uid}-per-error`} role="alert" className={styles.error}>
                  {errors.per}
                </p>
              )}
            </div>
          </div>
          {failure && (
            <p role="alert" className={styles.error}>
              {failure.slug === 'conflict' ? (
                t('errors.codeTaken')
              ) : failure.status === 422 ? (
                t('errors.codeInvalid')
              ) : (
                <FailureText failure={failure} />
              )}
            </p>
          )}
          <div className={styles.actions}>
            <button
              type="submit"
              className={`${styles.button} ${styles.primary}`}
              aria-disabled={busy === 'add'}
            >
              {busy === 'add' ? t('saving') : t('couponAdd')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
