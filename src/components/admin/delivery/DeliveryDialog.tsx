'use client';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { DELIVERY_METHOD_TYPES, DELIVERY_STATUSES } from '@/contracts/delivery';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { ErrorSummary } from '../catalog/ErrorSummary';
import { UnsavedDialog } from '../catalog/UnsavedDialog';
import { useUnsavedGuard } from '../catalog/use-unsaved-guard';
import { useStepUp } from '../StepUp';
import {
  createRecord,
  getRecord,
  patchRecord,
  type Kind,
  type Method,
  type Records,
  type Zone,
} from './delivery-api';
import {
  buildBody,
  draftFrom,
  serverErrors,
  TEXT_FIELDS,
  type Draft,
  type Errors,
} from './delivery-form';
import styles from '../Admin.module.css';

export interface DeliveryDialogProps {
  kind: Kind;
  /** The record being edited; null creates a new one. */
  row: Records[Kind] | null;
  zones: readonly Zone[];
  methods: readonly Method[];
  canWrite: boolean;
  onClose: () => void;
  onSaved: (kind: Kind, created: boolean) => void;
}

/** Create / edit form in a modal. Escape asks first when dirty. */
export function DeliveryDialog(props: DeliveryDialogProps) {
  const t = useTranslations('admin.delivery');
  const cancel = useRef<() => void>(props.onClose);
  const mode = props.row === null ? 'new' : props.canWrite ? 'edit' : 'view';
  return (
    <AdminDialog
      open
      title={t(`dialog.${props.kind}.${mode}`)}
      onClose={props.onClose}
      onCancelRequest={() => cancel.current()}
    >
      <DeliveryForm {...props} cancelRef={cancel} />
    </AdminDialog>
  );
}

const controlId = (name: string) => `dlv-${name.replace('.', '-')}`;

function DeliveryForm({
  kind,
  row,
  zones,
  methods,
  canWrite,
  onClose,
  onSaved,
  cancelRef,
}: DeliveryDialogProps & { cancelRef: MutableRefObject<() => void> }) {
  const t = useTranslations('admin.delivery');
  const c = useTranslations('admin.common');
  const l = useTranslations('admin.catalog.locale');
  const stepUp = useStepUp();

  // `baseline` is what was opened; `target` carries the version the next PATCH is checked against.
  const [baseline, setBaseline] = useState(row);
  const [target, setTarget] = useState(row);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(kind, row));
  const [errors, setErrors] = useState<Errors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<Records[Kind] | null>(null);
  const [busy, setBusy] = useState(false);
  const [enOpen, setEnOpen] = useState(
    Boolean(row && 'translations' in row && row.translations.en),
  );

  const dirty = canWrite && JSON.stringify(draft) !== JSON.stringify(draftFrom(kind, baseline));
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    cancelRef.current = guard.requestClose;
  });

  const set = (name: string, value: string) => setDraft((d) => ({ ...d, [name]: value }));
  const message = (name: string) => {
    const error = errors[name];
    return error ? t(`errors.${error.key}`, { area: error.area ?? '' }) : undefined;
  };
  const labelOf = (name: string) => {
    const [locale, field] = name.includes('.') ? name.split('.') : ['', name];
    const label = t(`field.${field as 'name'}`);
    return locale === 'en' ? `${label} (${l('enOptional')})` : label;
  };
  const summary = Object.keys(errors).map((name) => ({
    fieldId: controlId(name),
    message: `${labelOf(name)}: ${message(name)}`,
  }));

  function showErrors(next: Errors) {
    setErrors(next);
    if (Object.keys(next).some((name) => name.startsWith('en.'))) setEnOpen(true);
    setSummaryKey((k) => k + 1);
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !canWrite) return;
    setFailure(null);
    const built = buildBody(kind, draft, target);
    if (!built.ok) {
      showErrors(built.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    const result = await stepUp(() =>
      target === null ? createRecord(kind, built.body) : patchRecord(kind, target, built.body),
    );
    setBusy(false);
    if (result.ok) {
      onSaved(kind, target === null);
      return;
    }
    if (failureKind(result) === 'version' && target !== null) {
      const fresh = await getRecord(kind, target.id);
      if (fresh.ok) {
        setConflict(fresh.data);
        setTarget(fresh.data);
      } else setFailure(fresh);
      return;
    }
    const server = serverErrors(kind, draft, result);
    if (Object.keys(server).length > 0) showErrors(server);
    else setFailure(result);
  }

  function common(name: string, hint?: string) {
    const described = [
      hint ? `${controlId(name)}-hint` : '',
      errors[name] ? `${controlId(name)}-error` : '',
    ]
      .filter(Boolean)
      .join(' ');
    return {
      id: controlId(name),
      value: draft[name] ?? '',
      disabled: !canWrite,
      'aria-invalid': errors[name] ? (true as const) : undefined,
      'aria-describedby': described || undefined,
    };
  }

  const field = (name: string, control: ReactNode, hint?: string) => (
    <div key={name} className={styles.field}>
      <label className={styles.label} htmlFor={controlId(name)}>
        {t(`field.${(name.split('.').pop() ?? name) as 'name'}`)}
      </label>
      {control}
      {hint && (
        <span id={`${controlId(name)}-hint`} className={styles.hint}>
          {hint}
        </span>
      )}
      {errors[name] && (
        <span id={`${controlId(name)}-error`} className={styles.error}>
          {message(name)}
        </span>
      )}
    </div>
  );

  const langOf = (name: string) => (name.includes('.') ? name.slice(0, 2) : undefined);

  const text = (name: string, hint?: string, decimal = false) =>
    field(
      name,
      <input
        {...common(name, hint)}
        className={styles.input}
        autoComplete="off"
        inputMode={decimal ? 'decimal' : undefined}
        lang={langOf(name)}
        onChange={(e) => set(name, e.target.value)}
      />,
      hint,
    );

  const area = (name: string, hint?: string) =>
    field(
      name,
      <textarea
        {...common(name, hint)}
        className={styles.textarea}
        rows={name === 'areas' ? 6 : 3}
        lang={langOf(name)}
        onChange={(e) => set(name, e.target.value)}
      />,
      hint,
    );

  /** `locked` controls cannot change after creation. */
  const select = (
    name: string,
    options: readonly { value: string; label: string }[],
    { locked = false, placeholder = false } = {},
  ) =>
    field(
      name,
      <select
        {...common(name)}
        disabled={!canWrite || (locked && row !== null)}
        className={styles.select}
        onChange={(e) => set(name, e.target.value)}
      >
        {placeholder && <option value="">{t('choose')}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>,
    );

  const methodSelect = () =>
    select(
      'methodId',
      (kind === 'point' ? methods.filter((m) => m.type === 'pickup') : methods).map((m) => ({
        value: m.id,
        label: m.translations.az?.name ?? m.code,
      })),
      { locked: true, placeholder: true },
    );

  const localeGroup = (locale: 'az' | 'en') =>
    TEXT_FIELDS[kind].map((f) =>
      f === 'description' ? area(`${locale}.${f}`) : text(`${locale}.${f}`),
    );

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      {!canWrite && <p className={styles.notice}>{t('readOnly')}</p>}
      {conflict && (
        <ConflictBanner
          message={t('conflictForm')}
          onApply={() => {
            setConflict(null);
            void submit();
          }}
          onShowServer={() => {
            setBaseline(conflict);
            setDraft(draftFrom(kind, conflict));
            setConflict(null);
          }}
        />
      )}
      <ErrorSummary errors={summary} focusKey={summaryKey} />

      {kind === 'method' && (
        <>
          {text('code', t('codeHint'))}
          {select(
            'type',
            DELIVERY_METHOD_TYPES.map((v) => ({ value: v, label: t(`type.${v}`) })),
            { locked: true },
          )}
        </>
      )}
      {kind === 'rate' && (
        <>
          {methodSelect()}
          {select(
            'zoneId',
            zones.map((z) => ({ value: z.id, label: z.translations.az?.name ?? z.id })),
            { locked: true, placeholder: true },
          )}
          {text('price', undefined, true)}
          {text('freeOver', t('freeOverHint'), true)}
        </>
      )}
      {kind === 'point' && methodSelect()}

      {kind !== 'rate' && (
        <div className={styles.localeStack}>
          <div role="group" aria-labelledby="dlv-az-title" className={styles.localeGroup}>
            <h3 id="dlv-az-title" className={styles.groupTitle}>
              {l('az')}
            </h3>
            {localeGroup('az')}
          </div>
          <details
            className={styles.localeGroup}
            open={enOpen}
            onToggle={(e) => setEnOpen(e.currentTarget.open)}
          >
            <summary className={styles.groupTitle}>{l('enOptional')}</summary>
            <div className={styles.localeInner}>
              <p className={styles.hint}>{t('enHint')}</p>
              {localeGroup('en')}
            </div>
          </details>
        </div>
      )}

      {kind === 'zone' && area('areas', t('areasHint'))}
      {kind !== 'rate' &&
        select(
          'status',
          DELIVERY_STATUSES.map((v) => ({ value: v, label: t(`status.${v}`) })),
        )}

      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}

      <div className={`${styles.dialogActions} ${styles.actionBar}`}>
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
