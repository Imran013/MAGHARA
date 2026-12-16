'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { MAX_GIFT_MESSAGE, type BuilderPackaging } from '@/contracts/box-builder';
import type { Locale } from '@/contracts/locales';
import { loadPackaging, type PickerFilters } from '@/lib/box-builder-ui/api';
import {
  EMPTY_DRAFT,
  STORAGE_KEY,
  clampStep,
  draftReducer,
  messageOver,
  parseDraft,
  usedSlots,
  type Draft,
  type Step,
} from '@/lib/box-builder-ui/draft';
import { mapErrors, type MappedError } from '@/lib/box-builder-ui/errors';
import { formatMinor } from '@/lib/box-builder-ui/format';
import { useValidation } from '@/lib/box-builder-ui/use-validation';
import { PriceRows, SummaryAnnouncer, SummaryBody } from './BuilderSummary';
import type { BuilderCtx } from './ctx';
import { ItemsStep } from './ItemsStep';
import { MessageStep } from './MessageStep';
import { PackagingStep, type PackagingLoad } from './PackagingStep';
import { ReviewStep } from './ReviewStep';
import { HEADING_ID } from './SelectedList';
import { Stepper } from './Stepper';
import { AlertIcon } from './parts';
import styles from './BoxBuilder.module.css';

const NO_FILTERS: PickerFilters = { category: null, brand: [], priceMin: null, priceMax: null };

function readUrl(): { step: number | null; filters: PickerFilters } {
  const q = new URLSearchParams(window.location.search);
  const num = (k: string) => {
    const v = q.get(k);
    return v !== null && /^\d{1,12}$/.test(v) ? Number(v) : null;
  };
  const step = num('step');
  return {
    step,
    filters: {
      category: q.get('category'),
      brand: q.getAll('brand'),
      priceMin: num('priceMin'),
      priceMax: num('priceMax'),
    },
  };
}

function searchOf(step: Step, f: PickerFilters): string {
  const q = new URLSearchParams({ step: String(step) });
  if (f.category) q.set('category', f.category);
  for (const b of f.brand) q.append('brand', b);
  if (f.priceMin !== null) q.set('priceMin', String(f.priceMin));
  if (f.priceMax !== null) q.set('priceMax', String(f.priceMax));
  return `?${q.toString()}`;
}

export function BoxBuilder({ locale, boxesHref }: { locale: Locale; boxesHref: string }) {
  const t = useTranslations('builder');
  const [draft, dispatch] = useReducer(draftReducer, EMPTY_DRAFT);
  const [hydrated, setHydrated] = useState(false);
  const [filters, setFiltersState] = useState<PickerFilters>(NO_FILTERS);
  const [load, setLoad] = useState<PackagingLoad>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [alertOn, setAlertOn] = useState(false);
  const [pendingNext, setPendingNext] = useState(false);
  const [online, setOnline] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [boxNotice, setBoxNotice] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const restartRef = useRef<HTMLDialogElement>(null);
  const focusHeading = useRef(false);
  const lastUrlStep = useRef<number | null>(null);

  // Storage and URL are read after mount (no hydration mismatch).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const stored = parseDraft(window.sessionStorage.getItem(STORAGE_KEY));
      const url = readUrl();
      const base: Draft = stored ?? EMPTY_DRAFT;
      const step = clampStep(url.step ?? base.step, base);
      dispatch({ type: 'hydrate', draft: { ...base, step } });
      setFiltersState(url.filters);
      lastUrlStep.current = step;
      setOnline(navigator.onLine);
      setHydrated(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch {
      /* storage can be blocked; the draft then lives for this page only */
    }
  }, [draft, hydrated]);

  // The URL carries only ?step= and the picker filters. Step changes push history, filters replace it.
  useEffect(() => {
    if (!hydrated) return;
    const next = searchOf(draft.step, filters);
    if (next === window.location.search) return;
    if (lastUrlStep.current !== draft.step) window.history.pushState(null, '', next);
    else window.history.replaceState(null, '', next);
    lastUrlStep.current = draft.step;
  }, [draft.step, filters, hydrated]);

  useEffect(() => {
    const onPop = () => {
      const url = readUrl();
      lastUrlStep.current = url.step ?? 1;
      setFiltersState(url.filters);
      dispatch({ type: 'step', step: clampStep(url.step ?? 1, draft) });
    };
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('popstate', onPop);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [draft]);

  useEffect(() => {
    const ctrl = new AbortController();
    loadPackaging(locale, ctrl.signal).then(
      (r) => setLoad({ status: 'ready', items: r.items }),
      () => !ctrl.signal.aborted && setLoad({ status: 'error' }),
    );
    return () => ctrl.abort();
  }, [locale, attempt]);

  const packaging: BuilderPackaging | null =
    load.status === 'ready' ? (load.items.find((p) => p.id === draft.packagingId) ?? null) : null;
  const capacity = packaging?.capacitySlots ?? 0;
  const used = usedSlots(draft.items);
  const { state: validation, current, refresh } = useValidation(draft, hydrated && online);
  const fmt = useCallback((m: number) => formatMinor(m, locale), [locale]);

  const errors: MappedError[] = useMemo(() => {
    const all = mapErrors(validation.result?.errors ?? [], validation.variants).filter(
      (e) => e.error.code !== 'no-items',
    );
    // The client count answers instantly; the server `used` wins when they differ.
    return all;
  }, [validation.result, validation.variants]);

  const errorText = useCallback(
    (e: MappedError) =>
      t(`errors.${e.key}` as 'errors.generic', {
        available: e.error.available ?? 0,
        min: e.error.min ?? 0,
        max: e.error.max ?? 0,
        used: e.error.used ?? used,
        capacity: e.error.capacity ?? capacity,
        limit: e.error.limit ?? MAX_GIFT_MESSAGE,
      }),
    [t, used, capacity],
  );

  const announce = useCallback((text: string) => {
    setAnnouncement('');
    requestAnimationFrame(() => setAnnouncement(text));
  }, []);

  const goToStep = useCallback(
    (step: Step) => {
      focusHeading.current = true;
      setAlertOn(false);
      setPendingNext(false);
      dispatch({ type: 'step', step });
      announce(t('stepOf', { n: step, name: t(`steps.${step}`) }));
      window.scrollTo({ top: 0 });
    },
    [announce, t],
  );

  useEffect(() => {
    if (focusHeading.current && hydrated) {
      focusHeading.current = false;
      headingRef.current?.focus();
    }
  }, [draft.step, hydrated]);

  useEffect(() => {
    if (alertOn) alertRef.current?.focus();
  }, [alertOn]);

  const step = draft.step;
  const relevant = errors.filter((e) => (e.spec?.step ?? 2) <= step);
  const emptyItems = step === 2 && draft.items.length === 0;
  const selected =
    load.status === 'ready' ? (load.items.find((p) => p.id === draft.packagingId) ?? null) : null;

  const evaluate = useCallback(() => {
    const blocking = errors.filter((e) => (e.spec?.step ?? 2) <= step);
    if (blocking.length > 0 || validation.phase === 'failed') {
      setAlertOn(true);
      return;
    }
    goToStep(Math.min(step + 1, 4) as Step);
  }, [errors, goToStep, step, validation.phase]);

  // The server rejected the chosen box: drop it, go to step 1 and say why.
  useEffect(() => {
    const gone = errors.find((e) => e.spec?.action === 'clear-packaging');
    if (!current || !gone) return;
    const frame = requestAnimationFrame(() => {
      setBoxNotice(errorText(gone));
      setPendingNext(false);
      setAlertOn(false);
      focusHeading.current = draft.step !== 1;
      dispatch({ type: 'clearPackaging' });
      setAttempt((a) => a + 1);
    });
    return () => cancelAnimationFrame(frame);
  }, [current, errors, errorText, draft.step]);

  // A Next that waited for the latest response.
  useEffect(() => {
    if (!pendingNext || (!current && validation.phase !== 'failed')) return;
    const frame = requestAnimationFrame(() => {
      setPendingNext(false);
      if (current) evaluate();
      else setAlertOn(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingNext, current, validation.phase, evaluate]);

  const next = () => {
    if (step === 1) {
      if (draft.packagingId && selected?.available !== false) goToStep(2);
      return;
    }
    if (emptyItems) {
      setAlertOn(true);
      return;
    }
    if (step === 3 && messageOver(draft.giftMessage) > 0) {
      setAlertOn(true);
      return;
    }
    if (!current) {
      setPendingNext(true);
      refresh();
      return;
    }
    evaluate();
  };

  const nextDisabled =
    step === 1
      ? !draft.packagingId || selected?.available === false
      : validation.phase === 'failed' ||
        !online ||
        (step === 2 && draft.items.length === 0 && false);

  const ctx: BuilderCtx = {
    locale,
    draft,
    dispatch: (a) => {
      setAlertOn(false);
      dispatch(a);
    },
    packaging,
    capacity,
    used,
    validation,
    errors,
    fmt,
    announce,
    goToStep,
    errorText,
    boxesHref,
  };

  useEffect(() => {
    const d = sheetRef.current;
    if (!d) return;
    if (sheetOpen && !d.open) d.showModal();
    if (!sheetOpen && d.open) d.close();
  }, [sheetOpen]);
  useEffect(() => {
    const d = restartRef.current;
    if (!d) return;
    if (restartOpen && !d.open) d.showModal();
    if (!restartOpen && d.open) d.close();
  }, [restartOpen]);

  if (!hydrated) {
    return (
      <div className={styles.root} aria-busy="true">
        <p className={styles.status} role="status">
          {t('loadingPage')}
        </p>
        <div className={`${styles.skeleton} ${styles.skeletonStepper}`} aria-hidden="true" />
        <div className={`${styles.skeleton} ${styles.skeletonStage}`} aria-hidden="true" />
      </div>
    );
  }

  const messageLen = messageOver(draft.giftMessage);
  const stepAlertItems: { text: string; go: () => void }[] = [
    ...(emptyItems ? [{ text: t('errors.noItems'), go: () => undefined }] : []),
    ...(step === 3 && messageLen > 0 && !relevant.some((e) => e.spec?.location === 'message')
      ? [
          {
            text: t('errors.messageTooLong', { limit: MAX_GIFT_MESSAGE }),
            go: () => document.getElementById('bb-message')?.focus(),
          },
        ]
      : []),
    ...relevant.map((e) => ({
      text: errorText(e),
      go: () => {
        const to = e.spec?.step ?? 2;
        if (e.spec?.action === 'change-box') goToStep(1);
        else if (to !== step) goToStep(to);
        else if (e.variantId) {
          document.querySelector<HTMLElement>(`[data-remove="${e.variantId}"]`)?.focus();
        }
      },
    })),
  ];
  const failedBlock = alertOn || (validation.phase === 'failed' && step >= 2);

  return (
    <div className={styles.root}>
      <Stepper step={step} onGo={goToStep} />
      {!online ? (
        <div className={styles.warning} role="status">
          <AlertIcon />
          <span>{t('offline')}</span>
        </div>
      ) : null}
      <div className={styles.layout}>
        <div className={styles.main}>
          <h2 id={HEADING_ID} ref={headingRef} tabIndex={-1} className={styles.stepHeading}>
            {t(`headings.${step}`)}
          </h2>

          {failedBlock ? (
            <div ref={alertRef} className={styles.alert} role="alert" tabIndex={-1}>
              {validation.phase === 'failed' && !alertOn ? (
                <>
                  <p className={styles.alertHead}>{t('errors.network')}</p>
                  <button type="button" className={styles.secondary} onClick={refresh}>
                    {t('retry')}
                  </button>
                </>
              ) : (
                <>
                  <p className={styles.alertHead}>
                    {validation.phase === 'failed' ? t('errors.network') : t('errors.alertTitle')}
                  </p>
                  <ul>
                    {stepAlertItems.map((a, i) => (
                      <li key={i}>
                        <span>{a.text}</span>{' '}
                        <button
                          type="button"
                          className={styles.linkBtn}
                          aria-label={t('errors.goTo', { name: a.text })}
                          onClick={a.go}
                        >
                          {t('errors.fix')}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {validation.phase === 'failed' ? (
                    <button type="button" className={styles.secondary} onClick={refresh}>
                      {t('retry')}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {step === 1 && boxNotice && !draft.packagingId ? (
            <div className={styles.alert} role="alert">
              <p>{boxNotice}</p>
            </div>
          ) : null}

          {step === 1 ? (
            <PackagingStep
              ctx={ctx}
              load={load}
              onRetry={() => {
                setLoad({ status: 'loading' });
                setAttempt((a) => a + 1);
              }}
            />
          ) : null}
          {step === 2 ? (
            <ItemsStep
              ctx={ctx}
              filters={filters}
              setFilters={(n) => setFiltersState((f) => ({ ...f, ...n }))}
            />
          ) : null}
          {step === 3 ? <MessageStep ctx={ctx} /> : null}
          {step === 4 ? <ReviewStep ctx={ctx} priceRows={<PriceRows ctx={ctx} />} /> : null}

          <div className={styles.nav}>
            {step > 1 ? (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => goToStep((step - 1) as Step)}
              >
                {t('back')}
              </button>
            ) : (
              <span />
            )}
            {draft.items.length > 0 || draft.packagingId ? (
              <button
                type="button"
                className={styles.tertiary}
                onClick={() => setRestartOpen(true)}
              >
                {t('restart')}
              </button>
            ) : null}
            {step < 4 ? (
              <button
                type="button"
                className={styles.primary}
                aria-disabled={nextDisabled}
                onClick={() => {
                  if (!nextDisabled) next();
                }}
              >
                {t('next')}
              </button>
            ) : null}
          </div>
        </div>

        <aside className={styles.aside} aria-label={t('summary.title')}>
          <SummaryBody ctx={ctx} />
        </aside>
      </div>

      <SummaryAnnouncer ctx={ctx} />
      <p className={styles.vh} role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>

      <div className={styles.bar}>
        <p className={styles.barText}>
          <span className={styles.barSlots}>
            {capacity > 0 ? t('capacity.slots', { used, capacity }) : t('summary.noBox')}
          </span>
          <span className={styles.barPrice}>
            {validation.result ? fmt(validation.result.priceMinor.total) : '—'}
          </span>
        </p>
        <button type="button" className={styles.secondary} onClick={() => setSheetOpen(true)}>
          {t('summary.show')}
        </button>
      </div>

      <dialog
        ref={sheetRef}
        className={`${styles.dialog} ${styles.sheet}`}
        aria-label={t('summary.title')}
        onClose={() => setSheetOpen(false)}
      >
        {sheetOpen ? (
          <div className={styles.dialogBody}>
            <SummaryBody ctx={ctx} />
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setSheetOpen(false)}
              >
                {t('summary.close')}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>

      <dialog
        ref={restartRef}
        className={styles.dialog}
        aria-labelledby="bb-restart-title"
        onClose={() => setRestartOpen(false)}
      >
        <div className={styles.dialogBody}>
          <h2 id="bb-restart-title" className={styles.dialogTitle}>
            {t('restartTitle')}
          </h2>
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.secondary}
              autoFocus
              onClick={() => setRestartOpen(false)}
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                setRestartOpen(false);
                dispatch({ type: 'reset' });
                setFiltersState(NO_FILTERS);
                focusHeading.current = true;
              }}
            >
              {t('restartYes')}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
