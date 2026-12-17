'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { AdminPromotionView } from '@/contracts/admin-promotions';
import type { ProductDto, ProductListItemDto } from '@/contracts/catalog-products';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { PROMOTIONS_PATH } from './promotions-view';
import styles from '../Admin.module.css';
import local from './Promotions.module.css';

const PRODUCTS = '/api/v1/admin/products';
const CATEGORIES = '/api/v1/admin/categories';

/** Product and category targets for a product-scoped promotion. Editable on drafts only. */
export function TargetsPanel({
  promotion,
  canEdit,
  onSaved,
}: {
  promotion: AdminPromotionView;
  canEdit: boolean;
  onSaved: (view: AdminPromotionView) => void;
}) {
  const t = useTranslations('admin.promotions');
  const uid = useId();
  const run = useStepUp();
  const [productIds, setProductIds] = useState<string[]>(() => [...promotion.productIds]);
  const [categoryIds, setCategoryIds] = useState<string[]>(() => [...promotion.categoryIds]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<CategoryDto[] | null>(null);
  const [categoryFailed, setCategoryFailed] = useState(false);
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<ProductListItemDto[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailure, setSearchFailure] = useState<AdminFailure | null>(null);
  const [short, setShort] = useState(false);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    let active = true;
    void adminFetch<Page<CategoryDto>>('GET', CATEGORIES).then((result) => {
      if (!active) return;
      if (result.ok) setCategories(result.data.items);
      else setCategoryFailed(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Names of the products that are already targets (only ids come back from the API).
  useEffect(() => {
    let active = true;
    for (const id of promotion.productIds) {
      void adminFetch<ProductDto>('GET', `${PRODUCTS}/${id}`).then((result) => {
        if (!active || !result.ok) return;
        const name = result.data.translations.az?.name ?? result.data.translations.en?.name;
        if (name) setNames((prev) => ({ ...prev, [id]: name }));
      });
    }
    return () => {
      active = false;
    };
  }, [promotion.productIds]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = term.trim();
    if (q.length < 2) {
      setShort(true);
      return;
    }
    setShort(false);
    setSearching(true);
    setSearchFailure(null);
    const result = await adminFetch<Page<ProductListItemDto>>(
      'GET',
      `${PRODUCTS}?${new URLSearchParams({ q, limit: '20' }).toString()}`,
    );
    setSearching(false);
    if (!result.ok) {
      setSearchFailure(result);
      return;
    }
    setFound(result.data.items);
    setNames((prev) => {
      const next = { ...prev };
      for (const item of result.data.items) if (item.name) next[item.id] = item.name;
      return next;
    });
  }

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  async function save() {
    if (busy) return;
    setSaved(false);
    setFailure(null);
    if (productIds.length === 0 && categoryIds.length === 0) {
      setEmpty(true);
      return;
    }
    setEmpty(false);
    setBusy(true);
    const result = await run(() =>
      adminFetch<AdminPromotionView>('PUT', `${PROMOTIONS_PATH}/${promotion.id}/targets`, {
        body: { version: promotion.version, productIds, categoryIds },
      }),
    );
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setSaved(true);
    onSaved(result.data);
  }

  const categoryName = (c: CategoryDto) =>
    c.translations.az?.name ?? c.translations.en?.name ?? c.id;

  return (
    <section className={local.panel} aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{t('targetsTitle')}</h2>
      <p className={local.muted}>{t('targetsHint')}</p>

      <div className={local.group}>
        <h3 className={local.subtitle}>{t('targetsProducts')}</h3>
        {productIds.length === 0 ? (
          <p className={local.muted}>{t('targetsNoProducts')}</p>
        ) : (
          <ul className={local.chips}>
            {productIds.map((id) => (
              <li key={id} className={local.chip}>
                <span>{names[id] ?? t('targetUnknown')}</span>
                {canEdit && (
                  <button
                    type="button"
                    className={local.chipRemove}
                    aria-label={t('targetRemove', { name: names[id] ?? t('targetUnknown') })}
                    onClick={() => setProductIds((l) => toggle(l, id))}
                  >
                    {'×'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form className={styles.toolbar} onSubmit={search} noValidate>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-search`}>
                {t('targetSearch')}
              </label>
              <input
                id={`${uid}-search`}
                className={styles.input}
                value={term}
                maxLength={100}
                autoComplete="off"
                aria-invalid={short || undefined}
                aria-describedby={short ? `${uid}-short` : undefined}
                onChange={(e) => setTerm(e.target.value)}
              />
            </div>
            <button type="submit" className={styles.button} aria-disabled={searching}>
              {searching ? t('searching') : t('search')}
            </button>
            {short && (
              <p id={`${uid}-short`} role="alert" className={`${styles.error} ${local.span}`}>
                {t('searchShort')}
              </p>
            )}
          </form>
        )}
        {searchFailure && (
          <p role="alert" className={styles.error}>
            <FailureText failure={searchFailure} />
          </p>
        )}
        {found && found.length === 0 && (
          <p role="status" className={local.muted}>
            {t('targetNoResults')}
          </p>
        )}
        {found && found.length > 0 && (
          <ul className={local.pick} aria-label={t('targetResults')}>
            {found.map((item) => (
              <li key={item.id}>
                <label className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={productIds.includes(item.id)}
                    onChange={() => setProductIds((l) => toggle(l, item.id))}
                  />
                  <span>{item.name ?? t('targetUnknown')}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset className={styles.fieldset} disabled={!canEdit}>
        <legend className={styles.legend}>{t('targetsCategories')}</legend>
        {categories === null && !categoryFailed && <p className={local.muted}>{t('loading')}</p>}
        {categoryFailed && (
          <p role="alert" className={styles.error}>
            {t('categoriesFailed')}
          </p>
        )}
        {categories && categories.length === 0 && (
          <p className={local.muted}>{t('noCategories')}</p>
        )}
        {categories && categories.length > 0 && (
          <ul className={local.pick}>
            {categories.map((c) => (
              <li key={c.id}>
                <label className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={categoryIds.includes(c.id)}
                    onChange={() => setCategoryIds((l) => toggle(l, c.id))}
                  />
                  <span>{categoryName(c)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      {empty && (
        <p role="alert" className={styles.error}>
          {t('errors.targetsEmpty')}
        </p>
      )}
      {failure && (
        <p role="alert" className={styles.error}>
          {failure.slug === 'conflict' || failure.slug === 'invalid-state-transition' ? (
            t('errors.state')
          ) : failure.status === 422 ? (
            t('errors.invalid')
          ) : (
            <FailureText failure={failure} />
          )}
        </p>
      )}
      {saved && (
        <p role="status" className={styles.notice}>
          {t('targetsSaved')}
        </p>
      )}
      {canEdit && (
        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            aria-disabled={busy}
            onClick={() => void save()}
          >
            {busy ? t('saving') : t('targetsSave')}
          </button>
        </div>
      )}
    </section>
  );
}
