'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import type {
  BrandFacet,
  PublicCategoryNode,
  PublicProductItem,
  PublicProductList,
} from '@/contracts/catalog-public';
import {
  brandFacet,
  loadCategories,
  loadProducts,
  type PickerFilters,
} from '@/lib/box-builder-ui/api';
import { imageUrl } from '@/lib/box-builder-ui/format';
import type { BuilderCtx } from './ctx';
import { QuantityStepper } from './parts';
import { SelectedList } from './SelectedList';
import { VariantDialog } from './VariantDialog';
import styles from './BoxBuilder.module.css';

type Cats =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; nodes: PublicCategoryNode[] };
type Page =
  | { status: 'loading'; items: PublicProductItem[] }
  | { status: 'error'; items: PublicProductItem[] }
  | { status: 'ready'; items: PublicProductItem[]; next: string | null; total: number };

export interface ItemsStepProps {
  ctx: BuilderCtx;
  filters: PickerFilters;
  setFilters: (next: Partial<PickerFilters>) => void;
  /** Selected-items list is rendered after the picker. */
}

export function ItemsStep({ ctx, filters, setFilters }: ItemsStepProps) {
  const t = useTranslations('builder');
  const [cats, setCats] = useState<Cats>({ status: 'loading' });
  const [loaded, setLoaded] = useState<Page & { request: string }>({
    status: 'loading',
    items: [],
    request: '',
  });
  const [brands, setBrands] = useState<BrandFacet | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dialogFor, setDialogFor] = useState<PublicProductItem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const firstNew = useRef<string | null>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const filterKey = JSON.stringify(filters);
  const requestId = `${attempt}:${filterKey}`;
  // A result for older filters reads as loading; its cards stay until the new ones arrive.
  const page: Page =
    loaded.request === requestId ? loaded : { status: 'loading', items: loaded.items };

  useEffect(() => {
    const ctrl = new AbortController();
    loadCategories(ctx.locale, ctrl.signal).then(
      (tree) => setCats({ status: 'ready', nodes: [...tree.items] }),
      () => !ctrl.signal.aborted && setCats({ status: 'error' }),
    );
    return () => ctrl.abort();
  }, [ctx.locale, attempt]);

  useEffect(() => {
    const ctrl = new AbortController();
    loadProducts(ctx.locale, JSON.parse(filterKey) as PickerFilters, null, ctrl.signal).then(
      (l: PublicProductList) => {
        setBrands(brandFacet(l) ?? null);
        setLoaded({
          request: requestId,
          status: 'ready',
          items: [...l.items],
          next: l.nextCursor,
          total: l.total ?? l.items.length,
        });
      },
      () => !ctrl.signal.aborted && setLoaded({ request: requestId, status: 'error', items: [] }),
    );
    return () => ctrl.abort();
  }, [ctx.locale, filterKey, requestId]);

  // After "show more" focus stays on the first new card.
  useEffect(() => {
    if (!firstNew.current) return;
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-add="${firstNew.current}"]`);
    firstNew.current = null;
    el?.focus();
  }, [loaded]);

  const more = async () => {
    if (page.status !== 'ready' || !page.next) return;
    const had = page.items.length;
    try {
      const l = await loadProducts(ctx.locale, filters, page.next);
      firstNew.current = l.items[0]?.id ?? null;
      setLoaded({
        request: requestId,
        status: 'ready',
        items: [...page.items, ...l.items],
        next: l.nextCursor,
        total: page.total,
      });
      ctx.announce(t('items.loadedMore', { count: page.items.length + l.items.length - had }));
    } catch {
      setLoaded({ request: requestId, status: 'error', items: page.items });
    }
  };

  const remaining = ctx.capacity - ctx.used;
  const full = remaining <= 0;
  const clearAll = () => setFilters({ brand: [], priceMin: null, priceMax: null });
  const hasFilters =
    filters.brand.length > 0 || filters.priceMin !== null || filters.priceMax !== null;

  const addSingle = (p: PublicProductItem) => {
    if (full || !p.defaultVariantId) return;
    ctx.dispatch({
      type: 'add',
      line: {
        variantId: p.defaultVariantId,
        quantity: 1,
        name: p.name,
        variantLabel: null,
        image: imageUrl(p.image, 160),
        lang: p.contentLocale,
      },
    });
    ctx.announce(t('items.added', { name: p.name, used: ctx.used + 1, capacity: ctx.capacity }));
  };

  const tabs = cats.status === 'ready' ? cats.nodes : [];
  const order: (string | null)[] = [null, ...tabs.map((c) => c.slug)];
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const at = order.indexOf(filters.category);
    let to = at;
    if (e.key === 'ArrowRight') to = (at + 1) % order.length;
    else if (e.key === 'ArrowLeft') to = (at - 1 + order.length) % order.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = order.length - 1;
    else return;
    e.preventDefault();
    setFilters({ category: order[to] ?? null, brand: [] });
    requestAnimationFrame(() => document.getElementById(`bb-tab-${order[to] ?? 'all'}`)?.focus());
  };

  const emptyEverywhere =
    page.status === 'ready' && page.items.length === 0 && !hasFilters && filters.category === null;

  return (
    <div className={styles.picker}>
      <div className={styles.tabs} role="tablist" aria-label={t('items.tabsLabel')}>
        {order.map((slug, i) => {
          const sel = filters.category === slug;
          const name = slug === null ? t('items.all') : (tabs[i - 1]?.name ?? slug);
          return (
            <button
              key={slug ?? 'all'}
              id={`bb-tab-${slug ?? 'all'}`}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={sel}
              aria-controls="bb-panel"
              tabIndex={sel ? 0 : -1}
              onClick={() => setFilters({ category: slug, brand: [] })}
              onKeyDown={onTabKey}
            >
              {name}
            </button>
          );
        })}
      </div>

      <div
        className={styles.pickerBody}
        role="tabpanel"
        id="bb-panel"
        aria-labelledby={`bb-tab-${filters.category ?? 'all'}`}
      >
        <div className={styles.facets}>
          <button
            type="button"
            className={styles.secondary}
            aria-expanded={filtersOpen}
            aria-controls="bb-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {t('items.filters')}
          </button>
          <div id="bb-filters" className={styles.filterPanel} data-open={filtersOpen}>
            {brands && brands.values.length > 0 ? (
              <fieldset className={styles.fieldset}>
                <legend className={styles.h3}>{t('items.brand')}</legend>
                <ul className={styles.checks}>
                  {brands.values.map((b) => {
                    const on = filters.brand.includes(b.value);
                    return (
                      <li key={b.value}>
                        <label className={styles.check} data-off={b.count === 0 && !on}>
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={b.count === 0 && !on}
                            onChange={() =>
                              setFilters({
                                brand: on
                                  ? filters.brand.filter((x) => x !== b.value)
                                  : [...filters.brand, b.value],
                              })
                            }
                          />
                          <span>{b.label}</span>
                          <span className={styles.muted}>{b.count}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ) : null}
            <fieldset className={styles.fieldset}>
              <legend className={styles.h3}>{t('items.price')}</legend>
              <div className={styles.priceRow}>
                <PriceInput
                  label={t('items.priceMin')}
                  minor={filters.priceMin}
                  onCommit={(v) => setFilters({ priceMin: v })}
                />
                <PriceInput
                  label={t('items.priceMax')}
                  minor={filters.priceMax}
                  onCommit={(v) => setFilters({ priceMax: v })}
                />
              </div>
            </fieldset>
            {hasFilters ? (
              <button type="button" className={styles.linkBtn} onClick={clearAll}>
                {t('items.clear')}
              </button>
            ) : null}
          </div>
        </div>

        <div className={styles.results}>
          <p className={styles.status} role="status" aria-live="polite">
            {page.status === 'loading'
              ? t('items.loading')
              : page.status === 'ready'
                ? t('items.count', { count: page.total })
                : ''}
          </p>
          {page.status === 'error' ? (
            <div className={styles.alert} role="alert">
              <p className={styles.alertHead}>{t('items.error')}</p>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setAttempt((a) => a + 1)}
              >
                {t('retry')}
              </button>
            </div>
          ) : null}
          {page.status === 'loading' && page.items.length === 0 ? (
            <ul className={styles.grid} aria-busy="true" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className={`${styles.card} ${styles.skeleton}`} />
              ))}
            </ul>
          ) : null}
          {emptyEverywhere ? <p className={styles.muted}>{t('items.none')}</p> : null}
          {page.status === 'ready' && page.items.length === 0 && !emptyEverywhere ? (
            <div className={styles.empty}>
              <p>{t('items.empty')}</p>
              <button
                type="button"
                className={styles.secondary}
                onClick={() =>
                  setFilters({ category: null, brand: [], priceMin: null, priceMax: null })
                }
              >
                {t('items.emptyClear')}
              </button>
            </div>
          ) : null}
          {page.items.length > 0 ? (
            <ul className={styles.grid} ref={gridRef} aria-busy={page.status === 'loading'}>
              {page.items.map((p) => {
                const inBox =
                  p.variantCount <= 1
                    ? ctx.draft.items.find((i) => i.variantId === p.defaultVariantId)
                    : undefined;
                const src = imageUrl(p.image, 320);
                const foreign = p.contentLocale !== ctx.locale;
                const price =
                  p.priceFrom.amountMinor === p.priceTo.amountMinor
                    ? ctx.fmt(p.priceFrom.amountMinor)
                    : t('items.from', { price: ctx.fmt(p.priceFrom.amountMinor) });
                return (
                  <li key={p.id} className={styles.card}>
                    <div className={styles.cardWin}>
                      {src ? (
                        <picture>
                          <img src={src} alt="" width={320} height={400} loading="lazy" />
                        </picture>
                      ) : null}
                    </div>
                    {p.brand ? <p className={styles.muted}>{p.brand.name}</p> : null}
                    <p className={styles.cardName} {...(foreign ? { lang: p.contentLocale } : {})}>
                      {p.name}
                    </p>
                    <p className={styles.cardPrice}>{price}</p>
                    {inBox ? (
                      <QuantityStepper
                        name={p.name}
                        value={inBox.quantity}
                        max={inBox.quantity + Math.max(remaining, 0)}
                        onChange={(n) => {
                          if (n <= 0) {
                            ctx.announce(
                              t('items.removed', {
                                name: p.name,
                                used: ctx.used - inBox.quantity,
                                capacity: ctx.capacity,
                              }),
                            );
                          }
                          ctx.dispatch({
                            type: 'quantity',
                            variantId: inBox.variantId,
                            quantity: n,
                          });
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className={styles.addBtn}
                        data-add={p.id}
                        aria-label={
                          full
                            ? `${t('items.full')}: ${p.name}`
                            : t('items.addNamed', { name: p.name })
                        }
                        aria-disabled={full}
                        onClick={() => {
                          if (full) return;
                          if (p.variantCount > 1 || !p.defaultVariantId) setDialogFor(p);
                          else addSingle(p);
                        }}
                      >
                        {full ? t('items.full') : t('items.add')}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {page.status === 'ready' && page.next ? (
            <div className={styles.moreRow}>
              <button type="button" className={styles.secondary} onClick={() => void more()}>
                {t('items.loadMore')}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <SelectedList ctx={ctx} />
      {dialogFor ? (
        <VariantDialog ctx={ctx} product={dialogFor} onClose={() => setDialogFor(null)} />
      ) : null}
    </div>
  );
}

/** AZN text field that commits whole qepik on blur. */
function PriceInput({
  label,
  minor,
  onCommit,
}: {
  label: string;
  minor: number | null;
  onCommit: (v: number | null) => void;
}) {
  const shown = minor === null ? '' : String(minor / 100);
  const [field, setField] = useState({ minor, text: shown });
  if (field.minor !== minor) setField({ minor, text: shown });
  const text = field.text;
  const setText = (value: string) => setField({ minor, text: value });
  const commit = () => {
    const n = Number(text.replace(',', '.'));
    if (text.trim() === '' || !Number.isFinite(n) || n < 0) {
      setText(shown);
      if (text.trim() === '') onCommit(null);
      return;
    }
    onCommit(Math.round(n * 100));
  };
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        className={styles.input}
        type="text"
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}
