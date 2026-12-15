'use client';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { PRODUCT_KINDS, PRODUCT_STATUSES } from '@/contracts/catalog-products';
import type { BrandDto, CategoryDto } from '@/contracts/catalog-taxonomy';
import { parentOptions } from './category-tree';
import {
  activeFilterCount,
  hasActiveFilters,
  type ProductFilters as Filters,
  type ProductSort,
} from './products-query';
import styles from '../Admin.module.css';
import local from './Products.module.css';

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;
const KIND_KEY = { standard: 'kindStandard', gift_box: 'kindGiftBox' } as const;

export interface ProductFiltersProps {
  filters: Filters;
  /** Search box text (debounced by the parent). */
  search: string;
  categories: readonly CategoryDto[];
  brands: readonly BrandDto[];
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  onChange: (patch: Partial<Filters>) => void;
  onClear: () => void;
}

/**
 * Toolbar of the products list. Search applies after a pause or on Enter; every other filter applies
 * at once. Below 768px the filters (not the search) collapse behind a disclosure button.
 */
export function ProductFilters({
  filters,
  search,
  categories,
  brands,
  onSearchChange,
  onSearchSubmit,
  onChange,
  onClear,
}: ProductFiltersProps) {
  const t = useTranslations('admin.catalog.products');
  const c = useTranslations('admin.common');
  const uid = useId();
  const panelId = `${uid}-panel`;
  const [open, setOpen] = useState(false);
  const active = activeFilterCount(filters);
  const options = parentOptions(categories, null);

  return (
    <div className={local.wrap}>
      <div className={styles.toolbar}>
        <form
          role="search"
          className={styles.field}
          onSubmit={(event) => {
            event.preventDefault();
            onSearchSubmit(search);
          }}
        >
          <label className={styles.label} htmlFor={`${uid}-q`}>
            {t('searchLabel')}
          </label>
          <input
            id={`${uid}-q`}
            type="search"
            className={styles.input}
            value={search}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </form>
        {search !== '' && (
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              onSearchChange('');
              onSearchSubmit('');
            }}
          >
            {c('clear')}
          </button>
        )}
      </div>

      <button
        type="button"
        className={`${styles.button} ${local.filterToggle}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        {active > 0 ? t('filtersButtonCount', { count: active }) : t('filtersButton')}
      </button>

      <div
        id={panelId}
        className={local.filterPanel}
        data-open={open}
        role="group"
        aria-label={t('filtersGroup')}
      >
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-status`}>
            {t('statusLabel')}
          </label>
          <select
            id={`${uid}-status`}
            className={styles.select}
            value={filters.status ?? ''}
            onChange={(event) =>
              onChange({ status: (event.target.value || null) as Filters['status'] })
            }
          >
            <option value="">{t('statusAll')}</option>
            {PRODUCT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(STATUS_KEY[status])}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-kind`}>
            {t('kindLabel')}
          </label>
          <select
            id={`${uid}-kind`}
            className={styles.select}
            value={filters.kind ?? ''}
            onChange={(event) =>
              onChange({ kind: (event.target.value || null) as Filters['kind'] })
            }
          >
            <option value="">{t('kindAll')}</option>
            {PRODUCT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(KIND_KEY[kind])}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-category`}>
            {t('categoryLabel')}
          </label>
          <select
            id={`${uid}-category`}
            className={styles.select}
            value={filters.categoryId ?? ''}
            onChange={(event) => onChange({ categoryId: event.target.value || null })}
          >
            <option value="">{t('categoryAll')}</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {'  '.repeat(option.depth)}
                {option.name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-brand`}>
            {t('brandLabel')}
          </label>
          <select
            id={`${uid}-brand`}
            className={styles.select}
            value={filters.brandId ?? ''}
            onChange={(event) => onChange({ brandId: event.target.value || null })}
          >
            <option value="">{t('brandAll')}</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-sort`}>
            {t('sortLabel')}
          </label>
          <select
            id={`${uid}-sort`}
            className={styles.select}
            value={filters.sort}
            onChange={(event) => onChange({ sort: event.target.value as ProductSort })}
          >
            <option value="-updatedAt">{t('sortUpdated')}</option>
            <option value="name">{t('sortName')}</option>
          </select>
        </div>
        <div className={`${styles.checkField} ${local.checkOnly}`}>
          <label className={styles.checkRow} htmlFor={`${uid}-missing-en`}>
            <input
              id={`${uid}-missing-en`}
              type="checkbox"
              checked={filters.missingEn}
              onChange={(event) => onChange({ missingEn: event.target.checked })}
            />
            <span>{t('missingEn')}</span>
          </label>
        </div>
        {hasActiveFilters(filters) && (
          <div className={local.clearField}>
            <button type="button" className={styles.button} onClick={onClear}>
              {t('clearFilters')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
