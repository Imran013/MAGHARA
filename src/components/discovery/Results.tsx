'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type RefObject } from 'react';
import list from '@/components/storefront/ListingView.module.css';
import { ProductCard } from '@/components/storefront/ProductCard';
import type { PublicProductItem } from '@/contracts/catalog-public';
import type { PublicDiscoveryResults, PublicDiscoveryStep } from '@/contracts/discovery';
import type { Locale } from '@/contracts/locales';
import { formatMinor } from '@/lib/box-builder-ui/format';
import { RESULT_PAGE_SIZE, resultsUrl } from '@/lib/discovery/url';
import { toCard } from '@/lib/storefront/cards';
import styles from './Discovery.module.css';

interface Loaded {
  readonly key: string;
  readonly data: PublicDiscoveryResults | null;
  readonly items: readonly PublicProductItem[];
  readonly cursor: string | null;
}

async function get(url: string, signal?: AbortSignal): Promise<PublicDiscoveryResults> {
  const res = await fetch(url, signal ? { signal } : {});
  if (!res.ok) throw new Error(`discovery ${res.status}`);
  return (await res.json()) as PublicDiscoveryResults;
}

const hrefBase = (locale: Locale, kind: PublicProductItem['kind']) => {
  if (kind === 'gift_box') return locale === 'en' ? '/en/gift-boxes' : '/hediyye-qutulari';
  return locale === 'en' ? '/en/product' : '/mehsul';
};

export function Results({
  locale,
  steps,
  ids,
  relax,
  headingRef,
  catalogHref,
  onIds,
  onUndo,
  onEdit,
}: {
  locale: Locale;
  steps: readonly PublicDiscoveryStep[];
  ids: readonly string[];
  relax: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  catalogHref: string;
  onIds: (ids: readonly string[]) => void;
  onUndo: () => void;
  onEdit: () => void;
}) {
  const t = useTranslations('discovery');
  const url = resultsUrl(locale, ids, relax, RESULT_PAGE_SIZE);
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt}:${url}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle');
  const gridRef = useRef<HTMLUListElement>(null);
  const focusFrom = useRef<number | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    get(url, ctrl.signal).then(
      (data) => {
        setMore('idle');
        setLoaded({ key, data, items: data.items, cursor: data.nextCursor });
      },
      () => {
        if (!ctrl.signal.aborted) setLoaded({ key, data: null, items: [], cursor: null });
      },
    );
    return () => ctrl.abort();
  }, [url, key]);

  const current = loaded?.key === key ? loaded : null;

  useEffect(() => {
    const from = focusFrom.current;
    if (from === null) return;
    focusFrom.current = null;
    gridRef.current?.children[from]?.querySelector('a')?.focus();
  }, [current?.items.length]);

  const loadMore = (cursor: string) => {
    if (more === 'busy') return;
    setMore('busy');
    get(resultsUrl(locale, ids, relax, RESULT_PAGE_SIZE, cursor)).then(
      (page) => {
        setMore('idle');
        setLoaded((prev) => {
          if (!prev || prev.key !== key) return prev;
          focusFrom.current = prev.items.length;
          return { ...prev, items: [...prev.items, ...page.items], cursor: page.nextCursor };
        });
      },
      () => setMore('failed'),
    );
  };

  const chips = steps.flatMap((s) =>
    s.options.filter((o) => ids.includes(o.id)).map((o) => ({ ...o, stepId: s.id })),
  );
  const relaxed = (current?.data?.relaxedStepIds ?? [])
    .map((id) => steps.find((s) => s.id === id)?.title)
    .filter(Boolean)
    .join('”, “');
  const fmt = (m: { amountMinor: number }) => formatMinor(m.amountMinor, locale);

  return (
    <div className={`${list.wrap} ${styles.results}`}>
      <header className={list.head}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.heading}>
          {t('resultTitle')}
        </h1>
      </header>
      {chips.length > 0 ? (
        <ul className={list.chips} aria-label={t('answers')}>
          {chips.map((o) => {
            return (
              <li key={o.id}>
                <button
                  type="button"
                  className={`${list.chip} ${styles.chip}`}
                  onClick={() => {
                    headingRef.current?.focus();
                    onIds(ids.filter((id) => id !== o.id));
                  }}
                >
                  <span className={list.vh}>{t('remove')}</span> <span>{o.label}</span>
                  <span aria-hidden="true">{'×'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className={styles.edit}>
        <button type="button" className={styles.link} onClick={onEdit}>
          {t('edit')}
        </button>
      </p>

      {!current ? (
        <div aria-busy="true">
          <p className={list.vh} role="status">
            {t('loading')}
          </p>
          <ul className={list.grid} aria-hidden="true">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className={list.skCard} />
            ))}
          </ul>
        </div>
      ) : !current.data ? (
        <div className={list.state} role="alert">
          <h2>{t('error')}</h2>
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              // The button removes itself.
              headingRef.current?.focus();
              setAttempt((a) => a + 1);
            }}
          >
            {t('retry')}
          </button>
        </div>
      ) : current.items.length === 0 ? (
        <div className={list.state}>
          <h2>{t('zero')}</h2>
          <button type="button" className={styles.primary} onClick={onEdit}>
            {t('changeCriteria')}
          </button>
          <Link className={styles.link} href={catalogHref} prefetch={false}>
            {t('allGifts')}
          </Link>
        </div>
      ) : (
        <section aria-labelledby="discovery-results">
          <h2 id="discovery-results" className={list.vh}>
            {t('resultList')}
          </h2>
          {relaxed ? (
            <div className={styles.alert} role="alert">
              <p>{t('relaxed', { step: relaxed })}</p>
              <button
                type="button"
                className={styles.link}
                onClick={() => {
                  headingRef.current?.focus();
                  onUndo();
                }}
              >
                {t('undo')}
              </button>
            </div>
          ) : null}
          <p className={styles.count} role="status">
            {t('shown', { shown: current.items.length, total: current.data.total ?? 0 })}
          </p>
          <ul ref={gridRef} className={list.grid}>
            {current.items.map((p, i) => (
              <ProductCard
                key={p.id}
                card={toCard(p, { locale, fmt, productBase: hrefBase(locale, p.kind) })}
                priority={i < 4}
              />
            ))}
          </ul>
          {current.cursor ? (
            <div className={styles.more}>
              {more === 'failed' ? <p role="alert">{t('error')}</p> : null}
              <button
                type="button"
                className={styles.primary}
                aria-disabled={more === 'busy'}
                onClick={() => loadMore(current.cursor as string)}
              >
                {t('loadMore')}
              </button>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
