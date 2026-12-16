'use client';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { MAX_GIFT_MESSAGE } from '@/contracts/box-builder';
import { messageLength, messageOver } from '@/lib/box-builder-ui/draft';
import type { BuilderCtx } from './ctx';
import { ErrorLine } from './parts';
import styles from './BoxBuilder.module.css';

/** Counter announcements happen only when a threshold is crossed, not on every key. */
const THRESHOLDS = [150, 190, 200] as const;

export function MessageStep({ ctx }: { ctx: BuilderCtx }) {
  const t = useTranslations('builder');
  const text = ctx.draft.giftMessage;
  const n = messageLength(text);
  const over = messageOver(text);
  const [count, setCount] = useState({ n, note: '' });
  if (count.n !== n) {
    const hit = THRESHOLDS.find((x) => count.n < x && n >= x);
    const spoken =
      hit === undefined ? null : t('message.counterAnnounce', { n, limit: MAX_GIFT_MESSAGE });
    setCount({ n, note: spoken ?? (n < 150 ? '' : count.note) });
  }
  const area = useRef<HTMLTextAreaElement>(null);
  const own = ctx.errors.filter((e) => e.spec?.location === 'message');

  // Message errors move focus back to the field.
  const firstErr = own.length > 0;
  const seen = useRef(false);
  useEffect(() => {
    if (firstErr && !seen.current) area.current?.focus();
    seen.current = firstErr;
  }, [firstErr]);

  return (
    <div className={styles.messageStep}>
      <label className={styles.fieldLabel} htmlFor="bb-message">
        {t('message.label')}
      </label>
      <p id="bb-message-help" className={styles.muted}>
        {t('message.help', { limit: MAX_GIFT_MESSAGE })}
      </p>
      <textarea
        id="bb-message"
        ref={area}
        className={styles.textarea}
        rows={4}
        value={text}
        aria-describedby={`bb-message-help bb-message-count${own.length ? ' bb-message-err' : ''}`}
        aria-invalid={over > 0 || own.length > 0}
        onChange={(e) => ctx.dispatch({ type: 'message', text: e.target.value.slice(0, 1000) })}
      />
      <p id="bb-message-count" className={styles.counter} data-over={over > 0}>
        <span>{t('message.counter', { n, limit: MAX_GIFT_MESSAGE })}</span>
        {over > 0 ? <span>{` · ${t('message.over', { n: over })}`}</span> : null}
      </p>
      <p className={styles.vh} role="status" aria-live="polite">
        {count.note}
      </p>
      {own.map((e, i) => (
        <ErrorLine key={i} id={i === 0 ? 'bb-message-err' : `bb-message-err-${i}`}>
          {ctx.errorText(e)}
        </ErrorLine>
      ))}
      <div className={styles.preview} aria-hidden="true">
        <p className={styles.muted}>{t('message.preview')}</p>
        <blockquote>{text.trim() === '' ? t('message.previewEmpty') : text}</blockquote>
      </div>
    </div>
  );
}
