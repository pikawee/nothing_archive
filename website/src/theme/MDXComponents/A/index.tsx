import React, { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import { useAnchorTargetClassName } from '@docusaurus/theme-common';
import type { Props } from '@theme/MDXComponents/A';
import { TableCopyAllowedContext } from '../TableContext';

const SKIP_COPY_LABELS = new Set(['repo', 'source', 'github']);

function isPlainCopyableLink(href: string | undefined, children: ReactNode): boolean {
  if (!href || href.startsWith('#')) {
    return false;
  }
  if (Array.isArray(children)) {
    return children.every((child) => !(React.isValidElement(child) && (child.type === 'img' || child.type === 'svg')));
  }
  if (React.isValidElement(children) && (children.type === 'img' || children.type === 'svg')) {
    return false;
  }
  const text = React.Children.toArray(children)
    .map((child) => (React.isValidElement(child) ? '' : String(child)))
    .join('')
    .trim()
    .toLowerCase();
  if (SKIP_COPY_LABELS.has(text)) {
    return false;
  }
  return true;
}

export default function MDXA(props: Props): ReactNode {
  // MDX Footnotes have ids such as <a id="user-content-fn-1-953011" ...>
  const anchorTargetClassName = useAnchorTargetClassName(props.id);
  const allowTableCopy = useContext(TableCopyAllowedContext);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!allowTableCopy || !isPlainCopyableLink(props.href, props.children)) {
    return <Link {...props} className={clsx(anchorTargetClassName, props.className)} />;
  }

  const handleCopy = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const targetUrl = anchorRef.current?.href || props.href || '';
    if (!targetUrl || !navigator.clipboard?.writeText) return;
    navigator.clipboard
      .writeText(targetUrl)
      .then(() => {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch((err) => {
        console.error('Failed to copy link:', err);
      });
  };

  return (
    <span className="table-copy-wrapper">
      <Link
        {...props}
        ref={anchorRef}
        className={clsx(anchorTargetClassName, props.className)}
      />
      <button
        type="button"
        className={clsx('table-copy-btn', copied && 'copied')}
        title={copied ? 'Copied link' : 'Copy link'}
        aria-label={copied ? 'Copied link' : 'Copy link'}
        onClick={handleCopy}
      />
    </span>
  );
}
