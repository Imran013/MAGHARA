import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { FilterAside, FilterToggle, FiltersProvider } from './Filters';
import { ProductCard } from './ProductCard';
import { SortSelect } from './SortSelect';
import { Subcategories } from './Subcategories';
import type { CardView } from '@/lib/storefront/cards';
import {
  hasFilters,
  minorToManat,
  pageWindow,
  SORT_KEYS,
  stateQuery,
  withState,
  type ListingState,
} from '@/lib/storefront/params';
import styles from './ListingView.module.css';

export interface ListingViewProps {
  state: ListingState;
  basePath: string;
  crumbs: readonly { name: string; href: string }[];
  title: string;
  lead: string | null;
  subcategories: readonly { name: string; href: string }[];
  /** `null` = the data could not be loaded (error state). */
  data: null | {
    cards: readonly CardView[];
    total: number;
    pages: number;
    brands: readonly { value: string; label: string; count: number; selected: boolean }[];
    rangeMin: string | null;
    rangeMax: string | null;
  };
  /** Shown in the empty state (three top-level categories). */
  popular: readonly { name: string; href: string }[];
}

const SORT_LABEL = {
  recommended: 'sortRecommended',
  'price-asc': 'sortPriceAsc',
  'price-desc': 'sortPriceDesc',
  newest: 'sortNewest',
} as const;

function Breadcrumbs({ crumbs }: { crumbs: ListingViewProps['crumbs'] }) {
  const t = useTranslations('listing');
  return (
    <nav className={styles.crumbs} aria-label={t('breadcrumb')}>
      <ol>
        {crumbs.map((c, i) => (
          <li key={c.href}>
            {i === crumbs.length - 1 ? (
              <span aria-current="page">{c.name}</span>
            ) : (
              <Link href={c.href} prefetch={false}>
                {c.name}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Chips({
  state,
  basePath,
  labels,
}: {
  state: ListingState;
  basePath: string;
  labels: ReadonlyMap<string, string>;
}) {
  const t = useTranslations('listing');
  const chips: { key: string; label: string; href: string }[] = [];
  for (const b of state.brand) {
    chips.push({
      key: `b-${b}`,
      label: labels.get(b) ?? b,
      href: withState(basePath, state, { brand: state.brand.filter((x) => x !== b) }),
    });
  }
  const min = state.priceMin !== null ? minorToManat(state.priceMin) : null;
  const max = state.priceMax !== null ? minorToManat(state.priceMax) : null;
  if (min !== null || max !== null) {
    const label =
      min !== null && max !== null
        ? t('chipPriceBetween', { min, max })
        : min !== null
          ? t('chipPriceFrom', { min })
          : t('chipPriceUpTo', { max: max ?? '' });
    chips.push({
      key: 'price',
      label,
      href: withState(basePath, state, { priceMin: null, priceMax: null }),
    });
  }
  if (state.inStock) {
    chips.push({
      key: 'stock',
      label: t('chipInStock'),
      href: withState(basePath, state, { inStock: false }),
    });
  }
  if (chips.length === 0) return null;
  return (
    <ul className={styles.chips} aria-label={t('activeFilters')}>
      {chips.map((c) => (
        <li key={c.key}>
          <Link
            className={styles.chip}
            href={c.href}
            prefetch={false}
            scroll={false}
            aria-label={t('removeFilter', { label: c.label })}
          >
            {c.label}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </Link>
        </li>
      ))}
      <li>
        <Link
          className={styles.clearAll}
          href={withState(basePath, state, {
            brand: [],
            priceMin: null,
            priceMax: null,
            inStock: false,
          })}
          prefetch={false}
          scroll={false}
        >
          {t('clearAll')}
        </Link>
      </li>
    </ul>
  );
}

function Pager({
  state,
  basePath,
  pages,
}: {
  state: ListingState;
  basePath: string;
  pages: number;
}) {
  const t = useTranslations('listing');
  if (pages <= 1) return null;
  const href = (page: number) => withState(basePath, state, { page });
  return (
    <nav className={styles.pager} aria-label={t('pager')}>
      <ol>
        <li>
          {state.page > 1 ? (
            <Link
              href={href(state.page - 1)}
              aria-label={t('prevLabel')}
              prefetch={false}
              rel="prev"
            >
              {t('prev')}
            </Link>
          ) : null}
        </li>
        {pageWindow(state.page, pages).map((n, i) =>
          n === null ? (
            <li key={`g${i}`} aria-hidden="true" className={styles.gap}>
              {'…'}
            </li>
          ) : (
            <li key={n}>
              <Link
                href={href(n)}
                prefetch={false}
                aria-label={t('pageLabel', { page: n })}
                aria-current={n === state.page ? 'page' : undefined}
              >
                {n}
              </Link>
            </li>
          ),
        )}
        <li>
          {state.page < pages ? (
            <Link
              href={href(state.page + 1)}
              aria-label={t('nextLabel')}
              prefetch={false}
              rel="next"
            >
              {t('next')}
            </Link>
          ) : null}
        </li>
      </ol>
      <p className={styles.status}>{t('pageStatus', { page: state.page, pages })}</p>
    </nav>
  );
}

export function ListingView(props: ListingViewProps) {
  const t = useTranslations('listing');
  const { state, basePath, data } = props;
  const activeCount =
    state.brand.length +
    (state.priceMin !== null || state.priceMax !== null ? 1 : 0) +
    (state.inStock ? 1 : 0);
  const sortOptions = SORT_KEYS.map((k) => ({
    value: k,
    label: t(SORT_LABEL[k]),
    href: withState(basePath, state, { sort: k }),
  }));
  const refined = hasFilters(state);

  return (
    <div className={styles.wrap}>
      <Breadcrumbs crumbs={props.crumbs} />
      <header className={styles.head}>
        <h1>{props.title}</h1>
        {props.lead ? <p className={styles.lead}>{props.lead}</p> : null}
        <Subcategories items={props.subcategories} />
      </header>

      {data === null ? (
        <div className={styles.state} role="alert">
          <h2>{t('errorTitle')}</h2>
          <a className={styles.btn} href={`${basePath}${stateQuery(state)}`}>
            {t('errorRetry')}
          </a>
        </div>
      ) : (
        <FiltersProvider>
          <div className={styles.toolbar}>
            <p className={styles.count} role="status" aria-live="polite">
              {t('count', { count: data.total })}
            </p>
            <FilterToggle activeCount={activeCount} />
            <SortSelect className={styles.sort} options={sortOptions} current={state.sort} />
          </div>
          <Chips
            state={state}
            basePath={basePath}
            labels={new Map(data.brands.map((b) => [b.value, b.label]))}
          />
          <div className={styles.layout}>
            <FilterAside
              action={basePath}
              sort={state.sort}
              brands={data.brands}
              priceMin={state.priceMin !== null ? minorToManat(state.priceMin) : ''}
              priceMax={state.priceMax !== null ? minorToManat(state.priceMax) : ''}
              rangeMin={data.rangeMin}
              rangeMax={data.rangeMax}
              inStock={state.inStock}
              resetHref={withState(
                basePath,
                { ...state, page: 1 },
                {
                  brand: [],
                  priceMin: null,
                  priceMax: null,
                  inStock: false,
                },
              )}
              formKey={stateQuery(state)}
            />
            <div className={styles.results}>
              {data.cards.length > 0 ? (
                <ul className={styles.grid}>
                  {data.cards.map((c, i) => (
                    <ProductCard key={c.id} card={c} priority={i < 4} />
                  ))}
                </ul>
              ) : (
                <div className={styles.state}>
                  <h2>{refined ? t('emptyTitle') : t('emptyCategory')}</h2>
                  {refined ? (
                    <Link
                      className={styles.btn}
                      href={withState(basePath, state, {
                        brand: [],
                        priceMin: null,
                        priceMax: null,
                        inStock: false,
                      })}
                      prefetch={false}
                    >
                      {t('clearFilters')}
                    </Link>
                  ) : null}
                  {props.popular.length > 0 ? (
                    <nav aria-label={t('browseCategories')} className={styles.popular}>
                      <p>{t('browseCategories')}</p>
                      <ul>
                        {props.popular.map((c) => (
                          <li key={c.href}>
                            <Link href={c.href} prefetch={false}>
                              {c.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </nav>
                  ) : null}
                </div>
              )}
              <Pager state={state} basePath={basePath} pages={data.pages} />
            </div>
          </div>
        </FiltersProvider>
      )}
    </div>
  );
}

export function ListingSkeleton() {
  const t = useTranslations('listing');
  return (
    <div className={styles.wrap} aria-busy="true">
      <p className={styles.vh} role="status">
        {t('loading')}
      </p>
      <div className={styles.skHead} />
      <div className={styles.layout}>
        <div className={styles.results}>
          <ul className={styles.grid}>
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className={styles.skCard} aria-hidden="true" />
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
