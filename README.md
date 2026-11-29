# locale-layout-qa

> Multilingual layout, font, translation, and input-method QA with Playwright and Chrome DevTools Protocol (CDP).

[繁體中文說明 (README.zh-TW.md)](./README.zh-TW.md)

## Why `locale-layout-qa`?

Multilingual UIs break in predictable, silent ways: German buttons overflow their containers, Japanese/Traditional Chinese silently fall back to `MS Mincho` / `PMingLiU` / `Hiragino Mincho ProN`, raw i18n keys leak into `<input placeholder>` or banners, and Arabic layouts ship without `dir="rtl"`.

`locale-layout-qa` turns those defects into **deterministic, machine-readable JSON signals** + optional **24px-padded element crops** (~85% fewer vision tokens than full-page screenshots) so both CI pipelines and coding agents can repair and verify fixes in a closed loop until `criticalCount === 0`.

## Locale QA probes

1. **Geometry & Collision Probe (`scripts/probes/geometry.js`)**
   - Clipped & unclipped horizontal/vertical text overflow (`scrollWidth > clientWidth`, `scrollHeight > clientHeight`)
   - Ellipsis truncation detection & child parent-bounds escape
   - Page-level horizontal overflow
   - Cross-parent leaf element AABB collision detection (ignoring intentionally scrollable containers and fixed/sticky overlays)
2. **CDP Font Forensics (`scripts/probes/font-forensics.js`)**
   - Uses CDP `CSS.getPlatformFontsForNode` to inspect actual OS-rendered platform fonts
   - Flags unintended CJK serif fallbacks (`PMingLiU`, `SimSun`, `MS Mincho`, `Hiragino Mincho ProN`, `YuMincho`, `Songti`, `Noto Serif CJK`) on sans-serif UI while respecting intentional serif styling
   - Flags missing glyphs (`LastResort` / `notdef` / `Adobe Blank`) and `<html lang>` mismatches (strictly distinguishing `zh-Hant`/`zh-TW` vs `zh-Hans`/`zh-CN`)
3. **Integrity, RTL & Pseudo-Localization (`scripts/probes/integrity.js`)**
   - Detects leaked raw i18n keys in text nodes, `<input placeholder>`, and `aria-label` (excluding URLs, domains, semver strings, and common technical constants)
   - Detects unresolved interpolation placeholders (`{userName}`, `{{count}}`, `${var}`, `%s`, `%d`, `%1$s`) without false-positiving on percentages (`20% off`)
   - Verifies `dir="rtl"` for RTL scripts/locales
   - Optional `--pseudo-loc` / `--pseudo` mode (+35% text & placeholder expansion)

## Installation

```bash
npm ci
npx playwright install chromium
```

## Usage

```bash
# Audit a multi-locale matrix in parallel with 24px element crops
./scripts/run-qa.js \
  --url "http://localhost:5173" \
  --locales "en,ja,zh-Hant,de,ar" \
  --locale-mode query \
  --concurrency 4 \
  --viewports "1280x800,390x844" \
  --crop-dir "./qa-crops" \
  --out "./qa-report.json"

# Single-turn JSON output for AI agents & CI pipes (with +35% pseudo-loc)
./scripts/run-qa.js \
  --url "http://localhost:4173/fixed.html" \
  --pseudo-loc \
  --json

# Run the built-in end-to-end & adversarial regression test suite
npm test
```

See [SKILL.md](./SKILL.md) for the closed-loop Agent Skill protocol and [references/cjk-and-rtl-playbook.md](./references/cjk-and-rtl-playbook.md) for CJK font stacks and RTL defensive CSS patterns.

## IME Doctor

IME Doctor scans configured JS, JSX, TS, and TSX sources for likely composition risks. Its Chromium scenarios check app outcomes such as a send counter, dialog visibility, draft text, and focus. Source findings need review. Synthetic passes cover the tested event sequence. The local demo can also record a manual run with an installed Chinese, Japanese, or Korean input method.

Start the demo server in one terminal, then open [the IME Doctor demo](http://127.0.0.1:4173/ime.html) or run the audit commands in another terminal.

```bash
npm run serve:demo
```

```bash
# IME Doctor only
npm run qa -- --checks ime --url http://127.0.0.1:4173/ime.html \
  --viewports 1280x800 --ime-config demo/ime-scenarios.json --out qa-report-ime.json

# Layout, fonts, and integrity on fixed.html plus the configured IME scenarios
npm run qa -- --checks all --url http://127.0.0.1:4173/fixed.html --locale zh-TW \
  --viewports 1280x800 --ime-config demo/ime-scenarios.json --out qa-report-combined.json

npm run test:ime
```

The sample config intentionally includes a faulty chat. Both audit commands write a report and exit with status 1. With no `--ime-config` or `--checks` flag, the command runs the existing Locale QA probes. See the [configuration and manual testing guide](./references/ime-doctor.md), [research notes](./references/ime-research.md), and [generated example report](./references/ime-example-report.json).

## Scenario doctors and casebook

Locale Data Doctor checks canonical numbers, currencies, dates, and time-zone behavior. Unicode & Form Doctor checks text round-tripping, normalization, truncation, searches, and international forms. Locale Journey Doctor checks business outcomes across locale changes. Multilingual A11y Doctor checks Chromium's computed semantics, language, and focus.

```bash
npm run qa -- --casebook fixed --require-coverage data,unicode,journey,a11y
npm run qa -- --casebook broken --out qa-report-casebook.json
npm run test:scenarios
```

The casebook supplies a local server and 22 faulty and corrected pairs. The intentionally broken command exits `1`. Run your own scenarios with `--scenario-config` and select one or more checks with `--checks data,unicode,journey,a11y`. See the [scenario guide](./references/scenario-doctors.md) and the [case catalog](./references/locale-bug-casebook.md).

### Exit Codes

- `0` means the configured gate found no blocking result. Read `ime.coverage` and `scenarios.coverage` to see which checks ran.
- `1` means findings reached the `--fail-on` threshold or required coverage is missing.
- `2` means invalid arguments, invalid configuration, or an execution error. If a configured IME check crashes, the report records the error when available.

## License

MIT
