'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import type { ProductDto } from '@/contracts/catalog-products';
import type { BrandDto, CategoryDto } from '@/contracts/catalog-taxonomy';
import { failureKind, type AdminFailure } from '../admin-api';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import { ATTRIBUTES_PATH, type AttributesPage } from './attributes-api';
import { AttributeValuesSection, sortedAttributes } from './AttributeValuesSection';
import { BRANDS_PATH, type BrandsPage } from './brands-api';
import { CATEGORIES_PATH, type CategoriesPage } from './categories-api';
import { ConflictBanner } from './ConflictBanner';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { ProductStatusBlock } from './ProductStatusBlock';
import { MediaSection } from './MediaSection';
import { LocaleFields, type Locale, type LocaleField } from './LocaleFields';
import { formatPriceRange } from './money';
import { ProductClassificationFields } from './ProductClassificationFields';
import { getProduct, patchProduct, PRODUCTS_PATH } from './products-api';
import { VariantsSection } from './VariantsSection';
import {
  PRODUCT_LIMITS,
  PRODUCT_LOCALE_FIELDS,
  draftFromProduct,
  errorFieldId,
  keepStillNeeded,
  liftsRestriction,
  localeFieldErrors,
  orderedErrorKeys,
  patchBody,
  productDirty,
  savedAttrDraft,
  serverFieldErrors,
  validateProduct,
  type AttrDraft,
  type ProductDraft,
  type ProductErrorKey,
  type ProductErrors,
} from './product-form';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import styles from '../Admin.module.css';
import local from './Products.module.css';

const LIST_PATH = '/admin/mehsullar';
const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

const sameAttr = (a: AttrDraft, b: AttrDraft) =>
  JSON.stringify({ ...a, optionIds: [...a.optionIds].sort() }) ===
  JSON.stringify({ ...b, optionIds: [...b.optionIds].sort() });

/** Product editor page (`/admin/mehsullar/{id}`): loads the aggregate and its lookup lists. */
export function ProductEditor({
  id,
  canWrite,
  canReadInventory = false,
  canAdjust = false,
  canPublish = false,
}: {
  id: string;
  canWrite: boolean;
  canReadInventory?: boolean;
  canAdjust?: boolean;
  canPublish?: boolean;
}) {
  const t = useTranslations('admin.catalog.products');
  const product = useAdminQuery<ProductDto>(`${PRODUCTS_PATH}/${id}`);
  const categories = useAdminQuery<CategoriesPage>(CATEGORIES_PATH);
  const brands = useAdminQuery<BrandsPage>(BRANDS_PATH);
  const attributes = useAdminQuery<AttributesPage>(ATTRIBUTES_PATH);

  const result = product.result;
  if (
    result === null ||
    categories.result === null ||
    brands.result === null ||
    attributes.result === null
  ) {
    return (
      <section className={styles.page} aria-busy="true" aria-labelledby="product-title">
        <h1 id="product-title" className={styles.title}>
          {t('loadingTitle')}
        </h1>
        <LoadingRows rows={8} />
      </section>
    );
  }
  if (!result.ok) {
    return (
      <section className={styles.page} aria-labelledby="product-title">
        <h1 id="product-title" className={styles.title}>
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
          <ErrorState failure={result} onRetry={product.reload} />
        )}
      </section>
    );
  }

  return (
    <ProductForm
      key={result.data.id}
      initial={result.data}
      canWrite={canWrite}
      canReadInventory={canReadInventory}
      canAdjust={canAdjust}
      canPublish={canPublish}
      categories={categories.result.ok ? categories.result.data.items : null}
      categoriesFailure={categories.result.ok ? null : categories.result}
      brands={brands.result.ok ? brands.result.data.items : null}
      brandsFailure={brands.result.ok ? null : brands.result}
      attributes={attributes.result.ok ? attributes.result.data.items : null}
      attributesFailure={attributes.result.ok ? null : attributes.result}
      onRetryCategories={categories.reload}
      onRetryBrands={brands.reload}
      onRetryAttributes={attributes.reload}
    />
  );
}

function ProductForm({
  initial,
  canWrite,
  canReadInventory,
  canAdjust,
  canPublish,
  categories,
  categoriesFailure,
  brands,
  brandsFailure,
  attributes,
  attributesFailure,
  onRetryCategories,
  onRetryBrands,
  onRetryAttributes,
}: {
  initial: ProductDto;
  canWrite: boolean;
  canReadInventory: boolean;
  canAdjust: boolean;
  canPublish: boolean;
  categories: readonly CategoryDto[] | null;
  categoriesFailure: AdminFailure | null;
  brands: readonly BrandDto[] | null;
  brandsFailure: AdminFailure | null;
  attributes: readonly AttributeDto[] | null;
  attributesFailure: AdminFailure | null;
  onRetryCategories: () => void;
  onRetryBrands: () => void;
  onRetryAttributes: () => void;
}) {
  const t = useTranslations('admin.catalog.products');
  const e = useTranslations('admin.catalog.products.errors');
  const c = useTranslations('admin.common');
  const m = useTranslations('admin.catalog.unsaved');
  const router = useRouter();
  const params = useSearchParams();
  const stepUp = useStepUp();

  // `baseline` is what the owner opened; `target` is the version the next PATCH is checked against
  // (it moves to the server copy after a 412 so "apply my changes" resends only real differences).
  const [baseline, setBaseline] = useState(initial);
  const [target, setTarget] = useState(initial);
  const [draft, setDraft] = useState<ProductDraft>(() => draftFromProduct(initial));
  const [errors, setErrors] = useState<ProductErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [conflict, setConflict] = useState<ProductDto | null>(null);
  const [note, setNote] = useState<string | null>(
    params.get('created') === '1' ? t('createdNote') : null,
  );
  const [liftDenied, setLiftDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState<string[]>([]);
  const submitting = useRef(false);
  const latest = useRef({ baseline, target });
  useEffect(() => {
    latest.current = { baseline, target };
  });

  const attributeList = attributes ?? [];
  const readOnly = !canWrite;
  const dirty = canWrite && productDirty(draft, baseline);
  const guard = useUnsavedGuard(dirty, () => router.push(LIST_PATH));
  const savedMedia = new Set(baseline.media.map((m) => m.mediaId));
  const unlinked = uploaded.some((id) => !savedMedia.has(id));

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // After create the h1 takes focus so the status note is read in context; then the flag leaves the URL.
    if (params.get('created') !== '1') return;
    heading.current?.focus();
    window.history.replaceState(null, '', window.location.pathname);
  }, [params]);

  const published = baseline.status === 'published';
  const risky = canWrite && categories !== null && liftsRestriction(draft, baseline, categories);
  const name = baseline.translations.az?.name ?? baseline.translations.en?.name ?? t('unnamed');

  const message = (key: ProductErrorKey, field?: LocaleField) =>
    e(key, { max: PRODUCT_LIMITS[field ?? 'name'] });

  function change(next: ProductDraft) {
    setDraft(next);
    setNote(null);
    setFailure(null);
  }
  function setText(locale: Locale, field: LocaleField, value: string) {
    setDraft((d) => ({ ...d, [locale]: { ...d[locale], [field]: value } }));
    setNote(null);
    setFailure(null);
  }
  const attrValue = (attributeId: string) =>
    draft.attributes[attributeId] ?? savedAttrDraft(baseline, attributeId);
  function setAttr(attribute: AttributeDto, next: AttrDraft) {
    setDraft((d) => {
      const attributesDraft = { ...d.attributes };
      if (sameAttr(next, savedAttrDraft(baseline, attribute.id)))
        delete attributesDraft[attribute.id];
      else attributesDraft[attribute.id] = next;
      return { ...d, attributes: attributesDraft };
    });
    setNote(null);
    setFailure(null);
  }

  const summary: SummaryError[] = orderedErrorKeys(errors).map((key) => ({
    fieldId: errorFieldId(key),
    message: message(errors[key] as ProductErrorKey, key.split('.')[1] as LocaleField),
  }));

  async function submit(event?: FormEvent): Promise<boolean> {
    event?.preventDefault();
    if (busy || submitting.current || !canWrite) return false;
    setFailure(null);
    setLiftDenied(false);
    setLiftDenied(false);
    setNote(null);
    const found = validateProduct(draft, attributeList, baseline);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setSummaryKey((k) => k + 1);
      return false;
    }
    const mine = patchBody(draft, baseline, attributeList);
    // After a 412 only what still differs on the reloaded copy is resent.
    const body =
      mine === null
        ? null
        : target === baseline
          ? mine
          : keepStillNeeded(mine, patchBody(draft, target, attributeList));
    if (body === null) {
      setNote(t('unchanged'));
      return false;
    }
    submitting.current = true;
    setBusy(true);
    const lifting = risky;
    const result = await stepUp(() => patchProduct(target.id, target.version, body));
    setBusy(false);
    submitting.current = false;
    if (result.ok) {
      setBaseline(result.data);
      setTarget(result.data);
      setDraft(draftFromProduct(result.data));
      setConflict(null);
      setErrors({});
      setNote(t('saved'));
      return true;
    }
    if (failureKind(result) === 'version') {
      const fresh = await getProduct(target.id);
      if (fresh.ok) {
        setConflict(fresh.data);
        setTarget(fresh.data);
        return false;
      }
      setFailure(fresh);
      return false;
    }
    const server = serverFieldErrors(result, draft, baseline, attributeList);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return false;
    }
    setLiftDenied(failureKind(result) === 'forbidden' && lifting);
    setFailure(result);
    return false;
  }

  function showServerVersion() {
    if (conflict === null) return;
    setBaseline(conflict);
    setDraft(draftFromProduct(conflict));
    setConflict(null);
  }

  /** Variant writes change the product version and variant set; only those parts are taken over. */
  async function refreshVariants() {
    const fresh = await getProduct(latest.current.baseline.id);
    if (!fresh.ok) return;
    const merge = (p: ProductDto): ProductDto => ({
      ...p,
      version: fresh.data.version,
      variants: fresh.data.variants,
      updatedAt: fresh.data.updatedAt,
    });
    const { baseline: b, target: tg } = latest.current;
    const next = merge(b);
    setBaseline(next);
    setTarget(tg === b ? next : merge(tg));
  }

  /** Takes a lifecycle response (status, version, publishedAt) as the saved copy; typed edits stay. */
  function adopt(next: ProductDto) {
    setBaseline(next);
    setTarget(next);
    setConflict(null);
    if (!dirty) setDraft(draftFromProduct(next));
  }
  async function reloadProduct() {
    const fresh = await getProduct(latest.current.baseline.id);
    if (fresh.ok) adopt(fresh.data);
    else setFailure(fresh);
  }

  const serverSet = (pick: (p: ProductDto) => string) =>
    conflict !== null && pick(conflict) !== pick(baseline);
  const categoriesChanged = serverSet(
    (p) => [...p.categoryIds].sort().join() + p.primaryCategoryId,
  );
  const attributesChanged = serverSet((p) => JSON.stringify(p.attributeValues));
  const nameOnServer =
    conflict !== null && conflict.translations.az?.name !== baseline.translations.az?.name
      ? (conflict.translations.az?.name ?? '')
      : null;

  const yesNo = (value: boolean) => (value ? t('yes') : t('no'));
  const forbidden = failure !== null && failureKind(failure) === 'forbidden';
  const sections = [
    ['sec-info', t('sectionInfo')],
    ['sec-classification', t('sectionClassification')],
    ['sec-attributes', t('sectionAttributes')],
    ['sec-media', t('sectionMedia')],
    ['sec-variants', t('sectionVariants')],
    ['sec-status', t('sectionStatus')],
    ['sec-effective', t('sectionEffective')],
  ] as const;

  return (
    <section className={styles.page} aria-labelledby="product-title">
      {canWrite && (
        <a href="#prod-save" className={`${styles.button} ${local.skipLink}`}>
          {t('skipToSave')}
        </a>
      )}
      <div className={styles.header}>
        <div className={local.titleRow}>
          <h1
            ref={heading}
            tabIndex={-1}
            id="product-title"
            className={`${styles.title} ${styles.focusTarget}`}
          >
            {name}
          </h1>
          <span className={styles.chip}>{t(STATUS_KEY[baseline.status])}</span>
          {baseline.kind === 'gift_box' && <span className={styles.chip}>{t('giftBox')}</span>}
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
              idPrefix="prod"
              fields={PRODUCT_LOCALE_FIELDS}
              limits={PRODUCT_LIMITS}
              az={draft.az}
              en={draft.en}
              enExists={baseline.translations.en !== null}
              enRemoved={draft.enRemoved}
              disabled={readOnly}
              lockedAz={published ? ['slug'] : undefined}
              errors={localeFieldErrors(errors, message)}
              onChange={setText}
              onRemoveEn={() => change({ ...draft, enRemoved: true })}
              onUndoRemoveEn={() => change({ ...draft, enRemoved: false })}
            />
            {published && <p className={styles.hint}>{t('slugLocked')}</p>}
            {nameOnServer !== null && (
              <span className={styles.hint}>{t('serverChanged', { value: nameOnServer })}</span>
            )}
          </section>

          <section
            id="sec-classification"
            className={local.section}
            aria-labelledby="sec-classification-title"
          >
            <h2 id="sec-classification-title" className={styles.sectionTitle}>
              {t('sectionClassification')}
            </h2>
            {categoriesFailure && (
              <ErrorState failure={categoriesFailure} onRetry={onRetryCategories} />
            )}
            {brandsFailure && <ErrorState failure={brandsFailure} onRetry={onRetryBrands} />}
            <ProductClassificationFields
              draft={draft}
              categories={categories}
              brands={brands}
              errors={errors}
              disabled={readOnly}
              serverChangedCategories={categoriesChanged}
              onChange={change}
            />
            {risky && <p className={styles.notice}>{t('liftNotice')}</p>}
          </section>

          <section
            id="sec-attributes"
            className={local.section}
            aria-labelledby="prod-attributes-title"
          >
            <h2 id="prod-attributes-title" tabIndex={-1} className={styles.sectionTitle}>
              {t('sectionAttributes')}
            </h2>
            {attributes === null && attributesFailure ? (
              <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
                <p>{t('attributesFailed')}</p>
                <button type="button" className={styles.button} onClick={onRetryAttributes}>
                  {c('retry')}
                </button>
              </div>
            ) : (
              <AttributeValuesSection
                attributes={sortedAttributes(attributeList)}
                value={attrValue}
                errors={errors}
                disabled={readOnly}
                serverChanged={attributesChanged}
                onChange={setAttr}
              />
            )}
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

          <section id="sec-variants" className={local.section} aria-labelledby="sec-variants-title">
            <h2 id="sec-variants-title" className={styles.sectionTitle}>
              {t('sectionVariants')}
            </h2>
            <VariantsSection
              product={baseline}
              attributes={attributeList}
              canWrite={canWrite}
              canReadInventory={canReadInventory}
              canAdjust={canAdjust}
              onChanged={refreshVariants}
            />
          </section>

          {note && (
            <p role="status" className={styles.hint}>
              {note}
            </p>
          )}
          {failure && (
            <p role="alert" className={styles.error}>
              {liftDenied ? (
                t('liftForbidden')
              ) : forbidden ? (
                c('forbidden')
              ) : (
                <FailureText failure={failure} />
              )}
            </p>
          )}
          {busy && (
            <p role="status" className={styles.srOnly}>
              {t('saving')}
            </p>
          )}

          {canWrite && (
            <div className={local.stickyBar}>
              <button
                id="prod-save"
                type="submit"
                className={`${styles.button} ${styles.primary}`}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {c('save')}
              </button>
              <a href="#sec-status" className={`${styles.button} ${local.statusMenu}`}>
                {t('statusMenu')}
              </a>
            </div>
          )}
        </form>

        <div className={local.sidePanel}>
          <ProductStatusBlock
            product={baseline}
            name={name}
            dirty={dirty}
            canPublish={canPublish}
            canWrite={canWrite}
            saveFirst={submit}
            onUpdated={adopt}
            onReload={reloadProduct}
            onDeleted={() => router.push(`${LIST_PATH}?deleted=1`)}
          />
          <section
            id="sec-effective"
            className={local.section}
            aria-labelledby="sec-effective-title"
          >
            <h2 id="sec-effective-title" className={styles.sectionTitle}>
              {t('sectionEffective')}
            </h2>
            <dl className={`${styles.defs} ${styles.defsStack}`}>
              <dt>{t('effRestricted')}</dt>
              <dd>{yesNo(baseline.effective.isRestricted)}</dd>
              <dt>{t('effSales')}</dt>
              <dd>{yesNo(baseline.effective.salesEnabled)}</dd>
              <dt>{t('effPrice')}</dt>
              <dd>{formatPriceRange(baseline.priceFromMinor, baseline.priceToMinor)}</dd>
              <dt>{t('effPublishedAt')}</dt>
              <dd>{baseline.publishedAt ? formatDateTime(baseline.publishedAt) : '-'}</dd>
              <dt>{t('createdAt')}</dt>
              <dd>{formatDateTime(baseline.createdAt)}</dd>
              <dt>{t('updatedAt')}</dt>
              <dd>{formatDateTime(baseline.updatedAt)}</dd>
            </dl>
            <p className={styles.hint}>{t('effHint')}</p>
          </section>
        </div>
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
