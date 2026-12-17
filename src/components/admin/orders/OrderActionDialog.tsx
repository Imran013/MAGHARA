'use client';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import {
  adminOrderCancelBody,
  adminOrderNoteBody,
  adminOrderReinstateBody,
  adminOrderReviewResolveBody,
  adminOrderTransitionBody,
} from '@/contracts/orders';
import { adminFetch, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { ORDERS_PATH, textError } from './orders-view';
import styles from '../Admin.module.css';
import local from './Orders.module.css';

export type OrderAction =
  | { kind: 'cancel' }
  | { kind: 'reinstate' }
  | { kind: 'resolve' }
  | { kind: 'transition'; to: 'processing' | 'completed' };

interface Config {
  title: string;
  label: string;
  min: number;
  max: number;
  submit: string;
  danger: boolean;
  body: unknown;
  path: string;
  /** Reason may be left empty (the field is then not sent). */
  optional: boolean;
}

export function OrderActionDialog({
  action,
  orderId,
  onClose,
  onDone,
  onStale,
}: {
  action: OrderAction | null;
  orderId: string;
  onClose: () => void;
  onDone: (action: OrderAction) => void;
  onStale: () => void;
}) {
  const t = useTranslations('admin.orders');
  const [busy, setBusy] = useState(false);
  const title = action
    ? action.kind === 'transition'
      ? t(`action.${action.to}.title`)
      : t(`action.${action.kind}.title`)
    : '';
  return (
    <AdminDialog
      open={action !== null}
      title={title}
      onClose={onClose}
      onCancelRequest={() => {
        if (!busy) onClose();
      }}
    >
      {action && (
        <ActionForm
          action={action}
          orderId={orderId}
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
  orderId,
  busy,
  setBusy,
  onClose,
  onDone,
  onStale,
}: {
  action: OrderAction;
  orderId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
  onDone: (action: OrderAction) => void;
  onStale: () => void;
}) {
  const t = useTranslations('admin.orders');
  const c = useTranslations('admin.common');
  const uid = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);

  const key = action.kind === 'transition' ? action.to : action.kind;
  const base = `${ORDERS_PATH}/${orderId}`;
  const config: Record<OrderAction['kind'], Config> = {
    cancel: {
      title: t('action.cancel.title'),
      label: t('reasonLabel'),
      min: 3,
      max: 300,
      submit: t('action.cancel.submit'),
      danger: true,
      body: null,
      path: `${base}/cancel`,
      optional: false,
    },
    reinstate: {
      title: t('action.reinstate.title'),
      label: t('reasonOptionalLabel'),
      min: 3,
      max: 300,
      submit: t('action.reinstate.submit'),
      danger: false,
      body: null,
      path: `${base}/reinstate`,
      optional: true,
    },
    resolve: {
      title: t('action.resolve.title'),
      label: t('resolveNoteLabel'),
      min: 1,
      max: 2000,
      submit: t('action.resolve.submit'),
      danger: false,
      body: null,
      path: `${base}/review/resolve`,
      optional: false,
    },
    transition: {
      title: '',
      label: t('reasonOptionalLabel'),
      min: 1,
      max: 300,
      submit: t(`action.${key}.submit`),
      danger: false,
      body: null,
      path: `${base}/transitions`,
      optional: true,
    },
  };
  const spec = config[action.kind];

  function build(value: string): unknown {
    const trimmed = value.trim();
    switch (action.kind) {
      case 'cancel':
        return adminOrderCancelBody.safeParse({ reason: value }).data;
      case 'reinstate':
        return adminOrderReinstateBody.safeParse(trimmed === '' ? {} : { reason: value }).data;
      case 'resolve':
        return adminOrderReviewResolveBody.safeParse({ note: value }).data;
      case 'transition':
        return adminOrderTransitionBody.safeParse({
          to: action.to,
          ...(trimmed === '' ? {} : { reason: value }),
        }).data;
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    const empty = spec.optional && text.trim() === '';
    const problem = empty ? null : textError(text, spec.min, spec.max);
    if (problem) {
      setError(t(`errors.${problem}`, { min: spec.min, max: spec.max }));
      return;
    }
    setError(null);
    const body = build(text);
    if (body === undefined) return;
    setBusy(true);
    const result = await adminFetch('POST', spec.path, { body });
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      // The server may know better than this screen (state changed, order gone).
      if (result.slug === 'conflict' || result.slug === 'invalid-state-transition') onStale();
      return;
    }
    onDone(action);
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <p>{t(`action.${key}.body`)}</p>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-text`}>
          {spec.label}
        </label>
        <textarea
          id={`${uid}-text`}
          className={styles.textarea}
          maxLength={spec.max}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-error` : undefined}
          onChange={(e) => setText(e.target.value)}
        />
        {error && (
          <p id={`${uid}-error`} role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
      {failure && <ActionError failure={failure} />}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} disabled={busy} onClick={onClose}>
          {c('cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${spec.danger ? styles.danger : styles.primary}`}
          aria-disabled={busy}
        >
          {busy ? t('sending') : spec.submit}
        </button>
      </div>
    </form>
  );
}

/** Failure of an order action, worded for orders (403 and network use the shared texts). */
export function ActionError({ failure }: { failure: AdminFailure }) {
  const t = useTranslations('admin.orders.errors');
  let text;
  if (failure.slug === 'conflict' || failure.slug === 'invalid-state-transition') {
    text = t('state');
  } else if (failure.status === 404) text = t('gone');
  else if (failure.status === 422) text = t('invalid');
  else text = <FailureText failure={failure} />;
  return (
    <p role="alert" className={styles.error}>
      {text}
    </p>
  );
}

/** Add an internal note. Notes are append-only plain text. */
export function NoteForm({ orderId, onAdded }: { orderId: string; onAdded: () => void }) {
  const t = useTranslations('admin.orders');
  const uid = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    const problem = textError(text, 1, 2000);
    if (problem) {
      setError(t(`errors.${problem}`, { min: 1, max: 2000 }));
      return;
    }
    setError(null);
    const body = adminOrderNoteBody.safeParse({ body: text });
    if (!body.success) return;
    setBusy(true);
    const result = await adminFetch('POST', `${ORDERS_PATH}/${orderId}/notes`, {
      body: body.data,
    });
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setText('');
    onAdded();
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-note`}>
          {t('noteLabel')}
        </label>
        <textarea
          id={`${uid}-note`}
          className={styles.textarea}
          maxLength={2000}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-note-error` : undefined}
          onChange={(e) => setText(e.target.value)}
        />
        <span className={local.charCount}>{`${text.length} / 2000`}</span>
        {error && (
          <p id={`${uid}-note-error`} role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
      {failure && <ActionError failure={failure} />}
      <div className={styles.actions}>
        <button type="submit" className={`${styles.button} ${styles.primary}`} aria-disabled={busy}>
          {busy ? t('sending') : t('noteSubmit')}
        </button>
      </div>
    </form>
  );
}
