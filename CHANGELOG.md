# Changelog

All notable changes to Locale QA (`locale-layout-qa`) are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## 1.1.0 — 2026-12-03

### Changed

- New subtitle in the READMEs, website and cover: "Catch broken layouts and language bugs, in every language you ship." Locale QA checks the page you already have for broken layout, not only other languages.
- New logo, used for the README, favicon, home-screen icon and website header.

### Added

- **Layout health probe (`layout`).** A new read-only page probe runs with every `--url` audit, after `geometry`, once per locale × viewport. It adds ten finding codes, documented with their detection rules, false-positive guards and fixes in [references/layout-health.md](references/layout-health.md):
  - `HORIZONTAL_SCROLL_CULPRIT` (critical): names the element that makes the page scroll sideways, where the overflow starts, with `excessPx`. Unbreakable text (long URLs, `<pre>`) is detected through its line boxes. Content inside fixed layers or scroll containers is ignored. RTL pages are checked on the left edge.
  - `INTERACTIVE_OCCLUDED` (critical): links, buttons and form controls whose center is covered by another layer (`elementsFromPoint`), such as a fixed header over a hero button or a floating chat button over a submit button. Controls below the fold are scrolled into view first. Findings are grouped by covering layer with `occludedBy` and `occludedElements`.
  - `TEXT_IMAGE_COLLISION` (critical when overlapping, warning when touching with a 0–2px gap): text line boxes against `<img>` and `<svg>` of at least 24px. Captions over large hero images and positioned badges are not reported.
  - `ORPHAN_WRAP` (warning): headings, header and nav links, and buttons whose last line is one word (or at most 2 CJK characters) narrower than 25% of the container. Uses `Intl.Segmenter`, so CJK text is handled.
  - `NAV_UNINTENDED_WRAP` (warning): a horizontal site-header or primary navigation menu that breaks onto a second row. Footer and in-content link groups are allowed to wrap.
  - `CRUSHED_ELEMENT` (warning): a text box narrower than twice its font size whose text breaks across 3 or more lines.
  - `BROKEN_IMAGE` (critical) and `IMAGE_ASPECT_DISTORTION` (warning, more than 15% off the natural ratio with `object-fit: fill`).
  - `SILENT_CLIPPING` (warning): `overflow: hidden` containers without ellipsis that visibly cut a line of text in half.
  - `INVISIBLE_TEXT` (warning): text with a contrast ratio below 2.0:1 against its composited background, such as dark-mode text left at its light-mode color.
- `localeCoverage.runs[].probes` now includes `layout`. `--ignore-selector` and `--ignore-code` apply to the new rules.

### Tests

- Added `scripts/test-layout.js`: a precision page with a defect and legitimate look-alikes for every rule (hero captions, avatar badges, footer and in-content navigation, scroll containers, carousels, ellipsis, SVGs without intrinsic size, tracking pixels, gradient backgrounds), checked at 390x844 and 1280x800, plus `--ignore-code` / `--ignore-selector` coverage.

## 1.0.2 — 2026-11-30

### Fixed

- **Execution errors could exit 0 (P0).** An uncaught page error became an execution error only when the run had otherwise passed. If an assertion had also failed (a warning under `--fail-on critical`, any assertion under `--fail-on none`, or a finding hidden by `--ignore-code`), the page error was lost and the run could exit `0`. An uncaught page error is now always an execution error (exit `2`) in Scenario Doctors and Synthetic IME.
- Scenario cleanup is now watched for uncaught page errors too. Previously the listener was removed before cleanup ran.
- When a run becomes an execution error, failed assertions and IME mismatches keep their findings, crops and screenshots. The result records `assertionOutcome`, and the run is no longer counted as complete coverage.
- CLI help and the `--pseudo-loc` coverage note said `--locales` applied to scenario jobs. It expands Synthetic IME jobs only. Scenario Doctors run once per scenario and viewport in each scenario's own `environment`.

### Documentation and website

- Beginner instructions no longer require `--ready-selector '#app-ready'`. The basic command now works on an unmodified app, and `--ready-selector` is documented as an optional, advanced flag that must name an element your app actually renders.
- Exit codes are worded consistently: `0` means no blocking findings and no missing required coverage, which is not a guarantee that every check ran or that no bugs exist.
- New locale matrix table: page checks, Synthetic IME and Scenario Doctors each list what they run per and where their locale comes from.
- GitHub Actions example now pins a CI-verified runtime commit, works without a token for the public repository (private access is an optional alternative), and sets `persist-credentials: false` on both checkouts.
- The website separates **Method A, Install as an Agent Skill** from **Method B, Clone the repository** in English, Traditional Chinese, Japanese and Korean, with a copyable agent prompt for each, plus notes on install paths, report locations, Linux dependencies and CJK fonts.
- Website interactive demos are labelled as illustrations. The Unicode round-trip demo says its POST, HTTP 200 and read-back use predefined data and send no network request.
- README cover and GitHub social preview now use the headline "Catch bugs that only appear in another language."
- Added `SECURITY.md`, a bug report template and this changelog.

### Tests

- Added `scripts/test-execution-errors.js`: 9 Playwright CLI integration tests covering page errors combined with warning failures, `--fail-on none`, `--ignore-code`, IME mismatches and cleanup, plus control cases. Six of them fail on 1.0.1.

## 1.0.1 — 2026-11-30

- Shipped a runnable `package.json` in the installed Skill and documented installed-Skill usage.

## 1.0.0 — 2026-11-30

- First release.
