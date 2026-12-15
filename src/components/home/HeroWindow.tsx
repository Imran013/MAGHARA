'use client';
import { useEffect, useState } from 'react';
import styles from './HeroWindow.module.css';

/** Module state survives client navigations: the cave opens once per page load, never after a route change. */
let played = false;

/**
 * Decorative cave window (brand.md idea 2, cave-geometry.md): gable pentagon, two echo outlines, light cone.
 * The final state is the default; the opening is a CSS animation that only runs on the first mount of a page load.
 */
export function HeroWindow({ sample }: { sample: string }) {
  const [opening] = useState(() => !played);
  useEffect(() => {
    played = true;
  }, []);
  return (
    <div className={styles.stage} aria-hidden="true" data-opening={opening ? 'true' : undefined}>
      <svg
        className={styles.rings}
        viewBox="-70 -130 540 630"
        preserveAspectRatio="none"
        focusable="false"
      >
        <path
          d="M-32 500 V233.2 L200 -80 L432 233.2 V500"
          fill="none"
          stroke="var(--mg-cave-700)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M-16 500 V251.6 L200 -40 L416 251.6 V500"
          fill="none"
          stroke="var(--mg-cave-600)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className={styles.window}>
        <div className={styles.cone} />
        <span className={styles.sample}>{sample}</span>
      </div>
    </div>
  );
}
