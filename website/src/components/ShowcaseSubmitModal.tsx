import React, { useEffect, useMemo, useRef, useState } from 'react';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import { FaXmark, FaCopy, FaCheck, FaArrowUpRightFromSquare, FaTriangleExclamation } from 'react-icons/fa6';
import { ALL_SHOWCASE_ITEMS, CATEGORIES_BY_SOURCE, PLATFORM_FILTERS, type ShowcaseItem } from '../data/showcase-data';
import { useFocusTrap } from '../utils/useFocusTrap';
import styles from './ShowcaseSubmitModal.module.css';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'auto' | 'light' | 'dark';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

interface ShowcaseSubmitModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface DuplicateMatch {
  exact: ShowcaseItem | null;
  similarName: ShowcaseItem | null;
}

interface WorkerResponse {
  ok?: boolean;
  message?: string;
  error?: string;
}

type SubmitState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'success'; message: string }
  | { kind: 'error'; message: string };

const PLACEHOLDER_RE = /^(n\/?a|tbd|todo|none|null|test|testing|demo|sample|placeholder|app name|developer|desc|description|string)$/i;
const FORGE_HOSTS = new Set(['github.com', 'gitlab.com', 'codeberg.org']);
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function hasMeaningfulText(value: string, minAlnum: number): boolean {
  const cleaned = sanitizeCell(value);
  if (!cleaned || PLACEHOLDER_RE.test(cleaned)) return false;
  const alnum = cleaned.match(/[a-z0-9]/gi) || [];
  return alnum.length >= minAlnum;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    // Play Store apps share /store/apps/details and differ only by the id parameter.
    if (host === 'play.google.com' && path === '/store/apps/details') {
      const appId = parsed.searchParams.get('id')?.toLowerCase() || '';
      return appId ? `${host}${path}?id=${appId}` : '';
    }
    if (host === 'apps.apple.com') {
      const idMatch = path.match(/\/id(\d+)/);
      return idMatch ? `${host}/app/id${idMatch[1]}` : `${host}${path}`;
    }
    if (FORGE_HOSTS.has(host)) {
      const parts = path.split('/').filter(Boolean);
      if (parts.length >= 2) {
        const repo = parts[1].replace(/\.git$/, '');
        return `${host}/${parts[0]}/${repo}`;
      }
    }
    const cleanPath = path.replace(/\.git$/, '');
    return `${host}${cleanPath}`;
  } catch {
    return '';
  }
}

function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 400) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.') || IPV4_RE.test(host) || host.startsWith('[')) return false;
    if (
      host === 'localhost' ||
      host === 'example.com' ||
      host.endsWith('.example.com') ||
      host.endsWith('.local') ||
      host.endsWith('.invalid')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeCell(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').replace(/\|/g, '/').replace(/\[|\]/g, '').trim();
}

function sanitizeUrl(value: string): string {
  return value.trim().replace(/[\s()]/g, (ch) => encodeURIComponent(ch));
}

function findDuplicates(
  name: string,
  developer: string,
  primaryUrl: string,
  repoUrl: string,
): DuplicateMatch {
  const normName = normalizeName(name);
  const normDev = normalizeName(developer);
  const normPrimary = normalizeUrl(primaryUrl);
  const normRepo = normalizeUrl(repoUrl);

  let exact: ShowcaseItem | null = null;
  let similarName: ShowcaseItem | null = null;

  for (const item of ALL_SHOWCASE_ITEMS) {
    const itemUrls = [
      normalizeUrl(item.links.playStore || ''),
      normalizeUrl(item.links.appStore || ''),
      normalizeUrl(item.links.github || ''),
      normalizeUrl(item.links.website || ''),
    ].filter(Boolean);

    if ((normPrimary && itemUrls.includes(normPrimary)) || (normRepo && itemUrls.includes(normRepo))) {
      exact = item;
      break;
    }

    if (
      normName.length >= 2 &&
      normDev.length >= 2 &&
      normalizeName(item.title) === normName &&
      normalizeName(item.developer) === normDev
    ) {
      exact = item;
      break;
    }

    if (!similarName && normName.length >= 2 && normalizeName(item.title) === normName) {
      similarName = item;
    }
  }

  return { exact, similarName };
}

export default function ShowcaseSubmitModal({
  isOpen,
  onClose,
}: ShowcaseSubmitModalProps): React.JSX.Element | null {
  const { siteConfig } = useDocusaurusContext();
  const dialogRef = useRef<HTMLDivElement>(null);
  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);

  const rawEndpoint = siteConfig.customFields?.showcaseSubmitEndpoint;
  const rawSiteKey = siteConfig.customFields?.showcaseTurnstileSiteKey;
  const submitEndpoint = rawEndpoint ? String(rawEndpoint).trim() : '';
  const turnstileSiteKey = rawSiteKey ? String(rawSiteKey).trim() : '';
  const directSubmitEnabled = Boolean(submitEndpoint && turnstileSiteKey);

  const [source, setSource] = useState<'apps' | 'projects'>('apps');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [developer, setDeveloper] = useState('');
  const [category, setCategory] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [osSelection, setOsSelection] = useState<string[]>(['Android']);
  const [description, setDescription] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [copied, setCopied] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' });

  useEffect(() => {
    if (!isOpen || !directSubmitEnabled) return;
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !turnstileRef.current || !window.turnstile) return;
      if (widgetIdRef.current !== null) return;
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'auto',
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existing = document.querySelector('script[data-na-turnstile="true"]');
      if (existing) {
        existing.addEventListener('load', mountWidget, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.naTurnstile = 'true';
        script.addEventListener('load', mountWidget, { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current !== null && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
      setTurnstileToken('');
    };
  }, [isOpen, directSubmitEnabled, turnstileSiteKey]);

  const categories = useMemo(
    () => CATEGORIES_BY_SOURCE[source] || CATEGORIES_BY_SOURCE.all || [],
    [source],
  );

  const selectedCategoryObj = useMemo(
    () => categories.find((cat) => cat.label === category) ?? null,
    [categories, category],
  );

  const subCategories = useMemo(
    () => selectedCategoryObj?.subCategories ?? [],
    [selectedCategoryObj],
  );

  const toggleOs = (label: string) => {
    setOsSelection((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label],
    );
  };

  const duplicates = useMemo(
    () => findDuplicates(name, developer, url, repoUrl),
    [name, developer, url, repoUrl],
  );

  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (!hasMeaningfulText(name, 2)) errors.push('Name (not blank/placeholder)');
    if (!hasMeaningfulText(developer, 2)) errors.push('Developer');
    if (!isValidHttpUrl(url)) errors.push('valid public Primary URL (https://)');
    if (repoUrl.trim() && !isValidHttpUrl(repoUrl)) errors.push('valid public Repo URL (https://)');
    if (!category) errors.push('Category');
    if (subCategories.length > 0 && !subCategory) errors.push('Subcategory');
    if (osSelection.length === 0) errors.push('at least one platform');
    if (!hasMeaningfulText(description, 10)) errors.push('Description (10+ characters)');
    return errors;
  }, [name, developer, url, repoUrl, category, subCategories.length, subCategory, osSelection.length, description]);

  const canSubmit = validationErrors.length === 0 && !duplicates.exact;
  const canDirectSubmit = canSubmit && directSubmitEnabled && Boolean(turnstileToken) && submitState.kind !== 'submitting';

  const markdownRow = useMemo(() => {
    const safeName = sanitizeCell(name) || 'App Name';
    const safeUrl = isValidHttpUrl(url) ? sanitizeUrl(url) : 'https://example.com';
    const safeDev = sanitizeCell(developer) || 'Developer';
    const rawDesc = sanitizeCell(description) || 'Short description of the tool';
    const cleanDesc = rawDesc.replace(/[.!?]+$/, '');
    const osText = osSelection.length > 0 ? `. Available on ${osSelection.join(', ')}.` : '.';
    const repoSuffix = isValidHttpUrl(repoUrl) ? ` ([Repo](${sanitizeUrl(repoUrl)}))` : '';
    return `| [${safeName}](${safeUrl}) | ${safeDev} | ${cleanDesc}${osText}${repoSuffix} |`;
  }, [name, url, developer, description, osSelection, repoUrl]);

  const targetFile = source === 'apps' ? 'website/docs/apps.md' : 'website/docs/projects.md';
  const editUrl = `https://github.com/spike0en/nothing_archive/edit/main/${targetFile}`;

  const issueUrl = useMemo(() => {
    const title = `Showcase: Add ${sanitizeCell(name) || 'New Entry'}`;
    const body = [
      `Target: ${source}`,
      `File: ${targetFile}`,
      `Name: ${sanitizeCell(name)}`,
      `Developer: ${sanitizeCell(developer)}`,
      `URL: ${url.trim()}`,
      `Repo: ${repoUrl.trim() || 'N/A'}`,
      `Category: ${category || 'TBD'}`,
      `Subcategory: ${subCategory || 'None'}`,
      `Platforms: ${osSelection.join(', ') || 'TBD'}`,
      `Description: ${sanitizeCell(description)}`,
      '',
      'Proposed Markdown row:',
      '```markdown',
      markdownRow,
      '```',
    ].join('\n');
    return `https://github.com/spike0en/nothing_archive/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }, [source, targetFile, name, developer, url, repoUrl, category, subCategory, osSelection, description, markdownRow]);

  const handleCopy = async () => {
    if (!canSubmit || globalThis.navigator?.clipboard === undefined) return;
    try {
      await navigator.clipboard.writeText(markdownRow);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard writes can fail in restricted browser contexts.
    }
  };

  const handleDirectSubmit = async () => {
    if (!canDirectSubmit) return;
    setSubmitState({ kind: 'submitting' });
    try {
      const response = await fetch(submitEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source,
          name: name.trim(),
          developer: developer.trim(),
          url: url.trim(),
          repoUrl: repoUrl.trim(),
          category,
          subCategory,
          platforms: osSelection,
          description: description.trim(),
          hp: honeypot,
          turnstileToken,
        }),
      });
      // SAFETY: Worker endpoint always responds with a JSON WorkerResponse object.
      const data = (await response.json()) as WorkerResponse;
      if (response.ok && data.ok) {
        setSubmitState({
          kind: 'success',
          message: data.message || 'Submission queued. A review PR will open shortly.',
        });
        setName('');
        setUrl('');
        setRepoUrl('');
        setDescription('');
      } else {
        setSubmitState({
          kind: 'error',
          message: data.error || 'Submission failed. Retry or use the GitHub Issue button.',
        });
      }
    } catch {
      setSubmitState({
        kind: 'error',
        message: 'Network error while sending submission. Use the GitHub Issue button instead.',
      });
    } finally {
      if (widgetIdRef.current !== null && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
      }
      setTurnstileToken('');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="showcase-submit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <h2 id="showcase-submit-title" className={styles.title}>
            Submit to Community Showcase
          </h2>
          <button
            type="button"
            onClick={onClose}
            className={styles.closeBtn}
            aria-label="Close submission dialog"
          >
            <FaXmark size={15} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.typeRow} role="group" aria-label="Entry type">
            <button
              type="button"
              className={`${styles.typeBtn} ${source === 'apps' ? styles.typeBtnActive : ''}`}
              aria-pressed={source === 'apps'}
              onClick={() => {
                setSource('apps');
                setCategory('');
                setSubCategory('');
              }}
            >
              App
            </button>
            <button
              type="button"
              className={`${styles.typeBtn} ${source === 'projects' ? styles.typeBtnActive : ''}`}
              aria-pressed={source === 'projects'}
              onClick={() => {
                setSource('projects');
                setCategory('');
                setSubCategory('');
              }}
            >
              Project
            </button>
          </div>

          <div className={styles.grid}>
            <label className={styles.field}>
              <span>Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Glyph Glow" />
            </label>
            <label className={styles.field}>
              <span>Developer</span>
              <input value={developer} onChange={(e) => setDeveloper(e.target.value)} placeholder="DevName" />
            </label>
            <label className={styles.field}>
              <span>Primary URL</span>
              <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://play.google.com/..." />
            </label>
            <label className={styles.field}>
              <span>Source repo URL (optional)</span>
              <input type="url" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/..." />
            </label>
          </div>

          <div className={subCategories.length > 0 ? styles.grid : undefined}>
            <label className={styles.field}>
              <span>Category</span>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setSubCategory('');
                }}
              >
                <option value="">Select category</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.label}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </label>

            {subCategories.length > 0 && (
              <label className={styles.field}>
                <span>Subcategory</span>
                <select value={subCategory} onChange={(e) => setSubCategory(e.target.value)}>
                  <option value="">Select subcategory</option>
                  {subCategories.map((sub) => (
                    <option key={sub.id} value={sub.label}>
                      {sub.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className={styles.field}>
            <span>Supported platforms</span>
            <div className={styles.osRow}>
              {PLATFORM_FILTERS.map((pf) => {
                const active = osSelection.includes(pf.label);
                return (
                  <button
                    key={pf.id}
                    type="button"
                    className={`${styles.osChip} ${active ? styles.osChipActive : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleOs(pf.label)}
                  >
                    {pf.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className={styles.field}>
            <span>Short description</span>
            <textarea
              rows={2}
              maxLength={360}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Controls Glyph notifications from the desktop tray"
            />
          </label>

          <input
            type="text"
            name="company"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className={styles.honeypot}
          />

          {duplicates.exact && (
            <div className={styles.dupAlert} role="alert">
              <FaTriangleExclamation size={13} aria-hidden="true" />
              <span>
                This entry or link already exists as <strong>{duplicates.exact.title}</strong> ({duplicates.exact.category}).
                Request blocked so no duplicate is sent.
              </span>
            </div>
          )}

          {!duplicates.exact && duplicates.similarName && (
            <div className={styles.warnAlert} role="status" aria-live="polite">
              <FaTriangleExclamation size={13} aria-hidden="true" />
              <span>
                An entry named <strong>{duplicates.similarName.title}</strong> already exists in {duplicates.similarName.category}.
                Confirm this is a different project before submitting.
              </span>
            </div>
          )}

          <div className={styles.previewBox}>
            <span className={styles.previewLabel}>Generated Markdown row</span>
            <code className={styles.previewCode}>{markdownRow}</code>
          </div>

          {directSubmitEnabled && (
            <div className={styles.turnstileWrap} ref={turnstileRef} />
          )}

          {submitState.kind === 'success' && (
            <div className={styles.successAlert} role="status" aria-live="polite">
              <FaCheck size={12} aria-hidden="true" />
              <span>{submitState.message}</span>
            </div>
          )}

          {submitState.kind === 'error' && (
            <div className={styles.dupAlert} role="alert">
              <FaTriangleExclamation size={13} aria-hidden="true" />
              <span>{submitState.message}</span>
            </div>
          )}

          {!duplicates.exact && validationErrors.length > 0 && (
            <p className={styles.hintText} aria-live="polite">
              Required to submit: {validationErrors.join(', ')}.
            </p>
          )}
        </div>

        <div className={styles.footer}>
          {directSubmitEnabled && (
            <button
              type="button"
              onClick={handleDirectSubmit}
              className={styles.primaryBtn}
              disabled={!canDirectSubmit}
            >
              <span>{submitState.kind === 'submitting' ? 'Submitting...' : 'Submit request'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className={styles.actionBtn}
            disabled={!canSubmit}
          >
            {copied ? <FaCheck size={12} /> : <FaCopy size={12} />}
            <span>{copied ? 'Copied' : 'Copy row'}</span>
          </button>

          {canSubmit ? (
            <a
              href={issueUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={directSubmitEnabled ? styles.actionBtn : styles.primaryBtn}
            >
              <span>Open pre-filled Issue</span>
              <FaArrowUpRightFromSquare size={10} />
            </a>
          ) : (
            <button
              type="button"
              className={directSubmitEnabled ? styles.actionBtn : styles.primaryBtn}
              disabled
            >
              <span>Open pre-filled Issue</span>
              <FaArrowUpRightFromSquare size={10} />
            </button>
          )}

          <a href={editUrl} target="_blank" rel="noopener noreferrer" className={styles.actionBtn}>
            <span>Edit on GitHub</span>
            <FaArrowUpRightFromSquare size={10} />
          </a>
        </div>
      </div>
    </div>
  );
}
