'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import type { GiftBoxDto } from '@/lib/giftboxes/contract';
import type { PackagingDto } from '@/lib/packaging/contract';
import { failureKind, type AdminFailure } from '../admin-api';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { CATEGORIES_PATH, type CategoriesPage } from '../catalog/categories-api';
import { parentOptions } from '../catalog/category-tree';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { ErrorSummary, type SummaryError } from '../catalog/ErrorSummary';
import { LocaleFields, type Locale, type LocaleField } from '../catalog/LocaleFields';
import { MediaSection } from '../catalog/MediaSection';
import {
  PRODUCT_LIMITS,
  keepStillNeeded,
  localeFieldErrors,
  orderedErrorKeys,
  withPrimary,
  type ProductErrorKey,
  type ProductErrors,
} from '../catalog/product-form';
import { UnsavedDialog } from '../catalog/UnsavedDialog';
import { useUnsavedGuard } from '../catalog/use-unsaved-guard';
import { formatDateTime } from '../format-date';
import { PACKAGING_PATH, type PackagingPage } from '../packaging/packaging-api';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import { ComponentsEditor } from './ComponentsEditor';
import {
  boxFieldId,
  createBoxBody,
  draftFromBox,
  giftBoxDirty,
  parseQuantity,
  patchBoxBody,
  serverErrors,
  validateBox,
  type BoxErrorKey,
  type BoxErrors,
  type GiftBoxDraft,
} from './giftbox-form';
import { GiftBoxStatusBlock } from './GiftBoxStatusBlock';
import { GIFT_BOXES_PATH, createGiftBox, getGiftBox, patchGiftBox } from './giftboxes-api';
import styles from '../Admin.module.css';
import local from '../catalog/Products.module.css';

const LIST_PATH = '/admin/hediyye-qutulari';
const INFO_FIELDS: readonly LocaleField[] = ['name', 'slug', 'description'];
const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

/** Create (`id` null) and edit page for one gift box: loads the box and the lookup lists. */
export function GiftBoxEditor({
  id,
  canWrite,
  canPublish,
}: {
  id: string | null;
  canWrite: boolean;
  canPublish: boolean;
}) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const box = useAdminQuery<GiftBoxDto>(id === null ? null : `${GIFT_BOXES_PATH}/${id}`);
  const categories = useAdminQuery<CategoriesPage>(CATEGORIES_PATH);
  const packaging = useAdminQuery<PackagingPage>(PACKAGING_PATH);

  const result = box.result;
  if ((id !== null && result === null) || categories.result === null || packaging.result === null) {
    return (
      <section className={styles.page} aria-busy="true" aria-labelledby="box-title">
        <h1 id="box-title" className={styles.title}>
          {t('loadingTitle')}
        </h1>
        <LoadingRows rows={8} />
      </section>
    );
  }
  if (result && !result.ok) {
    return (
      <section className={styles.page} aria-labelledby="box-title">
        <h1 id="box-title" className={styles.title}>
          {t('title')}
        </h1>
        {result.status === 404 ? (
          <div className={styles.notice}>
            <p>{t('notFound')}</p>
            <Link href={LIST_PATH} className={styles.button}>
              {t('backToList')}
            </Link>
          </div>
        ) : (
          <ErrorState failure={result} onRetry={box.reload} />
        )}
      </section>
    );
  }
  return (
    <BoxForm
      key={result?.ok ? result.data.id : 'new'}
      initial={result?.ok ? result.data : null}
      canWrite={canWrite}
      canPublish={canPublish}
      categories={categories.result.ok ? categories.result.data.items : null}
      categoriesFailure={categories.result.ok ? null : categories.result}
      packaging={packaging.result.ok ? packaging.result.data.items : null}
      packagingFailure={packaging.result.ok ? null : packaging.result}
      onRetryCategories={categories.reload}
      onRetryPackaging={packaging.reload}
    />
  );
}

function BoxForm({
  initial,
  canWrite,
  canPublish,
  categories,
  categoriesFailure,
  packaging,
  packagingFailure,
  onRetryCategories,
  onRetryPackaging,
}: {
  initial: GiftBoxDto | null;
  canWrite: boolean;
  canPublish: boolean;
  categories: readonly CategoryDto[] | null;
  categoriesFailure: AdminFailure | null;
  packaging: readonly PackagingDto[] | null;
  packagingFailure: AdminFailure | null;
  onRetryCategories: () => void;
  onRetryPackaging: () => void;
}) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const e = useTranslations('admin.catalog.products.errors');
  const b = useTranslations('admin.catalog.giftBoxes.errors');
  const p = useTranslations('admin.catalog.products');
  const c = useTranslations('admin.common');
  const m = useTranslations('admin.catalog.unsaved');
  const router = useRouter();
  const params = useSearchParams();
  const stepUp = useStepUp();

  // `baseline` is what the owner opened; `target` is the version the next PATCH is checked against
  // (it moves to the server copy after a 412 so "apply my changes" resends only real differences).
  const [baseline, setBaseline] = useState(initial);
  const [target, setTarget] = useState(initial);
  const [draft, setDraft] = useState<GiftBoxDraft>(() => draftFromBox(initial));
  const [errors, setErrors] = useState<ProductErrors>({});
  const [boxErrors, setBoxErrors] = useState<BoxErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<GiftBoxDto | null>(null);
  const [note, setNote] = useState<string | null>(
    params.get('created') === '1' ? t('createdNote') : null,
  );
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const [uploaded, setUploaded] = useState<string[]>([]);
  const submitting = useRef(false);
  const latest = useRef(baseline);
  useEffect(() => {
    latest.current = baseline;
  });

  const creating = initial === null;
  const readOnly = !canWrite;
  const dirty = canWrite && !created && giftBoxDirty(draft, baseline);
  const guard = useUnsavedGuard(dirty, () => router.push(LIST_PATH));
  const savedMedia = new Set((baseline?.media ?? []).map((media) => media.mediaId));
  const unlinked = uploaded.some((mediaId) => !savedMedia.has(mediaId));
  const published = baseline?.status === 'published';
  const name = baseline?.translations.az?.name ?? baseline?.translations.en?.name ?? t('unnamed');

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // After create the h1 takes focus so the note is read in context; then the flag leaves the URL.
    if (params.get('created') !== '1') return;
    heading.current?.focus();
    window.history.replaceState(null, '', window.location.pathname);
  }, [params]);

  const productMessage = (key: ProductErrorKey, field?: LocaleField) =>
    e(key, { max: PRODUCT_LIMITS[field ?? 'name'] });
  const boxText = (key: string) => (boxErrors[key] ? b(boxErrors[key] as BoxErrorKey) : undefined);

  function change(next: GiftBoxDraft) {
    setDraft(next);
    setNote(null);
    setFailure(null);
  }
  function setText(locale: Locale, field: LocaleField, value: string) {
    setDraft((d) => ({ ...d, [locale]: { ...d[locale], [field]: value } }));
    setNote(null);
    setFailure(null);
  }

  // Packaging choices: active ones, plus the saved one so an archived choice stays visible.
  const savedPackagingId = baseline?.composition.packaging?.id ?? '';
  const choices = (packaging ?? []).filter(
    (item) => item.status === 'active' || item.id === savedPackagingId,
  );
  const chosen = (packaging ?? []).find((item) => item.id === draft.packagingOptionId) ?? null;
  const packagingName = (item: PackagingDto) => item.translations.az?.name ?? item.sku;

  const productKeys = orderedErrorKeys(errors);
  const summary: SummaryError[] = [
    ...productKeys
      .filter((key) => key.startsWith('az.'))
      .map((key) => ({
        fieldId: boxFieldId(key),
        message: productMessage(errors[key] as ProductErrorKey, key.split('.')[1] as LocaleField),
      })),
    ...Object.keys(boxErrors).map((key) => ({
      fieldId: boxFieldId(key),
      message: b(boxErrors[key] as BoxErrorKey),
    })),
    ...productKeys
      .filter((key) => !key.startsWith('az.'))
      .map((key) => ({
        fieldId: boxFieldId(key),
        message: productMessage(errors[key] as ProductErrorKey, key.split('.')[1] as LocaleField),
      })),
  ];

  async function submit(event?: FormEvent): Promise<boolean> {
    event?.preventDefault();
    if (busy || submitting.current || !canWrite) return false;
    setFailure(null);
    setNote(null);
    const found = validateBox(draft);
    setErrors(found.product);
    setBoxErrors(found.box);
    if (Object.keys(found.product).length + Object.keys(found.box).length > 0) {
      setSummaryKey((k) => k + 1);
      return false;
    }
    let body = null;
    if (baseline !== null && target !== null) {
      const mine = patchBoxBody(draft, baseline);
      body =
        mine === null
          ? null
          : target === baseline
            ? mine
            : keepStillNeeded(mine, patchBoxBody(draft, target));
      if (body === null) {
        setNote(t('unchanged'));
        return false;
      }
    }
    submitting.current = true;
    setBusy(true);
    const result = await stepUp(() =>
      baseline === null || target === null || body === null
        ? createGiftBox(createBoxBody(draft))
        : patchGiftBox(target.id, target.version, body),
    );
    setBusy(false);
    submitting.current = false;
    if (result.ok) {
      if (baseline === null) {
        setCreated(true);
        router.push(`${LIST_PATH}/${result.data.id}?created=1`);
        return true;
      }
      setBaseline(result.data);
      setTarget(result.data);
      setDraft(draftFromBox(result.data));
      setConflict(null);
      setErrors({});
      setBoxErrors({});
      setNote(t('saved'));
      return true;
    }
    if (failureKind(result) === 'version' && target !== null) {
      const fresh = await getGiftBox(target.id);
      if (fresh.ok) {
        setConflict(fresh.data);
        setTarget(fresh.data);
      } else setFailure(fresh);
      return false;
    }
    const server = serverErrors(result, draft, baseline);
    if (Object.keys(server.product).length + Object.keys(server.box).length > 0) {
      setErrors(server.product);
      setBoxErrors(server.box);
      setSummaryKey((k) => k + 1);
      return false;
    }
    setFailure(result);
    return false;
  }

  function showServerVersion() {
    if (conflict === null) return;
    setBaseline(conflict);
    setDraft(draftFromBox(conflict));
    setConflict(null);
  }

  async function reloadBox() {
    const current = latest.current;
    if (current === null) return;
    const fresh = await getGiftBox(current.id);
    if (!fresh.ok) {
      setFailure(fresh);
      return;
    }
    setBaseline(fresh.data);
    setTarget(fresh.data);
    setConflict(null);
    if (!giftBoxDirty(draft, current)) setDraft(draftFromBox(fresh.data));
  }

  const forbidden = failure !== null && failureKind(failure) === 'forbidden';
  const categoryOptions = categories ? parentOptions(categories, null) : [];
  const primaryError = errors.primaryCategoryId;
  const sections = [
    ['sec-info', t('sectionInfo')],
    ['sec-sales', t('sectionSales')],
    ['sec-packaging', t('sectionPackaging')],
    ['sec-components', t('sectionComponents')],
    ['sec-media', t('sectionMedia')],
    ...(creating ? [] : ([['sec-status', t('sectionStatus')]] as const)),
  ] as const;
  const idleHint = (id: string) => (errors[id] ? `${id}-error` : undefined);

  return (
    <section className={styles.page} aria-labelledby="box-title">
      {canWrite && (
        <a href="#box-save" className={`${styles.button} ${local.skipLink}`}>
          {t('skipToSave')}
        </a>
      )}
      <div className={styles.header}>
        <div className={local.titleRow}>
          <h1
            ref={heading}
            tabIndex={-1}
            id="box-title"
            className={`${styles.title} ${styles.focusTarget}`}
          >
            {creating ? t('createTitle') : name}
          </h1>
          {baseline && <span className={styles.chip}>{t(STATUS_KEY[baseline.status])}</span>}
        </div>
        <Link
          href={LIST_PATH}
          className={styles.button}
          onClick={(ev) => {
            if (dirty) {
              ev.preventDefault();
              guard.requestClose();
            }
          }}
        >
          {t('back')}
        </Link>
      </div>

      <div className={local.editorLayout}>
        <nav aria-label={t('sectionsNav')} className={local.sectionNav}>
          <ul>
            {sections.map(([anchor, label]) => (
              <li key={anchor}>
                <a href={`#${anchor}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <form
          className={`${styles.dialogBody} ${local.formColumn} ${local.editorForm}`}
          onSubmit={submit}
          noValidate
        >
          {readOnly && <p className={styles.notice}>{t('readOnly')}</p>}
          {conflict && (
            <ConflictBanner
              message={t('conflictForm')}
              onApply={() => {
                setConflict(null);
                void submit();
              }}
              onShowServer={showServerVersion}
            />
          )}
          <ErrorSummary errors={summary} focusKey={summaryKey} />

          <section id="sec-info" className={local.section} aria-labelledby="sec-info-title">
            <h2 id="sec-info-title" className={styles.sectionTitle}>
              {t('sectionInfo')}
            </h2>
            <LocaleFields
              idPrefix="box"
              fields={INFO_FIELDS}
              limits={PRODUCT_LIMITS}
              az={draft.az}
              en={draft.en}
              enExists={baseline?.translations.en != null}
              enRemoved={draft.enRemoved}
              disabled={readOnly}
              lockedAz={published ? ['slug'] : undefined}
              errors={localeFieldErrors(errors, productMessage)}
              onChange={setText}
              onRemoveEn={() => change({ ...draft, enRemoved: true })}
              onUndoRemoveEn={() => change({ ...draft, enRemoved: false })}
            />
            {published ? (
              <p className={styles.hint}>{p('slugLocked')}</p>
            ) : (
              creating && <p className={styles.hint}>{p('slugHint')}</p>
            )}
          </section>

          <section id="sec-sales" className={local.section} aria-labelledby="sec-sales-title">
            <h2 id="sec-sales-title" className={styles.sectionTitle}>
              {t('sectionSales')}
            </h2>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="box-sku">
                {t('skuLabel')}
              </label>
              <input
                id="box-sku"
                type="text"
                className={styles.input}
                value={draft.sku}
                disabled={readOnly}
                maxLength={40}
                autoComplete="off"
                aria-invalid={boxErrors.sku ? true : undefined}
                aria-describedby={boxErrors.sku ? 'box-sku-error' : 'box-sku-hint'}
                onChange={(ev) => change({ ...draft, sku: ev.target.value })}
              />
              <span id="box-sku-hint" className={styles.hint}>
                {t('skuHint')}
              </span>
              {boxErrors.sku && (
                <span id="box-sku-error" className={styles.error}>
                  {boxText('sku')}
                </span>
              )}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="box-price">
                {t('priceLabel')}
              </label>
              <input
                id="box-price"
                type="text"
                inputMode="decimal"
                className={styles.input}
                value={draft.price}
                disabled={readOnly}
                autoComplete="off"
                aria-invalid={boxErrors.price ? true : undefined}
                aria-describedby={boxErrors.price ? 'box-price-error' : undefined}
                onChange={(ev) => change({ ...draft, price: ev.target.value })}
              />
              {boxErrors.price && (
                <span id="box-price-error" className={styles.error}>
                  {boxText('price')}
                </span>
              )}
            </div>
            {categoriesFailure && (
              <ErrorState failure={categoriesFailure} onRetry={onRetryCategories} />
            )}
            {categories !== null && (
              <div className={styles.field}>
                <label className={styles.label} htmlFor="box-primary">
                  {p('primaryCategory')}
                </label>
                <select
                  id="box-primary"
                  className={`${styles.select} ${styles.treeSelect}`}
                  value={draft.primaryCategoryId}
                  disabled={readOnly}
                  aria-invalid={primaryError ? true : undefined}
                  aria-describedby={idleHint('primaryCategoryId')}
                  onChange={(ev) => change(withPrimary(draft, ev.target.value) as GiftBoxDraft)}
                >
                  <option value="">{p('primaryNone')}</option>
                  {categoryOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {`${'— '.repeat(o.depth)}${o.name}`}
                    </option>
                  ))}
                </select>
                {primaryError && (
                  <span id="primaryCategoryId-error" className={styles.error}>
                    {e(primaryError)}
                  </span>
                )}
              </div>
            )}
            {baseline && (
              <p className={styles.hint}>
                {t('availableUnits')}
                {': '}
                <strong>{baseline.availableUnits ?? t('availableNone')}</strong>
              </p>
            )}
          </section>

          <section
            id="sec-packaging"
            className={local.section}
            aria-labelledby="sec-packaging-title"
          >
            <h2 id="sec-packaging-title" className={styles.sectionTitle}>
              {t('sectionPackaging')}
            </h2>
            {packagingFailure && (
              <ErrorState failure={packagingFailure} onRetry={onRetryPackaging} />
            )}
            {packaging !== null && (
              <div className={styles.field}>
                <label className={styles.label} htmlFor="box-packaging">
                  {t('packagingLabel')}
                </label>
                <select
                  id="box-packaging"
                  className={styles.select}
                  value={draft.packagingOptionId}
                  disabled={readOnly}
                  aria-invalid={boxErrors.packagingOptionId ? true : undefined}
                  aria-describedby={
                    boxErrors.packagingOptionId ? 'box-packaging-error' : 'box-packaging-hint'
                  }
                  onChange={(ev) => change({ ...draft, packagingOptionId: ev.target.value })}
                >
                  <option value="">{t('packagingNone')}</option>
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {t('packagingOption', {
                        name: packagingName(item),
                        slots: item.capacitySlots,
                      })}
                      {item.status === 'active' ? '' : ` (${t('packagingInactive')})`}
                    </option>
                  ))}
                </select>
                <span id="box-packaging-hint" className={styles.hint}>
                  {choices.length === 0 ? t('packagingEmpty') : t('packagingHint')}
                </span>
                {boxErrors.packagingOptionId && (
                  <span id="box-packaging-error" className={styles.error}>
                    {boxText('packagingOptionId')}
                  </span>
                )}
              </div>
            )}
          </section>

          <section
            id="sec-components"
            className={local.section}
            aria-labelledby="box-components-title"
          >
            <h2 id="box-components-title" tabIndex={-1} className={styles.sectionTitle}>
              {t('sectionComponents')}
            </h2>
            <ComponentsEditor
              components={draft.components}
              capacity={chosen?.capacitySlots ?? null}
              disabled={readOnly}
              errors={boxErrors}
              errorText={boxText}
              onChange={(components) => {
                change({ ...draft, components });
                // A corrected quantity drops its error at once instead of waiting for the next save.
                setBoxErrors((prev) =>
                  Object.fromEntries(
                    Object.entries(prev).filter(([key]) => {
                      if (!key.startsWith('qty:')) return true;
                      const row = components.find((c) => `qty:${c.variantId}` === key);
                      return row !== undefined && parseQuantity(row.quantity) === null;
                    }),
                  ),
                );
              }}
            />
          </section>

          <section id="sec-media" className={local.section} aria-labelledby="sec-media-title">
            <h2 id="sec-media-title" className={styles.sectionTitle}>
              {t('sectionMedia')}
            </h2>
            <MediaSection
              ids={draft.media}
              canWrite={canWrite}
              onChange={(media) => change({ ...draft, media })}
              onUploaded={(mid) => setUploaded((u) => [...u, mid])}
            />
          </section>

          {note && (
            <p role="status" className={styles.hint}>
              {note}
            </p>
          )}
          {failure && (
            <p role="alert" className={styles.error}>
              {forbidden ? c('forbidden') : <FailureText failure={failure} />}
            </p>
          )}
          {busy && (
            <p role="status" className={styles.srOnly}>
              {t('saving')}
            </p>
          )}

          {canWrite && (
            <div className={local.stickyBar}>
              {creating && (
                <button type="button" className={styles.button} onClick={guard.requestClose}>
                  {c('cancel')}
                </button>
              )}
              <button
                id="box-save"
                type="submit"
                className={`${styles.button} ${styles.primary}`}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {c('save')}
              </button>
              {!creating && (
                <a href="#sec-status" className={`${styles.button} ${local.statusMenu}`}>
                  {t('statusMenu')}
                </a>
              )}
            </div>
          )}
        </form>

        {baseline && (
          <div className={local.sidePanel}>
            <GiftBoxStatusBlock
              box={baseline}
              name={name}
              dirty={dirty}
              canPublish={canPublish}
              canWrite={canWrite}
              onReload={reloadBox}
              onDeleted={() => router.push(`${LIST_PATH}?deleted=1`)}
            />
            <section className={local.section} aria-labelledby="box-facts-title">
              <h2 id="box-facts-title" className={styles.sectionTitle}>
                {t('sectionFacts')}
              </h2>
              <dl className={`${styles.defs} ${styles.defsStack}`}>
                <dt>{t('createdAt')}</dt>
                <dd>{formatDateTime(baseline.createdAt)}</dd>
                <dt>{t('updatedAt')}</dt>
                <dd>{formatDateTime(baseline.updatedAt)}</dd>
              </dl>
            </section>
          </div>
        )}
      </div>

      <UnsavedDialog
        open={guard.confirming}
        busy={busy}
        onSave={() => {
          guard.stay();
          void submit();
        }}
        onDiscard={guard.discard}
        onStay={guard.stay}
        warning={unlinked ? m('unlinked') : undefined}
      />
    </section>
  );
}
