'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import type { BrandDto } from '@/contracts/catalog-taxonomy';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import {
  BRAND_NAME_MAX,
  BRAND_SLUG_MAX,
  brandBody,
  brandDirty,
  serverFieldErrors,
  validateBrand,
  type BrandField,
  type FieldErrorKey,
} from './brand-form';
import { createBrand, getBrand, patchBrand } from './brands-api';
import { ConflictBanner } from './ConflictBanner';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import styles from '../Admin.module.css';

export interface BrandDialogProps {
  open: boolean;
  /** The brand being edited; null creates a new one. */
  brand: BrandDto | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (brand: BrandDto, created: boolean) => void;
  onDelete: (brand: BrandDto) => void;
}

/** Create / edit form in a modal. Backdrop clicks never close it; Escape asks first when dirty. */
export function BrandDialog(props: BrandDialogProps) {
  const t = useTranslations('admin.catalog.brands');
  const cancel = useRef<() => void>(props.onClose);
  const title =
    props.brand === null ? t('dialogNew') : props.canWrite ? t('dialogEdit') : t('dialogView');
  return (
    <AdminDialog
      open={props.open}
      title={title}
      onClose={props.onClose}
      onCancelRequest={() => cancel.current()}
    >
      <BrandForm {...props} cancelRef={cancel} />
    </AdminDialog>
  );
}

function BrandForm({
  brand,
  canWrite,
  onClose,
  onSaved,
  onDelete,
  cancelRef,
}: BrandDialogProps & { cancelRef: MutableRefObject<() => void> }) {
  const t = useTranslations('admin.catalog.brands');
  const e = useTranslations('admin.catalog.errors');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  // `baseline` is what the owner opened; `target` is the version the next PATCH is checked against
  // (it moves to the server copy after a 412 so "apply my changes" resends only real differences).
  const [baseline, setBaseline] = useState(brand);
  const [target, setTarget] = useState(brand);
  const [name, setName] = useState(brand?.name ?? '');
  const [slug, setSlug] = useState(brand?.slug ?? '');
  const [errors, setErrors] = useState<Partial<Record<BrandField, FieldErrorKey>>>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<BrandDto | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const draft = { name, slug };
  const dirty = canWrite && brandDirty(draft, baseline);
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    cancelRef.current = guard.requestClose;
  });

  function message(key: FieldErrorKey, field: BrandField): string {
    return e(key, { max: field === 'name' ? BRAND_NAME_MAX : BRAND_SLUG_MAX });
  }

  const summary: SummaryError[] = (['name', 'slug'] as const).flatMap((field) => {
    const key = errors[field];
    return key ? [{ fieldId: `brand-${field}`, message: message(key, field) }] : [];
  });

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !canWrite) return;
    setFailure(null);
    setNote(null);
    const local = validateBrand(draft);
    setErrors(local);
    if (Object.keys(local).length > 0) {
      setSummaryKey((k) => k + 1);
      return;
    }
    // Only what the owner changed since opening; after a 412 also drop values the server already has.
    const mine = brandBody(draft, baseline);
    const body =
      mine === null || target === null
        ? mine
        : Object.fromEntries(
            Object.entries(mine).filter(([field, value]) => target[field as BrandField] !== value),
          );
    if (body === null || Object.keys(body).length === 0) {
      setNote(t('unchanged'));
      return;
    }
    setBusy(true);
    const result = await stepUp(() =>
      target === null
        ? createBrand(body as { name: string })
        : patchBrand(target.id, target.version, body),
    );
    setBusy(false);
    if (result.ok) {
      onSaved(result.data, target === null);
      return;
    }
    if (failureKind(result) === 'version' && target !== null) {
      const fresh = await getBrand(target.id);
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
    setName(conflict.name);
    setSlug(conflict.slug);
    setConflict(null);
  }

  const serverNote = (field: BrandField) =>
    conflict !== null && baseline !== null && conflict[field] !== baseline[field] ? (
      <span className={styles.hint}>{t('serverChanged', { value: conflict[field] })}</span>
    ) : null;

  const describe = (field: BrandField, extra?: string) =>
    [extra, errors[field] ? `brand-${field}-error` : undefined].filter(Boolean).join(' ') ||
    undefined;

  return (
    <form id="brand-form" className={styles.dialogBody} onSubmit={submit} noValidate>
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
        <label className={styles.label} htmlFor="brand-name">
          {t('nameLabel')}
        </label>
        <input
          id="brand-name"
          className={styles.input}
          value={name}
          disabled={!canWrite}
          autoComplete="off"
          aria-required="true"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={describe('name')}
          onChange={(ev) => setName(ev.target.value)}
        />
        {errors.name && (
          <span id="brand-name-error" className={styles.error}>
            {message(errors.name, 'name')}
          </span>
        )}
        {serverNote('name')}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="brand-slug">
          {t('slugLabel')}
        </label>
        <input
          id="brand-slug"
          className={`${styles.input} ${styles.mono}`}
          value={slug}
          disabled={!canWrite}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={errors.slug ? true : undefined}
          aria-describedby={describe('slug', 'brand-slug-hint')}
          onChange={(ev) => setSlug(ev.target.value)}
        />
        <span id="brand-slug-hint" className={styles.hint}>
          {brand === null ? t('slugHintCreate') : t('slugHintEdit')}
        </span>
        {errors.slug && (
          <span id="brand-slug-error" className={styles.error}>
            {message(errors.slug, 'slug')}
          </span>
        )}
        {serverNote('slug')}
      </div>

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
        {canWrite && brand !== null && (
          <button
            type="button"
            className={`${styles.button} ${styles.danger} ${styles.actionStart}`}
            onClick={() => onDelete(brand)}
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
