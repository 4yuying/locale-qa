# Changelog

All notable changes to Locale QA (`locale-layout-qa`) are listed here. Versions follow [Semantic Versioning](https://semver.org/).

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
