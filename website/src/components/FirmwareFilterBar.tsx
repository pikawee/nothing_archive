import React, { useEffect, useMemo, useState } from 'react';
import Link from '@docusaurus/Link';
import clsx from 'clsx';
import firmwareRaw from '../data/firmware-index.json';
import devicesRaw from '../data/devices-metadata.json';
import { usePinnedDevice } from '../utils/usePinnedDevice';
import styles from './FirmwareFilterBar.module.css';

interface FirmwareLink {
  label: string;
  url: string;
}

interface FirmwareBuild {
  osVersion: string;
  osMajor: string;
  buildTag: string;
  changelogPath: string | null;
  regions: string[];
  hasFullOta: boolean;
  fullLinks: FirmwareLink[];
  deltaCount: number;
  releaseUrl: string | null;
}

interface FirmwareDevice {
  folder: string;
  name: string;
  builds: FirmwareBuild[];
}

interface FirmwareIndexPayload {
  generatedAt: string;
  devices: FirmwareDevice[];
}

interface DeviceMeta {
  name: string;
  codename: string;
  folder?: string;
}

type RegionFilter = 'ALL' | 'GLO' | 'EEA' | 'IND';
type ReleaseTypeFilter = 'all' | 'stable' | 'beta' | 'changelog';

// SAFETY: Generated and validated by scripts/parse-firmware.js before build.
const firmwareIndex = firmwareRaw as FirmwareIndexPayload;
// SAFETY: Generated and validated by scripts/parse-devices.js before build.
const devicesMeta = devicesRaw as DeviceMeta[];

const REGIONS: RegionFilter[] = ['ALL', 'GLO', 'EEA', 'IND'];

function resolveFolder(codename: string | null): string | null {
  if (!codename) return null;
  const lower = codename.toLowerCase();
  const match = devicesMeta.find(
    (d) => d.codename.toLowerCase() === lower || (d.folder || '').toLowerCase() === lower,
  );
  if (match) return (match.folder || match.codename).toLowerCase();
  const direct = firmwareIndex.devices.find((d) => d.folder === lower);
  return direct ? direct.folder : null;
}

function compareOsMajorDesc(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const na = Number.isNaN(pa[i]) ? 0 : (pa[i] ?? 0);
    const nb = Number.isNaN(pb[i]) ? 0 : (pb[i] ?? 0);
    if (na !== nb) return nb - na;
  }
  return b.localeCompare(a);
}

const TOTAL_BUILDS = firmwareIndex.devices.reduce((sum, d) => sum + d.builds.length, 0);
const DEVICE_FOLDER_SET = new Set(firmwareIndex.devices.map((d) => d.folder));

const SERIES_GROUPS = new Map<string, string[]>([
  ['Nothing Phone Series', ['metroid', 'pong', 'spacewar']],
  ['Nothing Phone (a) Series', ['froggerpro', 'frogger', 'asteroids', 'pacmanpro', 'pacman']],
  ['Nothing Phone (b / Lite) Series', ['supercontra', 'galaxian']],
  ['CMF by Nothing Phone Series', ['galaga', 'tetris']],
]);

const HEADER_LABELS = ['OS', 'Build', 'Delta OTA', 'Full OTA', 'OTA Images'];

function isBetaBuild(osVersion: string): boolean {
  return /\b(obt|beta|dev|preview)\b/i.test(osVersion);
}

export default function FirmwareFilterBar(): React.JSX.Element {
  const { pinnedDevice, togglePinnedDevice } = usePinnedDevice();
  const [selectedDevice, setSelectedDevice] = useState<string>('all');
  const [selectedOs, setSelectedOs] = useState<string>('all');
  const [releaseType, setReleaseType] = useState<ReleaseTypeFilter>('all');
  const [selectedRegion, setSelectedRegion] = useState<RegionFilter>('ALL');
  const [fullOtaOnly, setFullOtaOnly] = useState<boolean>(false);
  const [query, setQuery] = useState<string>('');

  const pinnedFolder = useMemo(() => resolveFolder(pinnedDevice), [pinnedDevice]);
  const pinnedDeviceInfo = useMemo(
    () => (pinnedFolder ? firmwareIndex.devices.find((d) => d.folder === pinnedFolder) ?? null : null),
    [pinnedFolder],
  );

  const osVersions = useMemo(() => {
    const set = new Set<string>();
    for (const dev of firmwareIndex.devices) {
      if (selectedDevice !== 'all' && dev.folder !== selectedDevice) continue;
      for (const b of dev.builds) {
        if (b.osMajor) set.add(b.osMajor);
      }
    }
    return Array.from(set).sort(compareOsMajorDesc);
  }, [selectedDevice]);

  useEffect(() => {
    if (selectedOs !== 'all' && !osVersions.includes(selectedOs)) {
      setSelectedOs('all');
    }
  }, [osVersions, selectedOs]);

  const availableRegions = useMemo<RegionFilter[]>(() => {
    if (selectedDevice === 'all') return [];
    const dev = firmwareIndex.devices.find((d) => d.folder === selectedDevice);
    if (!dev) return [];
    const found = new Set<RegionFilter>();
    for (const b of dev.builds) {
      for (const r of b.regions) {
        if (r === 'GLO' || r === 'EEA' || r === 'IND') found.add(r);
      }
    }
    if (found.size === 0) return [];
    return REGIONS.filter((r) => r === 'ALL' || found.has(r));
  }, [selectedDevice]);

  useEffect(() => {
    if (selectedRegion !== 'ALL' && !availableRegions.includes(selectedRegion)) {
      setSelectedRegion('ALL');
    }
  }, [availableRegions, selectedRegion]);

  const hasFilters =
    selectedDevice !== 'all' ||
    selectedOs !== 'all' ||
    releaseType !== 'all' ||
    selectedRegion !== 'ALL' ||
    fullOtaOnly ||
    query.trim().length > 0;

  const { matchBuilds, matchDevices, deviceMatchMap } = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const map = new Map<string, Set<number>>();
    let builds = 0;
    let devices = 0;

    for (const dev of firmwareIndex.devices) {
      if (selectedDevice !== 'all' && dev.folder !== selectedDevice) continue;
      const matchingIndices = new Set<number>();

      dev.builds.forEach((b, idx) => {
        if (selectedOs !== 'all' && b.osMajor !== selectedOs) return;
        if (releaseType === 'stable' && isBetaBuild(b.osVersion)) return;
        if (releaseType === 'beta' && !isBetaBuild(b.osVersion)) return;
        if (releaseType === 'changelog' && !b.changelogPath) return;
        if (selectedRegion !== 'ALL' && !b.regions.includes(selectedRegion)) return;
        if (fullOtaOnly && !b.hasFullOta) return;
        if (normalizedQuery) {
          const haystack = [
            dev.name,
            dev.folder,
            b.osVersion,
            b.buildTag,
            b.regions.join(' '),
            b.fullLinks.map((l) => l.label).join(' '),
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(normalizedQuery)) return;
        }
        matchingIndices.add(idx);
      });

      if (matchingIndices.size > 0) {
        map.set(dev.folder, matchingIndices);
        builds += matchingIndices.size;
        devices++;
      }
    }

    return { matchBuilds: builds, matchDevices: devices, deviceMatchMap: map };
  }, [selectedDevice, selectedOs, releaseType, selectedRegion, fullOtaOnly, query]);

  // Mutate DOM attributes instead of React children so MDX tables stay intact.
  useEffect(() => {
    const root = document.querySelector('.theme-doc-markdown');
    if (!root) return;

    const detailsList = Array.from(root.querySelectorAll('details[id]'));
    for (const el of detailsList) {
      if (!(el instanceof HTMLDetailsElement)) continue;
      const folder = el.id.toLowerCase();
      if (!DEVICE_FOLDER_SET.has(folder)) continue;

      const table = el.querySelector('table');
      if (table) {
        table.setAttribute('data-fw-table', 'true');
        const headerCells = Array.from(table.querySelectorAll('thead th'));
        const labels = headerCells.map((th, i) => {
          const txt = (th.textContent || '').replace(/\s+/g, ' ').trim();
          if (i === 0) return 'OS';
          if (i === 1) return 'Build';
          if (i === 2) return 'Delta OTA';
          if (i === 3) return 'Full OTA';
          if (i === 4) return 'OTA Images';
          return txt || HEADER_LABELS[i] || '';
        });

        const rows = Array.from(table.querySelectorAll('tbody tr'));
        const allowedRows = deviceMatchMap.get(folder);

        rows.forEach((tr, rowIndex) => {
          const cells = Array.from(tr.querySelectorAll('td'));
          cells.forEach((td, colIndex) => {
            if (!td.hasAttribute('data-label') && labels[colIndex]) {
              td.setAttribute('data-label', labels[colIndex]);
            }
          });
          if (!hasFilters || allowedRows?.has(rowIndex)) {
            tr.removeAttribute('data-fw-hidden');
          } else {
            tr.setAttribute('data-fw-hidden', 'true');
          }
        });
      }

      const isPinned = pinnedFolder === folder;
      if (isPinned) {
        el.setAttribute('data-fw-pinned', 'true');
      } else {
        el.removeAttribute('data-fw-pinned');
      }

      if (hasFilters) {
        if (deviceMatchMap.has(folder)) {
          el.removeAttribute('data-fw-hidden');
          el.open = true;
        } else {
          el.setAttribute('data-fw-hidden', 'true');
          el.open = false;
        }
      } else {
        el.removeAttribute('data-fw-hidden');
        if (isPinned) {
          el.open = true;
        }
      }
    }

    const headings = Array.from(root.querySelectorAll('h3'));
    for (const h3 of headings) {
      const headingText = (h3.textContent || '').replace(/\u200b/g, '').trim();
      const groupFolders = SERIES_GROUPS.get(headingText);
      if (!groupFolders) continue;
      const anyVisible = !hasFilters || groupFolders.some((f) => deviceMatchMap.has(f));
      if (anyVisible) h3.removeAttribute('data-fw-hidden');
      else h3.setAttribute('data-fw-hidden', 'true');
    }
  }, [deviceMatchMap, hasFilters, pinnedFolder]);

  const resetFilters = () => {
    setSelectedDevice('all');
    setSelectedOs('all');
    setReleaseType('all');
    setSelectedRegion('ALL');
    setFullOtaOnly(false);
    setQuery('');
  };

  const isSelectedDevicePinned = selectedDevice !== 'all' && pinnedFolder === selectedDevice;
  const compareHref = selectedDevice !== 'all' ? `/compare?device=${selectedDevice}` : '/compare';

  return (
    <section className={styles.filterBar} aria-label="Filter firmware downloads">
      <div className={styles.topRow}>
        <div className={styles.searchWrap}>
          <svg
            className={styles.searchIcon}
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by build tag, OS, or keyword..."
            className={styles.searchInput}
            aria-label="Filter firmware builds"
          />
        </div>

        <select
          value={selectedDevice}
          onChange={(e) => setSelectedDevice(e.target.value)}
          className={styles.select}
          aria-label="Filter by device"
        >
          <option value="all">All devices ({firmwareIndex.devices.length})</option>
          {firmwareIndex.devices.map((dev) => (
            <option key={dev.folder} value={dev.folder}>
              {dev.name} ({dev.builds.length})
            </option>
          ))}
        </select>

        <select
          value={selectedOs}
          onChange={(e) => setSelectedOs(e.target.value)}
          className={styles.select}
          aria-label="Filter by Nothing OS version"
        >
          <option value="all">All OS versions</option>
          {osVersions.map((ver) => (
            <option key={ver} value={ver}>
              Nothing OS {ver}
            </option>
          ))}
        </select>

        {selectedDevice !== 'all' && (
          <button
            type="button"
            className={clsx(styles.chip, isSelectedDevicePinned && styles.chipActive)}
            onClick={() => togglePinnedDevice(selectedDevice)}
            aria-pressed={isSelectedDevicePinned}
            title={isSelectedDevicePinned ? 'Unpin My Device' : 'Pin as My Device'}
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill={isSelectedDevicePinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 17v5" />
              <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
            </svg>
            <span>{isSelectedDevicePinned ? 'Pinned' : 'Pin'}</span>
          </button>
        )}
      </div>

      <div className={styles.controlsRow}>
        <div className={styles.regionGroup} role="group" aria-label="Filter by release type">
          <button
            type="button"
            onClick={() => {
              setReleaseType('all');
              setFullOtaOnly(false);
            }}
            className={clsx(styles.chip, releaseType === 'all' && !fullOtaOnly && styles.chipActive)}
            aria-pressed={releaseType === 'all' && !fullOtaOnly}
          >
            All Releases
          </button>
          <button
            type="button"
            onClick={() => setReleaseType((prev) => (prev === 'stable' ? 'all' : 'stable'))}
            className={clsx(styles.chip, releaseType === 'stable' && styles.chipActive)}
            aria-pressed={releaseType === 'stable'}
          >
            Stable
          </button>
          <button
            type="button"
            onClick={() => setReleaseType((prev) => (prev === 'beta' ? 'all' : 'beta'))}
            className={clsx(styles.chip, releaseType === 'beta' && styles.chipActive)}
            aria-pressed={releaseType === 'beta'}
          >
            Beta / OBT
          </button>
          <button
            type="button"
            onClick={() => setReleaseType((prev) => (prev === 'changelog' ? 'all' : 'changelog'))}
            className={clsx(styles.chip, releaseType === 'changelog' && styles.chipActive)}
            aria-pressed={releaseType === 'changelog'}
          >
            Has Changelog
          </button>
        </div>

        <button
          type="button"
          onClick={() => setFullOtaOnly((prev) => !prev)}
          className={clsx(styles.chip, fullOtaOnly && styles.chipActive)}
          aria-pressed={fullOtaOnly}
        >
          Full OTA
        </button>

        {availableRegions.length > 0 && (
          <div className={styles.regionGroup} role="group" aria-label="Filter legacy regional builds">
            {availableRegions.map((region) => (
              <button
                key={region}
                type="button"
                onClick={() => setSelectedRegion(region)}
                className={clsx(styles.chip, selectedRegion === region && styles.chipActive)}
                aria-pressed={selectedRegion === region}
              >
                {region === 'ALL' ? 'All Regions' : region}
              </button>
            ))}
          </div>
        )}

        {pinnedDeviceInfo && selectedDevice !== pinnedDeviceInfo.folder && (
          <button
            type="button"
            onClick={() => setSelectedDevice(pinnedDeviceInfo.folder)}
            className={clsx(styles.chip, styles.pinnedShortcut)}
          >
            My Device: {pinnedDeviceInfo.name}
          </button>
        )}

        <Link to={compareHref} className={styles.compareLink}>
          Compare changelogs
        </Link>
      </div>

      <div className={styles.metaRow}>
        <span className={styles.matchText} aria-live="polite">
          {hasFilters
            ? `Showing ${matchBuilds} of ${TOTAL_BUILDS} builds across ${matchDevices} ${matchDevices === 1 ? 'device' : 'devices'}.`
            : `${TOTAL_BUILDS} indexed builds across ${firmwareIndex.devices.length} devices.`}
        </span>
        {hasFilters && (
          <button type="button" onClick={resetFilters} className={styles.resetBtn}>
            Reset filters
          </button>
        )}
      </div>
    </section>
  );
}
