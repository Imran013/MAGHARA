'use client';
import { useEffect, useRef, useState } from 'react';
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
  useEffect(() => {
    const el = stage.current;
    const mq = window.matchMedia(
      '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)',
    );
    if (!el || !mq.matches) return;
    let pending = false;
    let x = 0;
    let y = 0;
    const write = () => {
      pending = false;
      el.style.setProperty('--px', x.toFixed(3));
      el.style.setProperty('--py', y.toFixed(3));
    };
    const queue = () => {
      if (!pending) {
        pending = true;
        requestAnimationFrame(write);
      }
    };
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      el.dataset.live = 'true';
      queue();
    };
    const leave = () => {
      x = 0;
      y = 0;
      delete el.dataset.live;
      queue();
    };
    el.addEventListener('pointermove', move, { passive: true });
    el.addEventListener('pointerleave', leave, { passive: true });
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, []);
  return (
    <div ref={stage} className={styles.stage} aria-hidden="true" data-opening={opening ? 'true' : undefined}>
      <svg
        className={styles.rings}
        viewBox="-70 -130 540 630"
        preserveAspectRatio="none"
        focusable="false"
      >
        <path
          className={styles.ringOuter}
          d="M-32 500 V233.2 L200 -80 L432 233.2 V500"
          fill="none"
          stroke="var(--mg-cave-700)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
        <path
          className={styles.ringInner}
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
