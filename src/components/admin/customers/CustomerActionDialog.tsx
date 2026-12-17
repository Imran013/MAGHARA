'use client';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { adminCustomerDisableBody, adminCustomerErasureBody } from '@/contracts/admin-customers';
import { adminFetch, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { CUSTOMERS_PATH, textError } from './customers-view';
import styles from '../Admin.module.css';
import local from './Customers.module.css';

export type CustomerAction = 'disable' | 'erasure';

export function CustomerActionDialog({
  action,
  customerId,
  onClose,
  onDone,
  onStale,
}: {
  action: CustomerAction | null;
  customerId: string;
  onClose: () => void;
  onDone: (action: CustomerAction) => void;
  onStale: () => void;
}) {
  const t = useTranslations('admin.customers');
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog
      open={action !== null}
      title={action ? t(`action.${action}.title`) : ''}
      onClose={onClose}
      onCancelRequest={() => {
        if (!busy) onClose();
      }}
    >
      {action && (
        <ActionForm
          action={action}
          customerId={customerId}
          busy={busy}
          setBusy={setBusy}
          onClose={onClose}
          onDone={onDone}
          onStale={onStale}
        />
      )}
    </AdminDialog>
  );
}

function ActionForm({
  action,
  customerId,
  busy,
  setBusy,
  onClose,
  onDone,
  onStale,
}: {
  action: CustomerAction;
  customerId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
  onDone: (action: CustomerAction) => void;
  onStale: () => void;
}) {
  const t = useTranslations('admin.customers');
  const c = useTranslations('admin.common');
  const uid = useId();
  const run = useStepUp();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  // Disable: reason optional. Erasure: note required.
  const optional = action === 'disable';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    const problem = optional && text.trim() === '' ? null : textError(text, 3, 300);
    if (problem) {
      setError(t(`errors.${problem}`, { min: 3, max: 300 }));
      return;
    }
    setError(null);
    const parsed =
      action === 'disable'
        ? adminCustomerDisableBody.safeParse(text.trim() === '' ? {} : { reason: text })
        : adminCustomerErasureBody.safeParse({ note: text });
    if (!parsed.success) return;
    setBusy(true);
    const path = `${CUSTOMERS_PATH}/${customerId}/${action === 'disable' ? 'disable' : 'analytics-erasure'}`;
    const result = await run(() => adminFetch('POST', path, { body: parsed.data }));
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      if (result.slug === 'conflict') onStale();
      return;
    }
    onDone(action);
  }

  let failureText;
  if (failure) {
    if (failure.slug === 'conflict') failureText = t('errors.state');
    else if (failure.status === 404) failureText = t('errors.gone');
    else if (failure.status === 422) failureText = t('errors.invalid');
    else failureText = <FailureText failure={failure} />;
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <p>{t(`action.${action}.body`)}</p>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-text`}>
          {optional ? t('reasonOptionalLabel') : t('erasureNoteLabel')}
        </label>
        <textarea
          id={`${uid}-text`}
          className={styles.textarea}
          maxLength={300}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-error` : undefined}
          onChange={(e) => setText(e.target.value)}
        />
        <span className={local.charCount}>{`${text.length} / 300`}</span>
        {error && (
          <p id={`${uid}-error`} role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
      {failure && (
        <p role="alert" className={styles.error}>
          {failureText}
        </p>
      )}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} disabled={busy} onClick={onClose}>
          {c('cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${action === 'disable' ? styles.danger : styles.primary}`}
          aria-disabled={busy}
        >
          {busy ? t('sending') : t(`action.${action}.submit`)}
        </button>
      </div>
    </form>
  );
}
