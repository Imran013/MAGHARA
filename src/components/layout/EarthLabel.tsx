import type { ReactNode } from 'react';

/**
 * Link label with the earth-and-impact hover effect (MG-108, docs/design/motion.md Revision 4 section 2).
 * Wrap only the label text inside a link. The decorative SVGs sit outside the text flow; all states live in
 * `src/styles/base.css` (`.mg-earth`). Hover and focus come from the enclosing `<a>`.
 */
export function EarthLabel({ children }: { children: ReactNode }) {
  return (
    <span className="mg-earth">
      {children}
      <svg
        className="mg-earth__soil"
        viewBox="0 0 120 10"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          fill="var(--mg-stone-500)"
          d="M0 3L9 1.5L22 2.5L37 1L52 2L68 1L83 2.5L97 1.2L111 2.4L120 2L117 7L104 8.6L88 7.8L72 9.4L55 8.4L39 9.6L23 8L8 8.8L3 7Z"
        />
      </svg>
      <svg
        className="mg-earth__impact"
        viewBox="0 0 56 10"
        width="56"
        height="10"
        aria-hidden="true"
        focusable="false"
      >
        <path className="dent" fill="var(--mg-bg)" d="M18 0H38L33 3.5L28 5L23 3.5Z" />
        <path
          className="crack"
          fill="var(--mg-bg)"
          d="M28 4L23 6.6L18.5 5.8L11 8.2L18.8 7L23.2 8L28 6.6Z"
        />
        <path
          className="crack"
          fill="var(--mg-bg)"
          d="M28 4L32 6.8L38 5.8L43 8L53 8.4L42.6 9.4L37.6 7.2L32 8.6L28 6.6Z"
        />
      </svg>
    </span>
  );
}
