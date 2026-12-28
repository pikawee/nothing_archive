# AGENTS.md

Operating map for `nothing_archive` (`https://nothingarchive.tech`).
Stack: Docusaurus `3.10.2` (`@docusaurus/faster`, `future.v4: true`), React `19.2.7`, TypeScript `6.0.2`, Bun `1.3.14` (CI `bun.lock`) / Node `>=20`, `oxlint` (`15` `anti-slop/*` error rules), Rust (`tools/ota_extractor`).
Keep this file under 160 lines. Replace stale entries in place when layout, scripts, or gates change.

## Verification commands

Run inside `website/` (`prestart`/`prebuild` run `scripts/fetch-github-data.js`, chaining `parse-devices.js`, `parse-firmware.js`, `parse-changelogs.js`, and `parse-showcase.js`; `npm run sync:data` runs it standalone; unauthenticated 403 falls back to cached JSON):

```powershell
npx oxlint -c oxlint.config.ts --deny-warnings src/
npm run typecheck
npm run test:performance
npm run build
```

Run from repo root after `devices.md` or `firmware.md` edits, in order:

```powershell
node website/scripts/parse-devices.js
node website/scripts/link-firmware-changelogs.js
```

Rust extractor tests: `cargo test --manifest-path tools/ota_extractor/Cargo.toml`.

## Guardrails

- **Always**: Route via **Operation -> Files** before scanning. Reuse `website/src/utils/` (`deviceGrouping`, `github-cache`, `time`, `useClickOutside`, `useFocusTrap`, `usePinnedDevice`, `useScrollLight`, `useShowcaseBookmarks`, `useSwipeToDismiss`) and `custom.css` tokens (`--surface-glass-blur`, `--text-accent-danger`). Apply ASD-STE100 to all human-facing prose, UI copy, docs, comments, and commits (active voice, max 20 words per sentence, no semicolons, exclamation marks, marketing filler, or `-ing` participle padding). Match file line endings strictly (zero trailing whitespace, zero blank lines inside CSS rule blocks). Update this file when architecture or gates change.
- **Shell & Search (Windows PowerShell 5.1)**: Never use `&&`, `||`, `<<EOF` heredocs, or inline `node -e`/`python -c`/`gh api --jq` with nested quotes (PowerShell 5.1 strips inner quotes); pipe a here-string (`@' ... '@ | node`) or run a temp `.mjs`/`.py` script, and chain commands with `; if ($LASTEXITCODE -eq 0) { ... }`. Search repo text with `git grep -n "<pattern>" -- <path>` instead of `rg` (not installed) or wildcard `Select-String -Path`.
- **Data Schemas & Paths**: `website/src/data/showcase-items.json` has shape `{ items: [...], categories }` (not a top-level array). Only root `.gitignore` exists and controls ignored files under `website/src/data/` (no `website/.gitignore`).
- **Ask First**: New packages in `website/package.json`, edits to `.github/workflows/*.yml`, `scripts/devices.json` partitions, `showcase-config.json`, deleting assets, or `git push`.
- **Never**: Hand-edit generated files (`website/docs/contributing.md`, `website/src/data/{devices-metadata,accessories-metadata,showcase-items,showcase-icons-cache,showcase-pricing-cache,contributors,releases,commits,repo-stats}.json`), stage or touch untracked `ia_uploader/`, add remote font CDNs or `InterVariable.woff2` preloads (`performance-smoke-test.js`), suppress `oxlint` rules, store persistent UI state on `document.documentElement.className` (`react-helmet-async` wipes it on route changes; use `data-*` attributes), or set `scrollbar-width` outside `@supports not selector(::-webkit-scrollbar)` (disables Chrome pill scrollbars).
- **Stop Rule**: After 3 consecutive failures of `oxlint`, `typecheck`, `test:performance`, or `build`, stop and report exact logs.

## Operation -> Files

| Operation | Read / Edit Only These Files | Verify With |
| --- | --- | --- |
| Add community app / project | `website/docs/apps.md` or `projects.md` (`showcase-config.json` for spotlight/overrides), `scripts/add-showcase-entry.js`, `.github/workflows/showcase-submission.yml` (auto-rebases open `showcase/add-*` PRs on forced `main` push / `workflow_dispatch`; blocks duplicate open slugs), `tools/showcase_submit_worker/` | `node website/scripts/parse-showcase.js`, `npm run build` |
| Add / update GCam config | `gcam/<codename>/` (follow `CONTRIBUTING.md` naming schema), `website/docs/photography.md` | `npm run build` (when editing `photography.md`) |
| Add / update firmware row | `website/docs/firmware.md`, `components/FirmwareFilterBar*`, `components/CustomSelect*`, `scripts/parse-firmware.js` (inspect remote OTA zips via HTTP Range requests on EOCD/CD, no full download) | `parse-devices.js` -> `link-firmware-changelogs.js` -> `parse-firmware.js` -> `build` |
| Add OTA changelog / compare | `website/docs/changelogs/<folder>/<Build>.md`, `pages/compare.{tsx,module.css}`, `components/ChangelogDiff*`, `components/CustomSelect*`, `scripts/parse-changelogs.js` | `link-firmware-changelogs.js` -> `parse-changelogs.js` -> `build` |
| Dump firmware via CI | Read `website/docs/firmware.md` (`scripts/devices.json` for new models) | `gh workflow run dump.yml` (see `firmware-dumper` skill) |
| Edit OTA extractor / dumper | `tools/ota_extractor/{Cargo.toml,proto/update_metadata.proto,src/*}`, `scripts/dump.sh`, `.github/workflows/dump.yml` | `cargo test --locked`, `cargo build --release --locked`, `bash -n scripts/dump.sh`, `dump.yml` `dry_run` |
| Edit link checker / dead link script | `.github/workflows/link-checker.yml`, `.github/lychee.toml`, `scripts/fix-dead-links.mjs` | `node scripts/fix-dead-links.mjs --dry-run`, `link-checker.yml` `dry_run` |
| Add new phone | `devices.md`, `device-colors.json`, `components/DeviceCatalogFilter*`, `static/img/devices/{*.webp,thumbs/<codename>.webp}`, `docs/changelogs/<codename>/`, `docs/firmware.md`, `scripts/devices.json`, `docs/official.md`, optionally `extract.{bat,sh}` & `partitionData.ts` | `parse-devices.js` -> `link-firmware-changelogs.js` -> full `website/` checks |
| Add audio / smartwatch | `devices.md`, `official.md`, `accessories_updates.json`, `static/img/accessories/<MODEL>.webp` | `parse-devices.js` -> `typecheck`, `test:performance`, `build` |
| Add / update official app | `app_updates.json`, `static/img/apps/<pkg>.webp`, optionally `official.md` | `typecheck`, `test:performance`, `build` |
| Edit Showcase UI / filters | `pages/showcase.{tsx,module.css}`, `Showcase*.{tsx,module.css}`, `data/showcase-data.ts`, `scripts/parse-showcase.js` | `oxlint`, `typecheck`, `test:performance`, `build` |
| Edit Homepage / feeds | `pages/index.{tsx,module.css}`, `MyDevicesModal*`, `ReleaseFeed*`, `AudioFirmwareFeed*`, `CommitMatrix*`, `StarMilestones*`, `DeviceGrid*`, `scripts/fetch-github-data.js` (`[bot]` excluded from feeds/Hall of Fame) | `oxlint`, `typecheck`, `test:performance`, `build` |
| Edit Partition Explorer | `components/PartitionExplorer/*`, `docs/firmware.md` | `oxlint`, `typecheck`, `test:performance`, `build` |
| Edit Docs sidebar / tables / theme | `theme/DocBreadcrumbs/*`, `theme/BackToTopButton/*`, `theme/MDXComponents/{index,TableContext,A/index}.tsx`, `theme/Root.tsx`, `theme/ColorModeToggle/*`, `css/custom.css`, `docusaurus.config.ts` | `oxlint`, `typecheck`, `test:performance`, `build` |
| Edit PWA / caching / search | `static/{_headers,manifest.json}`, `src/sw-custom.js`, `theme/PwaReloadPopup/*`, `components/{PwaContext,ToastStackContext}.tsx`, `theme/SearchBar/index.tsx`, `performance-smoke-test.js` | `oxlint`, `typecheck`, `test:performance`, `build` |
| Edit Contributor guide | Root `CONTRIBUTING.md` only (synced to `website/docs/contributing.md`) | `node website/scripts/fetch-github-data.js`, `npm run build` |
| Run history regression evals | `.agents/evals/history-regression/{cases.json,grade.mjs,README.md}` | `node .agents/evals/history-regression/grade.mjs --responses <path>` |

## Architecture & performance invariants (Lighthouse 99-100 / WCAG 2.1 AA)

- **SSR & Hydration**: Match initial SSR and client state before reading `localStorage`/`matchMedia` inside `useEffect` (prevents React #418). Restore pre-paint `<html>` `data-*` attributes (`data-docs-sidebar`, `data-theme`) in `docusaurus.config.ts` `headTags`.
- **Fonts & Assets**: Self-hosted local `.woff2` fonts only (`Geist`, `Geist Mono`, `NType82Headline`, `LetteraMonoLL`, `NDot55`). Never use `'Inter var'` in body stacks or re-add `.otf` fallbacks; preload `Geist-Variable.woff2` globally and `NDot-55.woff2` only on `/` (do not globally preload `NType82-Headline.woff2`). `split-module-css-plugin` (`docusaurus.config.ts`) splits `.module.css` per route and injects route-scoped `<link>` tags in `postBuild` (`styles.*.css` stays ~24 KB Brotli). Set explicit `width`, `height`, and `decoding="async"` on images; append `?s=48`/`&s=48` on GitHub avatar URLs. Keep `/sw.js` and `/manifest.json` at `max-age=0, must-revalidate` in `static/_headers`; `plugin-pwa` overrides `globPatterns`, so filter precache to the app shell via `manifestTransforms` and handle runtime caching (`/assets/js/`, `/assets/css/`, `/fonts/`, `/img/`) in `src/sw-custom.js`.
- **Zero-Jitter Motion & Hot Paths**: Never add a root `pointermove` listener or `getBoundingClientRect()` to `index.tsx` (`performance-smoke-test.js` enforces both), and avoid `backdrop-filter: blur(...)` on homepage cards over `.glyphGrid` or card-level `scale()`/`translateY()` hover transforms that blur text.
- **Accessibility**: Trap focus in modals/drawers via `useFocusTrap`; lock scroll with `document.documentElement.dataset.modalOpen = 'true'` plus `scrollbarWidth` `paddingRight` (`html[data-modal-open='true']` drops `scrollbar-gutter: stable` to prevent a light-mode right gutter); use semantic `<button type="button">` for actions; keep icon targets `>= 24x24px`; use `#FF4D52` (not `#D71920`) for dark-mode text/active sidebar/TOC links (`>= 4.5:1` on `#040404`), `#ff7a7e` on tinted dark buttons/code, and underline inline prose links; match `aria-label` to visible text or use `title`; mark decorative spans `aria-hidden="true"`.
- **Docs Layout & Tables**: `DocBreadcrumbs` is sticky (`top: var(--ifm-navbar-height)`), horizontally aligned with `.theme-doc-toc-desktop`, and owns the desktop collapse toggle (`>= 997px`, `data-docs-sidebar="collapsed"`, `hideable: false`, `autoCollapseCategories: true`, centered `1440px` collapsed container). `TableShell` (`MDXComponents/index.tsx`) wraps `.table-responsive-fallback` inside `.table-shell` (`position: relative; overflow: hidden`), syncs `--table-head-h` and `--table-gutter-w` via one shared `ResizeObserver`, and passes `TableCopyAllowedContext` to `MDXComponents/A` (CSS-mask copy buttons, zero `MutationObserver`). Firmware tables (`[data-fw-table='true']`) stay scrollable at all widths (no `<= 640px` card override), and `FirmwareFilterBar` floats pinned `<details>` to the top of each brand group while restoring original order on unpin/unmount. `BackToTopButton` owns the scroll progress ring.
- **Homepage UI**: Bento cards use stretched-link overlays (zero nested `<a>`). Phone (`ReleaseFeed`) and Audio (`AudioFirmwareFeed`) feeds use unified monochrome neutral pills and borderless `24x24px` (`20x20px` mobile) icons.
- **Anti-Slop Lint**: Satisfy all 15 `website/tools/oxlint/anti-slop/*` rules: no `typeof` runtime checks, no chained casts, no `unknown` params/returns, no `Record<string, unknown|any>`, no known-value widening (`let x: string = 'a'`), and add `// SAFETY: <reason>` above every required type assertion.

## Conventions & workflows

```markdown
<!-- apps.md / projects.md: alphabetical by Title Case name, single-line cells, explicit OS keywords (never "PC") -->
| [Glyph Glow](https://play.google.com/...) | DevName | Controls Glyph notifications on Windows and Linux. ([Repo](https://github.com/...)) |

<!-- firmware.md: newest YYMMDD-HHMM first; Col 2 link only when .md exists; Col 3 & 5 use _ after codename -->
| 5.0 | [Metroid-C5.0-260924-2115](/docs/changelogs/metroid/Metroid-C5.0-260924-2115) | Metroid_B4.1-260814-1733 -> [Metroid_C5.0-260924-2115](https://android.googleapis.com/...) | [Archive](https://archive.org/...) | [GitHub](https://github.com/spike0en/nothing_archive/releases/tag/Metroid_C5.0-260924-2115) |
```

```text
<type>(<scope>): <Capitalized imperative summary <=50 chars, max 72, no period>

- <concise bullet, zero blank lines between bullets; omit body for small commits>

Signed-off-by: <Name> <<email>>
```

- **Skills**: `nothing-entry-creator` (catalog), `firmware-entry-adder` / `firmware-dumper` / `nothing-archive-uploader` (`ia upload -n`), `device-support-adder` / `device-mockup-downloader` (800×800 phone WebP, 80×80 top-48% `thumbs/` cutout, 80×80 accessory/app WebP; mirror tracked models in `../nothing-tracker/config.json`), `partition-support-adder`, `nothing-brand-reference` (brackets on Nothing `Phone (4a) Pro`; `devices.md`/`official.md` keep existing CMF phone brackets), `github-commit-maker`.
- **Git**: Inspect with `git status`, `git diff`, `git diff --check`, and `git log -10`, stage task files only, and sign every commit with `git commit -s`.
