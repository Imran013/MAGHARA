'use client';
import { useTranslations } from 'next-intl';
import styles from './BoxBuilder.module.css';

export function AlertIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M10 2 18.5 17h-17z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 8v4.5M10 14.4v.6" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="m4 10.5 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Text + icon error under a row or field; never colour only. */
export function ErrorLine({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} className={styles.errorLine}>
      <AlertIcon />
      <span>{children}</span>
    </p>
  );
}

export interface QuantityProps {
  readonly name: string;
  readonly value: number;
  readonly max: number;
  readonly onChange: (next: number) => void;
  readonly describedBy?: string | undefined;
  /** Focus hook so the caller can restore focus after a removal. */
  readonly dataKey?: string | undefined;
}

/** − value +. The value is plain text in a labelled group; the buttons carry the item name. */
export function QuantityStepper({
  name,
  value,
  max,
  onChange,
  describedBy,
  dataKey,
}: QuantityProps) {
  const t = useTranslations('builder.items');
  return (
    <div className={styles.qty} role="group" aria-label={t('quantity')}>
      <button
        type="button"
        className={styles.qtyBtn}
        aria-label={t('decrease', { name })}
        aria-describedby={describedBy}
        data-qty-dec={dataKey}
        onClick={() => onChange(value - 1)}
      >
        <span aria-hidden="true">{'−'}</span>
      </button>
      <span className={styles.qtyValue}>{value}</span>
      <button
        type="button"
        className={styles.qtyBtn}
        aria-label={t('increase', { name })}
        aria-describedby={describedBy}
        aria-disabled={value >= max}
        onClick={() => {
          if (value < max) onChange(value + 1);
        }}
      >
        <span aria-hidden="true">{'+'}</span>
      </button>
    </div>
  );
}

export function Thumb({ src }: { src: string | null }) {
  // The name sits next to the thumbnail, so the image is decorative.
  return src ? (
    <picture>
      <img className={styles.thumb} src={src} alt="" width={56} height={70} loading="lazy" />
    </picture>
  ) : (
    <span className={styles.thumb} aria-hidden="true" />
  );
}
