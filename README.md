<p align="center">
  <img src="./references/images/locale-qa-logo.png" width="88" height="88" alt="Locale QA logo: the letters A and 文 inside an inspection frame with a green check">
</p>

<h1 align="center">Locale QA</h1>

<p align="center">
  <strong>Catch broken layouts and language bugs, in every language you ship.</strong><br>
  A local CLI that checks your current page for broken layout, and your other locales for language bugs, then reports reproducible evidence for developers and coding agents.
</p>

<p align="center">
  <a href="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-it-checks">What it checks</a> ·
  <a href="./references/showcase.md">Videos &amp; showcase</a> ·
  <a href="./references/ci-integration.md">Own app &amp; CI</a> ·
  <a href="https://locale-qa.4yuying.tech/#layout-example">Website</a><br>
  <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a>
</p>

[![Locale QA cover: a clipped German button reported as TEXT_TRUNCATED with exit code 1, then the fixed demo passing with 0 critical findings and exit code 0. Click to watch the 42-second intro video on the Locale QA website.](./references/images/locale-qa-cover.png)](https://locale-qa.4yuying.tech/#videos)

<p align="center"><sub>▶ <a href="https://locale-qa.4yuying.tech/#videos">Watch the 42-second intro with subtitles</a> on the Locale QA website · <a href="./references/media/locale-qa-intro.mp4">MP4 file in this repo</a> (GitHub shows a download link, not a player) · Subtitles: <a href="./references/media/locale-qa-intro.en.srt">English</a> · <a href="./references/media/locale-qa-intro.zh-TW.srt">繁體中文</a></sub></p>

Locale QA runs Playwright, Chromium and the Chrome DevTools Protocol (CDP) against your pages and configured user flows. It writes a terminal summary, a JSON report and optional element crops, and exits `0`, `1` or `2` so the same command works by hand, in CI, or for a coding agent. It reports problems; it does not change your code.

The npm package, CLI bin and skill ID keep the name `locale-layout-qa` for compatibility. Requires Node.js 22 or later.

## See it in action

![Looping animation: Locale QA finds a clipped German button on broken.html, shows the 24px element crop and pixelBudget JSON (exit 1), then reports 0 critical findings on fixed.html (exit 0) after the CSS is fixed](./references/images/locale-qa-layout-evidence.gif)

<sub>Recorded against the built-in demo with the Quick Start commands below. The fix between the two runs was made by a developer or coding agent.</sub>

## Problems it catches

- Confirming an IME candidate with Enter sends a chat message too early in a synthetic IME scenario. [IME example report](./references/ime-example-report.json)
- A localized amount changes when edited, saved, or reloaded. [Bug Casebook](./references/locale-bug-casebook.md#cases)
- Switching country hides a field checkout still requires, or switching language leaves an accessible name in the previous language. [Bug Casebook](./references/locale-bug-casebook.md#cases)
- An API responds with HTTP 200 on save, yet `api_readback` drops a supplementary Han character (`𠮷`) and parts of a joined emoji (`👩🏽‍💻`). [Bug Casebook](./references/locale-bug-casebook.md#cases)

<p><strong>Before: <code>demo/broken.html</code> (exit 1)</strong></p>

<p><a href="./references/images/gallery/01-before-defects.png"><img src="./references/images/gallery/01-before-defects.png" alt="Broken demo page with four numbered defects: a clipped German button, overlapping badges, unresolved placeholders with a leaked key, and Arabic text rendered left to right"></a></p>

<p><strong>After the fix: <code>demo/fixed.html</code> (exit 0)</strong></p>

<p><a href="./references/images/gallery/03-after-fix-verified.png"><img src="./references/images/gallery/03-after-fix-verified.png" alt="Fixed demo page at the same 1280×800 viewport: full German label, spaced badges, right-to-left Arabic, the CSS and HTML changes, and the re-run reporting 0 critical findings and exit 0"></a></p>

<sub>Click an image for full size. More cases: <a href="./references/locale-bug-casebook.md">Bug Casebook (22 broken/fixed pairs)</a> · <a href="./references/showcase.md">Showcase</a>.</sub>

## Quick start

**Prerequisites:** **Node.js 22 or later** and `git` (Locale QA is used directly from a checkout; do not assume a published npm package).

1. **Clone the repository and install dependencies** (run in your shell):

```bash
git clone https://github.com/4yuying/locale-qa.git
cd locale-qa
npm ci
npx playwright install chromium
```

- While `4yuying/locale-qa` is private, clone with authenticated access (for example `gh repo clone 4yuying/locale-qa` or SSH).
- First-time `npx playwright install chromium` downloads Chromium once (duration depends on your network). On Linux or CI runners, run `npx playwright install --with-deps chromium` and install CJK sans-serif fonts such as `fonts-noto-cjk` so CJK font forensics reflects sans-serif rendering. Once dependencies and Chromium are ready, running the `broken.html` → `fixed.html` pair below takes only a few seconds.

2. **Start the built-in loopback demo server** in **Terminal 1** (inside `locale-qa/`):

```bash
npm run serve:demo
```

Keep Terminal 1 open. If port `4173` is already in use, start on a free port such as `PORT=4174 npm run serve:demo` and use the printed URL.

3. **Run your first check** in **Terminal 2** (also inside `locale-qa/`):

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --crop-dir qa-shots --out qa-report.json
```

`broken.html` intentionally embeds multilingual defects. Expect **exit code `1`** (confirming detection works), `qa-report.json` in `locale-qa/`, and cropped PNGs under `locale-qa/qa-shots/`. In the reference demo environment with CJK fonts installed, this run reports `7 critical, 0 warning(s)` and saves `6` element crops; exact counts can vary across operating systems and installed system fonts, so inspect `issues[]`, `gate`, and `localeCoverage`.

**Reading the terminal report** (top to bottom):

- `Gate:` the verdict and exit code, with the reason (findings over `--fail-on`, missing required coverage, or an execution error) and any **partial coverage**.
- `Checks run:` one line per selected module: `passed`, `failed` (defects found), `execution_error`, `skipped`, `not_configured`, `unsupported`, `manual_required`, or `needs_review`. Only `passed` and `failed` are conclusive.
- Each finding: `[ID][SEVERITY] (locale @ viewport) CODE: message`, then `Next:` (a suggested fix) and `Image:` (the crop, when `--crop-dir` is set). Selectors and `pixelBudget` are in the JSON `issues[]`.

4. **Re-run under the same viewport on the fixed demo** to confirm a clean pass (**exit code `0`**):

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 --out qa-report-fixed.json
```

**Common setup issues:**
- **Missing browser:** run `npx playwright install chromium` (or `--with-deps` on Linux) inside `locale-qa/`.
- **Port `4173` in use:** run `PORT=4174 npm run serve:demo` in Terminal 1 and pass `http://127.0.0.1:4174/...` in Terminal 2.
- **`ERR_CONNECTION_REFUSED`:** verify Terminal 1 (or your app server) is running and reachable at the exact host/port.
- **Config error or uncaught page exception (`exit 2`):** inspect `executionErrors` and `localeCoverage` in the report to distinguish CLI/config errors, network failures, readiness timeouts, and uncaught JS `pageerror` exceptions.

## What it checks

**Good fit:** a web app that ships in several languages, a team that wants a repeatable check before release or in CI, or a coding agent that needs selectors, pixel budgets and exit codes to fix and re-verify a localization bug. **Not a replacement for:** translation review, full WCAG audits, screen-reader testing, or testing in Safari and Firefox.

| Layer | How you run it | What it gives you |
| --- | --- | --- |
| **1. Direct URL checks** | `--url <url>` (zero config) | Layout overflow, ellipsis clipping, sibling collisions, CJK font forensics, leaked keys, unresolved placeholders, RTL direction, and uncaught JS `pageerror` |
| **2. Configured stateful checks** | `--ime-config` / `--scenario-config` | Synthetic IME composition, localized numbers/dates/DST, Unicode `api_readback` round-trips, user journeys, and CDP computed accessibility |
| **3. Coding agents & CI gates** | `--json`, `--crop-dir`, `--require-coverage` | Pure JSON stdout, selector + pixel-budget evidence, explicit coverage reports, and deterministic exit codes (`0` / `1` / `2`) |

| Area | Examples | Mode |
| --- | --- | --- |
| Layout & fonts | Horizontal/vertical overflow, ellipsis truncation, sibling collisions, `<html lang>`, unintended CJK serif fallback, and missing glyphs; [layout health](./references/layout-health.md): the element causing horizontal scroll, covered controls, text over images, wrapped menus, broken images, clipped and invisible text | Direct URL (`--url`) |
| Translation integrity | Leaked i18n keys (text, placeholders, button `<input value>`, `aria-label`), unresolved placeholders (`{name}`, `{{count}}`, `{0}`, `%s`, ICU), U+FFFD corruption, and RTL direction | Direct URL (`--url`) |
| IME input | Static JS/TS/JSX/TSX scan plus synthetic IME scenarios for premature submit/dismiss, draft rewrite, and focus loss | `--ime-config` |
| Numbers & dates | Canonical decimals, localized separators, currency, percentage scale, unit conversion, calendar dates, instants, and DST transitions | `--scenario-config` (`data`) |
| Unicode & forms | API read-back round-trips, grapheme/byte/UTF-16 truncation boundaries, normalization, canonical search/dedup, mononyms, and country field rules | `--scenario-config` (`unicode`) |
| User journeys | Draft/cart persistence across language switches, country-dependent required fields, and embedded iframe language sync | `--scenario-config` (`journey`) |
| Accessibility | Chromium CDP computed accessible names, descriptions, roles, states, error relations, and focus after language changes | `--scenario-config` (`a11y`) |

![Three-column capability matrix distinguishing Locale QA direct page checks (layout, CDP fonts, translation integrity, pseudo-localization), configured scenario checks (synthetic IME, data, Unicode read-back, journeys, computed accessibility), and checks requiring manual verification (native OS IME, screen readers, Safari/Firefox, live delivery)](./references/images/locale-qa-verification-scope.svg)

*Editable diagram source: [locale-qa-verification-scope.mmd](./references/images/locale-qa-verification-scope.mmd).*

A bare `--url` runs read-only **page checks** (including multi-locale matrices via `--locales` and `+35%` stress testing via `--pseudo-loc`). **Scenarios** exercise real inputs, submissions, storage read-back, and flows via `--scenario-config` (`--checks data,unicode,journey,a11y`) or `--ime-config` (`--checks ime`). Pass `--checks all` to combine page checks and configured scenarios in a single report.

How the locale matrix applies:

| Check | Runs per | Locale source |
| --- | --- | --- |
| Page checks (`--url`) | locale × viewport | `--locales` / `--locale` (one `pseudo` run per viewport with `--pseudo-loc`) |
| Synthetic IME (`--ime-config`) | scenario × locale × viewport | `--locales` / `--locale` |
| Scenario Doctors (`--scenario-config`) | scenario × viewport | Each scenario's own `environment` (`uiLanguage`, `browserLocale`, `browserTimeZone`). `--locales` does **not** repeat a scenario per locale; add one scenario per environment you want covered. |

### Check your own site

You do not need to move your app into `locale-qa/`. Keep `locale-qa/` installed once, start your own app in **your application directory** (**Terminal 1**), and invoke `scripts/run-qa.js` from **your application directory** (**Terminal 2**):

```bash
# Run from your own app directory (e.g. ~/projects/my-web-app)
node /path/to/locale-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --locales en,de,ja,zh-TW \
  --locale-mode query --locale-param lang \
  --viewports 1280x800,390x844 \
  --crop-dir ./qa-artifacts/crops \
  --out ./qa-artifacts/qa-report.json
```

This works on an unmodified app. If your app does not switch language with `?lang=`, change `--locale-mode` (`query`, `path`, `cookie`, `storage`) or start with a single `--url` run without `--locales`.

- `--out`, `--crop-dir`, `--screenshot-dir`, `--scenario-config`, and `--ime-config` resolve relative to your **current working directory**. Inside config JSON files, `"adapter"` and `"sourceFiles"` resolve relative to the config file itself.
- **Optional:** `--ready-selector '<CSS>'` waits up to 10 seconds for the first visible match before page probes. Use it only when translations or client bundles load asynchronously, and only with a selector that **already exists** in your app (for example `--ready-selector '[data-i18n-ready]'`). A selector that never appears ends the run with exit `2`.
- Bare `--url` runs read-only page probes (`network`, `geometry`, `layout`, `font-forensics`, `integrity`; the [layout health rules](./references/layout-health.md) find the element causing horizontal scroll, covered buttons, text over images, broken or stretched images and more) plus uncaught JS `pageerror` collection across navigation, readiness, and probe execution. IME and stateful data/Unicode/journey/a11y checks require `--ime-config` or `--scenario-config`.
- `--checks all` runs page checks plus every **configured** IME/scenario module; unconfigured modules report `not_configured`, and the gate line shows `partial coverage` with their names (JSON: `gate.coverage: "partial"`, `gate.incompleteChecks`). Exit stays `0` unless you enforce modules with `--require-coverage` (or `"requiredCoverage"` in JSON).
- `--pseudo-loc` runs page checks once per viewport on pseudo-localized text; combined with `--locales`, the locale list still expands Synthetic IME jobs (the report says so in `checks.locale.detail`).
- After fixing issues in your app, re-run the **exact same command** and confirm `exit 0` and clean `coverage`.

See [Using Locale QA on Your Own App, with Coding Agents, and in CI](./references/ci-integration.md) and the runnable [external scenario config example](./references/examples/external-app-scenarios.json).

### Use with a coding agent

Install the `locale-layout-qa` Agent Skill into your project (works with Codex, Claude Code, Cursor, Antigravity, GitHub Copilot, and other [Agent Skills](https://agentskills.io/specification)-compatible agents), then install its local Node/Playwright dependencies once:

```bash
npx skills add 4yuying/locale-qa
cd .agents/skills/locale-layout-qa && npm ci && npx playwright install chromium
```

*(On Linux, use `npx playwright install --with-deps chromium` and install `fonts-noto-cjk`.)*

**After installing the skill**, go back to your application root and run Locale QA from there (reports and crops land in your app):

```bash
cd /path/to/my-web-app
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --json
```

Agent prompt for an installed skill:

```text
Read .agents/skills/locale-layout-qa/SKILL.md first.
Then, from this application's root directory:
1. Confirm my local test server is running at http://127.0.0.1:3000 (or start it with synthetic test data).
2. Run: node .agents/skills/locale-layout-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --locales en,de,ja,zh-TW --locale-mode query --locale-param lang --viewports 1280x800,390x844 --crop-dir ./qa-artifacts/crops --out ./qa-artifacts/qa-report.json --json
3. Inspect gate, executionErrors, coverage, and issues[]; fix root causes without weakening checks.
4. Re-run the exact same command and report the final exit code, verified coverage, and manual checks still needed.
```

The installed skill provides `npm run qa` and `npm run serve:demo` only. Regression tests (`npm test`) need a source checkout of this repository.

With a cloned `locale-qa/` checkout instead, point your coding agent to [`skills/locale-layout-qa/SKILL.md`](./skills/locale-layout-qa/SKILL.md) and your target app directory.

For machine-readable JSON on stdout, always invoke Node directly or use npm's `--silent` flag so no npm command banner is mixed into stdout:

```bash
# Recommended from any directory (pure JSON on stdout):
node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --viewports 1280x800,390x844 --json

# Or inside the locale-qa/ checkout:
npm run --silent qa -- --url http://127.0.0.1:4173/broken.html --viewports 1280x800 --json
```

Prompt for a cloned checkout (replace the paths and URL with yours):

```text
Read /path/to/locale-qa/skills/locale-layout-qa/SKILL.md first.
Then check my web app in /path/to/my-web-app:
1. Confirm my local test server is running at http://127.0.0.1:3000 (or start it with synthetic test data).
2. Choose appropriate checks and run Locale QA from /path/to/my-web-app with pure JSON output:
   node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --locales en,de,ja,zh-TW --locale-mode query --locale-param lang --viewports 1280x800,390x844 --crop-dir ./qa-artifacts/crops --out ./qa-artifacts/qa-report.json --json
   (Include --checks all --scenario-config <file> --require-coverage <modules> or --ime-config <file> when present.)
3. Inspect gate, executionErrors, localeCoverage / scenario coverage, and issues[] (open cropPath only when DOM metrics alone are ambiguous).
4. Fix the root causes in /path/to/my-web-app without weakening checks or suppressing errors.
5. Re-run with the exact same arguments and report the final exit code, verified coverage, and any manual OS checks still needed.
```

## Tutorials, examples & docs

| Resource | What you get |
| --- | --- |
| **Getting-started tutorial (2:30)** | [Watch on the website](https://locale-qa.4yuying.tech/#videos) · [MP4](./references/media/locale-qa-tutorial.mp4) · [Written steps (EN & 繁體中文)](./references/getting-started-tutorial.md) · Subtitles: [EN](./references/media/locale-qa-tutorial.en.srt) / [繁中](./references/media/locale-qa-tutorial.zh-TW.srt) |
| **Showcase & media index** | [references/showcase.md](./references/showcase.md): videos, GIFs, annotated screenshots, gallery cards, diagrams, and where each asset lives |
| **Bug Casebook (22 pairs)** | [references/locale-bug-casebook.md](./references/locale-bug-casebook.md): `broken` vs `fixed` fixtures for `data`, `unicode`, `journey` and `a11y` |
| **Scenario & IME guides** | [Scenario Doctors](./references/scenario-doctors.md) · [Minimal scenario JSON](./references/scenario-example.json) · [External app scenarios](./references/examples/external-app-scenarios.json) · [IME Doctor](./references/ime-doctor.md) |
| **Own app, agents & CI** | [references/ci-integration.md](./references/ci-integration.md) · [GitHub Actions example](./references/examples/user-ci-locale-qa.yml) |
| **Agent skill & CLI reference** | [skills/locale-layout-qa/SKILL.md](./skills/locale-layout-qa/SKILL.md) and its [CLI options table](./skills/locale-layout-qa/SKILL.md#cli-options--exit-codes) |

## Reports & verification scope

![Six-step workflow diagram illustrating Locale QA: configure target URL or scenario JSON, run Playwright and Chromium CLI checks, inspect exit-1 evidence, apply fixes via developer or coding agent, re-run to confirm exit 0, and review coverage plus manual OS verification](./references/images/locale-qa-workflow.svg)

*Editable diagram source: [locale-qa-workflow.mmd](./references/images/locale-qa-workflow.mmd).*

![Annotated view of Locale QA's exit-1 output showing the red-boxed full-page failure screenshot, a magnified 24px element crop of button.btn-de, CLI summary with 7 critical findings, and the JSON pixelBudget showing 140px container width versus 248px content width](./references/images/02-evidence-report-crop-annotated.png)

The JSON report records rule codes, selectors or source lines, pixel budgets, and evidence sources (`dom`, `request_payload`, `api_readback`, `browser_storage`, `browser_accessibility`, or `adapter`). The terminal summary also prints scenario evidence sources and expected vs. observed values directly (respecting `redact: true`). Use `node scripts/run-qa.js … --json` (or `npm run --silent qa -- … --json`) for clean machine-readable JSON on stdout.

| Exit | Meaning |
| --- | --- |
| `0` | No blocking findings and no missing required coverage. It does **not** mean every check ran or that no bugs exist: read `checks` and `gate.coverage` (`complete` / `partial` / `none`) to see what actually ran (`not_run` exits `0` when no required coverage is set). |
| `1` | Blocking findings (at or above `--fail-on`, default `critical`) or missing required coverage (`--require-coverage` / IME `requiredCoverage`). |
| `2` | CLI usage, configuration, browser/network failure, or uncaught page JavaScript error observed during navigation, readiness, probes, IME, or scenario steps (`execution_error`; `--fail-on none` never suppresses exit `2`). |

Check `gate.exitCode`, `gate.reason` and `gate.coverage`, then the per-module `checks` summary, `executionErrors`, `localeCoverage`, `ime.coverage`, and `scenarios.coverage` (`criticalCount === 0` alone does not confirm full coverage). Data and Unicode scenarios that pass without asserting a read-back source (`api`, `storage`, or `adapter`) carry an `evidenceNote` saying persistence was not shown. Default `--url` runs collect uncaught page `pageerror` exceptions during navigation, readiness, and probe execution (up to 5 retained per run in `localeCoverage.runs[].pageErrors` and `executionErrors`, without treating ordinary `console.error()` logs as execution errors or claiming coverage of errors thrown after the check finishes). Pages returning HTTP 404/500 report `HTTP_ERROR_STATUS` and skip content probes; partial matrix failures keep completed runs and exit `2`. If a subresource stalls and the window `load` event does not fire within 15 seconds, page probes still run on the rendered document, the run records `loadComplete: false` with a warning, and coverage is reported as partial.

### Example: Bug Casebook (`raw-roundtrip`)

The Casebook starts and stops its own loopback server and runs identical assertions against both variants:

```bash
npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
```

In the broken run (exit `1`), the API returns HTTP `200`, yet `api_readback` drops `𠮷` and parts of `👩🏽‍💻`; the fixed run passes with exit `0`:

```json
{
  "code": "UNICODE_TEXT_ROUNDTRIP",
  "scenarioId": "raw-roundtrip-broken",
  "step": 8,
  "evidence": { "source": "api_readback", "httpStatus": 200 }
}
```

### Privacy & CI integration

Use test accounts and synthetic data. Screenshots are opt-in and mask form controls and elements marked `data-private`; JSON reports redact common credential keys and support step-level `redact: true`, though readable page text or selected scenario values may still appear—review reports before sharing.

- **Testing Locale QA itself:** this repository's [CI workflow](./.github/workflows/ci.yml) runs `test:demo`, `test:ime`, and `test:scenarios` in parallel jobs, plus a skill-bundle sync check (`npm run check:skill`).
- **Integrating into your own repository's GitHub Actions:** copy [references/examples/user-ci-locale-qa.yml](./references/examples/user-ci-locale-qa.yml) and follow [references/ci-integration.md](./references/ci-integration.md) (pins a verified commit SHA of `4yuying/locale-qa`, explains private-repo read token setup, waits for app readiness, enforces required coverage without `continue-on-error`, and uploads failure artifacts).

### What a pass does and does not mean

Locale QA complements your existing Playwright tests, translation framework, and broader accessibility tools by gathering multilingual checks and evidence in one report. Keep these boundaries in mind:

- **Chromium-only automation:** Automated probes and scenarios run in Playwright Chromium. Verify Safari (WebKit), Firefox (Gecko), and mobile browsers separately.
- **Synthetic IME vs. native OS IME:** Synthetic IME scenarios dispatch scripted DOM composition events to verify web handlers. Native OS input methods and candidate windows remain manual (`native: unsupported`).
- **Computed accessibility tree vs. screen readers:** `a11y` checks Chromium's computed accessibility tree via CDP; spoken announcements and navigation in VoiceOver, NVDA, or JAWS still require manual verification (`native: manual_required`).
- **Read-back vs. outgoing payload:** An outgoing `request_payload` or `HTTP 200` status proves only what the client sent or received; verifying persisted data requires configuring a real read-back source (`api_readback`, storage, or adapter).
- **Fixture scope:** Passing built-in demos or casebook pairs confirms those specific fixtures and assertions—not arbitrary production applications or unconfigured user flows.

## Contributing, issues & license

Run `npm run qa -- --help` for CLI flags and, in a source checkout, `npm test` for the full regression suite (`test:demo`, `test:ime`, `test:scenarios`). When opening an issue, include the exact command, Node.js/browser version, locale, and sanitized report excerpts using test data. Released under the [MIT License](./LICENSE).
