'use client';
import { useTranslations } from 'next-intl';
import { useRef, useState, type RefObject } from 'react';
import {
  SELECT_TYPES,
  type AttributeDto,
  type AttributeOptionDto,
  type AttributeType,
} from '@/contracts/catalog-attributes';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { deleteOption, getAttribute, reorderOptions } from './attributes-api';
import { isInUse } from './attribute-rules';
import { ConflictBanner } from './ConflictBanner';
import { OptionDialog } from './OptionDialog';
import { MAX_OPTIONS, atOptionLimit, optionName, orderBody, sortedOptions } from './option-reorder';
import { ReorderList, type ReorderItem } from './ReorderList';
import styles from '../Admin.module.css';

export interface OptionsSectionProps {
  /** The saved attribute (current version and options); null while the attribute is being created. */
  attribute: AttributeDto | null;
  /** The type shown in the form; only used for a not-yet-saved attribute. */
  draftType: AttributeType;
  canWrite: boolean;
  /** Receives every attribute the server answers with so the caller keeps the newest `version`. */
  onAttribute: (attribute: AttributeDto) => void;
  /** A staged (unsaved) order exists; the editor treats it as unsaved input. */
  onStagedChange: (staged: boolean) => void;
  addRef: RefObject<HTMLButtonElement | null>;
}

/** Options of a select-type attribute (docs/design/admin-catalog.md 4.3). */
export function OptionsSection({
  attribute,
  draftType,
  canWrite,
  onAttribute,
  onStagedChange,
  addRef,
}: OptionsSectionProps) {
  const t = useTranslations('admin.catalog.options');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  const [dialog, setDialog] = useState<{ option: AttributeOptionDto | null } | null>(null);
  const [deleting, setDeleting] = useState<AttributeOptionDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);
  const [alertText, setAlertText] = useState<string | null>(null);
  const [listConflict, setListConflict] = useState(false);
  const [reorderFailure, setReorderFailure] = useState<AdminFailure | null>(null);
  const [status, setStatus] = useState('');
  const [staged, setStaged] = useState(false);
  const [listKey, setListKey] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  const selectType =
    attribute === null ? SELECT_TYPES.has(draftType) : SELECT_TYPES.has(attribute.type);
  if (!selectType) return <p className={styles.notice}>{t('otherTypeNote')}</p>;
  if (attribute === null) return <p className={styles.notice}>{t('unsavedNote')}</p>;

  const options = sortedOptions(attribute.options);
  const full = atOptionLimit(options.length);
  const locked = !canWrite || staged;

  function stagedChange(value: boolean) {
    setStaged(value);
    onStagedChange(value);
  }

  function clearMessages() {
    setAlertText(null);
    setListConflict(false);
    setReorderFailure(null);
  }

  async function reloadAfterConflict() {
    const fresh = await getAttribute(attribute!.id);
    if (fresh.ok) onAttribute(fresh.data);
  }

  async function confirmDelete() {
    if (deleting === null || attribute === null) return;
    setDeleteBusy(true);
    setDeleteFailure(null);
    const target = deleting;
    const result = await stepUp(() => deleteOption(attribute.id, target.id, attribute.version));
    setDeleteBusy(false);
    if (result.ok) {
      setDeleting(null);
      clearMessages();
      onAttribute(result.data);
      setStatus(t('removed'));
      // The opener row is gone: focus goes to the section heading.
      requestAnimationFrame(() => heading.current?.focus());
      return;
    }
    if (isInUse(result)) {
      setDeleting(null);
      setAlertText(t('inUse'));
      return;
    }
    if (failureKind(result) === 'version') {
      setDeleting(null);
      setListConflict(true);
      await reloadAfterConflict();
      return;
    }
    setDeleteFailure(result);
  }

  async function saveOrder(ids: string[]): Promise<boolean> {
    if (attribute === null) return false;
    clearMessages();
    const body = orderBody(options, ids);
    if (body === null) return false;
    const result = await stepUp(() => reorderOptions(attribute.id, attribute.version, body));
    if (result.ok) {
      onAttribute(result.data);
      return true;
    }
    if (failureKind(result) === 'version') {
      setListConflict(true);
      setListKey((k) => k + 1); // the staged order is dropped; the owner redoes it
      await reloadAfterConflict();
      return false;
    }
    setReorderFailure(result);
    return false;
  }

  const items: ReorderItem[] = options.map((option) => {
    const name = optionName(option);
    const en = option.translations.en?.label;
    return {
      id: option.id,
      label: name,
      content: (
        <>
          <span className={styles.optionName}>{name}</span>
          <span className={styles.optionMeta}>
            {en && <span lang="en">{t('enPrefix', { label: en })}</span>}
            <span className={styles.mono}>{option.code}</span>
          </span>
        </>
      ),
      actions: canWrite ? (
        <>
          <button
            type="button"
            className={styles.button}
            disabled={staged}
            aria-label={t('editNamed', { name })}
            onClick={() => {
              clearMessages();
              setDialog({ option });
            }}
          >
            {t('edit')}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.danger}`}
            disabled={staged}
            aria-label={t('deleteNamed', { name })}
            onClick={() => {
              clearMessages();
              setDeleteFailure(null);
              setDeleting(option);
            }}
          >
            {t('delete')}
          </button>
        </>
      ) : undefined,
    };
  });

  return (
    <section className={styles.optionsSection} aria-labelledby="options-title">
      <div className={styles.optionsHeader}>
        <h3
          ref={heading}
          tabIndex={-1}
          id="options-title"
          className={`${styles.sectionTitle} ${styles.focusTarget}`}
        >
          {t('title')}
        </h3>
        {canWrite && (
          <button
            ref={addRef}
            id="option-add"
            type="button"
            className={styles.button}
            disabled={locked || full}
            aria-describedby={full ? 'option-limit' : undefined}
            onClick={() => {
              clearMessages();
              setDialog({ option: null });
            }}
          >
            {t('add')}
          </button>
        )}
      </div>
      {full && (
        <p id="option-limit" className={styles.hint}>
          {t('limit', { max: MAX_OPTIONS })}
        </p>
      )}
      {alertText && (
        <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
          {alertText}
        </p>
      )}
      {reorderFailure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={reorderFailure} />
        </p>
      )}
      {options.length === 0 ? (
        <p className={styles.notice}>{t('empty')}</p>
      ) : (
        <ReorderList
          key={listKey}
          items={items}
          label={t('listLabel')}
          canReorder={canWrite}
          onSave={saveOrder}
          onStagedChange={stagedChange}
          banner={listConflict ? <ConflictBanner message={t('conflictList')} /> : undefined}
        />
      )}
      <p role="status" className={styles.srOnly}>
        {status}
      </p>

      <OptionDialog
        open={dialog !== null}
        attribute={attribute}
        option={dialog?.option ?? null}
        onClose={() => setDialog(null)}
        onRefreshed={onAttribute}
        onSaved={(next, created) => {
          setDialog(null);
          clearMessages();
          onAttribute(next);
          setStatus(created ? t('added') : t('updated'));
        }}
      />

      <AdminDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => setDeleting(null)}
      >
        {deleting && (
          <div className={styles.dialogBody}>
            <p>{t('deleteBody', { name: optionName(deleting) })}</p>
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
