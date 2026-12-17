'use client';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { failureKind, problemSlug, type AdminFailure, type AdminResult } from '../admin-api';
import { FailureText } from '../admin-states';
import type { useStepUp } from '../StepUp';
import { CUSTOMERS_PATH } from './customers-view';
import styles from '../Admin.module.css';
import local from './Customers.module.css';

type Format = 'json' | 'csv';

interface Download {
  blob: Blob;
  filename: string;
}

/** The export is a file, not JSON, so it has its own fetch; failures map to the shared shape. */
async function fetchExport(format: Format): Promise<AdminResult<Download>> {
  try {
    const response = await fetch(`${CUSTOMERS_PATH}/export?format=${format}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (response.ok) {
      const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
      return {
        ok: true,
        status: response.status,
        data: { blob: await response.blob(), filename: name?.[1] ?? `customers.${format}` },
      };
    }
    const problem = (await response.json().catch(() => null)) as { type?: unknown } | null;
    const seconds = Number(response.headers.get('retry-after'));
    return {
      ok: false,
      status: response.status,
      slug: problemSlug(problem?.type),
      fields: {},
      ...(Number.isFinite(seconds) && seconds > 0 ? { retryAfter: seconds } : {}),
    };
  } catch {
    return { ok: false, status: 0, slug: 'network', fields: {} };
  }
}

/** Format choice and download. A 401 `two-factor-required` asks for a code and retries once. */
export function ExportControl({ run }: { run: ReturnType<typeof useStepUp> }) {
  const t = useTranslations('admin.customers');
  const uid = useId();
  const [format, setFormat] = useState<Format>('json');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [done, setDone] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setDone(false);
    const result = await run(() => fetchExport(format));
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    const url = URL.createObjectURL(result.data.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = result.data.filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setDone(true);
  }

  return (
    <div className={local.panel}>
      <h2>{t('exportTitle')}</h2>
      <p className={local.muted}>{t('exportHint')}</p>
      <div className={local.exportBar}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-format`}>
            {t('exportFormat')}
          </label>
          <select
            id={`${uid}-format`}
            className={styles.select}
            value={format}
            onChange={(e) => setFormat(e.target.value === 'csv' ? 'csv' : 'json')}
          >
            <option value="json">{'JSON'}</option>
            <option value="csv">{'CSV'}</option>
          </select>
        </div>
        <button
          type="button"
          className={styles.button}
          aria-disabled={busy}
          onClick={() => void download()}
        >
          {busy ? t('exporting') : t('exportAction')}
        </button>
      </div>
      {failure && (
        <p role="alert" className={styles.error}>
          {failureKind(failure) === 'twoFactor' ? (
            t('exportStepUp')
          ) : (
            <FailureText failure={failure} />
          )}
        </p>
      )}
      {done && (
        <p role="status" className={local.muted}>
          {t('exportDone')}
        </p>
      )}
    </div>
  );
}
