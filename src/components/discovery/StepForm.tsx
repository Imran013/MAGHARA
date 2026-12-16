'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type RefObject } from 'react';
import type { PublicDiscoveryResults, PublicDiscoveryStep } from '@/contracts/discovery';
import type { Locale } from '@/contracts/locales';
import { imageUrl } from '@/lib/box-builder-ui/format';
import { resultsUrl } from '@/lib/discovery/url';
import styles from './Discovery.module.css';

/** Matches for the answers so far; `null` while unknown (the line is then left empty). */
function useCount(locale: Locale, ids: readonly string[]): number | null {
  const url = resultsUrl(locale, ids, false, 1);
  const [answer, setAnswer] = useState<{ url: string; total: number } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as PublicDiscoveryResults;
        setAnswer({ url, total: body.total ?? 0 });
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [url]);
  return answer?.url === url ? answer.total : null;
}

export function StepForm({
  locale,
  step,
  index,
  total,
  chosen,
  countIds,
  headingRef,
  onToggle,
  onNext,
  onSkip,
  onBack,
}: {
  locale: Locale;
  step: PublicDiscoveryStep;
  index: number;
  total: number;
  chosen: readonly string[];
  countIds: readonly string[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  onToggle: (id: string, on: boolean) => void;
  onNext: () => void;
  onSkip: () => void;
  onBack: () => void;
}) {
  const t = useTranslations('discovery');
  const count = useCount(locale, countIds);
  const blocked = !step.skippable && !step.options.some((o) => chosen.includes(o.id));
  const progress = t('progress', { i: index + 1, n: total });
  return (
    <form
      className={styles.narrow}
      onSubmit={(e) => {
        e.preventDefault();
        if (!blocked) onNext();
      }}
    >
      <div className={styles.top}>
        {index > 0 ? (
          <button type="button" className={styles.link} onClick={onBack}>
            {t('back')}
          </button>
        ) : (
          <span />
        )}
        <p className={styles.progressText} role="status">
          {progress}
        </p>
      </div>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label={t('progressLabel')}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index + 1}
        aria-valuetext={progress}
      >
        {Array.from({ length: total }, (_, i) => (
          <span key={i} data-done={i <= index} />
        ))}
      </div>
      <h1 id="discovery-question" ref={headingRef} tabIndex={-1} className={styles.heading}>
        {step.title}
      </h1>
      {step.helperText ? <p className={styles.muted}>{step.helperText}</p> : null}
      <fieldset className={styles.options} aria-labelledby="discovery-question">
        {step.options.map((o) => {
          const src = imageUrl(o.image, 320);
          return (
            <label key={o.id} className={styles.tile}>
              {/* Already sized WebP/JPEG variants from the media pipeline. */}
              {src ? (
                <picture>
                  <img src={src} alt="" width={320} height={320} />
                </picture>
              ) : null}
              <span className={styles.tileRow}>
                <input
                  type={step.selection === 'single' ? 'radio' : 'checkbox'}
                  name={step.id}
                  value={o.id}
                  checked={chosen.includes(o.id)}
                  onChange={(e) => onToggle(o.id, e.target.checked)}
                />
                <span className={styles.tileLabel}>{o.label}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <p className={styles.count} aria-live="polite">
        {count === null ? '' : t('matching', { count })}
      </p>
      <div className={styles.actions}>
        {step.skippable ? (
          <button type="button" className={styles.link} onClick={onSkip}>
            {t('skip')}
          </button>
        ) : (
          <span />
        )}
        <button type="submit" className={styles.primary} aria-disabled={blocked}>
          {index === total - 1 ? t('showResults') : t('next')}
        </button>
      </div>
    </form>
  );
}
