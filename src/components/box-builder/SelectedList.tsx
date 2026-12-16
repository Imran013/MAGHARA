'use client';
import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import type { DraftLine } from '@/lib/box-builder-ui/draft';
import type { MappedError } from '@/lib/box-builder-ui/errors';
import type { BuilderCtx } from './ctx';
import { ErrorLine, QuantityStepper, Thumb } from './parts';
import styles from './BoxBuilder.module.css';

export const HEADING_ID = 'bb-heading';

/** The lines of the draft with per-row server errors. Read-only in the review step. */
export function SelectedList({ ctx, readOnly = false }: { ctx: BuilderCtx; readOnly?: boolean }) {
  const t = useTranslations('builder');
  const { draft, locale } = ctx;
  const listRef = useRef<HTMLUListElement>(null);
  const focusAfter = useRef<string | null>(null);

  // Focus never lands on a removed element: next row's remove button, else the step heading.
  useEffect(() => {
    const target = focusAfter.current;
    if (target === null) return;
    focusAfter.current = null;
    const next = target
      ? listRef.current?.querySelector<HTMLElement>(`[data-remove="${target}"]`)
      : null;
    (next ?? document.getElementById(HEADING_ID))?.focus();
  }, [draft.items]);

  const change = (line: DraftLine, quantity: number) => {
    const used = ctx.used - line.quantity + Math.max(quantity, 0);
    if (quantity <= 0) {
      const at = draft.items.findIndex((i) => i.variantId === line.variantId);
      focusAfter.current = (draft.items[at + 1] ?? draft.items[at - 1])?.variantId ?? '';
      ctx.announce(t('items.removed', { name: line.name, used, capacity: ctx.capacity }));
    }
    ctx.dispatch({ type: 'quantity', variantId: line.variantId, quantity });
  };

  const rowErrors = (id: string): MappedError[] =>
    ctx.errors.filter((e) => e.spec?.location === 'row' && e.variantId === id);
  const listErrors = ctx.errors.filter((e) => e.spec?.location === 'items');

  return (
    <section className={readOnly ? undefined : styles.selected} aria-labelledby="bb-selected-h">
      <h3 id="bb-selected-h" className={readOnly ? styles.vh : styles.h3}>
        {t('items.selectedHeading')}
      </h3>
      {listErrors.map((e, i) => (
        <div key={i} className={styles.listError}>
          <ErrorLine id={`bb-list-err-${i}`}>{ctx.errorText(e)}</ErrorLine>
          {!readOnly && e.spec?.action === 'change-box' ? (
            <button type="button" className={styles.linkBtn} onClick={() => ctx.goToStep(1)}>
              {t('errors.changeBox')}
            </button>
          ) : null}
        </div>
      ))}
      {draft.items.length === 0 ? (
        <p className={styles.muted}>{t('items.selectedEmpty')}</p>
      ) : (
        <ul className={styles.lines} ref={listRef}>
          {draft.items.map((line, idx) => {
            const errs = rowErrors(line.variantId);
            const describedBy = errs.length ? `bb-err-${line.variantId}-0` : undefined;
            return (
              <li key={line.variantId} className={styles.line} data-invalid={errs.length > 0}>
                <Thumb src={line.image} />
                <div className={styles.lineBody}>
                  <p
                    className={styles.lineName}
                    {...(line.lang && line.lang !== locale ? { lang: line.lang } : {})}
                  >
                    {line.name}
                  </p>
                  {line.variantLabel ? <p className={styles.muted}>{line.variantLabel}</p> : null}
                  {readOnly ? (
                    <p className={styles.muted}>{`× ${line.quantity}`}</p>
                  ) : (
                    <div className={styles.lineTools}>
                      <QuantityStepper
                        name={line.name}
                        value={line.quantity}
                        max={Math.max(line.quantity, ctx.capacity - ctx.used + line.quantity)}
                        describedBy={describedBy}
                        onChange={(n) => change(line, n)}
                      />
                      <button
                        type="button"
                        className={styles.textBtn}
                        data-remove={line.variantId}
                        aria-label={t('items.removeNamed', { name: line.name })}
                        aria-describedby={describedBy}
                        onClick={() => change(line, 0)}
                      >
                        {t('items.remove')}
                      </button>
                      <span className={styles.moves}>
                        <button
                          type="button"
                          className={styles.textBtn}
                          aria-label={t('items.moveUp', { name: line.name })}
                          aria-disabled={idx === 0}
                          onClick={() =>
                            idx > 0 &&
                            ctx.dispatch({ type: 'move', variantId: line.variantId, by: -1 })
                          }
                        >
                          <span aria-hidden="true">{'↑'}</span>
                        </button>
                        <button
                          type="button"
                          className={styles.textBtn}
                          aria-label={t('items.moveDown', { name: line.name })}
                          aria-disabled={idx === draft.items.length - 1}
                          onClick={() =>
                            idx < draft.items.length - 1 &&
                            ctx.dispatch({ type: 'move', variantId: line.variantId, by: 1 })
                          }
                        >
                          <span aria-hidden="true">{'↓'}</span>
                        </button>
                      </span>
                    </div>
                  )}
                  {errs.map((e, i) => (
                    <div key={i} className={styles.rowError}>
                      <ErrorLine id={`bb-err-${line.variantId}-${i}`}>{ctx.errorText(e)}</ErrorLine>
                      {!readOnly && e.spec?.action === 'set-quantity' && e.error.available ? (
                        <button
                          type="button"
                          className={styles.linkBtn}
                          onClick={() =>
                            ctx.dispatch({
                              type: 'quantity',
                              variantId: line.variantId,
                              quantity: e.error.available ?? 1,
                            })
                          }
                        >
                          {t('errors.setQuantity', { available: e.error.available })}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
