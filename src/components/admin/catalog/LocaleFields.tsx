'use client';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { codePointLength, showCounter } from './catalog-codes';
import styles from '../Admin.module.css';

export type LocaleField = 'name' | 'slug' | 'description' | 'seoTitle' | 'seoDescription';
export type Locale = 'az' | 'en';
export type LocaleText = Record<LocaleField, string>;

export const EMPTY_LOCALE_TEXT: LocaleText = {
  name: '',
  slug: '',
  description: '',
  seoTitle: '',
  seoDescription: '',
};

/** Any English input requires an English name (the API rejects a new locale without it). */
export function englishNameMissing(en: LocaleText): boolean {
  return en.name.trim() === '' && Object.values(en).some((v) => v.trim() !== '');
}

const MULTILINE: readonly LocaleField[] = ['description', 'seoDescription'];

/**
 * Azerbaijani (required) and English (optional) field groups, stacked: no tabs, linear keyboard
 * order. `errors` is keyed `locale.field`; control ids are `{idPrefix}-{locale}-{field}`.
 */
export function LocaleFields({
  idPrefix,
  fields,
  limits,
  az,
  en,
  enExists,
  enRemoved,
  disabled,
  lockedAz,
  errors,
  onChange,
  onRemoveEn,
  onUndoRemoveEn,
}: {
  idPrefix: string;
  fields: readonly LocaleField[];
  limits: Partial<Record<LocaleField, number>>;
  az: LocaleText;
  en: LocaleText;
  /** An English translation is saved on the server. */
  enExists: boolean;
  /** The saved English translation will be removed on save. */
  enRemoved: boolean;
  disabled?: boolean;
  /** Azerbaijani fields shown read-only (the slug of a published product). */
  lockedAz?: readonly LocaleField[] | undefined;
  errors?: Partial<Record<`${Locale}.${LocaleField}`, string>>;
  onChange: (locale: Locale, field: LocaleField, value: string) => void;
  onRemoveEn: () => void;
  onUndoRemoveEn: () => void;
}) {
  const t = useTranslations('admin.catalog.locale');
  const azHeading = useId();
  const enHeading = useId();
  const [enOpen, setEnOpen] = useState(enExists);

  function group(locale: Locale, text: LocaleText) {
    return fields.map((field) => {
      const id = `${idPrefix}-${locale}-${field}`;
      const error = errors?.[`${locale}.${field}`];
      const max = limits[field];
      const counter = max !== undefined && showCounter(text[field], max);
      const describedBy =
        [counter ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') ||
        undefined;
      const common = {
        id,
        value: text[field],
        disabled: disabled || (locale === 'en' && enRemoved),
        readOnly: locale === 'az' && lockedAz?.includes(field) ? true : undefined,
        lang: locale,
        'aria-invalid': error ? (true as const) : undefined,
        'aria-describedby': describedBy,
      };
      return (
        <div key={field} className={styles.field}>
          <label className={styles.label} htmlFor={id}>
            {t(`field.${field}`)}
          </label>
          {MULTILINE.includes(field) ? (
            <textarea
              {...common}
              className={styles.textarea}
              onChange={(e) => onChange(locale, field, e.target.value)}
            />
          ) : (
            <input
              {...common}
              className={styles.input}
              onChange={(e) => onChange(locale, field, e.target.value)}
            />
          )}
          {counter && max !== undefined && (
            <span id={`${id}-hint`} className={styles.hint}>
              {t('counter', { count: codePointLength(text[field]), max })}
            </span>
          )}
          {error && (
            <span id={`${id}-error`} className={styles.error}>
              {error}
            </span>
          )}
        </div>
      );
    });
  }

  return (
    <div className={styles.localeStack}>
      <div role="group" aria-labelledby={azHeading} className={styles.localeGroup}>
        <h3 id={azHeading} className={styles.groupTitle}>
          {t('az')}
        </h3>
        {group('az', az)}
      </div>
      <details
        className={styles.localeGroup}
        open={enOpen}
        onToggle={(e) => setEnOpen(e.currentTarget.open)}
      >
        <summary className={styles.groupTitle}>{t('enOptional')}</summary>
        <div role="group" aria-labelledby={enHeading} className={styles.localeInner}>
          <span id={enHeading} className={styles.srOnly}>
            {t('enOptional')}
          </span>
          {group('en', en)}
          {enExists && !disabled && !enRemoved && (
            <button type="button" className={styles.button} onClick={onRemoveEn}>
              {t('removeEn')}
            </button>
          )}
          {enRemoved && (
            <p className={styles.hint}>
              {t('removePending')}{' '}
              <button type="button" className={styles.linkButton} onClick={onUndoRemoveEn}>
                {t('undo')}
              </button>
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
