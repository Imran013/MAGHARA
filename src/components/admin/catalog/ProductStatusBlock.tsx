'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { ProductDto } from '@/contracts/catalog-products';
import { AdminDialog } from '../AdminDialog';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import { ConflictBanner } from './ConflictBanner';
import { Checklist, PublishDialog } from './PublishDialog';
import {
  SUCCESS_KEY,
  lifecycleOutcome,
  lifecycleStart,
  runLifecycle,
  type LifecycleAction,
  type LifecycleOutcome,
  type Requirement,
} from './publish-requirements';
import styles from '../Admin.module.css';
import local from './Products.module.css';

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

/** Moves focus to a form control or section heading, making headings focusable on demand. */
export function focusTarget(id: string) {
  const el = document.getElementById(id);
  if (el === null) return;
  if (!el.hasAttribute('tabindex') && !/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(el.tagName)) {
    el.setAttribute('tabindex', '-1');
  }
  el.scrollIntoView({ block: 'center' });
  el.focus();
}

/** Section "Status və dərc": chip, publish date and the lifecycle actions (design 3.5). */
export function ProductStatusBlock({
  product,
  name,
  dirty,
  canPublish,
  canWrite,
  saveFirst,
  onUpdated,
  onReload,
  onDeleted,
}: {
  product: ProductDto;
  name: string;
  dirty: boolean;
  canPublish: boolean;
  canWrite: boolean;
  saveFirst: () => Promise<boolean>;
  onUpdated: (product: ProductDto) => void;
  onReload: () => Promise<void>;
  onDeleted: () => void;
}) {
  const t = useTranslations('admin.catalog.products');
  const l = useTranslations('admin.catalog.products.lifecycle');
  const stepUp = useStepUp();
  const [action, setAction] = useState<LifecycleAction | null>(null);
  const [asking, setAsking] = useState<LifecycleAction | null>(null);
  const [outcome, setOutcome] = useState<LifecycleOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [checklist, setChecklist] = useState<{ version: number; items: Requirement[] } | null>(
    null,
  );
  const focusAfter = useRef<string | null>(null);
  const running = useRef(false);
  const version = useRef(product.version);
  useEffect(() => {
    version.current = product.version;
  });
  useEffect(() => {
    if (focusAfter.current === null) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = null;
  }, [product.status]);

  const { status } = product;
  const actions: { action: LifecycleAction; primary?: boolean; danger?: boolean; show: boolean }[] =
    [
      { action: 'publish', primary: true, show: canPublish && status === 'draft' },
      { action: 'unpublish', show: canPublish && status === 'published' },
      { action: 'archive', show: canPublish && status === 'published' },
      { action: 'restore', show: canPublish && status === 'archived' },
      { action: 'delete', danger: true, show: canWrite && status === 'draft' },
    ];

  function begin(next: LifecycleAction) {
    setMessage(null);
    setConflict(false);
    if (lifecycleStart(dirty) === 'ask-save') setAsking(next);
    else openAction(next);
  }
  function openAction(next: LifecycleAction) {
    setOutcome(null);
    setAction(next);
  }
  async function saveAndContinue() {
    const next = asking;
    setAsking(null);
    if (next && (await saveFirst())) openAction(next);
  }

  async function confirm() {
    if (action === null || running.current) return;
    running.current = true;
    setBusy(true);
    const result = await runLifecycle(stepUp, action, product.id, () => version.current);
    setBusy(false);
    running.current = false;
    if (result.ok) {
      setAction(null);
      setOutcome(null);
      setChecklist(null);
      if (action === 'delete') {
        onDeleted();
        return;
      }
      if (result.data) onUpdated(result.data);
      setMessage(l(SUCCESS_KEY[action]));
      focusAfter.current =
        action === 'publish'
          ? 'life-unpublish'
          : action === 'archive'
            ? 'life-restore'
            : 'life-publish';
      return;
    }
    const found = lifecycleOutcome(action, result);
    if (found.kind === 'conflict') {
      setAction(null);
      setConflict(true);
      void onReload();
      return;
    }
    if (found.kind === 'checklist') setChecklist({ version: product.version, items: found.items });
    setOutcome(found);
  }

  function link(targetId: string) {
    setAction(null);
    setTimeout(() => focusTarget(targetId), 0);
  }

  const inline = checklist !== null && checklist.version === product.version && !dirty;
  return (
    <section id="sec-status" className={local.section} aria-labelledby="sec-status-title">
      <h2 id="sec-status-title" className={styles.sectionTitle}>
        {t('sectionStatus')}
      </h2>
      <div className={local.titleRow}>
        <span className={styles.chip}>{t(STATUS_KEY[status])}</span>
        {product.publishedAt && (
          <span className={styles.hint}>
            {t('effPublishedAt')}
            {': '}
            {formatDateTime(product.publishedAt)}
          </span>
        )}
      </div>
      {conflict && (
        <ConflictBanner
          message={l('conflict')}
          onShowServer={() => void onReload().then(() => setConflict(false))}
        />
      )}
      {inline && (
        <div className={styles.notice}>
          <Checklist items={checklist.items} onLink={focusTarget} />
        </div>
      )}
      {!canPublish && <p className={styles.hint}>{l('noPermission')}</p>}
      <div className={`${styles.actions} ${local.statusActions}`}>
        {actions
          .filter((a) => a.show)
          .map((a) => (
            <button
              key={a.action}
              id={`life-${a.action}`}
              type="button"
              className={`${styles.button} ${a.primary ? styles.primary : ''} ${a.danger ? styles.danger : ''}`}
              disabled={busy}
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

      <PublishDialog
        action={action}
        name={name}
        busy={busy}
        outcome={outcome}
        onConfirm={() => void confirm()}
        onCancel={() => setAction(null)}
        onLink={link}
        onRefresh={() => {
          setAction(null);
          void onReload();
        }}
        onArchiveInstead={() => openAction('archive')}
      />
      <AdminDialog open={asking !== null} title={l('dirtyTitle')} onClose={() => setAsking(null)}>
        <div className={styles.dialogBody}>
          <p>{l('dirtyBody')}</p>
          <div className={`${styles.dialogActions} ${styles.unsavedActions}`}>
            <button
              data-autofocus
              type="button"
              className={styles.button}
              onClick={() => setAsking(null)}
            >
              {l('cancel')}
            </button>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                const next = asking;
                setAsking(null);
                if (next) openAction(next);
              }}
            >
              {l('dirtyContinue')}
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              onClick={() => void saveAndContinue()}
            >
              {l('dirtySave')}
            </button>
          </div>
        </div>
      </AdminDialog>
    </section>
  );
}
