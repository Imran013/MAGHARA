import { Fragment, type ReactNode } from 'react';
import { isSafeHref, type MdBlock, type MdInline } from '@/contracts/content';
import styles from './Markdown.module.css';

const safe = (href: string) => isSafeHref(href) || /^(mailto:|tel:)[^\s\\]{1,200}$/i.test(href);

function Inline({ nodes }: { nodes: readonly MdInline[] }): ReactNode {
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'text':
        return <Fragment key={i}>{n.text}</Fragment>;
      case 'code':
        return <code key={i}>{n.text}</code>;
      case 'strong':
        return (
          <strong key={i}>
            <Inline nodes={n.children} />
          </strong>
        );
      case 'em':
        return (
          <em key={i}>
            <Inline nodes={n.children} />
          </em>
        );
      case 'break':
        return <br key={i} />;
      case 'link': {
        const kids = <Inline nodes={n.children} />;
        // Re-check the target on render: the AST is data, never trusted to be safe.
        if (!safe(n.href)) return <Fragment key={i}>{kids}</Fragment>;
        const external = /^https:/i.test(n.href);
        return (
          <a
            key={i}
            href={n.href}
            className="mg-link"
            {...(external ? { rel: 'noopener noreferrer' } : {})}
          >
            {kids}
          </a>
        );
      }
    }
  });
}

function Blocks({ nodes, depth }: { nodes: readonly MdBlock[]; depth: number }): ReactNode {
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'paragraph':
        return (
          <p key={i}>
            <Inline nodes={n.children} />
          </p>
        );
      case 'heading': {
        // The page title is the h1; body headings start at h2.
        const level = Math.min(6, Math.max(2, n.level + depth)) as 2 | 3 | 4 | 5 | 6;
        const H = `h${level}` as const;
        return (
          <H key={i}>
            <Inline nodes={n.children} />
          </H>
        );
      }
      case 'list': {
        const L = n.ordered ? 'ol' : 'ul';
        return (
          <L key={i}>
            {n.items.map((item, j) => (
              <li key={j}>
                <Inline nodes={item} />
              </li>
            ))}
          </L>
        );
      }
      case 'blockquote':
        return (
          <blockquote key={i}>
            <Blocks nodes={n.children} depth={depth} />
          </blockquote>
        );
      case 'code':
        return (
          <pre key={i} tabIndex={0}>
            <code>{n.text}</code>
          </pre>
        );
      case 'rule':
        return <hr key={i} />;
    }
  });
}

/**
 * Renders the server-built Markdown AST as React elements. Text is React-escaped; there is no raw
 * HTML path and every link target is re-validated. Heading levels are shifted so the body never
 * contains an h1 (the page owns it): `depth` 0 maps h1->h2, 1 maps h1->h3.
 */
export function Markdown({ nodes, depth = 0 }: { nodes: readonly MdBlock[]; depth?: 0 | 1 }) {
  return (
    <div className={styles.md}>
      <Blocks nodes={nodes} depth={depth + 1} />
    </div>
  );
}
