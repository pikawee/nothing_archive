import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from '@docusaurus/Link';
import { useHistory, useLocation } from '@docusaurus/router';
import clsx from 'clsx';
import diffRaw from '../data/changelogs-diff-index.json';
import firmwareRaw from '../data/firmware-index.json';
import devicesRaw from '../data/devices-metadata.json';
import { usePinnedDevice } from '../utils/usePinnedDevice';
import styles from './ChangelogDiff.module.css';

interface ChangelogBuild {
  tag: string;
  androidLetter: string;
  androidVersion: string;
  version: string;
  date: string;
  time: string;
  path: string;
  lines: string[];
}

interface ChangelogDevice {
  folder: string;
  name: string;
  builds: ChangelogBuild[];
}

interface DiffIndexPayload {
  generatedAt: string;
  devices: ChangelogDevice[];
}

interface FirmwareLink {
  label: string;
  url: string;
}

interface FirmwareBuild {
  buildTag: string;
  hasFullOta: boolean;
  fullLinks: FirmwareLink[];
  releaseUrl: string | null;
}

interface FirmwareDevice {
  folder: string;
  builds: FirmwareBuild[];
}

interface FirmwareIndexPayload {
  devices: FirmwareDevice[];
}

interface DeviceMeta {
  codename: string;
  folder?: string;
}

interface DiffRow {
  type: 'same' | 'added' | 'removed';
  leftText: string;
  rightText: string;
  isHeading: boolean;
}

// SAFETY: Generated and validated by scripts/parse-changelogs.js before build.
const diffIndex = diffRaw as DiffIndexPayload;
// SAFETY: Generated and validated by scripts/parse-firmware.js before build.
const firmwareIndex = firmwareRaw as FirmwareIndexPayload;
// SAFETY: Generated and validated by scripts/parse-devices.js before build.
const devicesMeta = devicesRaw as DeviceMeta[];

function resolveFolder(codename: string | null): string | null {
  if (!codename) return null;
  const lower = codename.toLowerCase();
  const metaMatch = devicesMeta.find(
    (d) => d.codename.toLowerCase() === lower || (d.folder || '').toLowerCase() === lower,
  );
  const candidate = metaMatch ? (metaMatch.folder || metaMatch.codename).toLowerCase() : lower;
  return diffIndex.devices.some((d) => d.folder === candidate) ? candidate : null;
}

function normalizeForCompare(line: string): string {
  return line.replace(/\s+/g, ' ').trim().toLowerCase();
}

function computeLineDiff(leftLines: string[], rightLines: string[]): DiffRow[] {
  const n = leftLines.length;
  const m = rightLines.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  );
  const normL = leftLines.map(normalizeForCompare);
  const normR = rightLines.map(normalizeForCompare);

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (normL[i] === normR[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (normL[i] === normR[j]) {
      const txt = rightLines[j];
      rows.push({
        type: 'same',
        leftText: leftLines[i],
        rightText: txt,
        isHeading: txt.startsWith('## '),
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      const txt = leftLines[i];
      rows.push({
        type: 'removed',
        leftText: txt,
        rightText: '',
        isHeading: txt.startsWith('## '),
      });
      i++;
    } else {
      const txt = rightLines[j];
      rows.push({
        type: 'added',
        leftText: '',
        rightText: txt,
        isHeading: txt.startsWith('## '),
      });
      j++;
    }
  }
  while (i < n) {
    const txt = leftLines[i];
    rows.push({ type: 'removed', leftText: txt, rightText: '', isHeading: txt.startsWith('## ') });
    i++;
  }
  while (j < m) {
    const txt = rightLines[j];
    rows.push({ type: 'added', leftText: '', rightText: txt, isHeading: txt.startsWith('## ') });
    j++;
  }
  return rows;
}

function getDaysBetween(dateA: string, dateB: string): number | null {
  if (!dateA || !dateB) return null;
  const a = Date.parse(dateA);
  const b = Date.parse(dateB);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function stripHeadingPrefix(line: string): string {
  return line.startsWith('## ') ? line.slice(3) : line;
}

function findFirmwareInfo(folder: string, tag: string): FirmwareBuild | null {
  const dev = firmwareIndex.devices.find((d) => d.folder === folder);
  if (!dev) return null;
  const normalized = tag.toLowerCase().replace(/_/g, '-');
  return dev.builds.find((b) => b.buildTag.toLowerCase().replace(/_/g, '-') === normalized) ?? null;
}

export default function ChangelogDiff(): React.JSX.Element {
  const history = useHistory();
  const location = useLocation();
  const { pinnedFolder, hydrated, setPinnedDevice } = usePinnedDevice();

  const [deviceFolder, setDeviceFolder] = useState<string>(diffIndex.devices[0]?.folder ?? 'metroid');
  const [buildATag, setBuildATag] = useState<string>('');
  const [buildBTag, setBuildBTag] = useState<string>('');
  const [diffOnly, setDiffOnly] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'split' | 'unified'>('split');
  const [copied, setCopied] = useState<boolean>(false);
  const [initialized, setInitialized] = useState<boolean>(false);
  const lastSyncedSearchRef = useRef<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const paramDevice = resolveFolder(params.get('device'));
    // Wait for localStorage hydration when no explicit device query param is set.
    if (!initialized && !paramDevice && !hydrated) return;
    if (initialized && lastSyncedSearchRef.current === location.search) return;

    const nextFolder = paramDevice || pinnedFolder || diffIndex.devices[0]?.folder || 'metroid';
    const dev = diffIndex.devices.find((d) => d.folder === nextFolder) || diffIndex.devices[0];
    if (!dev) return;

    const paramB = params.get('b');
    const paramA = params.get('a');
    const validB = dev.builds.find((b) => b.tag.toLowerCase() === (paramB || '').toLowerCase());
    const validA = dev.builds.find((b) => b.tag.toLowerCase() === (paramA || '').toLowerCase());

    const bIdx = validB ? dev.builds.indexOf(validB) : 0;
    const defaultB = dev.builds[bIdx] ?? dev.builds[0];
    const defaultA = validA ?? dev.builds[Math.min(bIdx + 1, dev.builds.length - 1)] ?? defaultB;

    setDeviceFolder(dev.folder);
    setBuildATag(defaultA?.tag ?? '');
    setBuildBTag(defaultB?.tag ?? '');
    lastSyncedSearchRef.current = location.search;
    setInitialized(true);
  }, [initialized, hydrated, location.search, pinnedFolder]);

  const currentDevice = useMemo(
    () => diffIndex.devices.find((d) => d.folder === deviceFolder) ?? diffIndex.devices[0],
    [deviceFolder],
  );

  const buildA = useMemo(
    () => currentDevice?.builds.find((b) => b.tag === buildATag) ?? currentDevice?.builds[1] ?? currentDevice?.builds[0],
    [currentDevice, buildATag],
  );

  const buildB = useMemo(
    () => currentDevice?.builds.find((b) => b.tag === buildBTag) ?? currentDevice?.builds[0],
    [currentDevice, buildBTag],
  );

  useEffect(() => {
    if (!initialized || !currentDevice || !buildA || !buildB) return;
    const params = new URLSearchParams();
    params.set('device', currentDevice.folder);
    params.set('a', buildA.tag);
    params.set('b', buildB.tag);
    const nextSearch = `?${params.toString()}`;
    if (nextSearch !== location.search) {
      lastSyncedSearchRef.current = nextSearch;
      history.replace({ pathname: location.pathname, search: nextSearch });
    }
  }, [initialized, currentDevice, buildA, buildB, history, location.pathname, location.search]);

  const handleSelectDevice = (folder: string) => {
    const dev = diffIndex.devices.find((d) => d.folder === folder);
    if (!dev) return;
    setDeviceFolder(dev.folder);
    setBuildBTag(dev.builds[0]?.tag ?? '');
    setBuildATag(dev.builds[Math.min(1, dev.builds.length - 1)]?.tag ?? '');
  };

  const handleLatestPair = () => {
    if (!currentDevice) return;
    setBuildBTag(currentDevice.builds[0]?.tag ?? '');
    setBuildATag(currentDevice.builds[Math.min(1, currentDevice.builds.length - 1)]?.tag ?? '');
  };

  const handleSwap = () => {
    if (!buildA || !buildB) return;
    setBuildATag(buildB.tag);
    setBuildBTag(buildA.tag);
  };

  const handleCopyLink = async () => {
    if (globalThis.navigator?.clipboard === undefined) return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard writes can fail in restricted browser contexts.
    }
  };

  const diffRows = useMemo(() => {
    if (!buildA || !buildB) return [];
    return computeLineDiff(buildA.lines, buildB.lines);
  }, [buildA, buildB]);

  const counts = useMemo(() => {
    let added = 0;
    let removed = 0;
    let same = 0;
    for (const row of diffRows) {
      if (row.type === 'added') added++;
      else if (row.type === 'removed') removed++;
      else same++;
    }
    return { added, removed, same };
  }, [diffRows]);

  const displayedRows = useMemo(
    () => (diffOnly ? diffRows.filter((r) => r.type !== 'same') : diffRows),
    [diffRows, diffOnly],
  );

  const fwA = currentDevice && buildA ? findFirmwareInfo(currentDevice.folder, buildA.tag) : null;
  const fwB = currentDevice && buildB ? findFirmwareInfo(currentDevice.folder, buildB.tag) : null;
  const dayGap = buildA && buildB ? getDaysBetween(buildA.date, buildB.date) : null;
  const androidJump =
    buildA && buildB && buildA.androidVersion && buildB.androidVersion && buildA.androidVersion !== buildB.androidVersion
      ? `${buildA.androidVersion} -> ${buildB.androidVersion}`
      : null;

  const isPinned = currentDevice ? pinnedFolder === currentDevice.folder : false;

  if (!currentDevice || !buildA || !buildB) {
    return (
      <div className={styles.emptyBox}>
        <p>No changelog records are available to compare.</p>
      </div>
    );
  }

  return (
    <div className={styles.compareWrap}>
      <div className={styles.controlsCard}>
        <div className={styles.selectorRow}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Device</span>
            <select
              value={currentDevice.folder}
              onChange={(e) => handleSelectDevice(e.target.value)}
              className={styles.select}
            >
              {diffIndex.devices.map((d) => (
                <option key={d.folder} value={d.folder}>
                  {d.name} ({d.builds.length})
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>Build A (Base)</span>
            <select
              value={buildA.tag}
              onChange={(e) => setBuildATag(e.target.value)}
              className={styles.select}
            >
              {currentDevice.builds.map((b) => (
                <option key={b.tag} value={b.tag}>
                  {b.version} — {b.tag} ({b.date})
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>Build B (Target)</span>
            <select
              value={buildB.tag}
              onChange={(e) => setBuildBTag(e.target.value)}
              className={styles.select}
            >
              {currentDevice.builds.map((b) => (
                <option key={b.tag} value={b.tag}>
                  {b.version} — {b.tag} ({b.date})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className={styles.actionRow}>
          <button type="button" onClick={handleLatestPair} className={styles.chip}>
            Prev to Latest
          </button>
          <button type="button" onClick={handleSwap} className={styles.chip}>
            Swap A / B
          </button>
          <button
            type="button"
            onClick={() => setDiffOnly((prev) => !prev)}
            className={clsx(styles.chip, diffOnly && styles.chipActive)}
            aria-pressed={diffOnly}
          >
            Differences only
          </button>
          <button
            type="button"
            onClick={() => setViewMode((prev) => (prev === 'split' ? 'unified' : 'split'))}
            className={styles.chip}
          >
            {viewMode === 'split' ? 'Switch to unified' : 'Switch to side-by-side'}
          </button>
          <button
            type="button"
            onClick={() => (isPinned ? setPinnedDevice(null) : setPinnedDevice(currentDevice.folder))}
            className={clsx(styles.chip, isPinned && styles.chipActive)}
            aria-pressed={isPinned}
          >
            {isPinned ? 'Pinned as My Device' : 'Pin as My Device'}
          </button>
          <button type="button" onClick={handleCopyLink} className={clsx(styles.chip, styles.copyChip)}>
            {copied ? 'Link copied' : 'Copy compare link'}
          </button>
        </div>
      </div>

      <section className={styles.timelineSection} aria-label="Build timeline">
        <div className={styles.timelineHeader}>
          <span className={styles.sectionLabel}>Build timeline</span>
          <span className={styles.timelineHint}>Click to set Build B. Hold Shift and click to set Build A.</span>
        </div>
        <div className={styles.timelineStrip}>
          {currentDevice.builds.map((b, idx) => {
            const isA = b.tag === buildA.tag;
            const isB = b.tag === buildB.tag;
            const older = currentDevice.builds[idx + 1];
            const majorJump = Boolean(older && older.androidLetter && b.androidLetter && older.androidLetter !== b.androidLetter);
            return (
              <button
                key={b.tag}
                type="button"
                onClick={(e) => {
                  if (e.shiftKey) setBuildATag(b.tag);
                  else setBuildBTag(b.tag);
                }}
                className={clsx(
                  styles.timelineItem,
                  isA && styles.timelineItemA,
                  isB && styles.timelineItemB,
                  majorJump && styles.timelineItemMajor,
                )}
                title={`${b.tag} (${b.androidVersion || 'Nothing OS'})`}
              >
                <div className={styles.timelineTop}>
                  <span className={styles.timelineVersion}>OS {b.version || '?'}</span>
                  {isA && <span className={styles.badgeA}>A</span>}
                  {isB && <span className={styles.badgeB}>B</span>}
                </div>
                <span className={styles.timelineDate}>{b.date || b.tag}</span>
                {majorJump && older && (
                  <span className={styles.jumpPill}>
                    {older.androidVersion} → {b.androidVersion}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <div className={styles.summaryStrip}>
        <div className={styles.summaryPills}>
          <span className={styles.statPill}>
            Nothing OS {buildA.version || '?'} → {buildB.version || '?'}
          </span>
          {androidJump && <span className={clsx(styles.statPill, styles.statJump)}>{androidJump}</span>}
          {dayGap !== null && (
            <span className={styles.statPill}>
              {dayGap === 0 ? 'Same day' : `${Math.abs(dayGap)} days ${dayGap > 0 ? 'later' : 'earlier'}`}
            </span>
          )}
        </div>
        <div className={styles.summaryCounts}>
          <span className={styles.countAdded}>+{counts.added} added</span>
          <span className={styles.countRemoved}>-{counts.removed} removed</span>
          <span className={styles.countSame}>{counts.same} unchanged</span>
        </div>
      </div>

      <div className={styles.linksGrid}>
        <div className={styles.buildMetaCard}>
          <div className={styles.metaTop}>
            <span className={styles.badgeA}>A</span>
            <Link to={buildA.path} className={styles.buildTagLink}>
              {buildA.tag}
            </Link>
          </div>
          <span className={styles.buildMetaDate}>
            {buildA.date} · {buildA.androidVersion || 'Nothing OS'}
          </span>
          <div className={styles.otaLinks}>
            <Link to={`/docs/firmware#${currentDevice.folder}`} className={styles.otaLink}>
              Firmware table
            </Link>
            {fwA?.fullLinks.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className={styles.otaLink}>
                Full OTA ({l.label})
              </a>
            ))}
            {fwA?.releaseUrl && (
              <a href={fwA.releaseUrl} target="_blank" rel="noopener noreferrer" className={styles.otaLink}>
                GitHub Release
              </a>
            )}
          </div>
        </div>

        <div className={styles.buildMetaCard}>
          <div className={styles.metaTop}>
            <span className={styles.badgeB}>B</span>
            <Link to={buildB.path} className={styles.buildTagLink}>
              {buildB.tag}
            </Link>
          </div>
          <span className={styles.buildMetaDate}>
            {buildB.date} · {buildB.androidVersion || 'Nothing OS'}
          </span>
          <div className={styles.otaLinks}>
            <Link to={`/docs/firmware#${currentDevice.folder}`} className={styles.otaLink}>
              Firmware table
            </Link>
            {fwB?.fullLinks.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className={styles.otaLink}>
                Full OTA ({l.label})
              </a>
            ))}
            {fwB?.releaseUrl && (
              <a href={fwB.releaseUrl} target="_blank" rel="noopener noreferrer" className={styles.otaLink}>
                GitHub Release
              </a>
            )}
          </div>
        </div>
      </div>

      {displayedRows.length === 0 ? (
        <div className={styles.emptyBox}>
          <p>Both selected builds contain identical changelog lines.</p>
        </div>
      ) : viewMode === 'split' ? (
        <div className={styles.diffSplit} role="region" aria-label="Side-by-side changelog diff">
          <div className={styles.diffHead}>
            <span>Build A: {buildA.tag}</span>
            <span>Build B: {buildB.tag}</span>
          </div>
          {displayedRows.map((row, idx) => (
            <div
              key={`${idx}-${row.type}`}
              className={clsx(
                styles.diffRow,
                row.type === 'added' && styles.rowAdded,
                row.type === 'removed' && styles.rowRemoved,
                row.type === 'same' && styles.rowSame,
                row.isHeading && styles.rowHeading,
              )}
            >
              <div className={clsx(styles.diffCell, row.type === 'removed' && styles.cellRemoved)}>
                {row.leftText ? (
                  <>
                    <span className={styles.diffGutter} aria-hidden="true">
                      {row.type === 'removed' ? '−' : ' '}
                    </span>
                    <span>{stripHeadingPrefix(row.leftText)}</span>
                  </>
                ) : (
                  <span className={styles.emptyLine} aria-hidden="true" />
                )}
              </div>
              <div className={clsx(styles.diffCell, row.type === 'added' && styles.cellAdded)}>
                {row.rightText ? (
                  <>
                    <span className={styles.diffGutter} aria-hidden="true">
                      {row.type === 'added' ? '+' : ' '}
                    </span>
                    <span>{stripHeadingPrefix(row.rightText)}</span>
                  </>
                ) : (
                  <span className={styles.emptyLine} aria-hidden="true" />
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.diffUnified} role="region" aria-label="Unified changelog diff">
          {displayedRows.map((row, idx) => {
            const text = row.type === 'removed' ? row.leftText : row.rightText;
            return (
              <div
                key={`${idx}-${row.type}`}
                className={clsx(
                  styles.unifiedLine,
                  row.type === 'added' && styles.cellAdded,
                  row.type === 'removed' && styles.cellRemoved,
                  row.isHeading && styles.rowHeading,
                )}
              >
                <span className={styles.diffGutter} aria-hidden="true">
                  {row.type === 'added' ? '+' : row.type === 'removed' ? '−' : ' '}
                </span>
                <span>{stripHeadingPrefix(text)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
