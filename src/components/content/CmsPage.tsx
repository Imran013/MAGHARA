import type { ReactNode } from 'react';
import type { PublicPageView } from '@/contracts/content';
import { Markdown } from './Markdown';
import styles from './CmsPage.module.css';

/** A published CMS page: title plus the Markdown body (rendered from the AST, never as HTML). */
export function CmsPageBody({ page, children }: { page: PublicPageView; children?: ReactNode }) {
  return (
    <article className={styles.page}>
      <h1>{page.title}</h1>
      <Markdown nodes={page.body} />
      {children}
    </article>
  );
}
