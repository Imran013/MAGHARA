import styles from './Wordmark.module.css';

/** Wordmark: Archivo text "MAĞAR" plus the cave-A glyph (decorative). The link label is set by the caller. */
/** Brand name without its last letter, which is drawn as the cave-A glyph. Not translatable. */
export const WORDMARK_TEXT = 'MAĞAR';

export function CaveA({ className }: { className?: string | undefined }) {
  return (
    <svg className={className} viewBox="0 0 104 100" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M0 100L26 0H78L104 100ZM24 100L52 30L80 100Z"
      />
      <path fill="var(--mg-ember-400)" d="M36 100L52 52L68 100Z" />
    </svg>
  );
}

export function Wordmark({ large = false, tail }: { large?: boolean; tail?: string }) {
  return (
    <span className={large ? `${styles.wm} ${styles.xl}` : styles.wm}>
      {/* The last letter is a drawing, so assistive tech gets the whole name as one string. */}
      <span aria-hidden={tail ? true : undefined}>
        {WORDMARK_TEXT}
        <CaveA className={styles.glyph} />
      </span>
      {tail ? <span className={styles.sr}>{`${WORDMARK_TEXT}${tail}`}</span> : null}
    </span>
  );
}
