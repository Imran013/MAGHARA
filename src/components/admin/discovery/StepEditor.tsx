'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import {
  MAX_DISCOVERY_OPTIONS,
  type DiscoveryStepBody,
  type DiscoveryStepDto,
  type DiscoveryStepType,
} from '@/contracts/discovery';
import { moveItem } from '../catalog/catalog-codes';
import { ErrorSummary } from '../catalog/ErrorSummary';
import {
  draftFrom,
  emptyOption,
  savedCount,
  stepBody,
  validateStep,
  type OptionDraft,
  type StepDraft,
} from './discovery-form';
import styles from '../Admin.module.css';
import own from './Discovery.module.css';

export interface CategoryChoice {
  id: string;
  depth: number;
  name: string;
}

const TYPES: readonly DiscoveryStepType[] = ['attribute', 'category_set', 'price_band'];

/**
 * Editor for one step (`step` null = new). The whole option list is saved in one request, so order,
 * additions and removals stay local until "Yadda saxla".
 */
export function StepEditor({
  step,
  readOnly,
  attributes,
  categories,
  onSave,
  onDirtyChange,
  onDelete,
  onClose,
  submitRef,
  focusOnMount,
}: {
  step: DiscoveryStepDto | null;
  readOnly: boolean;
  attributes: readonly AttributeDto[];
  categories: readonly CategoryChoice[];
  onSave: (body: DiscoveryStepBody) => Promise<boolean>;
  onDirtyChange: (dirty: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
  submitRef: { current: () => Promise<boolean> };
  focusOnMount: boolean;
}) {
  const t = useTranslations('admin.catalog.discovery');
  const c = useTranslations('admin.common');
  const [initial] = useState(() => draftFrom(step));
  const [draft, setDraft] = useState<StepDraft>(initial);
  const [submitted, setSubmitted] = useState(0);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState('');
  const nextKey = useRef(0);
  const focusId = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dirty = !readOnly && JSON.stringify(draft) !== JSON.stringify(initial);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (focusOnMount) heading.current?.focus();
  }, [focusOnMount]);
  useLayoutEffect(() => {
    if (focusId.current === null) return;
    document.getElementById(focusId.current)?.focus();
    focusId.current = null;
  });

  const errors = submitted > 0 ? validateStep(draft) : {};
  const attribute = attributes.find((a) => a.id === draft.attributeId);
  const eligible = attributes.filter(
    (a) =>
      a.id === initial.attributeId ||
      (a.isDiscovery && (a.type === 'single_select' || a.type === 'multi_select')),
  );
  const full = draft.options.length >= MAX_DISCOVERY_OPTIONS;
  const unmapped = (attribute?.options ?? []).filter(
    (v) => !draft.options.some((o) => o.attributeOptionId === v.id),
  );

  const set = (patch: Partial<StepDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setOption = (key: string, patch: Partial<OptionDraft>) =>
    setDraft((d) => ({
      ...d,
      options: d.options.map((o) => (o.key === key ? { ...o, ...patch } : o)),
    }));
  const newKey = () => `new${++nextKey.current}`;

  // Targets belong to the type and attribute: switching either starts the option list again.
  const retarget = (patch: Partial<StepDraft>) => set({ ...patch, options: [] });

  function addOption() {
    const key = newKey();
    focusId.current = `opt-${key}-label`;
    set({ options: [...draft.options, emptyOption(key)] });
  }

  function importValues() {
    const added = unmapped.slice(0, MAX_DISCOVERY_OPTIONS - draft.options.length).map((v) =>
      emptyOption(newKey(), {
        attributeOptionId: v.id,
        labelAz: v.translations.az?.label ?? v.code,
        labelEn: v.translations.en?.label ?? '',
      }),
    );
    set({ options: [...draft.options, ...added] });
    setAnnounce(t('imported', { count: added.length }));
  }

  function move(index: number, delta: -1 | 1) {
    const next = moveItem(draft.options, index, delta);
    if (next === draft.options) return;
    const item = draft.options[index] as OptionDraft;
    focusId.current = `opt-${item.key}-${delta < 0 ? 'up' : 'down'}`;
    set({ options: [...next] });
    setAnnounce(t('optionMoved', { position: index + delta + 1, total: next.length }));
  }

  function onRowKey(event: KeyboardEvent, index: number) {
    if (readOnly || !event.altKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    move(index, event.key === 'ArrowUp' ? -1 : 1);
  }

  async function submit(): Promise<boolean> {
    if (Object.keys(validateStep(draft)).length > 0) {
      setSubmitted((n) => n + 1);
      return false;
    }
    setBusy(true);
    const ok = await onSave(stepBody(draft));
    setBusy(false);
    return ok;
  }
  useEffect(() => {
    submitRef.current = submit;
  });

  const fieldId = (name: string) =>
    name.includes('.') ? `opt-${name.replace('.', '-')}` : `step-${name}`;
  function message(name: string): string {
    const option = draft.options.findIndex((o) => name.startsWith(`${o.key}.`));
    if (option < 0) return t(`invalidField.${name as 'title' | 'titleEn' | 'attribute'}`);
    const field = name.split('.')[1] as 'label' | 'target' | 'min' | 'max';
    const target = draft.type === 'attribute' ? 'value' : 'category';
    const label = t(field === 'target' ? target : field);
    return `${t('optionN', { n: option + 1 })}, ${label}: ${t(`invalid.${errors[name] ?? 'required'}`)}`;
  }
  const invalid = (name: string) =>
    errors[name]
      ? { 'aria-invalid': true as const, 'aria-describedby': `${fieldId(name)}-error` }
      : {};
  const errorText = (name: string) =>
    errors[name] ? (
      <span id={`${fieldId(name)}-error`} className={styles.error}>
        {t(`invalid.${errors[name]}`)}
      </span>
    ) : null;

  const textField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    extra: Record<string, unknown> = {},
    error: string | null = null,
  ) => (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...extra}
        {...(error ? invalid(error) : {})}
      />
      {error && errorText(error)}
    </div>
  );

  return (
    <form
      noValidate
      className={own.editor}
      aria-labelledby="step-editor-title"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 ref={heading} tabIndex={-1} id="step-editor-title" className={styles.editorTitle}>
        {step ? (readOnly ? t('viewStep') : t('editStep')) : t('newStep')}
      </h2>
      <ErrorSummary
        focusKey={submitted}
        errors={Object.keys(errors).map((name) => ({
          fieldId: fieldId(name),
          message: message(name),
        }))}
      />

      <fieldset className={own.plain} disabled={readOnly || busy}>
        {textField(
          'step-title',
          t('question'),
          draft.titleAz,
          (titleAz) => set({ titleAz }),
          { maxLength: 120, required: true },
          'title',
        )}
        <div className={styles.field}>
          <label className={styles.label} htmlFor="step-helper">
            {t('helper')}
          </label>
          <textarea
            id="step-helper"
            className={styles.textarea}
            maxLength={300}
            value={draft.helperAz}
            onChange={(e) => set({ helperAz: e.target.value })}
          />
        </div>
        <details className={styles.localeGroup}>
          <summary className={styles.groupTitle}>{t('english')}</summary>
          <div className={styles.localeInner}>
            {textField(
              'step-titleEn',
              t('questionEn'),
              draft.titleEn,
              (titleEn) => set({ titleEn }),
              { maxLength: 120, lang: 'en' },
              'titleEn',
            )}
            {textField(
              'step-helperEn',
              t('helperEn'),
              draft.helperEn,
              (helperEn) => set({ helperEn }),
              { maxLength: 300, lang: 'en' },
            )}
          </div>
        </details>

        <div className={styles.fieldPair}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="step-type">
              {t('type')}
            </label>
            <select
              id="step-type"
              className={styles.select}
              value={draft.type}
              onChange={(e) => {
                const type = e.target.value as DiscoveryStepType;
                retarget({
                  type,
                  attributeId: '',
                  selection: type === 'price_band' ? 'single' : draft.selection,
                });
              }}
            >
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`types.${type}`)}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="step-selection">
              {t('selection')}
            </label>
            <select
              id="step-selection"
              className={styles.select}
              value={draft.selection}
              disabled={draft.type === 'price_band'}
              onChange={(e) => set({ selection: e.target.value as StepDraft['selection'] })}
            >
              <option value="single">{t('single')}</option>
              <option value="multi">{t('multi')}</option>
            </select>
          </div>
        </div>

        {draft.type === 'attribute' && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="step-attribute">
              {t('attribute')}
            </label>
            <select
              id="step-attribute"
              className={styles.select}
              value={draft.attributeId}
              onChange={(e) => retarget({ attributeId: e.target.value })}
              {...invalid('attribute')}
            >
              <option value="">{t('choose')}</option>
              {eligible.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.translations.az?.name ?? a.code}
                </option>
              ))}
            </select>
            {errorText('attribute')}
            {eligible.length === 0 && <p className={styles.hint}>{t('noAttributes')}</p>}
          </div>
        )}

        <label className={styles.checkRow}>
          <input
            type="checkbox"
            checked={draft.isSkippable}
            onChange={(e) => set({ isSkippable: e.target.checked })}
          />
          <span>{t('skippable')}</span>
        </label>
      </fieldset>

      <section className={styles.optionsSection} aria-labelledby="options-title">
        <h3 id="options-title" className={styles.sectionTitle}>
          {t('options', { count: draft.options.length })}
        </h3>
        {draft.options.filter((o) => o.isActive).length < 2 && (
          <p className={own.warning}>{t('needTwo')}</p>
        )}
        {draft.options.length > 0 && (
          <ol className={styles.reorderList}>
            {draft.options.map((o, index) => {
              const n = index + 1;
              const count = savedCount(step, o);
              const id = `opt-${o.key}`;
              return (
                <li key={o.key} onKeyDown={(e) => onRowKey(e, index)}>
                  <fieldset className={styles.fieldset} disabled={readOnly || busy}>
                    <legend className={styles.legend}>{t('optionN', { n })}</legend>
                    <div className={styles.fieldPair}>
                      {textField(
                        `${id}-label`,
                        t('label'),
                        o.labelAz,
                        (labelAz) => setOption(o.key, { labelAz }),
                        { maxLength: 80, required: true },
                        `${o.key}.label`,
                      )}
                      {textField(
                        `${id}-labelEn`,
                        t('labelEn'),
                        o.labelEn,
                        (labelEn) => setOption(o.key, { labelEn }),
                        { maxLength: 80, lang: 'en' },
                      )}
                    </div>
                    {draft.type === 'price_band' ? (
                      <div className={styles.fieldPair}>
                        {(['min', 'max'] as const).map((side) => (
                          <div key={side}>
                            {textField(
                              `${id}-${side}`,
                              t(side),
                              o[side],
                              (value) => setOption(o.key, { [side]: value }),
                              { inputMode: 'decimal' },
                              `${o.key}.${side}`,
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor={`${id}-target`}>
                          {draft.type === 'attribute' ? t('value') : t('category')}
                        </label>
                        <select
                          id={`${id}-target`}
                          className={`${styles.select} ${own.full}`}
                          value={draft.type === 'attribute' ? o.attributeOptionId : o.categoryId}
                          onChange={(e) =>
                            setOption(
                              o.key,
                              draft.type === 'attribute'
                                ? { attributeOptionId: e.target.value }
                                : { categoryId: e.target.value },
                            )
                          }
                          {...invalid(`${o.key}.target`)}
                        >
                          <option value="">{t('choose')}</option>
                          {draft.type === 'attribute'
                            ? attribute?.options.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.translations.az?.label ?? v.code}
                                </option>
                              ))
                            : categories.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {`${'- '.repeat(cat.depth)}${cat.name}`}
                                </option>
                              ))}
                        </select>
                        {errorText(`${o.key}.target`)}
                      </div>
                    )}
                    <p className={count === 0 ? own.warning : styles.hint}>
                      {count === null ? t('countLater') : t('matches', { count })}
                    </p>
                    <div className={own.optionBar}>
                      <label className={styles.checkRow}>
                        <input
                          type="checkbox"
                          checked={o.isActive}
                          onChange={(e) => setOption(o.key, { isActive: e.target.checked })}
                        />
                        <span>{t('active')}</span>
                      </label>
                      {!readOnly && (
                        <div className={own.optionButtons}>
                          {([-1, 1] as const).map((delta) => {
                            const end = delta < 0 ? index === 0 : n === draft.options.length;
                            return (
                              <button
                                key={delta}
                                id={`${id}-${delta < 0 ? 'up' : 'down'}`}
                                type="button"
                                className={styles.moveButton}
                                aria-disabled={end ? true : undefined}
                                aria-label={t(delta < 0 ? 'optionUp' : 'optionDown', { n })}
                                onClick={() => move(index, delta)}
                              >
                                <span aria-hidden="true">{delta < 0 ? '↑' : '↓'}</span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className={styles.button}
                            aria-label={t('removeOptionN', { n })}
                            onClick={() => {
                              focusId.current = 'option-add';
                              set({ options: draft.options.filter((x) => x.key !== o.key) });
                            }}
                          >
                            {t('remove')}
                          </button>
                        </div>
                      )}
                    </div>
                  </fieldset>
                </li>
              );
            })}
          </ol>
        )}
        {!readOnly && (
          <div className={styles.actions}>
            <button
              id="option-add"
              type="button"
              className={styles.button}
              disabled={full}
              onClick={addOption}
            >
              {t('addOption')}
            </button>
            {draft.type === 'attribute' && unmapped.length > 0 && (
              <button
                type="button"
                className={`${styles.button} ${own.wrap}`}
                disabled={full}
                onClick={importValues}
              >
                {t('import')}
              </button>
            )}
          </div>
        )}
        <p role="status" className={styles.srOnly}>
          {announce}
        </p>
      </section>

      <div className={styles.dialogActions}>
        {step && !readOnly && (
          <button
            type="button"
            className={`${styles.button} ${styles.danger} ${styles.actionStart}`}
            onClick={onDelete}
          >
            {t('deleteStep')}
          </button>
        )}
        <button type="button" className={styles.button} onClick={onClose}>
          {c('close')}
        </button>
        {!readOnly && (
          <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
            {c('save')}
          </button>
        )}
      </div>
    </form>
  );
}
