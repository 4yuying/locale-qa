# Scenario doctors

Locale QA uses the same Chromium process for layout, IME Doctor, and configured scenario doctors. Each scenario and viewport gets a fresh browser context. Use explicit expectations for the user action and its observable result. Pin the test data and the reference version when the result depends on them.

## Quick start

```bash
npm ci
npx playwright install chromium

# Casebook starts and stops its own loopback-only demo server
npm run qa -- --casebook fixed --require-coverage data,unicode,journey,a11y
npm run qa -- --casebook broken --require-coverage data,unicode,journey,a11y --out qa-report-casebook.json
```

The fixed casebook exits `0`. The intentionally broken casebook exits `1` and writes its findings. Use the [case catalog](./locale-bug-casebook.md) to select one case or module.

To run the minimal external config, start `npm run serve:demo` in another terminal and use the [example JSON](./scenario-example.json).

```bash
npm run qa -- --checks journey --url http://127.0.0.1:4173 \
  --viewports 1280x800 --scenario-config references/scenario-example.json --json

npm run qa -- --checks all --url http://127.0.0.1:4173/fixed.html --locale zh-TW \
  --viewports 1280x800 --scenario-config references/scenario-example.json \
  --ime-config demo/ime-scenarios.json --out qa-report-combined.json
```

The second command also runs the intentionally faulty IME demo. Without a config or explicit check selection, `npm run qa -- --url <URL>` runs the established read-only Locale QA probes. Select checks with a comma-separated list. New modules explicitly selected without a corresponding scenario produce a configuration error. With `--checks all`, modules without scenarios appear as `not_configured`; the runner only performs the actions declared in the supplied configs. The existing IME config and evidence modes keep their own interface.

## Define a scenario

Use HTTP(S) development or test URLs, stable IDs or data attributes, and test accounts and records. For a backend, write an isolated record per run and include a cleanup operation. Browser isolation only resets browser state. Scenario routes and declared HTTP operations must stay on the configured origin. The casebook backend is an in-memory HTTP API behind the local demo. Records survive browser reload until cleanup or server shutdown.

| Setting | Meaning |
| --- | --- |
| `version`, `scenarios`, `requiredCoverage` | Optional config version `1`, array of scenario objects, and module names required by CI |
| `id`, `module`, `route`, `steps` | Unique scenario ID, one of `data`, `unicode`, `journey`, `a11y`, optional relative URL, and ordered steps with at least one assertion |
| `setup`, `cleanup` | Ordered `request` or `adapter` steps. Cleanup runs after started scenarios even when an assertion, browser action, or setup step fails. |
| `environment` | `uiLanguage`, `browserLocale`, `market`, `addressCountry`, `phoneRegion`, `currency`, `browserTimeZone`, `appTimeZone` |
| `timeoutMs`, `severity`, `evidence` | Defaults to 3000 ms per step and `critical`. Use `warning` when appropriate. Evidence settings are `none`, `crop`, and `page`. |
| `skipReason`, `manualReason` | Use one on a scenario with no operations to record a known exception or human verification requirement. |
| `title`, `impact`, `origin`, `versions` | Optional context and reference versions carried into the report. |

Only `browserLocale` and `browserTimeZone` configure the Chromium context. The report shows Chromium's observed values. Application language, market, currency, and other application settings need real steps or adapter operations and assertions. `uiLanguage` can also supply the URL's `{locale}` in path mode, falling back to `--locale` or the first `--locales` entry when omitted. The browser setting cannot set a backend time zone. Scenarios choose the environment to run in. The legacy `--locales` list does not expand their matrix.

Use `fill`, `click`, `select`, `focus`, `blur`, or `press` with a CSS `selector`. Use `value` for `fill` and `select`, and `key` for `press`. Add `frame` to target a CSS selector inside an iframe. Use `goto` with a relative `path`, or `reload`. `{runId}` in a route, API path, or capture path expands to a random ID per run.

Use `wait` with an observation and `expected` for a readiness condition. A readiness timeout is an execution error. An `assert` normally samples once. Set `waitFor: true` when a contract may take time to hold. If the runner can observe the result and it remains different, the assertion fails. A missing target or unreadable result produces an execution error. To expect an element to be absent, use `read: "count"` with expected `0`. An observed hidden node can use `read: "visible"`.

An inconclusive `wait` stops subsequent actions. Earlier failed assertions remain in the report, and unresolved steps leave the scenario incomplete for required coverage. If the final observation fails to read, polling reports that error rather than treating a stale mismatch as the final result. An uncaught page script error during navigation or steps is recorded in `pageErrors` and prevents a passing or inconclusive scenario from succeeding (`execution_error`).

| Source | Observation |
| --- | --- |
| `dom` | `value`, `text`, `visible`, `required`, `focused`, `attr` with `attribute`, `count`, `enabled`, `editable`, `lang` from the nearest annotated ancestor, including an open shadow host, or `json` from element text |
| `request` | Add `capture: { "method": "PUT", "path": "/api/test/{runId}", "name": "save" }` to a browser action, then assert with `name: "save"` and a `field` array. JSON and URL-encoded forms are supported. |
| `api` | GET a relative `path` and compare an explicit JSON `field` path such as `["profile","name"]`. Use `read: "status"` to assert the HTTP status. |
| `storage` | Use `name` for a key and `read: "local"`, `"json"`, `"session"` or `"session-json"`. |
| `a11y` | Chromium's computed `name`, `description`, `role`, `state`, or `ignored` via CDP. Set `field` for a particular state or relation. Current computed reads apply to CSS targets in the main document. |
| `adapter` | Read a scalar or selected object from a declared module function. |

Exact comparison is the default. Use `match: "contains"` with a string when extra text is permitted, for example a translated visible label that should appear within the accessible name. Product-specific names and intentionally shared words can be part of a scenario's expected value. Add `rule` and `recommendation` for targeted findings.

### Data contracts

Set `contract.kind` on a data assertion. Pass decimal values as strings, including in JSON request and read-back data.

| Kind | Expected value and policy |
| --- | --- |
| `decimal` | Canonical decimal string. `format.decimalSeparator`, `groupSeparators`, `grouping`, `allowPlus`, and `trim` describe the observed syntax when needed. |
| `money` | `{ "amount": "1234.50", "currency": "EUR" }`. Currency must match. |
| `percentage` | Canonical ratio string such as `"0.125"`, with observed `actualScale: "ratio"` or `"percent"`. |
| `quantity` | `{ "value": "1.25", "unit": "m" }`. Optional decimal-string `unitConversions` map observed units to the expected unit. |
| `calendarDate` | Literal ISO date such as `"2024-02-29"`. |
| `instant` | ISO date-time with an explicit offset. Different offsets can represent the same instant. |
| `zonedDateTime` | `{ "local": "...", "timeZone": "...", "instant": "..." }`, or declared rejection. Specify `disambiguation` and a pinned independent expected instant or rejected state. |

Use `storagePrecision` or `displayPrecision` per assertion, with `rounding` set to `reject`, `halfExpand`, `halfEven`, `trunc`, `ceil`, or `floor` as appropriate. Declare null or empty handling using `allowNull` and `empty`, and invalid-text preservation with `invalid: "preserve"` and an expected `{ "invalid": "..." }`. Keep the expected instant or rounding result independent of the application. The checker compares declared contracts against values. It does not parse every locale format automatically or resolve a product's DST policy on its behalf.

### Unicode and form contracts

Use `{ "kind": "text", "normalization": "preserve" }` or explicitly choose `NFC`, `NFD`, `NFKC`, or `NFKD`. A text contract can declare `unit` as `utf8-bytes`, `utf16-code-units`, `code-points`, or `graphemes`. Add `max` and the exact original `input` to verify the truncation boundary. A `boundary` override can require a full code point or grapheme. The comparator checks declared expected content and detects lone surrogates. A `record-ids` contract checks the IDs returned by search or stored after deduplication. A `reference` contract compares an observed `{ version, value }` with the requested reference version. A version mismatch requires review.

For international forms, model the fields the product supports, the request the browser actually sends, and the server's response and read-back. Use stable, pinned data or an adapter for phone and address metadata. The included UK phone and two-country address examples cover specific product rules. Actual number assignment, availability, reachability, and postal delivery require suitable providers or separate verification. Segmentation and normalization use the recorded environment's Unicode/ICU implementation and pinned literal examples. The suite does not download the Unicode conformance corpus at runtime. [Unicode UAX #29](https://www.unicode.org/reports/tr29/) · [Unicode UAX #15](https://www.unicode.org/reports/tr15/) · [libphonenumber](https://github.com/google/libphonenumber) · [libaddressinput](https://github.com/google/libaddressinput)

### Journey and accessibility contracts

Compare business identity, quantity, required fields, language preference, and success or failure across the actual steps. A market change may have a different expected result from a UI language switch. The local booking iframe exercises the embedded UI only. Live third-party behavior needs a configured, observable test integration.

A11y assertions use Chromium computed information as well as DOM focus and language. Record actual names, descriptions, roles, states, and relationships after the relevant interaction. The browser report identifies simulator coverage as unconfigured and native and manual coverage as requiring follow-up. A human using a native screen reader should record OS, browser, reader versions, locale, scenario, announcement, and focus behavior. The IME evidence modes continue to distinguish static, synthetic, and native coverage. [Chromium CDP Accessibility](https://chromedevtools.github.io/devtools-protocol/tot/Accessibility/) · [W3C Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html)

## Add a trusted local adapter

Set `"adapter": "./qa-adapter.mjs"` in the scenario JSON. The path resolves relative to the config. The module exports a default object of explicitly named operations. TypeScript is supported when the Node runtime can load local TypeScript modules. Keep dev endpoints isolated and use a Node version with compatible type stripping.

```js
export default {
  async switchLanguage({ page }, { language }) {
    await page.getByTestId('language-setting').selectOption(language);
  },
  async savedRecord({ context, baseURL, runId }) {
    const response = await context.request.get(new URL(`/api/test/${runId}`, baseURL));
    try {
      if (!response.ok()) throw new Error(`Test record read failed with HTTP ${response.status()}`);
      const { id, language } = await response.json();
      return { value: { id, language }, evidenceType: 'api_readback' };
    } finally {
      await response.dispose();
    }
  }
};
```

Call it with `{ "op": "adapter", "name": "switchLanguage", "args": { "language": "ja" } }` and read via `{ "op": "assert", "source": "adapter", "name": "savedRecord", "field": ["language"], "expected": "ja" }`. The runtime passes `environment`, `signal`, and the browser and run context. Honor cancellation in adapters, and surface unavailable app capabilities using an error with `code: "SCENARIO_UNSUPPORTED"`. Adapters execute with local Node privileges. Review their code and use environment credentials only where the test explicitly needs them.

## Read results and run in CI

The report adds `schemaVersion: 2` and `scenarios` when a scenario doctor is selected or listed in `--require-coverage`. Existing summary, issue IDs, matrix rows, and IME fields retain their previous shape. `scenarios.coverage` lists planned and conclusively completed runs (including unselected required modules as `not_configured`), with individual outcomes in `scenarios.results`. `not_configured`, `unsupported`, `manual_required`, `skipped`, and `needs_review` cannot satisfy required coverage. Failed assertions remain completed runs and follow the severity gate. A read, setup, or uncaught page error exits `2`. A severity failure or missing required coverage exits `1`. `--fail-on none` applies only to severity.

`gate.exitCode` is the applied command result. Page coverage is reported separately in `localeCoverage`. The report file is replaced atomically. If writing it fails, `--json` still emits the collected findings and an output error with exit code 2. Concurrent invocations using the same explicit `--out` path keep only the last completed write. Use distinct paths to retain both reports. Screenshot and crop filenames include a run ID to prevent accidental replacement.

Separate evidence labels identify DOM, request payload, API read-back, browser storage, computed accessibility, and adapter observations. An outgoing payload alone cannot establish persistence. Use synthetic data, select only relevant fields, and use `redact: true` on assertions that should omit actual and expected values. The runner masks common credential keys in JSON evidence. If needed, use `--crop-dir` to capture a failed target within the existing crop budget or choose `evidence: "page"` with `--screenshot-dir`. The runner attempts one screenshot per failing scenario and masks common form fields and elements marked `data-private`. Use staging data and review images before sharing. Geometry findings retain their layout pixel budgets.

In a source checkout of the repository, use `npm test` for the established Locale QA and IME suites plus the new contract and casebook checks. For a product CI run, use its local test URL and `--require-coverage data,unicode,journey,a11y` or declare it in the JSON. For an agent rerun, use `node scripts/run-qa.js ... --json` so stdout contains only JSON. Consult `scenarios.results[].steps` and the evidence source before attributing a failure to a handler or storage layer. [Playwright Browser](https://playwright.dev/docs/api/class-browser) · [Playwright APIRequestContext](https://playwright.dev/docs/api/class-apirequestcontext)

## Use from another checkout

Install the dependencies and Chromium in the Locale QA checkout. Keep the scenario JSON and its optional adapter in the application checkout and start that application's test server. From the application directory, call `node /path/to/locale-qa/scripts/run-qa.js --checks journey --url http://127.0.0.1:5173 --scenario-config ./qa/scenarios.json --require-coverage journey --json`. The adapter resolves relative to the scenario JSON. Point the agent to the [skill instructions](../skills/locale-layout-qa/SKILL.md), fixture expectations, and a test account if needed. Execution and pass/fail checks run locally without an AI service. For a complete separate-repo walkthrough, [runnable external scenario example](./examples/external-app-scenarios.json), and a copyable [user GitHub Actions workflow](./examples/user-ci-locale-qa.yml), see [references/ci-integration.md](./ci-integration.md).
