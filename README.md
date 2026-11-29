# Locale QA

[![CI](https://github.com/4yuying/locale-qa/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/4yuying/locale-qa/actions/workflows/ci.yml?query=branch%3Amain)

**Multilingual web testing for developers and coding agents.**

*Test how your app behaves across languages.*

Locale QA is a local CLI testing tool built on Playwright, Chromium, and Chrome DevTools Protocol (CDP). It checks how web apps render translated text, handle input, preserve localized data, and complete user journeys across locales—producing reproducible JSON reports, terminal summaries, and optional element crops so developers and coding agents can investigate failures and re-verify fixes.

[繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

The npm package, CLI bin, and skill ID retain the name `locale-layout-qa` for compatibility with existing installations and scripts. Requires Node.js 22 or later.

[![Locale QA cover banner with tagline 'Test how your app behaves across languages.' alongside a real red-boxed crop of a clipped German button failing with TEXT_TRUNCATED (+108px, exit 1) and the fixed demo passing with 0 critical issues (exit 0) after developer or agent edits](./references/images/locale-qa-cover.png)](./references/media/locale-qa-intro.mp4)

> **42-second product intro:** [Watch / download MP4](./references/media/locale-qa-intro.mp4) (`1280×720`) · Subtitles: [English (.srt)](./references/media/locale-qa-intro.en.srt) · [繁體中文 (.srt)](./references/media/locale-qa-intro.zh-TW.srt) · [Visual Showcase & All Assets](./references/showcase.md)

---

## Problems you can reproduce

- A translated German button clips its label (`TEXT_TRUNCATED`, +108px) alongside colliding badges, leaked keys, legacy CJK font fallback, and missing RTL direction. [Layout demo](./demo/broken.html)
- Confirming an IME candidate with Enter sends a chat message too early in a synthetic IME scenario. [IME example report](./references/ime-example-report.json)
- A localized amount changes when edited, saved, or reloaded. [Bug Casebook](./references/locale-bug-casebook.md#cases)
- Switching country hides a field checkout still requires, or switching language leaves an accessible name in the previous language. [Bug Casebook](./references/locale-bug-casebook.md#cases)
- An API responds with HTTP 200 on save, yet `api_readback` drops a supplementary Han character (`𠮷`) and parts of a joined emoji (`👩🏽‍💻`). [Bug Casebook](./references/locale-bug-casebook.md#cases)

![Looping animation of Locale QA detecting a clipped German button on broken.html with a 24px element crop and pixelBudget JSON (exit 1), then confirming 0 critical findings (exit 0) on fixed.html after a developer or coding agent applies the CSS fix](./references/images/locale-qa-layout-evidence.gif)

*Locale QA reports structured evidence and re-verifies under the same conditions—it does not edit your source files automatically. Fixes shown above are applied by a developer or coding agent.*

---

## Quick start

From this checkout, use **Node.js 22 or later**. Install locked dependencies, install Chromium, and start the built-in loopback demo server:

```bash
npm ci
npx playwright install chromium
npm run serve:demo
```

If port `4173` is already in use, choose a free port such as `PORT=4174 npm run serve:demo` and use the printed URL.

With the demo server running, open a second terminal in the checkout and run your first check:

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --crop-dir qa-shots --out qa-report.json
```

`broken.html` contains intentional multilingual defects. Expect **exit code `1`** (proving the check works), `7 critical, 0 warning(s)`, `6` saved element crops under `qa-shots/`, and `qa-report.json` in the checkout.

Re-run under the same viewport against the fixed demo to verify a clean pass (**exit code `0`**):

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 --out qa-report-fixed.json
```

To audit your own development or test page, replace `--url` with your local URL. For apps that load translations asynchronously, add `--ready-selector '#app-ready'` (waits up to 10 seconds for the first visible match).

---

## What it checks & verification scope

| Area | Examples | Mode |
| --- | --- | --- |
| Layout & fonts | Horizontal/vertical overflow, ellipsis truncation, sibling collisions, `<html lang>`, unintended CJK serif fallback, and missing glyphs | Direct URL (`--url`) |
| Translation integrity | Leaked i18n keys (text, placeholders, button `<input value>`, `aria-label`), unresolved placeholders (`{name}`, `{{count}}`, `{0}`, `%s`, ICU), U+FFFD corruption, and RTL direction | Direct URL (`--url`) |
| IME input | Static JS/TS/JSX/TSX scan plus synthetic IME scenarios for premature submit/dismiss, draft rewrite, and focus loss | `--ime-config` |
| Numbers & dates | Canonical decimals, localized separators, currency, percentage scale, unit conversion, calendar dates, instants, and DST transitions | `--scenario-config` (`data`) |
| Unicode & forms | API read-back round-trips, grapheme/byte/UTF-16 truncation boundaries, normalization, canonical search/dedup, mononyms, and country field rules | `--scenario-config` (`unicode`) |
| User journeys | Draft/cart persistence across language switches, country-dependent required fields, and embedded iframe language sync | `--scenario-config` (`journey`) |
| Accessibility | Chromium CDP computed accessible names, descriptions, roles, states, error relations, and focus after language changes | `--scenario-config` (`a11y`) |

![Three-column capability matrix distinguishing Locale QA direct page checks (layout, CDP fonts, translation integrity, pseudo-localization), configured scenario checks (synthetic IME, data, Unicode read-back, journeys, computed accessibility), and checks requiring manual verification (native OS IME, screen readers, Safari/Firefox, live delivery)](./references/images/locale-qa-verification-scope.svg)

*Editable diagram source: [locale-qa-verification-scope.mmd](./references/images/locale-qa-verification-scope.mmd).*

A bare `--url` runs read-only **page checks** (including multi-locale matrices via `--locales` and `+35%` stress testing via `--pseudo-loc`). **Scenarios** exercise real inputs, submissions, storage read-back, and flows via `--scenario-config` (`--checks data,unicode,journey,a11y`) or `--ime-config` (`--checks ime`). Pass `--checks all` to combine page checks and configured scenarios in a single report.

---

## Tutorials, guides & showcase

| Resource | What you get |
| --- | --- |
| **Getting-Started Tutorial (2:30)** | [Watch / download MP4](./references/media/locale-qa-tutorial.mp4) · [Written steps (EN & 繁體中文)](./references/getting-started-tutorial.md) · Subtitles: [EN (.srt)](./references/media/locale-qa-tutorial.en.srt) / [繁中 (.srt)](./references/media/locale-qa-tutorial.zh-TW.srt) |
| **Visual Showcase & Media Index** | [references/showcase.md](./references/showcase.md) — annotated before/evidence/after screenshots, Unicode round-trip GIF, diagrams, and asset table |
| **Bug Casebook (22 paired cases)** | [references/locale-bug-casebook.md](./references/locale-bug-casebook.md) — reproducible `broken` vs. `fixed` fixtures across `data`, `unicode`, `journey`, and `a11y` |
| **Scenario & IME Guides** | [Scenario Doctors guide](./references/scenario-doctors.md) · [Minimal scenario JSON](./references/scenario-example.json) · [IME Doctor guide](./references/ime-doctor.md) |
| **Coding Agent Skill & CLI Reference** | [SKILL.md](./SKILL.md) — closed-loop agent repair protocol and full [CLI options table](./SKILL.md#cli-options--exit-codes) |

---

## Reports, agents & CI

![Six-step workflow diagram illustrating Locale QA: configure target URL or scenario JSON, run Playwright and Chromium CLI checks, inspect exit-1 evidence, apply fixes via developer or coding agent, re-run to confirm exit 0, and review coverage plus manual OS verification](./references/images/locale-qa-workflow.svg)

*Editable diagram source: [locale-qa-workflow.mmd](./references/images/locale-qa-workflow.mmd).*

![Annotated view of Locale QA's exit-1 output showing the red-boxed full-page failure screenshot, a magnified 24px element crop of button.btn-de, CLI summary with 7 critical findings, and the JSON pixelBudget showing 140px container width versus 248px content width](./references/images/02-evidence-report-crop-annotated.png)

The JSON report records rule codes, selectors or source lines, pixel budgets, and evidence sources (`dom`, `request_payload`, `api_readback`, `browser_storage`, `browser_accessibility`, or `adapter`). The terminal summary also prints scenario evidence sources and expected vs. observed values directly (respecting `redact: true`). Use `node scripts/run-qa.js … --json` (or `npm run --silent qa -- … --json`) for clean machine-readable JSON on stdout.

| Exit | Meaning |
| --- | --- |
| `0` | Configured gates passed. Inspect `coverage` to verify which checks actually ran (`not_run` exits `0` when no required coverage is set). |
| `1` | Findings met the `--fail-on` severity threshold (default: `critical`) or required coverage (`--require-coverage` / IME `requiredCoverage`) was missing. |
| `2` | CLI usage, configuration, browser/network failure, or uncaught page error (`execution_error`). |

Check `gate.exitCode` and `gate.reason`, then verify `localeCoverage`, `ime.coverage`, and `scenarios.coverage` (`criticalCount === 0` alone does not confirm full coverage). Pages returning HTTP 404/500 report `HTTP_ERROR_STATUS` and skip content probes; partial matrix failures keep completed runs and exit `2`.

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

Use test accounts and synthetic data. Screenshots are opt-in and mask form controls and elements marked `data-private`; JSON reports redact common credential keys and support step-level `redact: true`, though readable page text or selected scenario values may still appear—review reports before sharing. The repository's [CI workflow](./.github/workflows/ci.yml) runs `test:demo`, `test:ime`, and `test:scenarios` in parallel jobs.

---

## Fit & verification boundaries

Locale QA complements your existing Playwright tests, translation framework, and broader accessibility tools by gathering multilingual checks and evidence in one report. Keep these boundaries in mind:

- **Chromium-only automation:** Automated probes and scenarios run in Playwright Chromium. Verify Safari (WebKit), Firefox (Gecko), and mobile browsers separately.
- **Synthetic IME vs. native OS IME:** Synthetic IME scenarios dispatch scripted DOM composition events to verify web handlers. Native OS input methods and candidate windows remain manual (`native: unsupported`).
- **Computed accessibility tree vs. screen readers:** `a11y` checks Chromium's computed accessibility tree via CDP; spoken announcements and navigation in VoiceOver, NVDA, or JAWS still require manual verification (`native: manual_required`).
- **Read-back vs. outgoing payload:** An outgoing `request_payload` or `HTTP 200` status proves only what the client sent or received; verifying persisted data requires configuring a real read-back source (`api_readback`, storage, or adapter).
- **Fixture scope:** Passing built-in demos or casebook pairs confirms those specific fixtures and assertions—not arbitrary production applications or unconfigured user flows.

---

## Contributing, issues & license

Run `npm run qa -- --help` for CLI flags and `npm test` for the full regression suite (`test:demo`, `test:ime`, `test:scenarios`). When opening an issue, include the exact command, Node.js/browser version, locale, and sanitized report excerpts using test data. Released under the [MIT License](./LICENSE).
