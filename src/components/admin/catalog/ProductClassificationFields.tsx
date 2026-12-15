'use client';
import { useTranslations } from 'next-intl';
import type { BrandDto, CategoryDto } from '@/contracts/catalog-taxonomy';
import { parentOptions } from './category-tree';
import {
  MAX_CATEGORIES,
  effectiveCategoryIds,
  toggleCategory,
  withPrimary,
  type ProductDraft,
  type ProductErrors,
} from './product-form';
import styles from '../Admin.module.css';

/**
 * Classification controls shared by the create form and the editor (design 3.2 steps 3-5):
 * primary category, other categories (max 20, the primary is always included), brand and the
 * three sales flags. `categories` / `brands` are null while unavailable; the caller shows why.
 */
export function ProductClassificationFields({
  draft,
  categories,
  brands,
  errors,
  disabled,
  serverChangedCategories,
  onChange,
}: {
  draft: ProductDraft;
  categories: readonly CategoryDto[] | null;
  brands: readonly BrandDto[] | null;
  errors: ProductErrors;
  disabled: boolean;
  serverChangedCategories?: boolean;
  onChange: (next: ProductDraft) => void;
}) {
  const t = useTranslations('admin.catalog.products');
  const e = useTranslations('admin.catalog.products.errors');

  const options = categories ? parentOptions(categories, null) : [];
  const total = effectiveCategoryIds(draft).length;
  const atLimit = total >= MAX_CATEGORIES;
  const primaryError = errors.primaryCategoryId;
  const categoriesError = errors.categoryIds;

  return (
    <>
      {categories !== null && (
        <>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="prod-primary">
              {t('primaryCategory')}
            </label>
            <select
              id="prod-primary"
              className={`${styles.select} ${styles.treeSelect}`}
              value={draft.primaryCategoryId}
              disabled={disabled}
              aria-invalid={primaryError ? true : undefined}
              aria-describedby={[primaryError ? 'prod-primary-error' : '', 'prod-primary-hint']
                .filter(Boolean)
                .join(' ')}
              onChange={(ev) => onChange(withPrimary(draft, ev.target.value))}
            >
              <option value="">{t('primaryNone')}</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {`${'— '.repeat(o.depth)}${o.name}`}
                </option>
              ))}
            </select>
            <span id="prod-primary-hint" className={styles.hint}>
              {t('primaryHint')}
            </span>
            {primaryError && (
              <span id="prod-primary-error" className={styles.error}>
                {e(primaryError)}
              </span>
            )}
          </div>

          <fieldset
            id="prod-categories"
            tabIndex={-1}
            className={styles.fieldset}
            aria-describedby={categoriesError ? 'prod-categories-error' : 'prod-categories-hint'}
          >
            <legend className={styles.legend}>{t('otherCategories')}</legend>
            {options.length === 0 && <p className={styles.hint}>{t('categoriesEmpty')}</p>}
            {options.map((o) => {
              const isPrimary = o.id === draft.primaryCategoryId;
              const checked = isPrimary || draft.otherCategoryIds.includes(o.id);
              return (
                <label key={o.id} className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled || isPrimary || (atLimit && !checked)}
                    onChange={(ev) => onChange(toggleCategory(draft, o.id, ev.target.checked))}
                  />
                  <span>
                    {`${'— '.repeat(o.depth)}${o.name}`}
                    {isPrimary ? ` (${t('primaryTag')})` : ''}
                  </span>
                </label>
              );
            })}
            <span id="prod-categories-hint" className={styles.hint}>
              {atLimit
                ? t('categoriesMax', { max: MAX_CATEGORIES })
                : t('categoriesCount', { count: total, max: MAX_CATEGORIES })}
            </span>
            {serverChangedCategories && (
              <span className={styles.hint}>{t('serverChangedSet')}</span>
            )}
            {categoriesError && (
              <span id="prod-categories-error" className={styles.error}>
                {e(categoriesError)}
              </span>
            )}
          </fieldset>
        </>
      )}

      {brands !== null && (
        <div className={styles.field}>
          <label className={styles.label} htmlFor="prod-brand">
            {t('brandLabel')}
          </label>
          <select
            id="prod-brand"
            className={styles.select}
            value={draft.brandId}
            disabled={disabled}
            onChange={(ev) => onChange({ ...draft, brandId: ev.target.value })}
          >
            <option value="">{t('brandNone')}</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('salesGroup')}</legend>
        {(
          [
            ['boxEligible', 'boxEligible'],
            ['soldSeparately', 'soldSeparately'],
            ['featured', 'featured'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className={styles.checkRow}>
            <input
              type="checkbox"
              checked={draft[key]}
              disabled={disabled}
              onChange={(ev) => onChange({ ...draft, [key]: ev.target.checked })}
            />
            <span>{t(label)}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}
