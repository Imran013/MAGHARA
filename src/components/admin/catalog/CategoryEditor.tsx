'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import { CATEGORY_STATUSES, type CategoryDto } from '@/contracts/catalog-taxonomy';
import { failureKind, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import {
  CATEGORY_LIMITS,
  LOCALE_FIELDS,
  categoryDirty,
  createBody,
  draftFromCategory,
  keepStillNeeded,
  patchBody,
  reducesRestriction,
  serverFieldErrors,
  validateCategory,
  type CategoryDraft,
  type CategoryErrorKey,
  type CategoryErrors,
  type CategoryField,
} from './category-form';
import { parentOptions } from './category-tree';
import { createCategory, getCategory, patchCategory } from './categories-api';
import { ConflictBanner } from './ConflictBanner';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { LocaleFields, type Locale, type LocaleField } from './LocaleFields';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import styles from '../Admin.module.css';

export interface CategoryEditorProps {
  /** The category being edited; null creates a new one. */
  category: CategoryDto | null;
  /** The whole tree: feeds the parent select and the restriction hint. */
  categories: readonly CategoryDto[];
  /** Parent preselected on create ("Alt kateqoriya əlavə et"). */
  defaultParentId?: string | null;
  canWrite: boolean;
  canPublish: boolean;
  /** `inline` is the right column (1024+); `drawer` lives inside an `AdminDialog`. */
  layout: 'inline' | 'drawer';
  onClose: () => void;
  onSaved: (category: CategoryDto, created: boolean) => void;
  onDelete: (category: CategoryDto) => void;
  cancelRef?: MutableRefObject<() => void>;
  onDirtyChange?: (dirty: boolean) => void;
  submitRef?: MutableRefObject<() => Promise<boolean>>;
}

const FIELD_ORDER: CategoryField[] = [
  'az.name',
  'az.slug',
  'az.description',
  'az.seoTitle',
  'az.seoDescription',
  'parentId',
  'en.name',
  'en.slug',
  'en.description',
  'en.seoTitle',
  'en.seoDescription',
];

const fieldId = (field: CategoryField) =>
  field === 'parentId' ? 'cat-parent' : `cat-${field.replace('.', '-')}`;

/** Create / edit form for one category (design 2.3-2.4). */
export function CategoryEditor({
  category,
  categories,
  defaultParentId = null,
  canWrite,
  canPublish,
  layout,
  onClose,
  onSaved,
  onDelete,
  cancelRef,
  onDirtyChange,
  submitRef,
}: CategoryEditorProps) {
  const t = useTranslations('admin.catalog.categories');
  const e = useTranslations('admin.catalog.errors');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  // `baseline` is what the owner opened; `target` is the version the next PATCH is checked against
  // (it moves to the server copy after a 412 so "apply my changes" resends only real differences).
  const [baseline, setBaseline] = useState(category);
  const [target, setTarget] = useState(category);
  const [draft, setDraft] = useState<CategoryDraft>(() =>
    draftFromCategory(category, defaultParentId),
  );
  const [errors, setErrors] = useState<CategoryErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<CategoryDto | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [salesNote, setSalesNote] = useState(false);
  const [busy, setBusy] = useState(false);

  const creating = baseline === null;
  const readOnly = !canWrite;
  const dirty = canWrite && categoryDirty(draft, baseline, defaultParentId);
  const guard = useUnsavedGuard(dirty, onClose);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (submitRef) submitRef.current = () => submit();
    if (cancelRef) cancelRef.current = guard.requestClose;
  });

  // Inline editor: a new category starts in "Ad", an opened one at its heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || layout !== 'inline') return;
    placed.current = true;
    if (creating) document.getElementById('cat-az-name')?.focus();
    else heading.current?.focus();
  }, [creating, layout]);

  const options = parentOptions(categories, baseline?.id ?? null);
  const hasChildren = baseline !== null && categories.some((x) => x.parentId === baseline.id);
  const parentChanged = baseline !== null && (draft.parentId || null) !== baseline.parentId;
  const risky = canWrite && reducesRestriction(draft, baseline, categories);
  const slugChanged =
    baseline !== null &&
    draft.az.slug.trim() !== '' &&
    draft.az.slug.trim() !== (baseline.translations.az?.slug ?? '');

  function update(patch: Partial<CategoryDraft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setNote(null);
    setFailure(null);
    setSalesNote(false);
  }

  function setText(locale: Locale, field: LocaleField, value: string) {
    setDraft((d) => ({ ...d, [locale]: { ...d[locale], [field]: value } }));
    setNote(null);
    setFailure(null);
  }

  function setAge(checked: boolean) {
    const clears = !checked && draft.restrictedSalesEnabled;
    update({
      ageRestricted: checked,
      restrictedSalesEnabled: checked ? draft.restrictedSalesEnabled : false,
    });
    setSalesNote(clears);
  }

  const message = (key: CategoryErrorKey, field: CategoryField): string => {
    const name = field === 'parentId' ? 'name' : (field.split('.')[1] as LocaleField);
    return e(key, { max: CATEGORY_LIMITS[name] });
  };

  const summary: SummaryError[] = FIELD_ORDER.flatMap((field) => {
    const key = errors[field];
    return key ? [{ fieldId: fieldId(field), message: message(key, field) }] : [];
  });
  const localeErrors: Partial<Record<`${Locale}.${LocaleField}`, string>> = {};
  for (const locale of ['az', 'en'] as const) {
    for (const field of LOCALE_FIELDS) {
      const key = errors[`${locale}.${field}`];
      if (key) localeErrors[`${locale}.${field}`] = message(key, `${locale}.${field}`);
    }
  }

  async function submit(event?: FormEvent): Promise<boolean> {
    event?.preventDefault();
    if (busy || !canWrite) return false;
    setFailure(null);
    setNote(null);
    const local = validateCategory(draft);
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
      // After a 412 only what still differs on the reloaded copy is resent.
      const rest =
        mine === null
          ? null
          : target === baseline
            ? mine
            : keepStillNeeded(mine, patchBody(draft, target));
      if (rest === null) {
        setNote(t('unchanged'));
        return false;
      }
      body = rest;
    }
    setBusy(true);
    const result = await stepUp(() =>
      target === null
        ? createCategory(body as ReturnType<typeof createBody>)
        : patchCategory(
            target.id,
            target.version,
            body as NonNullable<ReturnType<typeof patchBody>>,
          ),
    );
    setBusy(false);
    if (result.ok) {
      const wasCreated = target === null;
      setBaseline(result.data);
      setTarget(result.data);
      setDraft(draftFromCategory(result.data));
      setConflict(null);
      setErrors({});
      onSaved(result.data, wasCreated);
      return true;
    }
    if (failureKind(result) === 'version' && target !== null) {
      const fresh = await getCategory(target.id);
      if (fresh.ok) {
        setConflict(fresh.data);
        setTarget(fresh.data);
        return false;
      }
      setFailure(fresh);
      return false;
    }
    const server = serverFieldErrors(result, draft, baseline);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return false;
    }
    setFailure(result);
    return false;
  }

  function showServerVersion() {
    if (conflict === null) return;
    setBaseline(conflict);
    setDraft(draftFromCategory(conflict));
    setConflict(null);
  }

  const yesNo = (value: boolean) => (value ? t('yes') : t('no'));
  const serverNote = (text: string | null) =>
    conflict !== null && text !== null ? (
      <span className={styles.hint}>{t('serverChanged', { value: text })}</span>
    ) : null;
  const changedOnServer = (
    field: 'status' | 'parentId' | 'ageRestricted' | 'restrictedSalesEnabled',
  ) => {
    if (conflict === null || baseline === null || conflict[field] === baseline[field]) return null;
    switch (field) {
      case 'status':
        return t(conflict.status === 'published' ? 'statusPublished' : 'statusDraft');
      case 'parentId':
        return (
          categories.find((x) => x.id === conflict.parentId)?.translations.az?.name ??
          t('parentRoot')
        );
      default:
        return yesNo(conflict[field]);
    }
  };
  const nameOnServer =
    conflict !== null &&
    baseline !== null &&
    conflict.translations.az?.name !== baseline.translations.az?.name
      ? (conflict.translations.az?.name ?? '')
      : null;

  const title = creating ? t('editorNew') : canWrite ? t('editorEdit') : t('editorView');
  const err = (field: CategoryField) =>
    errors[field] ? (
      <span id={`${fieldId(field)}-error`} className={styles.error}>
        {message(errors[field], field)}
      </span>
    ) : null;
  const describe = (field: CategoryField, extra?: string) =>
    [extra, errors[field] ? `${fieldId(field)}-error` : undefined].filter(Boolean).join(' ') ||
    undefined;

  const forbidden = failure !== null && failureKind(failure) === 'forbidden';

  return (
    <div id="category-form" className={styles.dialogBody}>
      <form
        id="category-fields"
        className={styles.dialogBody}
        onSubmit={submit}
        noValidate
        aria-labelledby={layout === 'inline' ? 'category-editor-title' : undefined}
      >
        {layout === 'inline' && (
          <h2
            ref={heading}
            tabIndex={-1}
            id="category-editor-title"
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

        <LocaleFields
          idPrefix="cat"
          fields={LOCALE_FIELDS}
          limits={CATEGORY_LIMITS}
          az={draft.az}
          en={draft.en}
          enExists={(baseline?.translations.en ?? null) !== null}
          enRemoved={draft.enRemoved}
          disabled={readOnly}
          errors={localeErrors}
          onChange={setText}
          onRemoveEn={() => update({ enRemoved: true })}
          onUndoRemoveEn={() => update({ enRemoved: false })}
        />
        {serverNote(nameOnServer)}
        {creating && <p className={styles.hint}>{t('slugHint')}</p>}
        {slugChanged && <p className={styles.hint}>{t('slugRedirect')}</p>}

        <div className={styles.field}>
          <label className={styles.label} htmlFor="cat-parent">
            {t('parentLabel')}
          </label>
          <select
            id="cat-parent"
            className={`${styles.select} ${styles.treeSelect}`}
            value={draft.parentId}
            disabled={readOnly}
            aria-invalid={errors.parentId ? true : undefined}
            aria-describedby={describe('parentId')}
            onChange={(ev) => update({ parentId: ev.target.value })}
          >
            <option value="">{t('parentRoot')}</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {`${'— '.repeat(option.depth)}${option.name}`}
              </option>
            ))}
          </select>
          {err('parentId')}
          {parentChanged && hasChildren && (
            <span className={styles.hint}>{t('parentMoveNote')}</span>
          )}
          {serverNote(changedOnServer('parentId'))}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="cat-status">
            {t('statusLabel')}
          </label>
          <select
            id="cat-status"
            className={styles.select}
            value={draft.status}
            disabled={readOnly || !canPublish}
            aria-describedby={!canPublish ? 'cat-status-hint' : undefined}
            onChange={(ev) => update({ status: ev.target.value as CategoryDraft['status'] })}
          >
            {CATEGORY_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(status === 'published' ? 'statusPublished' : 'statusDraft')}
              </option>
            ))}
          </select>
          {!canPublish && !readOnly && (
            <span id="cat-status-hint" className={styles.hint}>
              {t('statusNeedsPublish')}
            </span>
          )}
          {serverNote(changedOnServer('status'))}
        </div>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t('ageLabel')}</legend>
          <div className={styles.checkField}>
            <label className={styles.checkRow} htmlFor="cat-age">
              <input
                id="cat-age"
                type="checkbox"
                checked={draft.ageRestricted}
                disabled={readOnly}
                aria-describedby="cat-age-hint"
                onChange={(ev) => setAge(ev.target.checked)}
              />
              <span>{t('ageLabel')}</span>
            </label>
            <span id="cat-age-hint" className={styles.hint}>
              {t('ageHint')}
            </span>
            {serverNote(changedOnServer('ageRestricted'))}
          </div>
          <div className={styles.checkField}>
            <label className={styles.checkRow} htmlFor="cat-sales">
              <input
                id="cat-sales"
                type="checkbox"
                checked={draft.restrictedSalesEnabled}
                disabled={readOnly || !draft.ageRestricted}
                aria-describedby={!draft.ageRestricted ? 'cat-sales-hint' : undefined}
                onChange={(ev) => update({ restrictedSalesEnabled: ev.target.checked })}
              />
              <span>{t('salesLabel')}</span>
            </label>
            {!draft.ageRestricted && !readOnly && (
              <span id="cat-sales-hint" className={styles.hint}>
                {t('salesNeedsAge')}
              </span>
            )}
            {serverNote(changedOnServer('restrictedSalesEnabled'))}
          </div>
        </fieldset>
        <p role="status" className={salesNote ? styles.hint : styles.srOnly}>
          {salesNote ? t('salesCleared') : ''}
        </p>
        {risky && <p className={styles.notice}>{t('riskNotice')}</p>}

        {baseline !== null && (
          <section aria-labelledby="cat-effective-title">
            <h3 id="cat-effective-title" className={styles.groupTitle}>
              {t('effectiveTitle')}
            </h3>
            <dl className={`${styles.defs} ${styles.defsStack}`}>
              <dt>{t('effRestricted')}</dt>
              <dd>{yesNo(baseline.effective.isRestricted)}</dd>
              <dt>{t('effSales')}</dt>
              <dd>{yesNo(baseline.effective.salesEnabled)}</dd>
              <dt>{t('productCount')}</dt>
              <dd>{baseline.productCount}</dd>
              <dt>{t('createdAt')}</dt>
              <dd>{formatDateTime(baseline.createdAt)}</dd>
              <dt>{t('updatedAt')}</dt>
              <dd>{formatDateTime(baseline.updatedAt)}</dd>
            </dl>
          </section>
        )}

        {note && (
          <p role="status" className={styles.hint}>
            {note}
          </p>
        )}
        {failure && (
          <p role="alert" className={styles.error}>
            {forbidden ? t('publishRequired') : <FailureText failure={failure} />}
          </p>
        )}
        {busy && (
          <p role="status" className={styles.srOnly}>
            {t('saving')}
          </p>
        )}
      </form>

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
            form="category-fields"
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
