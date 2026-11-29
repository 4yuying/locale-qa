# Locale QA

**Multilingual web testing for developers and coding agents.**

*Test how your app behaves across languages.*

Locale QA checks how web apps render text, handle input, preserve data, and complete user flows across locales. It uses Playwright and Chromium to run repeatable checks and produce reports you can use to investigate a failure and verify a fix.

[繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

The package, CLI bin, and skill ID retain the name `locale-layout-qa` for existing installations and scripts.

## Problems you can reproduce

- A translated button clips its German label. [Layout demo](./demo/broken.html)
- Confirming an IME candidate with Enter sends a chat message too early. [IME example report](./references/ime-example-report.json)
- A localized amount changes when you edit it, save it, or reload the page. [Casebook](./references/locale-bug-casebook.md#cases)
- Switching country hides a field that checkout still requires, or switching language leaves an accessible name in the previous language. [Casebook](./references/locale-bug-casebook.md#cases)
- An API accepts mixed-script text, then drops a supplementary Han character and part of a joined emoji when it saves the record. [Casebook](./references/locale-bug-casebook.md#cases)

![Actual Locale QA screenshot crop highlighting an ellipsized German button label](./references/images/truncated-german-button.png)

The crop comes from the faulty layout demo. Locale QA reports `TEXT_TRUNCATED` and points to the affected button.

## Quick start

From this checkout, use Node.js 22 or later. Install dependencies, install Chromium, and start the demo server.

```bash
npm ci
npx playwright install chromium
npm run serve:demo
```

If port 4173 is occupied, choose a free port, for example `PORT=4174 npm run serve:demo`, and use the printed URL.

With the demo server running, open a second terminal in the checkout and run:

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --out qa-report.json
```

The demo contains intentional defects. Expect exit code `1`, a summary in the terminal, and `qa-report.json` in the checkout. Start your own audit by replacing `--url` with a development or test page. Add `--crop-dir qa-shots` to save eligible findings as element crops. For locale switching and synthetic IME setup, see the [skill guide](./SKILL.md) and [IME guide](./references/ime-doctor.md).

## What it checks

| Area | Examples |
| --- | --- |
| Layout and fonts | Overflow, clipped text, overlapping elements, and unintended CJK font fallback |
| Translation integrity | Leaked translation keys, unresolved interpolation, and incorrect language or RTL direction |
| IME input | Premature submission, dismissal during composition, and unwanted changes to draft text or focus |
| Numbers and dates | Precision loss, decimal separator and currency mistakes, changed calendar dates, and incorrect handling of daylight-saving transitions |
| Unicode and forms | Text damaged on read-back, invalid truncation, inconsistent normalization or record matching, and incorrect country-specific field rules |
| User journeys | Lost drafts or cart contents, hidden required fields, and an embedded view left in the wrong language |
| Accessibility | Incorrect computed names, descriptions, roles, states, or error associations, and misplaced focus after a language switch |

## Page checks and scenarios

A URL runs the default **page checks** for layout, fonts, and translation integrity. These checks load and inspect the page. You can run them against multiple locales and viewports or use pseudo-localization to stress text expansion. [Page-check options](./SKILL.md#cli-options--exit-codes)

**Scenarios** exercise application behavior. Supply the target fields, actions, completion conditions, and expected results. For storage checks, also provide a way to read the record back. Use a test environment for steps that submit forms or change data. Select `data`, `unicode`, `journey`, or `a11y` with `--checks` and provide `--scenario-config`. IME checks use a separate `--ime-config` for source files and synthetic interactions. `--checks all` combines page checks and configured scenarios in one report. [Scenario guide](./references/scenario-doctors.md) · [Minimal scenario config](./references/scenario-example.json) · [IME guide](./references/ime-doctor.md)

## Reports, agents, and CI

The JSON report includes rule codes and selectors or source locations. Scenario results add the failed step, environment, actual and expected values, and the evidence source — and the terminal summary prints the evidence source and expected vs. observed values directly (respecting `redact: true`). Evidence can come from the DOM, a request payload, an API read-back, or Chromium's accessibility tree. Eligible findings can include cropped screenshots. Use the coverage section to see what ran.

Use test accounts and synthetic data. Screenshots are opt-in and mask form controls and elements marked `data-private`. Reports may still include readable page text, source excerpts, or selected scenario values. Review evidence before sharing.

Ask your coding agent to read [SKILL.md](./SKILL.md), select a check, and run the CLI with `--json`. It can use the reported location and evidence to investigate a fix, then rerun the same case. The [CI workflow](./.github/workflows/ci.yml) runs `test:demo`, `test:ime`, and `test:scenarios` in independent jobs. Use `--fail-on` to set the severity gate, `--require-coverage` for required scenario modules, and the IME config's coverage settings for IME evidence modes.

| Exit | Meaning |
| --- | --- |
| `0` | The configured gates passed. Check coverage for which checks ran. |
| `1` | Findings reached the severity threshold or required coverage was missing. |
| `2` | Configuration, arguments, or execution failed. |

Inspect `gate.exitCode` and `gate.reason` for the command result, then check `localeCoverage`, `ime.coverage`, or `scenarios.coverage` for the checks you selected. A page that returns HTTP 404 or 500 reports a network finding and skips content probes. If a page cannot load, the report retains completed results from other pages and exits `2`. An IME-only run without configured checks reports `not_run` and exits `0` unless coverage is required. For applications that render translations asynchronously, pass `--ready-selector '#app-ready'` with your own visible completion marker. The page check waits up to 10 seconds.

For clean JSON stdout use `node scripts/run-qa.js … --json` or `npm run --silent qa -- … --json`. Find the rule, selector or scenario step, and suggested next action under `issues`. After changing the app, rerun with the same flags and check that the relevant probe ran and the finding is gone.

## Fit and coverage

Locale QA uses Playwright for browser actions and Chromium's DevTools Protocol for font and accessibility data. Keep your existing browser tests for general interactions, your translation framework for messages and locale handling, and your accessibility tools for broader audits. Locale QA groups multilingual checks and their evidence in one report.

Scenario results depend on the configured expectations and observation source. A captured request shows what the browser sent. A read-back shows what the configured source returned. Reports distinguish unconfigured, unsupported, skipped, and errored checks from completed checks. Automated browser coverage is Chromium. Synthetic IME events and the computed accessibility tree cover browser behavior. Use native input methods and screen readers to verify OS-level behavior and announcements. [IME evidence levels](./references/ime-doctor.md) · [Scenario coverage and limitations](./references/scenario-doctors.md#read-results-and-run-in-ci)

## Bug casebook

The casebook has 22 faulty and corrected pairs. It starts a local test server and runs the same assertions against either variant. Cases inspired by reported issues reproduce a related failure in a local fixture. The case catalog records the source and scope of each example. [Case catalog](./references/locale-bug-casebook.md)

```bash
npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
```

In a real run, the broken variant exited `1`. The API responded with HTTP 200, but the text it returned was missing `𠮷` and parts of the joined emoji. The fixed variant passed the same assertions with exit code `0`. These fields are from the broken run's JSON finding:

```json
{
  "code": "UNICODE_TEXT_ROUNDTRIP",
  "scenarioId": "raw-roundtrip-broken",
  "step": 8,
  "evidence": { "source": "api_readback", "httpStatus": 200 }
}
```

## Help, contributing, and license

Run `npm run qa -- --help` for CLI options and `npm test` for the project's regression suite. When filing an issue, include the command, browser and locale, and relevant report fields with test data. The project uses the [MIT license](./LICENSE).
