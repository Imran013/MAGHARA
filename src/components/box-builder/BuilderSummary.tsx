'use client';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AlertIcon } from './parts';
import type { BuilderCtx } from './ctx';
import styles from './BoxBuilder.module.css';

const MAX_CELLS = 20;

/** `role="meter"` plus a count and a text state, so capacity never relies on colour. */
export function CapacityMeter({ ctx }: { ctx: BuilderCtx }) {
  const t = useTranslations('builder.capacity');
  const { used, capacity } = ctx;
  const over = capacity > 0 && used > capacity;
  const full = capacity > 0 && used === capacity;
  const cells = capacity > 0 && capacity <= MAX_CELLS;
  return (
    <div className={styles.meter} data-over={over}>
      <div
        role="meter"
        aria-label={t('label')}
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={used}
        aria-valuetext={t('valueText', { used, capacity })}
        className={styles.meterBody}
      >
        <p className={styles.meterCount}>{t('slots', { used, capacity })}</p>
        {cells ? (
          <ul className={styles.cells} aria-hidden="true">
            {Array.from({ length: Math.max(capacity, used) }, (_, i) => (
              <li
                key={i}
                data-filled={i < used}
                data-extra={i >= capacity}
                className={styles.cell}
              />
            ))}
          </ul>
        ) : null}
      </div>
      {over ? (
        <p className={styles.meterOver}>
          <AlertIcon />
          <span>{t('over', { used, capacity })}</span>
        </p>
      ) : full ? (
        <p className={styles.muted}>{t('full')}</p>
      ) : null}
    </div>
  );
}

/** One hairline layer per item above the base (docs/design/cave-geometry.md, pentagon window). */
export function StrataBox({ ctx }: { ctx: BuilderCtx }) {
  const t = useTranslations('builder.summary');
  const layers = Math.min(ctx.draft.items.length, 12);
  const h = 34 + layers * 7;
  return (
    <svg
      className={styles.strata}
      viewBox={`0 0 120 ${h + 20}`}
      role="img"
      aria-label={t('strata')}
      focusable="false"
    >
      <path
        d="M10 14 60 2l50 12v6H10z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        opacity="0.5"
      />
      {Array.from({ length: layers }, (_, i) => (
        <path
          key={i}
          d={`M10 ${20 + i * 7}h100`}
          stroke="currentColor"
          strokeWidth="1"
          opacity={0.35 + (i % 3) * 0.15}
        />
      ))}
      <rect x="10" y={20 + layers * 7} width="100" height="14" fill="currentColor" opacity="0.18" />
      <path d={`M10 ${20 + layers * 7 + 14}h100`} stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Price rows from the latest validation only: no client arithmetic. */
export function PriceRows({ ctx }: { ctx: BuilderCtx }) {
  const t = useTranslations('builder.price');
  const { validation } = ctx;
  const price = validation.result?.priceMinor ?? null;
  const busy = validation.phase === 'loading';
  const show = (v: number | undefined) => (v === undefined ? '—' : ctx.fmt(v));
  const missing = price === null;
  return (
    <div>
      <dl className={styles.priceRows} aria-busy={busy} data-busy={busy && !missing}>
        <div>
          <dt>{t('box')}</dt>
          <dd>{show(price?.packaging)}</dd>
        </div>
        <div>
          <dt>{t('items')}</dt>
          <dd>{show(price?.items)}</dd>
        </div>
        <div className={styles.totalRow}>
          <dt>{t('total')}</dt>
          <dd className={styles.total}>{show(price?.total)}</dd>
        </div>
      </dl>
      {busy ? (
        <p className={missing ? styles.muted : styles.vh}>{t(missing ? 'checking' : 'updating')}</p>
      ) : missing ? (
        <p className={styles.muted}>{t('missing')}</p>
      ) : null}
    </div>
  );
}

export function SummaryBody({ ctx }: { ctx: BuilderCtx }) {
  const t = useTranslations('builder.summary');
  return (
    <div className={styles.summaryBody}>
      <h2 className={styles.summaryTitle}>{t('title')}</h2>
      <StrataBox ctx={ctx} />
      {ctx.packaging ? (
        <p className={styles.lineName}>{ctx.packaging.name}</p>
      ) : (
        <p className={styles.muted}>{t('noBox')}</p>
      )}
      {ctx.capacity > 0 ? <CapacityMeter ctx={ctx} /> : null}
      <PriceRows ctx={ctx} />
    </div>
  );
}

/**
 * The single polite live region for count and price (debounced 600 ms). Always mounted, visually hidden,
 * so it is announced whichever summary variant is visible.
 */
export function SummaryAnnouncer({ ctx }: { ctx: BuilderCtx }) {
  const t = useTranslations('builder.summary');
  const total = ctx.validation.result?.priceMinor.total;
  const text =
    ctx.capacity > 0 && ctx.draft.items.length > 0
      ? t('announce', {
          used: ctx.used,
          capacity: ctx.capacity,
          total: total === undefined ? '—' : ctx.fmt(total),
        })
      : '';
  const [shown, setShown] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(text), 600);
    return () => clearTimeout(timer.current);
  }, [text]);
  return (
    <p className={styles.vh} role="status" aria-live="polite" aria-atomic="true">
      {shown}
    </p>
  );
}
