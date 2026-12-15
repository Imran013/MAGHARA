'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import {
  ATTRIBUTE_TYPES,
  SELECT_TYPES,
  type AttributeDto,
  type AttributeType,
} from '@/contracts/catalog-attributes';
import { failureKind, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import {
  ATTRIBUTE_NAME_MAX,
  ATTRIBUTE_UNIT_MAX,
  applyType,
  attributeDirty,
  createBody,
  draftFromAttribute,
  dropApplied,
  patchBody,
  serverFieldErrors,
  typeLocked,
  typeRules,
  validateAttribute,
  type AttributeDraft,
  type AttributeErrorKey,
  type AttributeField,
} from './attribute-rules';
import { createAttribute, getAttribute, patchAttribute } from './attributes-api';
import { ConflictBanner } from './ConflictBanner';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { EMPTY_LOCALE_TEXT, LocaleFields, type Locale, type LocaleField } from './LocaleFields';
import { OptionsSection } from './OptionsSection';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import styles from '../Admin.module.css';

type FlagField = 'isFilterable' | 'isDiscovery' | 'showOnPdp' | 'isVariantAxis';
type Errors = Partial<Record<AttributeField, AttributeErrorKey>>;

export interface AttributeEditorProps {
  /** The attribute being edited; null creates a new one. */
  attribute: AttributeDto | null;
  canWrite: boolean;
  /** `inline` is the master-detail column (1024+); `drawer` lives inside an `AdminDialog`. */
  layout: 'inline' | 'drawer';
  onClose: () => void;
  onSaved: (attribute: AttributeDto, created: boolean) => void;
  onDelete: (attribute: AttributeDto) => void;
  /** The drawer's Escape / close button asks the form first when it has unsaved input. */
  cancelRef?: MutableRefObject<() => void>;
  /** Inline layout: lets the workspace guard row switches while the form has unsaved input. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Inline layout: the workspace saves through this from its own unsaved dialog. */
  submitRef?: MutableRefObject<() => Promise<boolean>>;
  /** An option write succeeded; the list behind the editor reloads (option counts). */
  onOptionsChanged?: (attribute: AttributeDto) => void;
  /** Just created a select-type attribute: focus goes to "Seçim əlavə et" (design 4.5). */
  focusAddOption?: boolean;
}

/** Create / edit form. Type decides which unit and checkbox controls exist (attribute-rules.ts). */
export function AttributeEditor({
  attribute,
  canWrite,
  layout,
  onClose,
  onSaved,
  onDelete,
  cancelRef,
  onDirtyChange,
  submitRef,
  onOptionsChanged,
  focusAddOption = false,
}: AttributeEditorProps) {
  const t = useTranslations('admin.catalog.attributes');
  const e = useTranslations('admin.catalog.errors');
  const c = useTranslations('admin.common');
  const o = useTranslations('admin.catalog.options');
  const stepUp = useStepUp();

  // `baseline` is what the owner opened; `target` is the version the next PATCH is checked against
  // (it moves to the server copy after a 412 so "apply my changes" resends only real differences).
  const [baseline, setBaseline] = useState(attribute);
  const [target, setTarget] = useState(attribute);
  const [draft, setDraft] = useState<AttributeDraft>(() => draftFromAttribute(attribute));
  const [errors, setErrors] = useState<Errors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<AttributeDto | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [typeNote, setTypeNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [orderStaged, setOrderStaged] = useState(false);

  const creating = baseline === null;
  const readOnly = !canWrite;
  const dirty = canWrite && (attributeDirty(draft, baseline) || orderStaged);
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (submitRef) submitRef.current = () => submit();
    if (cancelRef) cancelRef.current = guard.requestClose;
  });

  // Inline editor: a new attribute starts in "Kod", an opened one at its heading (design 4.5).
  const heading = useRef<HTMLHeadingElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const addOption = useRef<HTMLButtonElement>(null);
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current) return; // first render only: later renders must not pull focus back
    placed.current = true;
    if (focusAddOption && attribute !== null && SELECT_TYPES.has(attribute.type)) {
      addOption.current?.focus();
      return;
    }
    if (layout !== 'inline') return;
    if (creating) codeInput.current?.focus();
    else heading.current?.focus();
  }, [attribute, creating, focusAddOption, layout]);

  const rules = typeRules(draft.type);
  const locked = typeLocked(target);

  function update(patch: Partial<AttributeDraft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setNote(null);
    setFailure(null);
  }

  function changeType(type: AttributeType) {
    const next = applyType(draft, type);
    setDraft(next.draft);
    setTypeNote(next.cleared ? t('typeCleared') : null);
    setNote(null);
    setFailure(null);
  }

  function message(key: AttributeErrorKey, field: AttributeField): string {
    return e(key, { max: field === 'unit' ? ATTRIBUTE_UNIT_MAX : ATTRIBUTE_NAME_MAX });
  }

  const fieldIds: Record<AttributeField, string> = {
    code: 'attr-code',
    type: 'attr-type',
    unit: 'attr-unit',
    isFilterable: 'attr-isFilterable',
    isDiscovery: 'attr-isDiscovery',
    isVariantAxis: 'attr-isVariantAxis',
    position: 'attr-position',
    name: 'attr-az-name',
    enName: 'attr-en-name',
  };
  const order: AttributeField[] = [
    'code',
    'type',
    'unit',
    'isFilterable',
    'isDiscovery',
    'isVariantAxis',
    'position',
    'name',
    'enName',
  ];
  const summary: SummaryError[] = order.flatMap((field) => {
    const key = errors[field];
    return key ? [{ fieldId: fieldIds[field], message: message(key, field) }] : [];
  });

  async function submit(event?: FormEvent): Promise<boolean> {
    event?.preventDefault();
    if (busy || !canWrite) return false;
    setFailure(null);
    setNote(null);
    const local = validateAttribute(draft, creating);
    setErrors(local);
    if (Object.keys(local).length > 0) {
      setSummaryKey((k) => k + 1);
      return false;
    }
    let body: ReturnType<typeof createBody> | NonNullable<ReturnType<typeof patchBody>>;
    if (baseline === null || target === null) {
      body = createBody(draft);
    } else {
      const mine = patchBody(draft, baseline);
      const rest = mine === null ? null : dropApplied(mine, target);
      if (rest === null) {
        setNote(orderStaged ? o('saveOrderFirst') : t('unchanged'));
        return false;
      }
      body = rest;
    }
    setBusy(true);
    const result = await stepUp(() =>
      target === null
        ? createAttribute(body as ReturnType<typeof createBody>)
        : patchAttribute(
            target.id,
            target.version,
            body as NonNullable<ReturnType<typeof patchBody>>,
          ),
    );
    setBusy(false);
    if (result.ok) {
      const created = target === null;
      setBaseline(result.data);
      setTarget(result.data);
      setDraft(draftFromAttribute(result.data));
      setConflict(null);
      setErrors({});
      setTypeNote(null);
      onSaved(result.data, created);
      return true;
    }
    if (failureKind(result) === 'version' && target !== null) {
      const fresh = await getAttribute(target.id);
      if (fresh.ok) {
        setConflict(fresh.data);
        setTarget(fresh.data);
        return false;
      }
      setFailure(fresh);
      return false;
    }
    const changed = {
      type: baseline !== null && draft.type !== baseline.type,
      axis: baseline !== null && draft.isVariantAxis !== baseline.isVariantAxis,
    };
    const server = serverFieldErrors(result, changed);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return false;
    }
    setFailure(result);
    return false;
  }

  /** An option write answered with the attribute: keep its newest version and options. */
  function optionsChanged(next: AttributeDto) {
    const merge = (a: AttributeDto | null) =>
      a === null ? a : { ...a, options: next.options, version: next.version };
    setBaseline(merge);
    setTarget(merge);
    onOptionsChanged?.(next);
  }

  function showServerVersion() {
    if (conflict === null) return;
    setBaseline(conflict);
    setDraft(draftFromAttribute(conflict));
    setConflict(null);
    setTypeNote(null);
  }

  const yesNo = (value: boolean) => (value ? t('yes') : t('no'));
  const serverNote = (field: AttributeField | 'showOnPdp') => {
    if (conflict === null || baseline === null) return null;
    let value: string | null = null;
    switch (field) {
      case 'type':
        if (conflict.type !== baseline.type) value = t(`type.${conflict.type}`);
        break;
      case 'unit':
        if (conflict.unit !== baseline.unit) value = conflict.unit ?? '';
        break;
      case 'position':
        if (conflict.position !== baseline.position) value = String(conflict.position);
        break;
      case 'name':
        if (conflict.translations.az?.name !== baseline.translations.az?.name) {
          value = conflict.translations.az?.name ?? '';
        }
        break;
      case 'enName':
        if (conflict.translations.en?.name !== baseline.translations.en?.name) {
          value = conflict.translations.en?.name ?? '';
        }
        break;
      case 'isFilterable':
      case 'isDiscovery':
      case 'isVariantAxis':
      case 'showOnPdp':
        if (conflict[field] !== baseline[field]) value = yesNo(conflict[field]);
        break;
      default:
        break;
    }
    return value === null ? null : (
      <span className={styles.hint}>{t('serverChanged', { value })}</span>
    );
  };

  const describe = (field: AttributeField, extra?: string) =>
    [extra, errors[field] ? `${fieldIds[field]}-error` : undefined].filter(Boolean).join(' ') ||
    undefined;

  const errorText = (field: AttributeField) =>
    errors[field] ? (
      <span id={`${fieldIds[field]}-error`} className={styles.error}>
        {message(errors[field], field)}
      </span>
    ) : null;

  function checkbox(
    field: FlagField,
    label: string,
    allowed: boolean,
    blockedHint?: string,
    hint?: string,
  ) {
    const id = `attr-${field}`;
    const disabled = readOnly || !allowed;
    const hintText = !allowed ? blockedHint : hint;
    const describedBy =
      [hintText ? `${id}-hint` : '', errors[field as AttributeField] ? `${id}-error` : '']
        .filter(Boolean)
        .join(' ') || undefined;
    return (
      <div className={styles.checkField}>
        <label className={styles.checkRow} htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            checked={draft[field]}
            disabled={disabled}
            aria-describedby={describedBy}
            aria-invalid={errors[field as AttributeField] ? true : undefined}
            onChange={(ev) => update({ [field]: ev.target.checked })}
          />
          <span>{label}</span>
        </label>
        {hintText && (
          <span id={`${id}-hint`} className={styles.hint}>
            {hintText}
          </span>
        )}
        {field !== 'showOnPdp' && errorText(field)}
        {serverNote(field)}
      </div>
    );
  }

  const azText = { ...EMPTY_LOCALE_TEXT, name: draft.name };
  const enText = { ...EMPTY_LOCALE_TEXT, name: draft.enName };
  const localeErrors: Partial<Record<`${Locale}.${LocaleField}`, string>> = {
    ...(errors.name ? { 'az.name': message(errors.name, 'name') } : {}),
    ...(errors.enName ? { 'en.name': message(errors.enName, 'enName') } : {}),
  };

  const title = creating ? t('editorNew') : canWrite ? t('editorEdit') : t('editorView');

  // The options dialogs hold their own forms, so they sit beside (not inside) the attribute form;
  // the Save button reaches it through its `form` attribute.
  return (
    <div id="attribute-form" className={styles.dialogBody}>
      <form
        id="attribute-fields"
        className={styles.dialogBody}
        onSubmit={submit}
        noValidate
        aria-labelledby={layout === 'inline' ? 'attribute-editor-title' : undefined}
      >
        {layout === 'inline' && (
          <h2
            ref={heading}
            tabIndex={-1}
            id="attribute-editor-title"
            className={`${styles.editorTitle} ${styles.focusTarget}`}
          >
            {title}
          </h2>
        )}
        {readOnly && <p className={styles.notice}>{t('readOnly')}</p>}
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

        <div className={styles.fieldPair}>
          <div className={styles.field}>
            {creating ? (
              <>
                <label className={styles.label} htmlFor="attr-code">
                  {t('codeLabel')}
                </label>
                <input
                  ref={codeInput}
                  id="attr-code"
                  className={`${styles.input} ${styles.mono}`}
                  value={draft.code}
                  disabled={readOnly}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-required="true"
                  aria-invalid={errors.code ? true : undefined}
                  aria-describedby={describe('code', 'attr-code-hint')}
                  onChange={(ev) => update({ code: ev.target.value })}
                />
              </>
            ) : (
              <>
                <span className={styles.label}>{t('codeLabel')}</span>
                <p className={`${styles.readValue} ${styles.mono}`}>{draft.code}</p>
              </>
            )}
            <span id="attr-code-hint" className={styles.hint}>
              {t('codeHint')}
            </span>
            {errorText('code')}
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="attr-type">
              {t('typeLabel')}
            </label>
            <select
              id="attr-type"
              className={styles.select}
              value={draft.type}
              disabled={readOnly || locked}
              aria-invalid={errors.type ? true : undefined}
              aria-describedby={describe('type', locked ? 'attr-type-hint' : undefined)}
              onChange={(ev) => changeType(ev.target.value as AttributeType)}
            >
              {ATTRIBUTE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`type.${type}`)}
                </option>
              ))}
            </select>
            {locked && (
              <span id="attr-type-hint" className={styles.hint}>
                {t('typeLocked')}
              </span>
            )}
            {errorText('type')}
            {serverNote('type')}
          </div>
        </div>

        {rules.unit && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="attr-unit">
              {t('unitLabel')}
            </label>
            <input
              id="attr-unit"
              className={styles.input}
              value={draft.unit}
              disabled={readOnly}
              autoComplete="off"
              aria-invalid={errors.unit ? true : undefined}
              aria-describedby={describe('unit')}
              onChange={(ev) => update({ unit: ev.target.value })}
            />
            {errorText('unit')}
            {serverNote('unit')}
          </div>
        )}

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t('flagsLegend')}</legend>
          {checkbox('isFilterable', t('filterable'), rules.filterable, t('textNoFilter'))}
          {checkbox('isDiscovery', t('discovery'), rules.discovery, t('textNoFilter'))}
          {checkbox('showOnPdp', t('showOnPdp'), true)}
          {checkbox(
            'isVariantAxis',
            t('variantAxis'),
            rules.variantAxis,
            t('axisOnlySingle'),
            t('axisHint'),
          )}
        </fieldset>
        <p role="status" className={typeNote ? styles.hint : styles.srOnly}>
          {typeNote ?? ''}
        </p>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="attr-position">
            {t('positionLabel')}
          </label>
          <input
            id="attr-position"
            className={styles.input}
            value={draft.position}
            disabled={readOnly}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={errors.position ? true : undefined}
            aria-describedby={describe('position', 'attr-position-hint')}
            onChange={(ev) => update({ position: ev.target.value })}
          />
          <span id="attr-position-hint" className={styles.hint}>
            {t('positionHint')}
          </span>
          {errorText('position')}
          {serverNote('position')}
        </div>

        <LocaleFields
          idPrefix="attr"
          fields={['name']}
          limits={{ name: ATTRIBUTE_NAME_MAX }}
          az={azText}
          en={enText}
          enExists={(baseline?.translations.en ?? null) !== null}
          enRemoved={draft.enRemoved}
          disabled={readOnly}
          errors={localeErrors}
          onChange={(locale, _field, value) =>
            update(locale === 'az' ? { name: value } : { enName: value })
          }
          onRemoveEn={() => update({ enRemoved: true })}
          onUndoRemoveEn={() => update({ enRemoved: false })}
        />
        {serverNote('name')}
        {serverNote('enName')}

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
      </form>

      <OptionsSection
        attribute={target}
        draftType={draft.type}
        canWrite={canWrite}
        onAttribute={optionsChanged}
        onStagedChange={setOrderStaged}
        addRef={addOption}
      />

      <div
        className={`${styles.dialogActions} ${layout === 'drawer' ? styles.actionBar : styles.inlineActions}`}
      >
        {canWrite && baseline !== null && (
          <button
            type="button"
            className={`${styles.button} ${styles.danger} ${styles.actionStart}`}
            onClick={() => onDelete(target ?? baseline)}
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
            form="attribute-fields"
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
    </div>
  );
}
