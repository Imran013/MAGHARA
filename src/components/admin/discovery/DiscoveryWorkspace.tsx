'use client';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import {
  MAX_DISCOVERY_STEPS,
  type DiscoveryFlowDto,
  type DiscoveryStepBody,
} from '@/contracts/discovery';
import { failureKind, type AdminFailure, type AdminResult } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { ATTRIBUTES_PATH, type AttributesPage } from '../catalog/attributes-api';
import { CATEGORIES_PATH, type CategoriesPage } from '../catalog/categories-api';
import { parentOptions } from '../catalog/category-tree';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { ReorderList } from '../catalog/ReorderList';
import { UnsavedDialog } from '../catalog/UnsavedDialog';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import {
  activateFlow,
  createFlow,
  createStep,
  deleteFlow,
  deleteStep,
  flowPath,
  FLOWS_PATH,
  orderSteps,
  patchFlow,
  replaceStep,
  type FlowsPage,
} from './discovery-api';
import { StepEditor } from './StepEditor';
import styles from '../Admin.module.css';
import own from './Discovery.module.css';

const PHONE = '(max-width: 767px)';

function usePhone(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(PHONE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

const SERVER_CODES = [
  'no-steps',
  'too-few-options',
  'too-many-steps',
  'attribute-not-discovery',
  'attribute-option-not-found',
  'category-not-found',
  'media-not-found',
  'option-not-found',
] as const;

type Confirm = 'activate' | 'archive' | 'deleteFlow' | 'deleteStep';
type NameMode = 'create' | 'rename';

/** Gift discovery flows (`/admin/hediyye-tap`). Selection lives in the URL: `?flow=&step=<id>|new`. */
export function DiscoveryWorkspace({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.catalog.discovery');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stepUp = useStepUp();
  const phoneNow = usePhone();

  const list = useAdminQuery<FlowsPage>(FLOWS_PATH);
  const attributes = useAdminQuery<AttributesPage>(ATTRIBUTES_PATH);
  const categories = useAdminQuery<CategoriesPage>(CATEGORIES_PATH);
  const flows = list.result?.ok ? list.result.data.items : null;
  const flowId =
    params.get('flow') ?? (flows?.find((f) => f.status === 'active') ?? flows?.[0])?.id ?? null;
  const detail = useAdminQuery<DiscoveryFlowDto>(flowId ? flowPath(flowId) : null);
  // Every write answers with the whole flow; it wins until a reload brings something newer.
  const [written, setWritten] = useState<DiscoveryFlowDto | null>(null);
  const loaded = detail.result?.ok ? detail.result.data : null;
  const flow =
    written && written.id === flowId && written.version >= (loaded?.version ?? 0)
      ? written
      : loaded;

  const stepParam = params.get('step');
  const step = flow?.steps.find((s) => s.id === stepParam) ?? null;
  const ready = !!attributes.result?.ok && !!categories.result?.ok;
  const editorOpen = flow !== null && ready && (step !== null || (stepParam === 'new' && canWrite));

  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<{ retry: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [staged, setStaged] = useState(false);

  // LES-030: read-only-on-phones is decided when an editor opens or an order is staged, and kept
  // until both end, so a resize never disables typed input or hides "save order".
  const holding = editorOpen || staged;
  const [latched, setLatched] = useState<boolean | null>(null);
  if (holding && latched === null) setLatched(phoneNow);
  if (!holding && latched !== null) setLatched(null);
  const phone = latched ?? phoneNow;
  const editable = canWrite && !phone;
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [naming, setNaming] = useState<NameMode | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState(false);
  // Remounts the editor from server data after a save or "show the new version".
  const [nonce, setNonce] = useState(0);
  const [focusEditor, setFocusEditor] = useState(false);
  const submitRef = useRef<() => Promise<boolean>>(async () => false);
  const heading = useRef<HTMLHeadingElement>(null);
  const onDirtyChange = useCallback((value: boolean) => setDirty(value), []);

  function go(flowParam: string | null, nextStep: string | null) {
    const search = new URLSearchParams();
    if (flowParam) search.set('flow', flowParam);
    if (nextStep) search.set('step', nextStep);
    const query = search.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function guard(action: () => void) {
    if (dirty) setPending(() => action);
    else action();
  }

  function clearMessages() {
    setStatus('');
    setFailure(null);
    setConflict(null);
  }

  function open(stepId: string | null) {
    guard(() => {
      clearMessages();
      setFocusEditor(stepId !== null);
      go(flowId, stepId);
    });
  }

  /** One write: applies the returned flow, or shows the conflict / error. */
  async function write<T extends DiscoveryFlowDto | null>(
    call: () => Promise<AdminResult<T>>,
    done: string,
    retry = false,
  ): Promise<{ data: T } | null> {
    setBusy(true);
    clearMessages();
    const result = await stepUp(call);
    setBusy(false);
    if (result.ok) {
      if (result.data) setWritten(result.data);
      setStatus(done);
      list.reload();
      return { data: result.data };
    }
    if (failureKind(result) === 'version') {
      setConflict({ retry });
      detail.reload();
      list.reload();
    } else {
      setFailure(result);
    }
    return null;
  }

  async function saveStep(body: DiscoveryStepBody): Promise<boolean> {
    if (!flow) return false;
    const known = new Set(flow.steps.map((s) => s.id));
    const saved = await write(
      () =>
        step
          ? replaceStep(flow.id, step.id, flow.version, body)
          : createStep(flow.id, flow.version, body),
      t('stepSaved'),
      true,
    );
    if (!saved) return false;
    setFocusEditor(true);
    setNonce((n) => n + 1);
    const created = saved.data.steps.find((s) => !known.has(s.id));
    if (!step && created) go(flow.id, created.id);
    return true;
  }

  async function runConfirm() {
    if (!flow || !confirm) return;
    const action = confirm;
    setConfirm(null);
    if (action === 'activate') {
      await write(() => activateFlow(flow.id, flow.version), t('activated'));
    } else if (action === 'archive') {
      await write(() => patchFlow(flow.id, flow.version, { status: 'archived' }), t('archived'));
    } else if (action === 'deleteStep' && step) {
      if (await write(() => deleteStep(flow.id, step.id, flow.version), t('stepDeleted'))) {
        go(flow.id, null);
        heading.current?.focus();
      }
    } else if (action === 'deleteFlow') {
      if (await write(() => deleteFlow(flow.id, flow.version), t('flowDeleted'))) {
        setWritten(null);
        go(null, null);
        heading.current?.focus();
      }
    }
  }

  async function submitName() {
    const value = name.trim();
    if (value === '') {
      setNameError(true);
      return;
    }
    const mode = naming;
    const saved = await write(
      () =>
        mode === 'rename' && flow
          ? patchFlow(flow.id, flow.version, { name: value })
          : createFlow(value),
      mode === 'rename' ? t('flowSaved') : t('flowCreated'),
    );
    setNaming(null);
    if (saved && mode === 'create' && saved.data) go(saved.data.id, null);
  }

  function startName(mode: NameMode) {
    setName(mode === 'rename' && flow ? flow.name : '');
    setNameError(false);
    setNaming(mode);
  }

  const serverHint = failure
    ? SERVER_CODES.find((code) => Object.values(failure.fields).includes(code))
    : undefined;
  const incomplete =
    flow?.steps.filter((s) => s.options.filter((o) => o.isActive).length < 2) ?? [];
  const activatable = !!flow && flow.steps.length > 0 && incomplete.length === 0;
  const unsaved = dirty || staged;
  const title = (s: DiscoveryFlowDto['steps'][number]) => s.translations.az?.title ?? s.id;
  const queries = [list, detail, attributes, categories];
  const broken = queries.map((q) => q.result).find((r) => r && !r.ok);
  const empty = flows?.length === 0 && !flowId;
  const loading = !empty && (flows === null || !flow || !ready);

  return (
    <section className={styles.page} aria-labelledby="discovery-title">
      <div className={styles.header}>
        <h1 ref={heading} tabIndex={-1} id="discovery-title" className={styles.title}>
          {t('title')}
        </h1>
        {editable && (
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            disabled={staged}
            onClick={() => guard(() => startName('create'))}
          >
            {t('newFlow')}
          </button>
        )}
      </div>

      {canWrite && phone && <p className={styles.notice}>{t('phoneReadOnly')}</p>}
      <p role="status" className={status ? styles.notice : styles.srOnly}>
        {status}
      </p>
      {conflict && (
        <ConflictBanner
          message={t('conflict')}
          {...(conflict.retry
            ? {
                onApply: () => {
                  setConflict(null);
                  void submitRef.current();
                },
              }
            : {})}
          onShowServer={() => {
            setConflict(null);
            setNonce((n) => n + 1);
          }}
        />
      )}
      {failure && (
        <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
          {serverHint ? t(`server.${serverHint}`) : <FailureText failure={failure} />}
        </p>
      )}

      {broken && !broken.ok ? (
        <ErrorState failure={broken} onRetry={() => queries.forEach((q) => q.reload())} />
      ) : loading ? (
        <LoadingRows rows={4} />
      ) : !flow ? (
        <div className={styles.notice}>
          <p className={styles.emptyTitle}>{t('emptyTitle')}</p>
          {editable && <p className={styles.hint}>{t('emptyBody')}</p>}
        </div>
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="flow-select">
                {t('flow')}
              </label>
              <select
                id="flow-select"
                className={styles.select}
                value={flow.id}
                disabled={staged}
                onChange={(e) => {
                  const next = e.target.value;
                  guard(() => {
                    clearMessages();
                    go(next, null);
                  });
                }}
              >
                {flows?.map((f) => (
                  <option key={f.id} value={f.id}>
                    {`${f.name} (${t(`status.${f.status}`)})`}
                  </option>
                ))}
              </select>
            </div>
            {editable && (
              <div className={styles.actions}>
                {flow.status !== 'active' && (
                  <button
                    type="button"
                    className={`${styles.button} ${styles.primary}`}
                    disabled={!activatable || unsaved || busy}
                    aria-describedby="activate-rules"
                    onClick={() => setConfirm('activate')}
                  >
                    {t('activate')}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.button}
                  disabled={unsaved || busy}
                  onClick={() => startName('rename')}
                >
                  {t('rename')}
                </button>
                {flow.status !== 'archived' && (
                  <button
                    type="button"
                    className={styles.button}
                    disabled={unsaved || busy}
                    onClick={() => setConfirm('archive')}
                  >
                    {t('archive')}
                  </button>
                )}
                {flow.status !== 'active' && (
                  <button
                    type="button"
                    className={`${styles.button} ${styles.danger}`}
                    disabled={unsaved || busy}
                    onClick={() => setConfirm('deleteFlow')}
                  >
                    {t('deleteFlow')}
                  </button>
                )}
              </div>
            )}
          </div>

          <div id="activate-rules" className={styles.notice}>
            {flow.status === 'active' ? (
              <p className={styles.hint}>{t('liveHint')}</p>
            ) : (
              <>
                <p className={styles.hint}>{t('rules')}</p>
                {flow.steps.length === 0 && <p className={own.warning}>{t('server.no-steps')}</p>}
                {incomplete.length > 0 && (
                  <ul className={`${own.rules} ${own.warning}`}>
                    {incomplete.map((s) => (
                      <li key={s.id}>{t('stepShort', { name: title(s) })}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          <div className={own.layout}>
            <div className={own.stack}>
              <div className={styles.optionsHeader}>
                <h2 className={styles.sectionTitle}>{t('steps')}</h2>
                {editable && (
                  <button
                    type="button"
                    className={styles.button}
                    disabled={staged || flow.steps.length >= MAX_DISCOVERY_STEPS}
                    onClick={() => open('new')}
                  >
                    {t('newStep')}
                  </button>
                )}
              </div>
              {flow.steps.length === 0 ? (
                <p className={styles.notice}>{t('noSteps')}</p>
              ) : (
                <ReorderList
                  key={flow.id}
                  label={t('steps')}
                  // A staged order keeps Save/Cancel at any width, whatever the latch decided.
                  canReorder={canWrite && flow.steps.length > 1 && (staged || (editable && !dirty))}
                  onStagedChange={setStaged}
                  onSave={async (ids) =>
                    !!(await write(() => orderSteps(flow.id, flow.version, ids), t('orderSaved')))
                  }
                  items={flow.steps.map((s) => ({
                    id: s.id,
                    label: title(s),
                    content: (
                      <button
                        type="button"
                        className={`${styles.rowButton} ${styles.attrLink} ${own.stepButton}`}
                        aria-current={s.id === stepParam ? 'page' : undefined}
                        onClick={() => s.id !== stepParam && open(s.id)}
                      >
                        <span className={styles.attrBody}>
                          <span className={styles.rowName}>{title(s)}</span>
                          <span className={styles.chipRow}>
                            <span className={styles.chip}>
                              {t('optionCount', { count: s.options.length })}
                            </span>
                            {s.isSkippable && <span className={styles.chip}>{t('skippable')}</span>}
                            {s.options.some((o) => o.matchingProducts === 0) && (
                              <span className={`${styles.chip} ${own.warning}`}>
                                {t('hasZero')}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    ),
                  }))}
                />
              )}
            </div>
            <div>
              {editorOpen ? (
                <StepEditor
                  key={`${flow.id}:${stepParam}:${nonce}`}
                  step={step}
                  readOnly={!editable}
                  attributes={attributes.result?.ok ? attributes.result.data.items : []}
                  categories={parentOptions(
                    categories.result?.ok ? categories.result.data.items : [],
                    null,
                  )}
                  onSave={saveStep}
                  onDirtyChange={onDirtyChange}
                  onDelete={() => setConfirm('deleteStep')}
                  onClose={() => open(null)}
                  submitRef={submitRef}
                  focusOnMount={focusEditor}
                />
              ) : (
                <p className={styles.notice}>
                  {stepParam && stepParam !== 'new'
                    ? t('stepNotFound')
                    : t(editable ? 'selectHint' : 'selectHintView')}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      <UnsavedDialog
        open={pending !== null}
        busy={busy}
        onSave={async () => {
          const action = pending;
          setPending(null);
          if (await submitRef.current()) action?.();
        }}
        onDiscard={() => {
          const action = pending;
          setPending(null);
          setDirty(false);
          action?.();
        }}
        onStay={() => setPending(null)}
      />

      <AdminDialog
        open={confirm !== null}
        title={confirm ? t(`confirm.${confirm}Title`) : ''}
        onClose={() => setConfirm(null)}
      >
        {confirm && (
          <div className={styles.dialogBody}>
            <p>{t(`confirm.${confirm}Body`)}</p>
            <div className={styles.dialogActions}>
              <button
                data-autofocus
                type="button"
                className={styles.button}
                onClick={() => setConfirm(null)}
              >
                {c('cancel')}
              </button>
              <button
                type="button"
                className={`${styles.button} ${confirm === 'activate' ? styles.primary : styles.danger}`}
                disabled={busy}
                onClick={runConfirm}
              >
                {t(`confirm.${confirm}Action`)}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>

      <AdminDialog
        open={naming !== null}
        title={naming === 'rename' ? t('rename') : t('newFlow')}
        onClose={() => setNaming(null)}
      >
        <form
          noValidate
          className={styles.dialogBody}
          onSubmit={(e) => {
            e.preventDefault();
            void submitName();
          }}
        >
          <div className={styles.field}>
            <label className={styles.label} htmlFor="flow-name">
              {t('flowName')}
            </label>
            <input
              id="flow-name"
              data-autofocus
              className={styles.input}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={nameError || undefined}
              aria-describedby={nameError ? 'flow-name-error' : undefined}
            />
            {nameError && (
              <span id="flow-name-error" className={styles.error}>
                {t('invalid.required')}
              </span>
            )}
          </div>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.button} onClick={() => setNaming(null)}>
              {c('cancel')}
            </button>
            <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
              {c('save')}
            </button>
          </div>
        </form>
      </AdminDialog>
    </section>
  );
}
