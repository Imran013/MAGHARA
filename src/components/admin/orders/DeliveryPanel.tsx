'use client';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { shipmentTransitionBody, shipmentUpdateBody } from '@/contracts/orders';
import type { AdminOrderDetailView, DeliveryProgressStatus } from '@/contracts/orders';
import { adminFetch, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { ORDERS_PATH } from './orders-view';
import styles from '../Admin.module.css';
import local from './Orders.module.css';

const NOTE_MAX = 500;

/** Delivery status steps and the buyer-visible tracking note. Steps come from the API (`allowedNext`). */
export function DeliveryPanel({
  order,
  onDone,
}: {
  order: AdminOrderDetailView;
  onDone: (message: string) => void;
}) {
  const t = useTranslations('admin.orders');
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [ageChecked, setAgeChecked] = useState(false);
  const [note, setNote] = useState(order.delivery?.trackingNote ?? '');
  const [stepFailure, setStepFailure] = useState<AdminFailure | null>(null);
  const [noteFailure, setNoteFailure] = useState<AdminFailure | null>(null);
  const base = `${ORDERS_PATH}/${order.id}/shipment`;
  const needsAgeCheck = order.requiresAgeCheck && order.allowedNext.includes('delivered');

  async function step(to: DeliveryProgressStatus) {
    if (busy) return;
    setStepFailure(null);
    const body = shipmentTransitionBody.safeParse({
      to,
      ...(to === 'delivered' && ageChecked ? { ageCheckConfirmed: true } : {}),
    });
    if (!body.success) return;
    setBusy(true);
    const result = await adminFetch('POST', `${base}/transitions`, { body: body.data });
    setBusy(false);
    if (!result.ok) {
      setStepFailure(result);
      if (result.slug === 'conflict' || result.slug === 'invalid-state-transition') {
        onDone(t('errors.state'));
      }
      return;
    }
    setAgeChecked(false);
    onDone(t('done.delivery', { status: t(`deliveryStatus.${to}`) }));
  }

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setNoteFailure(null);
    setStepFailure(null);
    const body = shipmentUpdateBody.safeParse({ trackingNote: note });
    if (!body.success) {
      setNoteFailure({ ok: false, status: 422, slug: 'validation', fields: {} });
      return;
    }
    setBusy(true);
    const result = await adminFetch('PATCH', base, { body: body.data });
    setBusy(false);
    if (!result.ok) {
      setNoteFailure(result);
      return;
    }
    onDone(t('done.trackingNote'));
  }

  const ageError = stepFailure?.fields['ageCheckConfirmed'] !== undefined;
  return (
    <div className={local.panel} role="group" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{t('deliveryPanel')}</h2>
      <dl className={local.facts}>
        <div>
          <dt>{t('colDelivery')}</dt>
          <dd>{t(`deliveryStatus.${order.deliveryStatus}`)}</dd>
        </div>
      </dl>
      {order.allowedNext.length === 0 ? (
        <p className={local.muted}>{t('noNextStep')}</p>
      ) : (
        <>
          {(needsAgeCheck || ageError) && (
            <div className={styles.checkField}>
              {needsAgeCheck && (
                <>
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={ageChecked}
                      aria-invalid={ageError ? true : undefined}
                      aria-describedby={ageError ? `${uid}-age-error` : `${uid}-age-hint`}
                      onChange={(e) => setAgeChecked(e.target.checked)}
                    />
                    <span>{t('ageCheckLabel')}</span>
                  </label>
                  <p id={`${uid}-age-hint`} className={local.muted}>
                    {t('ageCheckHint')}
                  </p>
                </>
              )}
              {ageError && (
                <p id={`${uid}-age-error`} role="alert" className={styles.error}>
                  {t('errors.ageCheck')}
                </p>
              )}
            </div>
          )}
          <div className={styles.actions}>
            {order.allowedNext.map((to) => (
              <button
                key={to}
                type="button"
                className={`${styles.button} ${styles.primary}`}
                aria-disabled={busy}
                onClick={() => void step(to)}
              >
                {t(`deliveryStep.${to}`)}
              </button>
            ))}
          </div>
        </>
      )}
      {stepFailure && !ageError && <DeliveryError failure={stepFailure} />}

      <form className={styles.dialogBody} onSubmit={saveNote} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-note`}>
            {t('trackingNoteLabel')}
          </label>
          <textarea
            id={`${uid}-note`}
            className={styles.textarea}
            maxLength={NOTE_MAX}
            value={note}
            aria-describedby={`${uid}-note-hint`}
            onChange={(e) => setNote(e.target.value)}
          />
          <p id={`${uid}-note-hint`} className={local.muted}>
            {t('trackingNoteHint')}
          </p>
          <span className={local.charCount}>{`${note.length} / ${NOTE_MAX}`}</span>
        </div>
        {noteFailure && <DeliveryError failure={noteFailure} />}
        <div className={styles.actions}>
          <button
            type="submit"
            className={`${styles.button} ${styles.primary}`}
            aria-disabled={busy}
          >
            {busy ? t('sending') : t('trackingNoteSave')}
          </button>
        </div>
      </form>
    </div>
  );
}

function DeliveryError({ failure }: { failure: AdminFailure }) {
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
