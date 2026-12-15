'use client';
import { useTranslations } from 'next-intl';
import type { AttributeDto, AttributeOptionDto } from '@/contracts/catalog-attributes';
import {
  ATTRIBUTE_TEXT_MAX,
  MAX_OPTIONS,
  attrErrorKey,
  type AttrDraft,
  type ProductErrors,
} from './product-form';
import styles from '../Admin.module.css';

const attributeName = (a: AttributeDto) =>
  a.translations.az?.name ?? a.translations.en?.name ?? a.code;
const optionLabel = (o: AttributeOptionDto) =>
  o.translations.az?.label ?? o.translations.en?.label ?? o.code;

/** Attributes in display order: `position`, then name. */
export function sortedAttributes(attributes: readonly AttributeDto[]): AttributeDto[] {
  return [...attributes].sort(
    (a, b) => a.position - b.position || attributeName(a).localeCompare(attributeName(b), 'az'),
  );
}

export const attributeFieldId = (attributeId: string) => `attr-${attributeId}`;

/**
 * Product attribute values (design 3.4): one control per attribute by type. The empty choice
 * ("Seçilməyib" or no input) removes the value. Variant-axis attributes are read-only here.
 */
export function AttributeValuesSection({
  attributes,
  value,
  errors,
  disabled,
  serverChanged,
  onChange,
}: {
  attributes: readonly AttributeDto[];
  /** Current draft of each attribute (the saved value when untouched). */
  value: (attributeId: string) => AttrDraft;
  errors: ProductErrors;
  disabled: boolean;
  /** Attribute values changed on the server while the owner was editing (412). */
  serverChanged: boolean;
  onChange: (attribute: AttributeDto, next: AttrDraft) => void;
}) {
  const t = useTranslations('admin.catalog.products');
  const e = useTranslations('admin.catalog.products.errors');

  const sorted = sortedAttributes(attributes);
  if (sorted.length === 0) return <p className={styles.hint}>{t('attributesEmpty')}</p>;

  return (
    <div className={styles.dialogBody}>
      {serverChanged && <p className={styles.hint}>{t('serverChangedSet')}</p>}
      {errors.attributeValues && (
        <p role="alert" className={styles.error}>
          {e(errors.attributeValues)}
        </p>
      )}
      {sorted.map((attribute) => {
        const id = attributeFieldId(attribute.id);
        const draft = value(attribute.id);
        const errorKey = errors[attrErrorKey(attribute.id)];
        const errorId = `${id}-error`;
        const hintId = `${id}-hint`;
        const name = attributeName(attribute);
        const axis = attribute.type === 'single_select' && attribute.isVariantAxis;
        const off = disabled || axis;
        const describedBy =
          [axis ? hintId : '', errorKey ? errorId : ''].filter(Boolean).join(' ') || undefined;
        const error = errorKey ? (
          <span id={errorId} className={styles.error}>
            {e(errorKey)}
          </span>
        ) : null;
        const axisHint = axis ? (
          <span id={hintId} className={styles.hint}>
            {t('attributeAxisHint')}
          </span>
        ) : null;
        const common = {
          'aria-invalid': errorKey ? (true as const) : undefined,
          'aria-describedby': describedBy,
        };

        switch (attribute.type) {
          case 'single_select':
            return (
              <div key={attribute.id} className={styles.field}>
                <label className={styles.label} htmlFor={id}>
                  {name}
                </label>
                <select
                  id={id}
                  className={styles.select}
                  value={draft.optionIds[0] ?? ''}
                  disabled={off}
                  {...common}
                  onChange={(ev) =>
                    onChange(attribute, {
                      ...draft,
                      optionIds: ev.target.value === '' ? [] : [ev.target.value],
                    })
                  }
                >
                  <option value="">{t('attributeUnset')}</option>
                  {attribute.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {optionLabel(o)}
                    </option>
                  ))}
                </select>
                {axisHint}
                {error}
              </div>
            );
          case 'multi_select': {
            const full = draft.optionIds.length >= MAX_OPTIONS;
            return (
              <fieldset
                key={attribute.id}
                id={id}
                tabIndex={-1}
                className={styles.fieldset}
                aria-describedby={describedBy}
              >
                <legend className={styles.legend}>{name}</legend>
                {attribute.options.map((o) => {
                  const checked = draft.optionIds.includes(o.id);
                  return (
                    <label key={o.id} className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled || (full && !checked)}
                        onChange={(ev) =>
                          onChange(attribute, {
                            ...draft,
                            optionIds: ev.target.checked
                              ? [...draft.optionIds, o.id]
                              : draft.optionIds.filter((x) => x !== o.id),
                          })
                        }
                      />
                      <span>{optionLabel(o)}</span>
                    </label>
                  );
                })}
                {full && (
                  <span className={styles.hint}>
                    {t('attributeOptionsMax', { max: MAX_OPTIONS })}
                  </span>
                )}
                {error}
              </fieldset>
            );
          }
          case 'number':
            return (
              <div key={attribute.id} className={styles.field}>
                <label className={styles.label} htmlFor={id}>
                  {attribute.unit ? `${name} (${attribute.unit})` : name}
                </label>
                <input
                  id={id}
                  className={styles.input}
                  inputMode="decimal"
                  autoComplete="off"
                  value={draft.number}
                  disabled={off}
                  {...common}
                  onChange={(ev) => onChange(attribute, { ...draft, number: ev.target.value })}
                />
                {error}
              </div>
            );
          case 'boolean':
            return (
              <div key={attribute.id} className={styles.field}>
                <label className={styles.label} htmlFor={id}>
                  {name}
                </label>
                <select
                  id={id}
                  className={styles.select}
                  value={draft.boolean}
                  disabled={off}
                  {...common}
                  onChange={(ev) =>
                    onChange(attribute, {
                      ...draft,
                      boolean: ev.target.value as AttrDraft['boolean'],
                    })
                  }
                >
                  <option value="">{t('attributeUnset')}</option>
                  <option value="true">{t('yes')}</option>
                  <option value="false">{t('no')}</option>
                </select>
                {error}
              </div>
            );
          case 'text':
            return (
              <fieldset
                key={attribute.id}
                id={id}
                tabIndex={-1}
                className={styles.fieldset}
                aria-describedby={describedBy}
              >
                <legend className={styles.legend}>{name}</legend>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor={`${id}-az`}>
                    {t('attributeTextAz')}
                  </label>
                  <input
                    id={`${id}-az`}
                    className={styles.input}
                    lang="az"
                    maxLength={ATTRIBUTE_TEXT_MAX * 2}
                    value={draft.textAz}
                    disabled={off}
                    aria-invalid={errorKey ? true : undefined}
                    onChange={(ev) => onChange(attribute, { ...draft, textAz: ev.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor={`${id}-en`}>
                    {t('attributeTextEn')}
                  </label>
                  <input
                    id={`${id}-en`}
                    className={styles.input}
                    lang="en"
                    maxLength={ATTRIBUTE_TEXT_MAX * 2}
                    value={draft.textEn}
                    disabled={off}
                    onChange={(ev) => onChange(attribute, { ...draft, textEn: ev.target.value })}
                  />
                </div>
                {error}
              </fieldset>
            );
        }
      })}
    </div>
  );
}
