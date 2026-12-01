---
name: locale-layout-qa
description: Multilingual UI layout QA and closed-loop repair with Playwright and Chrome DevTools Protocol (CDP). Detects overflow, collisions, CJK font fallback, translation and RTL defects, plus layout health problems: the element causing horizontal scroll, controls covered by fixed layers, text over images, orphaned words, wrapped menus, crushed boxes, broken or stretched images, silently clipped text and invisible text. IME Doctor checks composition handling on text inputs through source analysis, configured browser scenarios, and manual verification. Scenario doctors cover locale data, Unicode and international forms, user journeys, and multilingual accessibility.
license: MIT
compatibility: Requires Node.js 22+, npm, and Playwright Chromium (run `npm ci` and `npx playwright install chromium` inside the skill directory; on Linux, install `fonts-noto-cjk` for CJK checks).
---

# Locale QA

The skill ID and npm command name remain `locale-layout-qa` so existing installations and scripts keep working.

Use Locale QA to reproduce multilingual web regressions, identify the affected element or scenario, and verify the same check after a fix. The runner combines Chromium page diagnostics, IME checks, and configured scenarios. JSON reports include the evidence source and optional element crops.

## When to Use

- Auditing a browser-accessible web app or desktop webview preview across a `locale x viewport` matrix (e.g. `en`, `de`, `ja`, `zh-TW`, `ar`).
- Stress-testing an English-only UI for translation readiness using `--pseudo-loc` (+35% text & placeholder expansion).
- Verifying CJK typography (`<html lang>`, `zh-Hant` vs `zh-Hans`, sans-serif vs. unintended `PMingLiU` / `SimSun` / `MS Mincho` / `Hiragino Mincho ProN` fallback).
- Running a closed-loop UI fix cycle after CSS or copy changes.
- Checking composition-sensitive input such as Enter-to-send, Escape in a dialog, drafts with value transforms, shortcuts, focus, or autocomplete.

## Quick Start

Install dependencies once inside this skill directory (for example `.agents/skills/locale-layout-qa` after `npx skills add 4yuying/locale-qa`, or a cloned `locale-qa/` checkout) with `npm ci` and `npx playwright install chromium` (on Linux, use `npx playwright install --with-deps chromium` and install `fonts-noto-cjk`). Run `npm run serve:demo` in a separate terminal inside the skill directory for the demo commands below. The broken demo is expected to exit with status `1`.

The installed skill provides two npm scripts: `npm run qa` and `npm run serve:demo`. Regression tests (`npm test`), the docs check, and the bundle sync tool need a source checkout of the repository (`git clone https://github.com/4yuying/locale-qa`).

When auditing a **separate application repository**, run `node /path/to/locale-layout-qa/scripts/run-qa.js ... --json` (or `node .agents/skills/locale-layout-qa/scripts/run-qa.js ... --json` if installed in the project) from the target application directory so `--out`, `--crop-dir`, `--scenario-config`, and `--ime-config` resolve relative to the application checkout while stdout stays pure parseable JSON. Inside the skill directory or `locale-qa/`, use `node scripts/run-qa.js ... --json` or `npm run --silent qa -- ... --json` (avoid plain `npm run qa` with `--json`, because npm prints a command banner before stdout).

```bash
# Run from your application root after `npx skills add 4yuying/locale-qa`.
# With a cloned checkout, use /path/to/locale-qa/scripts/run-qa.js instead.

# Single URL audit with 24px-padded element crops (pure JSON on stdout)
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url "http://127.0.0.1:4173/broken.html" \
  --viewports "1280x800,390x844" \
  --crop-dir "./qa-crops" \
  --out "./qa-report.json" \
  --json

# Multi-locale matrix audit (query | path | cookie | storage)
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url "http://127.0.0.1:5173" \
  --locales "en,ja,zh-Hant,de,ar" \
  --locale-mode query \
  --locale-param lang \
  --viewports "1280x800,390x844" \
  --crop-dir "./qa-crops" \
  --out "./qa-report.json" \
  --json

# Optional: add --ready-selector "<CSS>" only when the app renders that element after
# translations load. Never invent a selector; a selector that never appears exits 2.

# +35% pseudo-localization stress test
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url "http://127.0.0.1:4173/fixed.html" \
  --pseudo-loc \
  --out "./qa-pseudo-report.json" \
  --json
```

## Closed-Loop Repair Protocol

Follow this exact priority order when fixing issues reported by `run-qa.js`:

1. **Run the Probe & Read Gate, Execution Errors, Coverage, and Issues First**: Execute `scripts/run-qa.js --json` and inspect `gate` (`status`, `exitCode`, `reason`), `executionErrors[]` (including uncaught JS `kind: "pageerror"` exceptions captured during navigation, readiness, and probe execution), `localeCoverage` / `ime.coverage` / `scenarios.coverage`, and `issues[]` (`LLQA-001`, `pixelBudget`, `recommendation`). Fix execution errors and uncaught page exceptions before layout tuning; ordinary `console.error()` logs do not trigger `execution_error`, and the page-error window covers navigation, readiness, probes, IME runs, and scenario setup, steps and cleanup (not arbitrary errors after the check completes). An uncaught page error is always exit `2`, even when assertions also failed, under `--fail-on none`, or with `--ignore-code`; findings established before it stay in `issues[]`. Only open `issue.cropPath` when DOM metrics alone are ambiguous.
2. **Fix Defensive CSS First** (`geometry` issues):
   - Replace fixed `width` / `height` on text containers with `min-width` / `min-height` or `fit-content`.
   - Allow wrapping (`white-space: normal; overflow-wrap: anywhere;`) or flex wrapping (`flex-wrap: wrap; gap: ...`).
   - Add `min-width: 0` on flex/grid children that overflow their parent.
   - Replace physical margins/paddings with CSS Logical Properties (`margin-inline-start`, `padding-inline-end`, `text-align: start`).
3. **Fix Layout Health Findings** (`layout` issues; see [references/layout-health.md](./references/layout-health.md) for every rule, its guards and fixes):
   - `HORIZONTAL_SCROLL_CULPRIT`: constrain the named element (`max-width: 100%`, `min-width: 0` on flex/grid children, `overflow-wrap: anywhere`, or `overflow-x: auto` around tables and code); fix the culprit before `PAGE_HORIZONTAL_OVERFLOW`, which it causes.
   - `INTERACTIVE_OCCLUDED`: read `occludedBy` and `occludedElements`; add `scroll-padding-top` / top padding for fixed headers, move floating buttons, or fix the stacking context.
   - `TEXT_IMAGE_COLLISION`, `CRUSHED_ELEMENT`, `NAV_UNINTENDED_WRAP`, `ORPHAN_WRAP`: reserve space with `gap` / padding, add `min-width` or `flex-shrink: 0`, collapse menus at narrow widths, use `text-wrap: balance`.
   - `BROKEN_IMAGE`, `IMAGE_ASPECT_DISTORTION`: fix asset paths; add `object-fit: cover` or keep one dimension `auto`.
   - `SILENT_CLIPPING`, `INVISIBLE_TEXT`: replace fixed heights with `min-height` (or use ellipsis / `line-clamp` when truncation is intended); set text colors for every theme.
4. **Fix Document Language, Direction & Font Stacks** (`font-forensics` & `rtl` issues):
   - Consult `references/cjk-and-rtl-playbook.md` for locale-scoped font stacks and RTL checklists.
   - Set accurate `<html lang="...">` (`zh-TW`/`zh-Hant`, `zh-CN`/`zh-Hans`, `ja`, `de`, `ar`) and `button, input { font-family: inherit; }`.
   - Add `dir="rtl"` on `<html>` (or RTL containers) when rendering Arabic, Hebrew, or Persian.
5. **Fix i18n Integrity & Targeted Copy Trimming** (`integrity` issues):
   - Replace leaked raw i18n keys in text nodes, `<input placeholder>`, button-type `<input value>`, and `aria-label`.
   - Ensure all interpolation placeholders (`{userName}`, `{{count}}`, `{0}`, `${var}`, `%s`, `%d`) are bound at runtime.
   - Only shorten copy if CSS cannot accommodate the text at the target viewport, guided by `issue.pixelBudget`.
6. **Re-verify the fix**. Rerun with the same arguments and check the exit code, the expected matrix rows, and any selected `ime.coverage` and `scenarios.coverage`. Confirm the affected check ran and passed. Review missing coverage, unsupported checks, and execution errors before reporting completion.

## IME Doctor repair loop

1. Select the affected input and write down its intended behavior during composition, on commit or cancel, and during ordinary typing. Use a development or test route with mock or local actions and sample text.
2. Add the relevant source files and browser scenarios to an IME config. Use selectors for actual action counts, dialog visibility, text, and focus. Declare whether live search is allowed and define the observation window for any debounce.
3. Run `node scripts/run-qa.js --checks ime --ime-config path/to/ime.json --url http://localhost:5173 --json`. Omit `--url` for source-only checks. Use `--checks all` to run Locale QA in the same command. See the [IME Doctor guide](./references/ime-doctor.md) for a working config and supported expectations.
4. Read `ime.coverage`, `ime.results`, and the linked issue codes. Use source locations to investigate static risks and compare expected outcomes with the observed values, counts, focus, and event order for synthetic failures. When native behavior matters, reproduce with the installed input method and record the browser, OS, input method, scenario, and outcome.
5. Change the smallest responsible handler or value update. Follow the framework's event model and product behavior. Keep ordinary shortcuts, typing, search, and form submission working. A compatibility fallback needs evidence from the affected browser and input method.
6. Re-run the failing scenario, then ordinary typing and the intended action. Check consecutive composition sessions for extra actions and run the relevant layout, font, and integrity probes again. Report which checks ran, which failed or were inconclusive, and which browser and input-method combinations still need native verification.

## Scenario doctor repair loop

1. Pick the fields and actions that could change a user's saved data or the outcome of a process. Use `data` for canonical numbers and dates, `unicode` for text and international forms, `journey` for a localized flow, and `a11y` for computed semantics and focus.
2. Write an independent expectation with stable selectors, fixed inputs, and explicit completion conditions. Record interface language, browser locale, market, address country, phone region, currency, and time zones separately when relevant. Create a disposable test record and declare cleanup.
3. Run `node scripts/run-qa.js --checks <modules> --url <test-url> --scenario-config <file> --json`. Use `--checks all` for the combined report. Try `node scripts/run-qa.js --casebook fixed --case localized-money --json` for a complete working scenario.
4. Read `scenarios.coverage` and the precise step. Compare outgoing payloads, API read-back, DOM, and computed accessibility evidence before choosing a fix. Investigate execution errors, unsupported outcomes, and version drift separately from assertion failures.
5. Apply the smallest fix, re-run the same scenario, and run affected layout or IME checks. State what was verified in Chromium and what needs native IME, a screen reader, a third-party test environment, or human verification.

See the [scenario guide](./references/scenario-doctors.md) for adapters, evidence privacy, and CI gates, and the [casebook](./references/locale-bug-casebook.md) for reproducible cases.

## CLI Options & Exit Codes

| Flag | Default | Description |
| --- | --- | --- |
| `--url` | *(required for browser checks)* | Target URL to audit (supports `{locale}` in `path` mode) |
| `--checks` | `locale` / `all` with a config | Comma-separated `locale,ime,data,unicode,journey,a11y` or `all` |
| `--scenario-config` | *(disabled)* | JSON file with scenario definitions and required coverage |
| `--require-coverage` | *(disabled)* | Scenario doctors that must complete their configured checks |
| `--casebook` / `--case` | *(disabled)* | Run local `fixed` or `broken` cases, optionally by stable ID |
| `--ime-config` | *(disabled)* | JSON file with IME sources, browser scenarios, and required coverage |
| `--locale` | auto | Single expected locale code (e.g. `zh-TW`, `ja`, `de`, `ar`) |
| `--locales` | *(single)* | Comma-separated locale matrix (e.g. `en,ja,zh-Hant,de,ar`). Expands page checks (locale × viewport) and Synthetic IME jobs. Scenario Doctors are not expanded; each uses its configured `environment` |
| `--locale-mode` | `none` / `query` | `none`, `query`, `path`, `cookie`, or `storage` |
| `--locale-param` | `lang` | Query param, cookie name, or `localStorage` key |
| `--viewports` | `1280x800,390x844` | Comma-separated `WxH` viewport list |
| `--pseudo-loc` / `--pseudo` | `false` | Inject +35% text & placeholder expansion before probing (Page checks run once per viewport under pseudo-localization. `--locales` expands Synthetic IME jobs; Scenario Doctors use each scenario's configured environment.) |
| `--ready-selector` | *(disabled)* | Wait up to 10 seconds for the first visible match of a page-ready marker |
| `--wait-ms` | `150` | Extra settle delay before waiting for fonts (0–30000 ms) |
| `--concurrency` | `2` | Parallel browser contexts for matrix runs (`1`–`8`) |
| `--ignore-selector` | *(none)* | CSS selector to exclude from geometry and layout probes |
| `--ignore-code` | *(none)* | Comma-separated defect codes to suppress (e.g. `PARENT_BOUNDS_ESCAPE`, `ORPHAN_WRAP`) |
| `--out` | *(disabled)* | Write full JSON report to file (auto-creates parent dirs) |
| `--json` | `false` | Print pure JSON report directly to stdout (ideal for single-turn agent runs) |
| `--crop-dir` | *(disabled)* | Save 24px-padded red-boxed element crops for failing nodes |
| `--max-crops` | `24` | Maximum number of element crops to save |
| `--screenshot-dir` | *(disabled)* | Save full-page annotated PNG screenshots for failing viewports |
| `--fail-on` | `critical` | Exit non-zero on `critical`, `warning`, or `none` |

- Exit `0` means the configured gate found no blocking result. Read `gate` for the applied threshold and exit code, then `gate.coverage` (`complete`, `partial`, or `none`) and `gate.incompleteChecks`. The `checks` object gives one status per selected module (`passed`, `failed`, `execution_error`, `skipped`, `not_configured`, `unsupported`, `manual_required`, `needs_review`); only `passed` and `failed` are conclusive. Do not report a module as verified unless its `checks` entry is `complete`. `not_run` with exit 0 means no completed optional check.
- A passing data or Unicode scenario with an `evidenceNote` asserted no read-back source; it does not show the value was saved. Synthetic IME results do not cover native OS input methods, and `a11y` results do not cover screen readers.
- Exit `1` means findings reached the failure threshold or required coverage is missing.
- Exit `2` means invalid arguments or configuration, browser/network failure, readiness failure, or an uncaught page JavaScript error (`execution_error`). `--fail-on none` applies only to finding severity and never turns exit `2` into exit `0`.

See [references/ci-integration.md](./references/ci-integration.md) for separate-repository usage, copyable agent prompts, and the GitHub Actions workflow example.
