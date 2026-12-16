'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import list from '@/components/storefront/ListingView.module.css';
import type { PublicDiscoveryStep } from '@/contracts/discovery';
import type { Locale } from '@/contracts/locales';
import { cleanIds, parseState, stateSearch, type DiscoveryState } from '@/lib/discovery/url';
import styles from './Discovery.module.css';
import { Results } from './Results';
import { StepForm } from './StepForm';

const depth = (): number => (window.history.state as { mgDepth?: number } | null)?.mgDepth ?? 0;

/** The URL is the source of truth for the view; the draft keeps answers across back/forward. */
function write(next: DiscoveryState, mode: 'push' | 'replace'): void {
  const url = stateSearch(next) || window.location.pathname;
  if (mode === 'push') window.history.pushState({ mgDepth: depth() + 1 }, '', url);
  else window.history.replaceState({ mgDepth: depth() }, '', url);
}

export function DiscoveryFlow({
  locale,
  steps,
  catalogHref,
}: {
  locale: Locale;
  steps: readonly PublicDiscoveryStep[];
  catalogHref: string;
}) {
  const t = useTranslations('discovery');
  const search = useSearchParams();
  const state = parseState(steps, search);
  const [draft, setDraft] = useState<readonly string[]>(state.ids);
  // A result URL (shared, chip removal, back) is authoritative: adopt its answers.
  const resultKey = state.view === 'result' ? state.ids.join() : null;
  const [seen, setSeen] = useState(resultKey);
  if (seen !== resultKey) {
    setSeen(resultKey);
    if (resultKey !== null) setDraft(state.ids);
  }

  // The language links are server-rendered without the query: add the current answers on use.
  useEffect(() => {
    const keepAnswers = (e: Event) => {
      const link = (e.target as Element).closest?.('a[hreflang]');
      const path = link?.getAttribute('href')?.split('?')[0];
      if (link && path) link.setAttribute('href', path + window.location.search);
    };
    const events = ['pointerdown', 'click'] as const;
    for (const name of events) document.addEventListener(name, keepAnswers, true);
    return () => {
      for (const name of events) document.removeEventListener(name, keepAnswers, true);
    };
  }, []);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastView = useRef(state.view);
  useEffect(() => {
    if (lastView.current === state.view) return;
    lastView.current = state.view;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [state.view]);

  if (steps.length === 0) {
    return (
      <div className={styles.narrow}>
        <h1 className={styles.heading}>{t('unavailable')}</h1>
        <p className={styles.muted}>{t('unavailableText')}</p>
        <p>
          <Link className={list.btn} href={catalogHref} prefetch={false}>
            {t('allGifts')}
          </Link>
        </p>
      </div>
    );
  }

  const go = (view: DiscoveryState['view'], ids: readonly string[], relax = true) =>
    write({ view, ids, relax }, 'push');

  if (state.view === 'result') {
    return (
      <Results
        locale={locale}
        steps={steps}
        ids={state.ids}
        relax={state.relax}
        headingRef={headingRef}
        catalogHref={catalogHref}
        onIds={(ids) => go('result', ids)}
        onUndo={() => go('result', state.ids, false)}
        onEdit={() => go(0, state.ids)}
      />
    );
  }

  const index = state.view;
  const step = steps[index] as PublicDiscoveryStep;
  const own = new Set(step.options.map((o) => o.id));
  const advance = (ids: readonly string[]) =>
    go(index === steps.length - 1 ? 'result' : index + 1, ids);
  return (
    <StepForm
      key={step.id}
      locale={locale}
      step={step}
      index={index}
      total={steps.length}
      chosen={draft}
      countIds={cleanIds(steps.slice(0, index + 1), draft)}
      headingRef={headingRef}
      onToggle={(id, on) => {
        const kept = draft.filter((x) => (step.selection === 'single' ? !own.has(x) : x !== id));
        const next = cleanIds(steps, on ? [...kept, id] : kept);
        setDraft(next);
        write({ view: index, ids: next, relax: true }, 'replace');
      }}
      onNext={() => advance(draft)}
      onSkip={() => {
        const next = draft.filter((x) => !own.has(x));
        setDraft(next);
        // The history entry being left must not keep the skipped answer.
        write({ view: index, ids: next, relax: true }, 'replace');
        advance(next);
      }}
      onBack={() => {
        if (depth() > 0) window.history.back();
        else write({ view: index - 1, ids: draft, relax: true }, 'replace');
      }}
    />
  );
}
