'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from 'react';
import { SELECT_TYPES, type AttributeDto } from '@/contracts/catalog-attributes';
import { failureKind, type AdminFailure } from '../admin-api';
import { buildSearch } from '../admin-query';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import { isInUse } from './attribute-rules';
import { UnsavedDialog } from './UnsavedDialog';
import { AttributeEditor } from './AttributeEditor';
import { ATTRIBUTES_PATH, deleteAttribute, type AttributesPage } from './attributes-api';
import { ConflictBanner } from './ConflictBanner';
import styles from '../Admin.module.css';

const WIDE = '(min-width: 1024px)';

/** True from 1024px: master-detail with the editor inline. Below it the editor is a drawer. */
function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

/** Attributes (`/admin/atributlar`). Selection lives in the URL: `?attribute=<id>|new`. */
export function AttributesWorkspace({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.catalog.attributes');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stepUp = useStepUp();
  const wideNow = useWide();

  const selected = params.get('attribute');
  const list = useAdminQuery<AttributesPage>(ATTRIBUTES_PATH);
  const items = list.result?.ok ? list.result.data.items : null;

  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const cancel = useRef<() => void>(() => {});
  const submitRef = useRef<() => Promise<boolean>>(async () => false);
  // Inline editor with unsaved input: a row or "Yeni atribut" click asks first.
  const dirty = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const onDirtyChange = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const guardClick = (href: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!wide || !dirty.current || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    setPending(href);
  };
  const [status, setStatus] = useState('');
  const [alertText, setAlertText] = useState<string | null>(null);
  const [listConflict, setListConflict] = useState(false);
  // A freshly created attribute is selected before the reloaded list contains it.
  const [created, setCreated] = useState<AttributeDto | null>(null);
  // Id of the attribute that was just created, so its editor puts focus on "Seçim əlavə et".
  const [justCreated, setJustCreated] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AttributeDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);

  const creating = selected === 'new' && canWrite;
  const editing =
    selected && selected !== 'new'
      ? (items?.find((a) => a.id === selected) ?? (created?.id === selected ? created : null))
      : null;
  const notFound = selected !== null && selected !== 'new' && items !== null && editing === null;
  const editorOpen = items !== null && (creating || editing !== null);

  // Inline editor or drawer is decided when the editor opens and kept until it closes: a window
  // resize across 1024px must not remount the form and drop what the owner typed.
  const [latched, setLatched] = useState<boolean | null>(null);
  if (editorOpen && latched === null) setLatched(wideNow);
  if (!editorOpen && latched !== null) setLatched(null);
  const wide = latched ?? wideNow;

  // The deleted row's editor is gone: once the dialogs and the drawer have closed, focus goes to the
  // page heading.
  // Selecting something else ends the "just created" focus hint ('new' is the form it came from).
  if (justCreated !== null && selected !== 'new' && selected !== justCreated) {
    setJustCreated(null);
  }

  useEffect(() => {
    if (focusHeading.current && deleting === null && !editorOpen) {
      focusHeading.current = false;
      heading.current?.focus();
    }
  }, [deleting, editorOpen, items]);

  function go(updates: Record<string, string | null>) {
    router.push(`${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`, {
      scroll: false,
    });
  }

  const hrefFor = (id: string) =>
    `${pathname}${buildSearch(new URLSearchParams(params.toString()), { attribute: id })}`;

  async function confirmDelete() {
    if (deleting === null) return;
    setDeleteBusy(true);
    setDeleteFailure(null);
    const target = deleting;
    const result = await stepUp(() => deleteAttribute(target.id, target.version));
    setDeleteBusy(false);
    if (result.ok) {
      setDeleting(null);
      setAlertText(null);
      setStatus(t('deleted'));
      setCreated(null);
      go({ attribute: null });
      list.reload();
      focusHeading.current = true;
      return;
    }
    if (isInUse(result)) {
      setDeleting(null);
      setAlertText(t('deleteInUse'));
      return;
    }
    if (failureKind(result) === 'version') {
      setDeleting(null);
      setListConflict(true);
      go({ attribute: null });
      list.reload();
      return;
    }
    setDeleteFailure(result);
  }

  function onSaved(attribute: AttributeDto, wasCreated: boolean) {
    setAlertText(null);
    setListConflict(false);
    setStatus(wasCreated ? t('created') : t('saved'));
    if (wasCreated) {
      setCreated(attribute);
      setJustCreated(attribute.id);
      go({ attribute: attribute.id });
    }
    list.reload();
  }

  function startDelete(attribute: AttributeDto) {
    setDeleteFailure(null);
    setDeleting(attribute);
  }

  const drawerTitle = creating ? t('editorNew') : canWrite ? t('editorEdit') : t('editorView');

  return (
    <section className={styles.page} aria-labelledby="attributes-title">
      <div className={styles.header}>
        <h1 ref={heading} tabIndex={-1} id="attributes-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite && (
          <Link
            href={hrefFor('new')}
            onClick={guardClick(hrefFor('new'))}
            className={`${styles.button} ${styles.primary}`}
          >
            {t('newAttribute')}
          </Link>
        )}
      </div>

      <p
        role="status"
        className={
          status !== '' ? styles.notice : items && items.length > 0 ? styles.hint : styles.srOnly
        }
      >
        {status || (items && items.length > 0 ? t('count', { count: items.length }) : '')}
      </p>

      {listConflict && (
        <ConflictBanner message={t('conflictList')} onShowServer={() => setListConflict(false)} />
      )}
      {alertText && (
        <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
          {alertText}
        </p>
      )}
      {notFound && <p className={styles.notice}>{t('notFound')}</p>}

      {list.result === null && <LoadingRows rows={4} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}

      {items && items.length === 0 && !creating && (
        <div className={styles.notice}>
          <p className={styles.emptyTitle}>{t('emptyTitle')}</p>
          <p className={styles.hint}>{t('emptyBody')}</p>
          {canWrite && (
            <Link
              href={hrefFor('new')}
              className={`${styles.button} ${styles.primary} ${styles.emptyAction}`}
            >
              {t('newAttribute')}
            </Link>
          )}
        </div>
      )}

      {items && (items.length > 0 || creating) && (
        <div className={styles.layout}>
          <nav aria-label={t('listLabel')}>
            <ul className={styles.roleList}>
              {items.map((attribute) => (
                <li key={attribute.id}>
                  <Link
                    href={hrefFor(attribute.id)}
                    onClick={guardClick(hrefFor(attribute.id))}
                    aria-current={attribute.id === selected ? 'page' : undefined}
                    className={`${styles.rowButton} ${styles.attrLink}`}
                  >
                    <span className={styles.attrBody}>
                      <span className={styles.rowName}>
                        {attribute.translations.az?.name ?? attribute.code}
                      </span>
                      <span className={styles.chipRow}>
                        <span className={styles.chip}>{t(`type.${attribute.type}`)}</span>
                        {attribute.isFilterable && (
                          <span className={styles.chip}>{t('chipFilter')}</span>
                        )}
                        {attribute.isDiscovery && (
                          <span className={styles.chip}>{t('chipDiscovery')}</span>
                        )}
                        {attribute.isVariantAxis && (
                          <span className={styles.chip}>{t('chipAxis')}</span>
                        )}
                        {SELECT_TYPES.has(attribute.type) && (
                          <span className={styles.chip}>
                            {t('optionCount', { count: attribute.options.length })}
                          </span>
                        )}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {wide && (
            <div>
              {editorOpen ? (
                <AttributeEditor
                  key={editing?.id ?? 'new'}
                  attribute={editing}
                  canWrite={canWrite}
                  layout="inline"
                  onClose={() => go({ attribute: null })}
                  onDirtyChange={onDirtyChange}
                  submitRef={submitRef}
                  onSaved={onSaved}
                  onOptionsChanged={() => list.reload()}
                  focusAddOption={justCreated !== null && justCreated === editing?.id}
                  onDelete={startDelete}
                />
              ) : (
                !notFound && <p className={styles.notice}>{t('selectHint')}</p>
              )}
            </div>
          )}
        </div>
      )}

      {!wide && (
        <AdminDialog
          variant="drawer"
          open={editorOpen}
          title={drawerTitle}
          onClose={() => go({ attribute: null })}
          onCancelRequest={() => cancel.current()}
        >
          <AttributeEditor
            key={editing?.id ?? 'new'}
            attribute={editing}
            canWrite={canWrite}
            layout="drawer"
            cancelRef={cancel}
            onClose={() => go({ attribute: null })}
            onSaved={onSaved}
            onOptionsChanged={() => list.reload()}
            focusAddOption={justCreated !== null && justCreated === editing?.id}
            onDelete={startDelete}
          />
        </AdminDialog>
      )}

      <UnsavedDialog
        open={pending !== null}
        busy={leaveBusy}
        onSave={async () => {
          const target = pending;
          setLeaveBusy(true);
          const ok = await submitRef.current();
          setLeaveBusy(false);
          if (ok && target !== null) router.push(target, { scroll: false });
          setPending(null);
        }}
        onDiscard={() => {
          const target = pending;
          dirty.current = false;
          setPending(null);
          if (target !== null) router.push(target, { scroll: false });
        }}
        onStay={() => setPending(null)}
      />

      <AdminDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => setDeleting(null)}
      >
        {deleting && (
          <div className={styles.dialogBody}>
            <p>
              {t('deleteBody', {
                name: deleting.translations.az?.name ?? deleting.code,
                count: deleting.options.length,
              })}
            </p>
            {deleteFailure && (
              <p role="alert" className={styles.error}>
                <FailureText failure={deleteFailure} />
              </p>
            )}
            <div className={styles.dialogActions}>
              <button
                data-autofocus
                type="button"
                className={styles.button}
                onClick={() => setDeleting(null)}
              >
                {c('cancel')}
              </button>
              <button
                type="button"
                className={`${styles.button} ${styles.danger}`}
                disabled={deleteBusy}
                onClick={confirmDelete}
              >
                {t('delete')}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>
    </section>
  );
}
