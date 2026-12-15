'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import {
  PACKAGING_STATUSES,
  type PackagingDto,
  type PackagingStatus,
} from '@/lib/packaging/contract';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { ErrorSummary, type SummaryError } from '../catalog/ErrorSummary';
import {
  EMPTY_LOCALE_TEXT,
  LocaleFields,
  type Locale,
  type LocaleField,
} from '../catalog/LocaleFields';
import { UnsavedDialog } from '../catalog/UnsavedDialog';
import { useUnsavedGuard } from '../catalog/use-unsaved-guard';
import { useStepUp } from '../StepUp';
import { createPackaging, getPackaging, patchPackaging } from './packaging-api';
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  createBody,
  draftFrom,
  packagingDirty,
  patchBody,
  serverFieldErrors,
  validatePackaging,
  type ErrorField,
  type PackagingDraft,
  type PackagingErrors,
} from './packaging-form';
import styles from '../Admin.module.css';

export const STATUS_KEY = {
  draft: 'statusDraft',
  active: 'statusActive',
  archived: 'statusArchived',
} as const satisfies Record<PackagingStatus, string>;

export interface PackagingDialogProps {
  open: boolean;
  /** The option being edited; null creates a new one. */
  packaging: PackagingDto | null;
  canWrite: boolean;
  /** The caller may open the inventory screen (`inventory.read`). */
  canSeeStock: boolean;
  onClose: () => void;
  onSaved: (item: PackagingDto, created: boolean) => void;
  onDelete: (item: PackagingDto) => void;
}

/** Create / edit form in a modal. Backdrop clicks never close it; Escape asks first when dirty. */
export function PackagingDialog(props: PackagingDialogProps) {
  const t = useTranslations('admin.catalog.packaging');
  const cancel = useRef<() => void>(props.onClose);
  const title =
    props.packaging === null ? t('dialogNew') : props.canWrite ? t('dialogEdit') : t('dialogView');
  return (
    <AdminDialog
      open={props.open}
      title={title}
      onClose={props.onClose}
      onCancelRequest={() => cancel.current()}
    >
      <PackagingForm {...props} cancelRef={cancel} />
    </AdminDialog>
  );
}

const ERROR_FIELDS: readonly { field: ErrorField; id: string }[] = [
  { field: 'sku', id: 'pkg-sku' },
  { field: 'az.name', id: 'pkg-az-name' },
  { field: 'az.description', id: 'pkg-az-description' },
  { field: 'en.name', id: 'pkg-en-name' },
  { field: 'en.description', id: 'pkg-en-description' },
  { field: 'capacitySlots', id: 'pkg-capacity' },
  { field: 'priceMinor', id: 'pkg-price' },
  { field: 'builderVisible', id: 'pkg-builder' },
];

function PackagingForm({
  packaging,
  canWrite,
  canSeeStock,
  onClose,
  onSaved,
  onDelete,
  cancelRef,
}: PackagingDialogProps & { cancelRef: MutableRefObject<() => void> }) {
  const t = useTranslations('admin.catalog.packaging');
  const e = useTranslations('admin.catalog.packaging.errors');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  // `baseline` is what the owner opened; `target` is the version the next PATCH is checked against
  // (it moves to the server copy after a 412 so "apply my changes" resends only real differences).
  const [baseline, setBaseline] = useState(packaging);
  const [target, setTarget] = useState(packaging);
  const [draft, setDraft] = useState<PackagingDraft>(() => draftFrom(packaging));
  const [errors, setErrors] = useState<PackagingErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<PackagingDto | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = canWrite && packagingDirty(draft, baseline);
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    cancelRef.current = guard.requestClose;
  });

  const set = (patch: Partial<PackagingDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const message = (field: ErrorField): string | undefined => {
    const key = errors[field];
    if (!key) return undefined;
    const max = field.endsWith('description') ? DESCRIPTION_MAX : NAME_MAX;
    return e(key, { max });
  };

  const summary: SummaryError[] = ERROR_FIELDS.flatMap(({ field, id }) => {
    const text = message(field);
    return text ? [{ fieldId: id, message: text }] : [];
  });

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !canWrite) return;
    setFailure(null);
    setNote(null);
    const local = validatePackaging(draft);
    setErrors(local);
    if (Object.keys(local).length > 0) {
      setSummaryKey((k) => k + 1);
      return;
    }
    const body = target === null ? createBody(draft) : patchBody(draft, target);
    if (body === null) {
      setNote(t('unchanged'));
      return;
    }
    setBusy(true);
    const result = await stepUp(() =>
      target === null
        ? createPackaging(body as ReturnType<typeof createBody>)
        : patchPackaging(
            target.id,
            target.version,
            body as NonNullable<ReturnType<typeof patchBody>>,
          ),
    );
    setBusy(false);
    if (result.ok) {
      onSaved(result.data, target === null);
      return;
    }
    if (failureKind(result) === 'version' && target !== null) {
      const fresh = await getPackaging(target.id);
      if (fresh.ok) {
        setConflict(fresh.data);
        setTarget(fresh.data);
        return;
      }
      setFailure(fresh);
      return;
    }
    const server = serverFieldErrors(result);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return;
    }
    setFailure(result);
  }

  function showServerVersion() {
    if (conflict === null) return;
    setBaseline(conflict);
    setDraft(draftFrom(conflict));
    setConflict(null);
  }

  const describe = (field: ErrorField, id: string, extra?: string) =>
    [extra, errors[field] ? `${id}-error` : undefined].filter(Boolean).join(' ') || undefined;

  const fieldError = (field: ErrorField, id: string) =>
    errors[field] ? (
      <span id={`${id}-error`} className={styles.error}>
        {message(field)}
      </span>
    ) : null;

  const archived = draft.status === 'archived';
  const localeErrors: Partial<Record<`${Locale}.${LocaleField}`, string>> = {};
  for (const field of ['az.name', 'az.description', 'en.name', 'en.description'] as const) {
    const text = message(field);
    if (text) localeErrors[field] = text;
  }
  const stock = target?.stock ?? null;

  return (
    <form id="packaging-form" className={styles.dialogBody} onSubmit={submit} noValidate>
      {!canWrite && <p className={styles.notice}>{t('readOnly')}</p>}
      {conflict && (
        <ConflictBanner
          message={t('conflictForm')}
          onApply={() => {
            setConflict(null);
            void submit();
          }}
          onShowServer={showServerVersion}
        />
      )}
      <ErrorSummary errors={summary} focusKey={summaryKey} />

      <div className={styles.field}>
        <label className={styles.label} htmlFor="pkg-sku">
          {t('skuLabel')}
        </label>
        <input
          id="pkg-sku"
          className={`${styles.input} ${styles.mono}`}
          value={draft.sku}
          disabled={!canWrite}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          aria-required="true"
          aria-invalid={errors.sku ? true : undefined}
          aria-describedby={describe('sku', 'pkg-sku', 'pkg-sku-hint')}
          onChange={(ev) => set({ sku: ev.target.value })}
        />
        <span id="pkg-sku-hint" className={styles.hint}>
          {t('skuHint')}
        </span>
        {fieldError('sku', 'pkg-sku')}
      </div>

      <LocaleFields
        idPrefix="pkg"
        fields={['name', 'description']}
        limits={{ name: NAME_MAX, description: DESCRIPTION_MAX }}
        az={{ ...EMPTY_LOCALE_TEXT, ...draft.az }}
        en={{ ...EMPTY_LOCALE_TEXT, ...draft.en }}
        enExists={Boolean(baseline?.translations.en)}
        enRemoved={draft.enRemoved}
        disabled={!canWrite}
        errors={localeErrors}
        onChange={(locale, field, value) => {
          if (field !== 'name' && field !== 'description') return;
          set({ [locale]: { ...draft[locale], [field]: value } } as Partial<PackagingDraft>);
        }}
        onRemoveEn={() => set({ enRemoved: true })}
        onUndoRemoveEn={() => set({ enRemoved: false })}
      />

      <div className={styles.field}>
        <label className={styles.label} htmlFor="pkg-capacity">
          {t('capacityLabel')}
        </label>
        <input
          id="pkg-capacity"
          className={styles.input}
          value={draft.capacity}
          disabled={!canWrite}
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          aria-required="true"
          aria-invalid={errors.capacitySlots ? true : undefined}
          aria-describedby={describe('capacitySlots', 'pkg-capacity', 'pkg-capacity-hint')}
          onChange={(ev) => set({ capacity: ev.target.value })}
        />
        <span id="pkg-capacity-hint" className={styles.hint}>
          {t('capacityHint')}
        </span>
        {fieldError('capacitySlots', 'pkg-capacity')}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="pkg-price">
          {t('priceLabel')}
        </label>
        <input
          id="pkg-price"
          className={styles.input}
          value={draft.price}
          disabled={!canWrite}
          inputMode="decimal"
          autoComplete="off"
          aria-required="true"
          aria-invalid={errors.priceMinor ? true : undefined}
          aria-describedby={describe('priceMinor', 'pkg-price')}
          onChange={(ev) => set({ price: ev.target.value })}
        />
        {fieldError('priceMinor', 'pkg-price')}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="pkg-status">
          {t('statusLabel')}
        </label>
        <select
          id="pkg-status"
          className={styles.select}
          value={draft.status}
          disabled={!canWrite}
          onChange={(ev) => {
            const status = ev.target.value as PackagingStatus;
            set({ status, builderVisible: status === 'active' ? draft.builderVisible : false });
          }}
        >
          {PACKAGING_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(STATUS_KEY[status])}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.checkField}>
        <label className={styles.checkRow} htmlFor="pkg-builder">
          <input
            id="pkg-builder"
            type="checkbox"
            checked={draft.builderVisible}
            disabled={!canWrite || draft.status !== 'active'}
            aria-invalid={errors.builderVisible ? true : undefined}
            aria-describedby={describe('builderVisible', 'pkg-builder', 'pkg-builder-hint')}
            onChange={(ev) => set({ builderVisible: ev.target.checked })}
          />
          <span>{t('builderLabel')}</span>
        </label>
        <span id="pkg-builder-hint" className={styles.hint}>
          {draft.status === 'active' ? t('builderHint') : t('builderNeedsActiveHint')}
        </span>
        {fieldError('builderVisible', 'pkg-builder')}
      </div>

      {archived && baseline?.status !== 'archived' && (
        <p role="status" className={styles.hint}>
          {t('archiveNote')}
        </p>
      )}

      {packaging !== null && (
        <dl className={styles.defs}>
          <dt>{t('stockTitle')}</dt>
          <dd>
            {stock === null ? (
              t('stockNone')
            ) : (
              <>
                {t('stockLine', {
                  onHand: stock.onHand,
                  reserved: stock.reserved,
                  available: stock.available,
                })}{' '}
                {canSeeStock && (
                  <Link
                    href={`/admin/stok?q=${encodeURIComponent(packaging.sku)}`}
                    className={styles.linkButton}
                  >
                    {t('stockLink')}
                  </Link>
                )}
              </>
            )}
          </dd>
        </dl>
      )}

      {note && (
        <p role="status" className={styles.hint}>
          {note}
        </p>
      )}
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      {busy && (
        <p role="status" className={styles.srOnly}>
          {t('saving')}
        </p>
      )}

      <div className={`${styles.dialogActions} ${styles.actionBar}`}>
        {canWrite && packaging !== null && (
          <button
            type="button"
            className={`${styles.button} ${styles.danger} ${styles.actionStart}`}
            onClick={() => onDelete(packaging)}
          >
            {t('delete')}
          </button>
        )}
        <button type="button" className={styles.button} onClick={guard.requestClose}>
          {canWrite ? c('cancel') : c('close')}
        </button>
        {canWrite && (
          <button
            type="submit"
            className={`${styles.button} ${styles.primary}`}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {c('save')}
          </button>
        )}
      </div>

      <UnsavedDialog
        open={guard.confirming}
        busy={busy}
        onSave={() => {
          guard.stay();
          void submit();
        }}
        onDiscard={guard.discard}
        onStay={guard.stay}
      />
    </form>
  );
}
