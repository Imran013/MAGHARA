'use client';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import type { GiftBoxDto } from '@/lib/giftboxes/contract';
import { failureKind, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { AdminDialog } from '../AdminDialog';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { focusTarget } from '../catalog/ProductStatusBlock';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import { boxPublishRequirements, type BoxRequirement } from './giftbox-form';
import { deleteGiftBox, transitionGiftBox } from './giftboxes-api';
import styles from '../Admin.module.css';
import local from '../catalog/Products.module.css';

type Action = 'publish' | 'unpublish' | 'archive' | 'restore' | 'delete';
type Outcome =
  | { kind: 'checklist'; items: BoxRequirement[] }
  | { kind: 'stale' }
  | { kind: 'twoFactor' }
  | { kind: 'forbidden' }
  | { kind: 'failure'; failure: AdminFailure };

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;
const DONE_KEY = {
  publish: 'donePublished',
  unpublish: 'doneUnpublished',
  restore: 'doneUnpublished',
  archive: 'doneArchived',
  delete: 'doneDeleted',
} as const;

/** The box-specific publish reasons as links to the section that fixes them. */
export function BoxChecklist({
  items,
  onLink,
}: {
  items: readonly BoxRequirement[];
  onLink: (targetId: string) => void;
}) {
  const t = useTranslations('admin.catalog.giftBoxes.lifecycle');
  return (
    <>
      <p className={local.checklistTitle}>{t('checklistTitle')}</p>
      <ul className={local.checklist}>
        {items.map(({ key, targetId }) => (
          <li key={key}>
            {targetId ? (
              <a
                href={`#${targetId}`}
                onClick={(ev) => {
                  ev.preventDefault();
                  onLink(targetId);
                }}
              >
                {t(`requirement.${key}`)}
              </a>
            ) : (
              t(`requirement.${key}`)
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** "Status və dərc": chip, publish date and the lifecycle actions of a gift box. */
export function GiftBoxStatusBlock({
  box,
  name,
  dirty,
  canPublish,
  canWrite,
  onReload,
  onDeleted,
}: {
  box: GiftBoxDto;
  name: string;
  dirty: boolean;
  canPublish: boolean;
  canWrite: boolean;
  onReload: () => Promise<void>;
  onDeleted: () => void;
}) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const l = useTranslations('admin.catalog.giftBoxes.lifecycle');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();
  const [action, setAction] = useState<Action | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const running = useRef(false);
  const focusAfter = useRef<string | null>(null);

  const { status } = box;
  const actions: { action: Action; primary?: boolean; danger?: boolean; show: boolean }[] = [
    { action: 'publish', primary: true, show: canPublish && status === 'draft' },
    { action: 'unpublish', show: canPublish && status === 'published' },
    { action: 'archive', show: canPublish && status === 'published' },
    { action: 'restore', show: canPublish && status === 'archived' },
    { action: 'delete', danger: true, show: canWrite && status === 'draft' },
  ];
  const visible = actions.filter((a) => a.show);
  // The API acts on the saved box, so unsaved edits must be saved first.
  const blocked = dirty && visible.some((a) => a.action !== 'delete');

  function begin(next: Action) {
    setMessage(null);
    setConflict(false);
    setOutcome(null);
    setAction(next);
  }

  async function confirm() {
    if (action === null || running.current) return;
    running.current = true;
    setBusy(true);
    const run = action;
    const result = await stepUp(() =>
      run === 'delete'
        ? deleteGiftBox(box.id, box.version)
        : transitionGiftBox(box.id, box.version, run === 'restore' ? 'unpublish' : run),
    );
    setBusy(false);
    running.current = false;
    if (result.ok) {
      setAction(null);
      if (run === 'delete') {
        onDeleted();
        return;
      }
      await onReload();
      setMessage(l(DONE_KEY[run]));
      focusAfter.current = run === 'publish' ? 'life-unpublish' : 'life-publish';
      setTimeout(() => {
        if (focusAfter.current) document.getElementById(focusAfter.current)?.focus();
        focusAfter.current = null;
      }, 0);
      return;
    }
    const kind = failureKind(result);
    if (kind === 'version') {
      setAction(null);
      setConflict(true);
      void onReload();
    } else if (run === 'publish' && kind === 'validation') {
      setOutcome({ kind: 'checklist', items: boxPublishRequirements(result.fields) });
    } else if (kind === 'twoFactor') setOutcome({ kind: 'twoFactor' });
    else if (kind === 'forbidden') setOutcome({ kind: 'forbidden' });
    else if (result.status === 409 || kind === 'restricted') setOutcome({ kind: 'stale' });
    else setOutcome({ kind: 'failure', failure: result });
  }

  function link(targetId: string) {
    setAction(null);
    setTimeout(() => focusTarget(targetId), 0);
  }

  return (
    <section id="sec-status" className={local.section} aria-labelledby="sec-status-title">
      <h2 id="sec-status-title" className={styles.sectionTitle}>
        {t('sectionStatus')}
      </h2>
      <div className={local.titleRow}>
        <span className={styles.chip}>{t(STATUS_KEY[status])}</span>
        {box.publishedAt && (
          <span className={styles.hint}>
            {t('publishedAt')}
            {': '}
            {formatDateTime(box.publishedAt)}
          </span>
        )}
      </div>
      {conflict && (
        <ConflictBanner
          message={l('conflict')}
          onShowServer={() => void onReload().then(() => setConflict(false))}
        />
      )}
      {!canPublish && <p className={styles.hint}>{l('noPermission')}</p>}
      {blocked && (
        <p id="life-blocked" className={styles.hint}>
          {l('saveFirst')}
        </p>
      )}
      <div className={`${styles.actions} ${local.statusActions}`}>
        {visible.map((a) => (
          <button
            key={a.action}
            id={`life-${a.action}`}
            type="button"
            className={`${styles.button} ${a.primary ? styles.primary : ''} ${a.danger ? styles.danger : ''}`}
            disabled={busy || (blocked && a.action !== 'delete')}
            aria-describedby={blocked && a.action !== 'delete' ? 'life-blocked' : undefined}
            onClick={() => begin(a.action)}
          >
            {l(`action.${a.action}`)}
          </button>
        ))}
      </div>
      {message && (
        <p role="status" className={styles.hint}>
          {message}
        </p>
      )}

      <AdminDialog
        open={action !== null}
        title={action ? l(`title.${action}`) : ''}
        onClose={() => setAction(null)}
        onCancelRequest={busy ? () => undefined : () => setAction(null)}
      >
        {action && (
          <div className={styles.dialogBody}>
            <p>{l(`body.${action}`, { name })}</p>
            {busy ? (
              <p role="status" className={styles.hint}>
                {l(action === 'publish' ? 'publishing' : 'working')}
              </p>
            ) : (
              outcome && (
                <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
                  {outcome.kind === 'checklist' ? (
                    <BoxChecklist items={outcome.items} onLink={link} />
                  ) : (
                    <p className={local.noMargin}>
                      {outcome.kind === 'twoFactor' && l('twoFactor')}
                      {outcome.kind === 'forbidden' && c('forbidden')}
                      {outcome.kind === 'stale' && l('stale')}
                      {outcome.kind === 'failure' && <FailureText failure={outcome.failure} />}
                    </p>
                  )}
                  {outcome.kind === 'stale' && (
                    <button
                      type="button"
                      className={styles.button}
                      onClick={() => {
                        setAction(null);
                        void onReload();
                      }}
                    >
                      {l('refresh')}
                    </button>
                  )}
                </div>
              )
            )}
            <div className={styles.dialogActions}>
              <button
                data-autofocus
                type="button"
                className={styles.button}
                disabled={busy}
                onClick={() => setAction(null)}
              >
                {l('cancel')}
              </button>
              <button
                type="button"
                className={`${styles.button} ${action === 'delete' ? styles.danger : styles.primary}`}
                disabled={busy}
                aria-busy={busy || undefined}
                onClick={() => void confirm()}
              >
                {l(`action.${action}`)}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>
    </section>
  );
}
