'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import type { AttributeDto, AttributeOptionDto } from '@/contracts/catalog-attributes';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { createOption, getAttribute, patchOption } from './attributes-api';
import { ConflictBanner } from './ConflictBanner';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { EMPTY_LOCALE_TEXT, LocaleFields, type Locale, type LocaleField } from './LocaleFields';
import {
  OPTION_LABEL_MAX,
  createOptionBody,
  draftFromOption,
  optionDirty,
  patchOptionBody,
  serverOptionErrors,
  validateOption,
  withCode,
  withLabel,
  type OptionDraft,
  type OptionErrorKey,
  type OptionField,
} from './option-form';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import styles from '../Admin.module.css';

export interface OptionDialogProps {
  open: boolean;
  /** The parent attribute with its current version; every option write sends this `If-Match`. */
  attribute: AttributeDto;
  /** The option being edited; null adds a new one. */
  option: AttributeOptionDto | null;
  onClose: () => void;
  /** The attribute (new version, options) the server answered with. */
  onSaved: (attribute: AttributeDto, created: boolean) => void;
  /** A 412 reloaded the attribute; the dialog stays open with its data. */
  onRefreshed: (attribute: AttributeDto) => void;
}

type Errors = Partial<Record<OptionField, OptionErrorKey>>;

/** Add / edit modal. Backdrop clicks never close it; Escape asks first when dirty. */
export function OptionDialog(props: OptionDialogProps) {
  const t = useTranslations('admin.catalog.options');
  const cancel = useRef<() => void>(props.onClose);
  return (
    <AdminDialog
      open={props.open}
      title={props.option === null ? t('dialogNew') : t('dialogEdit')}
      onClose={props.onClose}
      onCancelRequest={() => cancel.current()}
    >
      <OptionForm {...props} cancelRef={cancel} />
    </AdminDialog>
  );
}

function OptionForm({
  attribute,
  option,
  onClose,
  onSaved,
  onRefreshed,
  cancelRef,
}: OptionDialogProps & { cancelRef: MutableRefObject<() => void> }) {
  const t = useTranslations('admin.catalog.options');
  const e = useTranslations('admin.catalog.errors');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  const [draft, setDraft] = useState<OptionDraft>(() => draftFromOption(option));
  const [errors, setErrors] = useState<Errors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = optionDirty(draft, option);
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    cancelRef.current = guard.requestClose;
  });

  const message = (key: OptionErrorKey) => e(key, { max: OPTION_LABEL_MAX });
  const ids = { label: 'option-az-name', code: 'option-code', enLabel: 'option-en-name' } as const;
  const summary: SummaryError[] = (['label', 'code', 'enLabel'] as const).flatMap((field) => {
    const key = errors[field];
    return key ? [{ fieldId: ids[field], message: message(key) }] : [];
  });

  function change(next: OptionDraft) {
    setDraft(next);
    setNote(null);
    setFailure(null);
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setFailure(null);
    setNote(null);
    const local = validateOption(draft);
    setErrors(local);
    if (Object.keys(local).length > 0) {
      setSummaryKey((k) => k + 1);
      return;
    }
    const patch = option === null ? null : patchOptionBody(draft, option);
    if (option !== null && patch === null) {
      setNote(t('unchanged'));
      return;
    }
    setBusy(true);
    const result = await stepUp(() =>
      option === null
        ? createOption(attribute.id, attribute.version, createOptionBody(draft))
        : patchOption(attribute.id, option.id, attribute.version, patch!),
    );
    setBusy(false);
    if (result.ok) {
      onSaved(result.data, option === null);
      return;
    }
    if (failureKind(result) === 'version') {
      const fresh = await getAttribute(attribute.id);
      if (fresh.ok) {
        setConflict(true);
        onRefreshed(fresh.data);
        return;
      }
      setFailure(fresh);
      return;
    }
    const server = serverOptionErrors(result);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return;
    }
    setFailure(result);
  }

  const azText = { ...EMPTY_LOCALE_TEXT, name: draft.label };
  const enText = { ...EMPTY_LOCALE_TEXT, name: draft.enLabel };
  const localeErrors: Partial<Record<`${Locale}.${LocaleField}`, string>> = {
    ...(errors.label ? { 'az.name': message(errors.label) } : {}),
    ...(errors.enLabel ? { 'en.name': message(errors.enLabel) } : {}),
  };
  const codeDescribed =
    [
      'option-code-hint',
      option !== null && draft.code.trim() !== option.code ? 'option-code-change' : '',
      errors.code ? 'option-code-error' : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <form id="option-form" className={styles.dialogBody} onSubmit={submit} noValidate>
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

      <LocaleFields
        idPrefix="option"
        fields={['name']}
        limits={{ name: OPTION_LABEL_MAX }}
        az={azText}
        en={enText}
        enExists={(option?.translations.en ?? null) !== null}
        enRemoved={draft.enRemoved}
        errors={localeErrors}
        onChange={(locale, _field, value) =>
          locale === 'az' ? change(withLabel(draft, value)) : change({ ...draft, enLabel: value })
        }
        onRemoveEn={() => change({ ...draft, enRemoved: true })}
        onUndoRemoveEn={() => change({ ...draft, enRemoved: false })}
      />

      <div className={styles.field}>
        <label className={styles.label} htmlFor="option-code">
          {t('codeLabel')}
        </label>
        <input
          id="option-code"
          className={`${styles.input} ${styles.mono}`}
          value={draft.code}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-required="true"
          aria-invalid={errors.code ? true : undefined}
          aria-describedby={codeDescribed}
          onChange={(ev) => change(withCode(draft, ev.target.value))}
        />
        <span id="option-code-hint" className={styles.hint}>
          {t('codeHint')}
        </span>
        {option !== null && draft.code.trim() !== option.code && (
          <span id="option-code-change" className={styles.hint}>
            {t('codeChangeHint')}
          </span>
        )}
        {errors.code && (
          <span id="option-code-error" className={styles.error}>
            {message(errors.code)}
          </span>
        )}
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
