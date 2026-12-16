'use client';
import { useTranslations } from 'next-intl';
import type { Step } from '@/lib/box-builder-ui/draft';
import styles from './BoxBuilder.module.css';

const STEPS: readonly Step[] = [1, 2, 3, 4];

/** Completed steps are buttons; the current step is marked; later steps are plain text. */
export function Stepper({ step, onGo }: { step: Step; onGo: (s: Step) => void }) {
  const t = useTranslations('builder');
  return (
    <nav aria-label={t('stepsLabel')} className={styles.stepper}>
      <ol>
        {STEPS.map((s) => {
          const name = t(`steps.${s}`);
          const current = s === step;
          const done = s < step;
          return (
            <li
              key={s}
              aria-current={current ? 'step' : undefined}
              data-state={current ? 'current' : done ? 'done' : 'todo'}
            >
              {done ? (
                <button type="button" onClick={() => onGo(s)}>
                  <span className={styles.stepNum} aria-hidden="true">
                    {s}
                  </span>
                  <span>{name}</span>
                </button>
              ) : (
                <span className={styles.stepItem}>
                  <span className={styles.stepNum} aria-hidden="true">
                    {s}
                  </span>
                  <span>{name}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className={styles.stepText}>{t('stepOf', { n: step, name: t(`steps.${step}`) })}</p>
      <div className={styles.stepBar} aria-hidden="true">
        <span style={{ width: `${step * 25}%` }} />
      </div>
    </nav>
  );
}
