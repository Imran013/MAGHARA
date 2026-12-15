'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import type { InventoryItemDto } from '@/contracts/inventory-admin';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { ErrorSummary, type SummaryError } from '../catalog/ErrorSummary';
import { UnsavedDialog } from '../catalog/UnsavedDialog';
import { useUnsavedGuard } from '../catalog/use-unsaved-guard';
import { useStepUp } from '../StepUp';
import { adjustStock, inventoryListPath } from './inventory-api';
import {
  adjustBody,
  belowReserved,
  keyFor,
  parseDelta,
  previewAvailable,
  previewOnHand,
  REASON_MAX,
  REASON_MIN,
  serverAdjustErrors,
  validateAdjust,
  type AdjustErrors,
  type KeySlot,
} from './inventory-math';
import { adminFetch } from '../admin-api';
import type { InventoryPage } from './inventory-api';
import { MAX_ADJUSTMENT } from '@/contracts/inventory-admin';
import styles from '../Admin.module.css';
import local from './Inventory.module.css';

function omit(errors: AdjustErrors, field: keyof AdjustErrors): AdjustErrors {
  const next = { ...errors };
  delete next[field];
  return next;
}

export interface AdjustDialogProps {
  open: boolean;
  item: InventoryItemDto;
  onClose: () => void;
  /** Called with the refreshed item after a successful (or replayed) adjustment. */
  onAdjusted: (item: InventoryItemDto) => void;
  /** The row no longer exists: the list reloads. */
  onMissing: () => void;
  /** The counts were refreshed after a below-reserved conflict. */
  onRefreshed?: (item: InventoryItemDto) => void;
}

/** Stock adjustment in a modal. Backdrop clicks never close it; Escape asks first when text was typed. */
export function AdjustDialog(props: AdjustDialogProps) {
  const t = useTranslations('admin.inventory');
  const cancel = useRef<() => void>(props.onClose);
  return (
    <AdminDialog
      open={props.open}
      title={t('adjustTitle')}
      onClose={props.onClose}
      onCancelRequest={() => cancel.current()}
    >
      <AdjustForm {...props} cancelRef={cancel} />
    </AdminDialog>
  );
}

function AdjustForm({
  item: initial,
  onClose,
  onAdjusted,
  onMissing,
  onRefreshed,
  cancelRef,
}: AdjustDialogProps & { cancelRef: MutableRefObject<() => void> }) {
  const t = useTranslations('admin.inventory');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  const [item, setItem] = useState(initial);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<AdjustErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const slot = useRef<KeySlot | null>(null);
  const pending = useRef(false);

  // The live preview follows typing after a short pause so screen readers are not flooded.
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(delta), 400);
    return () => window.clearTimeout(timer);
  }, [delta]);

  const dirty = delta !== '' || reason !== '';
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    cancelRef.current = guard.requestClose;
  });

  const liveDelta = parseDelta(delta);
  const blocked =
    liveDelta !== null && liveDelta !== 0 && belowReserved(item.onHand, item.reserved, liveDelta);
  const shown = parseDelta(settled);
  const shownBlocked = shown !== null && belowReserved(item.onHand, item.reserved, shown);

  function message(key: NonNullable<AdjustErrors['delta'] | AdjustErrors['reason']>): string {
    if (key === 'belowReserved') return t('errors.belowReserved', { reserved: item.reserved });
    if (key === 'deltaRange') return t('errors.deltaRange', { max: MAX_ADJUSTMENT });
    if (key === 'reasonLength')
      return t('errors.reasonLength', { min: REASON_MIN, max: REASON_MAX });
    return t(`errors.${key}`);
  }

  const summary: SummaryError[] = [
    ...(errors.delta ? [{ fieldId: 'adjust-delta', message: message(errors.delta) }] : []),
    ...(errors.reason ? [{ fieldId: 'adjust-reason', message: message(errors.reason) }] : []),
  ];

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || pending.current) return;
    setFailure(null);
    const found = validateAdjust(item, { delta, reason });
    setErrors(found);
    const body = adjustBody({ delta, reason });
    if (Object.keys(found).length > 0 || body === null) {
      setSummaryKey((k) => k + 1);
      return;
    }
    // Same values reuse the key (double click, retry after a network error); edited values mint a new one.
    slot.current = keyFor(slot.current, body, () => crypto.randomUUID());
    const key = slot.current.key;
    pending.current = true;
    setBusy(true);
    const result = await stepUp(() => adjustStock(item.id, body, key));
    pending.current = false;
    setBusy(false);
    if (result.ok) {
      onAdjusted(result.data.item);
      return;
    }
    if (result.status === 404) {
      onMissing();
      return;
    }
    const server = serverAdjustErrors(result);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      if (failureKind(result) === 'restricted') await refresh();
      return;
    }
    setFailure(result);
  }

  // After a below-reserved conflict the counts are stale: reload the row by SKU and recompute the preview.
  async function refresh() {
    const found = await adminFetch<InventoryPage>('GET', inventoryListPath({ q: item.sku }));
    if (!found.ok) return;
    const fresh = found.data.items.find((row) => row.id === item.id);
    if (fresh) {
      setItem(fresh);
      onRefreshed?.(fresh);
    }
  }

  const describe = (field: 'delta' | 'reason', hint: string) =>
    [hint, errors[field] ? `adjust-${field}-error` : undefined].filter(Boolean).join(' ');

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <dl className={styles.defs}>
        <dt>{t('colProduct')}</dt>
        <dd>{item.productName ?? t('unnamed')}</dd>
        <dt>{t('colSku')}</dt>
        <dd className={styles.mono}>{item.sku}</dd>
        <dt>{t('colOnHand')}</dt>
        <dd className={local.num}>{item.onHand}</dd>
        <dt>{t('colReserved')}</dt>
        <dd className={local.num}>{item.reserved}</dd>
        <dt>{t('colAvailable')}</dt>
        <dd className={local.num}>{item.available}</dd>
      </dl>

      <ErrorSummary errors={summary} focusKey={summaryKey} />

      <div className={styles.field}>
        <label className={styles.label} htmlFor="adjust-delta">
          {t('deltaLabel')}
        </label>
        <input
          id="adjust-delta"
          data-autofocus
          className={`${styles.input} ${local.num}`}
          type="text"
          inputMode="numeric"
          pattern="[+\-]?[0-9]*"
          autoComplete="off"
          value={delta}
          aria-required="true"
          aria-invalid={errors.delta ? true : undefined}
          aria-describedby={describe('delta', 'adjust-delta-hint')}
          onChange={(ev) => {
            setDelta(ev.target.value);
            setErrors((prev) => omit(prev, 'delta'));
          }}
        />
        <span id="adjust-delta-hint" className={styles.hint}>
          {t('deltaHint')}
        </span>
        {errors.delta && (
          <span id="adjust-delta-error" className={styles.error}>
            {message(errors.delta)}
          </span>
        )}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="adjust-reason">
          {t('reasonLabel')}
        </label>
        <textarea
          id="adjust-reason"
          className={styles.textarea}
          rows={2}
          maxLength={REASON_MAX}
          value={reason}
          aria-required="true"
          aria-invalid={errors.reason ? true : undefined}
          aria-describedby={describe('reason', 'adjust-reason-hint')}
          onChange={(ev) => {
            setReason(ev.target.value);
            setErrors((prev) => omit(prev, 'reason'));
          }}
        />
        <span id="adjust-reason-hint" className={styles.hint}>
          {t('reasonHint')}
        </span>
        {errors.reason && (
          <span id="adjust-reason-error" className={styles.error}>
            {message(errors.reason)}
          </span>
        )}
      </div>

      <p role="status" className={shownBlocked ? styles.error : styles.hint}>
        {shown === null || shown === 0
          ? ''
          : shownBlocked
            ? t('previewBlocked', { reserved: item.reserved })
            : t('preview', {
                onHand: previewOnHand(item.onHand, shown),
                available: previewAvailable(item.onHand, item.reserved, shown),
              })}
      </p>

      {failure && (
        <p role="alert" className={styles.error}>
          {failure.status === 0 ? t('errors.network') : <FailureText failure={failure} />}
        </p>
      )}

      <div className={`${styles.dialogActions} ${styles.actionBar}`}>
        <button type="button" className={styles.button} onClick={guard.requestClose}>
          {c('cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy || blocked}
          aria-busy={busy || undefined}
        >
          {t('adjustSubmit')}
        </button>
      </div>

      <UnsavedDialog open={guard.confirming} onDiscard={guard.discard} onStay={guard.stay} />
    </form>
  );
}
