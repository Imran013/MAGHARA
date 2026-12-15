'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import type { ProductDto, VariantDto } from '@/contracts/catalog-products';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { ConflictBanner } from './ConflictBanner';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { createVariant, getProduct, patchVariant } from './products-api';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import {
  POSITION_MAX,
  WEIGHT_MAX,
  createVariantBody,
  deactivateBlock,
  draftFromVariant,
  patchVariantBody,
  serverVariantErrors,
  validateVariant,
  variantDirty,
  variantIfMatch,
  type VariantDraft,
  type VariantErrorKey,
  type VariantErrors,
  type VariantField,
  type VariantStatusValue,
} from './variant-form';
import styles from '../Admin.module.css';

export interface VariantDialogProps {
  open: boolean;
  product: ProductDto;
  /** The variant being edited; null adds a new one. */
  variant: VariantDto | null;
  /** Variant-axis attributes (`isVariantAxis`) with their options. */
  axes: readonly AttributeDto[];
  canAdjust: boolean;
  onClose: () => void;
  onSaved: (created: boolean) => void;
  onDelete: (variant: VariantDto) => void;
}

const FIELD_ID: Record<VariantField, string> = {
  sku: 'variant-sku',
  price: 'variant-price',
  compareAt: 'variant-compare-at',
  weight: 'variant-weight',
  position: 'variant-position',
};
const FIELD_ORDER: readonly VariantField[] = ['sku', 'price', 'compareAt', 'weight', 'position'];

/** Add / edit modal. Backdrop clicks never close it; Escape asks first when dirty. */
export function VariantDialog(props: VariantDialogProps) {
  const t = useTranslations('admin.catalog.products.variants');
  const cancel = useRef<() => void>(props.onClose);
  return (
    <AdminDialog
      open={props.open}
      title={props.variant === null ? t('dialogNew') : t('dialogEdit')}
      onClose={props.onClose}
      onCancelRequest={() => cancel.current()}
    >
      <VariantForm {...props} cancelRef={cancel} />
    </AdminDialog>
  );
}

function VariantForm({
  product,
  variant,
  axes,
  canAdjust,
  onClose,
  onSaved,
  onDelete,
  cancelRef,
}: VariantDialogProps & { cancelRef: MutableRefObject<() => void> }) {
  const t = useTranslations('admin.catalog.products.variants');
  const e = useTranslations('admin.catalog.products.variants.errors');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  const [draft, setDraft] = useState<VariantDraft>(() => draftFromVariant(variant));
  // `target` is the variant a PATCH is checked against; a 412 moves it to the reloaded copy.
  const [target, setTarget] = useState<VariantDto | null>(variant);
  const [productVersion, setProductVersion] = useState(product.version);
  const [errors, setErrors] = useState<VariantErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [lastActive, setLastActive] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const dirty = variantDirty(draft, variant);
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    cancelRef.current = guard.requestClose;
  });

  const message = (key: VariantErrorKey) =>
    e(key, { weightMax: WEIGHT_MAX, positionMax: POSITION_MAX });
  const summary: SummaryError[] = FIELD_ORDER.flatMap((field) => {
    const key = errors[field];
    return key ? [{ fieldId: FIELD_ID[field], message: message(key) }] : [];
  });

  function change(next: VariantDraft) {
    setDraft(next);
    setNote(null);
    setFailure(null);
    setLastActive(false);
  }
  const set = (field: keyof VariantDraft) => (value: string) =>
    change({ ...draft, [field]: value });

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || submitting.current) return;
    setFailure(null);
    setLastActive(false);
    setNote(null);
    const local = validateVariant(draft);
    setErrors(local);
    if (Object.keys(local).length > 0) {
      setSummaryKey((k) => k + 1);
      return;
    }
    const patch = target === null ? null : patchVariantBody(draft, target);
    if (target !== null && patch === null) {
      setNote(t('unchanged'));
      return;
    }
    submitting.current = true;
    setBusy(true);
    const result = await stepUp(() =>
      target === null
        ? createVariant(
            product.id,
            variantIfMatch('create', { version: productVersion }, null),
            createVariantBody(draft),
          )
        : patchVariant(
            product.id,
            target.id,
            variantIfMatch('patch', { version: productVersion }, target),
            patch!,
          ),
    );
    setBusy(false);
    submitting.current = false;
    if (result.ok) {
      onSaved(target === null);
      return;
    }
    if (failureKind(result) === 'version') {
      // Create conflicts on the product version, patch on the variant's own.
      const fresh = await getProduct(product.id);
      if (fresh.ok) {
        setProductVersion(fresh.data.version);
        if (target !== null) {
          const reloaded = fresh.data.variants.find((v) => v.id === target.id) ?? null;
          if (reloaded === null) {
            setFailure(result);
            return;
          }
          setTarget(reloaded);
        }
        setConflict(true);
        return;
      }
      setFailure(fresh);
      return;
    }
    if (deactivateBlock(result) !== null) {
      setLastActive(true);
      return;
    }
    const server = serverVariantErrors(result);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return;
    }
    setFailure(result);
  }

  const describedBy = (field: VariantField, hint?: string) =>
    [hint, errors[field] ? `${FIELD_ID[field]}-error` : ''].filter(Boolean).join(' ') || undefined;

  function field(
    name: VariantField,
    label: string,
    value: string,
    opts: { hint?: string; inputMode?: 'decimal' | 'numeric'; mono?: boolean; required?: boolean },
  ) {
    const id = FIELD_ID[name];
    const key = errors[name];
    return (
      <div className={styles.field}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        <input
          id={id}
          className={`${styles.input} ${opts.mono ? styles.mono : ''}`}
          value={value}
          inputMode={opts.inputMode}
          autoComplete="off"
          autoCapitalize={opts.mono ? 'none' : undefined}
          spellCheck={false}
          aria-required={opts.required ? 'true' : undefined}
          aria-invalid={key ? true : undefined}
          aria-describedby={describedBy(name, opts.hint ? `${id}-hint` : undefined)}
          onChange={(ev) => set(name)(ev.target.value)}
        />
        {opts.hint && (
          <span id={`${id}-hint`} className={styles.hint}>
            {opts.hint}
          </span>
        )}
        {key && (
          <span id={`${id}-error`} className={styles.error}>
            {message(key)}
          </span>
        )}
      </div>
    );
  }

  return (
    <form id="variant-form" className={styles.dialogBody} onSubmit={submit} noValidate>
      {conflict && (
        <ConflictBanner
          message={t('conflictDialog')}
          onApply={() => {
            setConflict(false);
            void submit();
          }}
          onShowServer={() => {
            setConflict(false);
            onClose();
          }}
        />
      )}
      <ErrorSummary errors={summary} focusKey={summaryKey} />

      {field('sku', t('sku'), draft.sku, { hint: t('skuHint'), mono: true, required: true })}
      {field('price', t('price'), draft.price, { inputMode: 'decimal', required: true })}
      {field('compareAt', t('compareAt'), draft.compareAt, {
        inputMode: 'decimal',
        hint: t('compareAtHint'),
      })}
      {field('weight', t('weight'), draft.weight, { inputMode: 'numeric' })}
      {field('position', t('position'), draft.position, { inputMode: 'numeric' })}

      <div className={styles.field}>
        <label className={styles.label} htmlFor="variant-status">
          {t('status')}
        </label>
        <select
          id="variant-status"
          className={styles.select}
          value={draft.status}
          onChange={(ev) => change({ ...draft, status: ev.target.value as VariantStatusValue })}
        >
          <option value="active">{t('statusActive')}</option>
          <option value="inactive">{t('statusInactive')}</option>
        </select>
        {lastActive && (
          <span role="alert" className={styles.error}>
            {t('lastActive')}
          </span>
        )}
      </div>

      <fieldset className={styles.field}>
        <legend className={styles.label}>{t('axes')}</legend>
        {axes.length === 0 ? (
          <p className={styles.hint}>
            {t('noAxes')} <Link href="/admin/atributlar">{t('noAxesLink')}</Link>
          </p>
        ) : (
          axes.map((axis) => {
            const id = `variant-axis-${axis.id}`;
            return (
              <div key={axis.id} className={styles.field}>
                <label className={styles.label} htmlFor={id}>
                  {axis.translations.az?.name ?? axis.code}
                </label>
                <select
                  id={id}
                  className={styles.select}
                  value={draft.axis[axis.id] ?? ''}
                  onChange={(ev) =>
                    change({ ...draft, axis: { ...draft.axis, [axis.id]: ev.target.value } })
                  }
                >
                  <option value="">{t('axisNone')}</option>
                  {axis.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.translations.az?.label ?? option.code}
                    </option>
                  ))}
                </select>
              </div>
            );
          })
        )}
      </fieldset>

      {canAdjust && variant === null && <p className={styles.hint}>{t('stockAfterCreate')}</p>}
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
        {variant !== null && (
          <button
            type="button"
            className={`${styles.button} ${styles.danger}`}
            disabled={busy}
            onClick={() => onDelete(variant)}
          >
            {t('delete')}
          </button>
        )}
        <button type="button" className={styles.button} onClick={guard.requestClose}>
          {c('cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy}
          aria-busy={busy || undefined}
        >
          {c('save')}
        </button>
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
