'use client';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  refundBody,
  resolvePaymentBody,
  type RefundBody,
  type RefundView,
} from '@/contracts/payments';
import { adminFetch, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { formatMinor, minorToInput, parseManat } from '../catalog/money';
import { useStepUp } from '../StepUp';
import type { RefundRequest } from './OrderPayments';
import { PAYMENTS_PATH } from './payments-view';
import styles from '../Admin.module.css';

/** Failure of a payment action, worded for payments (the shared "restricted" text is about staff). */
export function ActionError({ failure }: { failure: AdminFailure }) {
  const t = useTranslations('admin.payments.errors');
  let text: ReactNode = <FailureText failure={failure} />;
  if (failure.slug === 'conflict' || failure.slug === 'invalid-state-transition') text = t('state');
  else if (failure.slug === 'service-unavailable') text = t('provider');
  else if (failure.slug === 'idempotency-key-reused') text = t('keyReused');
  else if (failure.fields.amountMinor) text = t('tooMuch');
  return (
    <p role="alert" className={styles.error}>
      {text}
    </p>
  );
}

interface RefundProps {
  paymentId: string;
  remaining: number;
  requestFor: (paymentId: string, body: RefundBody) => RefundRequest;
  onClose: () => void;
  onSettled: (request: RefundRequest, refund: RefundView) => void;
  onStale: () => void;
}

export function RefundDialog({ open, ...props }: RefundProps & { open: boolean }) {
  const t = useTranslations('admin.payments');
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog
      open={open}
      title={t('refundTitle')}
      onClose={props.onClose}
      onCancelRequest={() => {
        if (!busy) props.onClose();
      }}
    >
      <RefundForm {...props} busy={busy} setBusy={setBusy} />
    </AdminDialog>
  );
}

function RefundForm({
  paymentId,
  remaining,
  busy,
  setBusy,
  requestFor,
  onClose,
  onSettled,
  onStale,
}: RefundProps & { busy: boolean; setBusy: (busy: boolean) => void }) {
  const t = useTranslations('admin.payments');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();
  const [amount, setAmount] = useState(() => minorToInput(remaining));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({});
  const [failure, setFailure] = useState<AdminFailure | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const money = parseManat(amount);
    const next: typeof errors = {};
    if (!money.ok || money.minor < 1) next.amount = t('errors.amount');
    else if (money.minor > remaining) next.amount = t('errors.tooMuch');
    if (reason.trim() === '') next.reason = t('errors.reason');
    setErrors(next);
    setFailure(null);
    const body = refundBody.safeParse({ amountMinor: money.ok ? money.minor : 0, reason });
    if (next.amount || next.reason || !body.success) return;
    const request = requestFor(paymentId, body.data);
    setBusy(true);
    const result = await stepUp(() =>
      adminFetch<RefundView>('POST', `${PAYMENTS_PATH}/${paymentId}/refunds`, {
        body: request.body,
        idempotencyKey: request.key,
      }),
    );
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      // The server may have changed even though no answer arrived.
      if (result.slug !== 'two-factor-required') onStale();
      return;
    }
    onSettled(request, result.data);
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <p>{t('refundRemaining', { amount: formatMinor(remaining) })}</p>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="refund-amount">
          {t('amountLabel')}
        </label>
        <input
          id="refund-amount"
          className={styles.input}
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          aria-invalid={errors.amount ? true : undefined}
          aria-describedby={errors.amount ? 'refund-amount-error' : undefined}
          onChange={(e) => setAmount(e.target.value)}
        />
        {errors.amount && (
          <p id="refund-amount-error" role="alert" className={styles.error}>
            {errors.amount}
          </p>
        )}
      </div>
      <ReasonField id="refund-reason" value={reason} error={errors.reason} onChange={setReason} />
      {failure && <ActionError failure={failure} />}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} disabled={busy} onClick={onClose}>
          {c('cancel')}
        </button>
        <button type="submit" className={`${styles.button} ${styles.primary}`} aria-disabled={busy}>
          {busy ? t('sending') : t('refundSubmit')}
        </button>
      </div>
    </form>
  );
}

function ReasonField({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('admin.payments');
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {t('reasonLabel')}
      </label>
      <textarea
        id={id}
        className={styles.textarea}
        maxLength={300}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

interface ResolveProps {
  paymentId: string;
  onClose: () => void;
  onResolved: (status: 'paid' | 'failed') => void;
  onStale: () => void;
}

export function ResolveDialog({ open, ...props }: ResolveProps & { open: boolean }) {
  const t = useTranslations('admin.payments');
  return (
    <AdminDialog open={open} title={t('resolveTitle')} onClose={props.onClose}>
      <ResolveForm {...props} />
    </AdminDialog>
  );
}

function ResolveForm({ paymentId, onClose, onResolved, onStale }: ResolveProps) {
  const t = useTranslations('admin.payments');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ to?: string; reason?: string }>({});
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const body = resolvePaymentBody.safeParse({ to, reason });
    setFailure(null);
    setErrors({
      ...(to === '' ? { to: t('errors.decision') } : {}),
      ...(reason.trim() === '' ? { reason: t('errors.reason') } : {}),
    });
    if (!body.success) return;
    setBusy(true);
    const result = await stepUp(() =>
      adminFetch('POST', `${PAYMENTS_PATH}/${paymentId}/resolve`, { body: body.data }),
    );
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      if (result.slug !== 'two-factor-required') onStale();
      return;
    }
    onResolved(body.data.to);
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <p>{t('resolveBody')}</p>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="resolve-to">
          {t('decisionLabel')}
        </label>
        <select
          id="resolve-to"
          className={styles.select}
          value={to}
          aria-invalid={errors.to ? true : undefined}
          aria-describedby={errors.to ? 'resolve-to-error' : undefined}
          onChange={(e) => setTo(e.target.value)}
        >
          <option value="">{t('decisionChoose')}</option>
          <option value="paid">{t('status.paid')}</option>
          <option value="failed">{t('status.failed')}</option>
        </select>
        {errors.to && (
          <p id="resolve-to-error" role="alert" className={styles.error}>
            {errors.to}
          </p>
        )}
      </div>
      <ReasonField id="resolve-reason" value={reason} error={errors.reason} onChange={setReason} />
      {failure && <ActionError failure={failure} />}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} onClick={onClose}>
          {c('cancel')}
        </button>
        <button type="submit" className={`${styles.button} ${styles.primary}`} aria-disabled={busy}>
          {busy ? t('sending') : t('resolveSubmit')}
        </button>
      </div>
    </form>
  );
}
