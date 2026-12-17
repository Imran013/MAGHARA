'use client';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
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
  const stage = useRef<HTMLDivElement>(null);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const el = stage.current;
    if (!el || e.pointerType !== 'mouse') return;
    const r = el.getBoundingClientRect();
    el.style.setProperty(
      '--mx',
      String(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1))),
    );
    el.style.setProperty(
      '--my',
      String(Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1))),
    );
  };
  const leave = () => {
    stage.current?.style.setProperty('--mx', '0');
    stage.current?.style.setProperty('--my', '0');
  };
  return (
    <div
      ref={stage}
      className={styles.stage}
      aria-hidden="true"
      data-opening={opening ? 'true' : undefined}
      onPointerMove={move}
      onPointerLeave={leave}
    >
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
        <div className={styles.torch} />
        <div className={styles.fire} />
        <div className={styles.rocks} />
        <span className={styles.sample}>{sample}</span>
      </div>
    </div>
  );
}
