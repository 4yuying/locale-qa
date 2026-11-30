# IME Doctor

IME Doctor adds source analysis and configured Chromium interactions to the existing Locale QA runner. Use it for fields where composing Chinese, Japanese, or Korean text can trigger an app action or change the draft. Choose one field and write down what should happen while a candidate is active, on commit or cancel, and during ordinary typing.

## Run the checks

From the repository root, run `npm ci` and `npx playwright install chromium`. Start `npm run serve:demo` in its own terminal.

```bash
# Existing Locale QA probes
npm run qa -- --url http://127.0.0.1:4173/fixed.html --locale zh-TW

# IME Doctor on the demo, including source analysis
npm run qa -- --checks ime --url http://127.0.0.1:4173/ime.html \
  --viewports 1280x800 --ime-config demo/ime-scenarios.json --out qa-report-ime.json

# Run both modules and save screenshots of failures
npm run qa -- --checks all --url http://127.0.0.1:4173/fixed.html --locale zh-TW \
  --viewports 1280x800 --ime-config demo/ime-scenarios.json \
  --screenshot-dir qa-shots --out qa-report-combined.json
```

The demo config intentionally produces a send-on-composition failure. Both IME commands exit with status 1 and write their reports. See the [generated example](./ime-example-report.json).

To run source checks without Chromium, save this JSON as `qa-ime-static.json` in the repository root and run `npm run qa -- --checks ime --ime-config qa-ime-static.json --fail-on warning`. The demo source contains intentional static risks, so the warning threshold produces exit 1.

```json
{
  "sourceFiles": ["demo/ime.js"],
  "requiredCoverage": ["static"]
}
```

## Configure a browser scenario

Use an HTTP or HTTPS development or test environment with mock submissions, local counters, or other test-safe actions. The runner loads configured scenario routes and interacts with the declared input. A scenario's normal Enter or Escape can execute the app's real handler. A fresh browser context still shares any persistent app backend, so reset or isolate test-side state as needed. Use sample text and test data when saving event traces or screenshots.

```json
{
  "sourceFiles": ["ime.js"],
  "requiredCoverage": ["static", "synthetic"],
  "scenarios": [
    {
      "id": "chat-commit-and-send",
      "route": "/ime.html",
      "type": "compose",
      "selector": "#chat-corrected",
      "text": "日本語",
      "compositionKey": "Enter",
      "normalKey": "Enter",
      "counterSelector": "#chat-corrected-count",
      "expect": {
        "duringComposition": { "actionCount": 0, "value": "日本語", "focused": true },
        "afterComposition": { "actionCount": 0, "value": "日本語" },
        "afterNormalAction": { "actionCount": 1 }
      }
    }
  ]
}
```

This example assumes the config is next to `demo/ime.js`. Source paths are relative to the JSON file and can also be absolute. `route` is optional and resolves against the target URL on the same origin. It can include `{locale}` (which requires `--locale` or `--locales`), and query-mode Locale QA supplies the configured locale query parameter. Runtime scenarios use the selected locale and viewport matrix with a fresh browser context for each scenario. In a combined pseudo-localization run, the layout page gets pseudo-localized and the scenario uses an unmodified page.

| Field | Behavior |
| --- | --- |
| `id`, `type`, `selector`, `text` | Required. Use a unique ID, `compose` or `english`, a unique CSS selector, and sample text. The English control uses printable ASCII. |
| `compositionKey` | Optional `Enter`, `Escape`, `ArrowUp`, or `ArrowDown` for a `compose` scenario. Supply a `duringComposition` expectation. |
| `normalKey` | Optional `Enter` or `Escape`, delivered by Playwright after composition or English typing. Supply an `afterNormalAction` expectation. |
| `counterSelector`, `visibilitySelector` | Use unique CSS selectors. The counter must display a non-negative integer and represent an app action, such as a send or a search callback. The visibility target can be hidden or removed by the app. |
| `expect` | At least one checkpoint. `compose` supports `duringComposition`, `afterComposition`, and `afterNormalAction`. `english` supports `afterTyping` and `afterNormalAction`. A checkpoint can assert `value`, `focused`, `visible`, and `actionCount`, with selectors required for the last two. |
| `repeat` | From 1 to 10, default 1. A repeated scenario keeps previous app state and edits at the current selection. Use an array of expectations with one entry per repetition for changing totals or text. |
| `settleMs` | Observation delay at each checkpoint, 0 to 5000 ms, default 0. Set it beyond the known debounce or action latency when testing asynchronous behavior. Use cumulative counters to catch transient or duplicate actions. |
| `timeoutMs` | Timeout for navigation, control discovery and individual interactions, 100 to 30000 ms, default 3000. |
| `severity`, `recommendation` | Optional. A mismatch is `critical` by default and can be set to `warning`. `recommendation` adds scenario-specific advice to the issue. |

A composition checkpoint samples the draft and app state after the scripted update and optional composing keydown. The next checkpoint samples after the composition ends and its terminal keyup where applicable. For Escape, the harness rolls back its own edit if the input, focus, value, and selection still match that edit. It preserves app changes so the report can show their effects.

For a modal, assert `visible: true` during the composing Escape and `visible: false` after an ordinary Escape. For search, declare whether a search callback is allowed during composition. Use the callback count to compare live and commit-only policies. For input replacement, assert the intended text and focus and inspect the recorded node and selection. Replacement can pass when its observable behavior meets the expectation.

## Read the evidence and CI result

Source findings are warnings with a line, column, code, excerpt, user impact, suggested fix, and reproduction. A file may need review when the analyzer cannot establish the behavior of a handler. It examines supported native listeners and React-style JSX handlers. It recognizes representative direct and native event guards, simple same-file guard helpers, and local composition state maintained by start and end handlers. The initial rules are:

| Rule | Source pattern |
| --- | --- |
| `IME_ENTER_SUBMIT` | Unmodified Enter in a keydown path can reach a recognizable submit or send action while composing. |
| `IME_ESCAPE_DISMISS` | Unmodified Escape in a keydown path can reach a recognizable dialog dismissal while composing. |
| `IME_COMPOSING_VALUE_REWRITE` | An input handler can directly transform the editable value or a recognized controlled JSX value while composing. |

The analyzer covers recognizable patterns in JS, JSX, TS, and TSX. It does not resolve arbitrary imports, wrappers, event delegation, framework templates, or cross-file state. Keyboard shortcuts beyond the listed keys, search timing, remount consequences, and duplicate actions are scenario concerns. A source file with no supported handlers is skipped. Investigate uncertain paths with a focused scenario or a native run.

Synthetic results include the browser version, OS platform, locale, viewport, reproduction settings, expected values, actual observations, and event order. `IME_SCENARIO_MISMATCH` points to the scenario and carries its mismatched checkpoints. A composing action is synthetic DOM dispatch with one scripted update. It does not drive the operating system's candidate UI, emulate every event order, or cause browser default actions from untrusted composition events. Ordinary typing and keys use Playwright within that synthetic test. The harness supports top-document text, search, telephone, and URL inputs and textareas. Password fields, shadow-root and iframe inputs, and custom editors are outside this coverage.

The JSON adds optional `ime` fields when IME Doctor is selected. Existing top-level fields and Locale QA `matrix` rows retain their meaning. Findings from both modules share `issues`, `LLQA-*` IDs, severity counts, and `--fail-on`. Read `ime.coverage` for the configured, planned, and completed work in each mode. `ime.results` shows passed, failed, skipped, unsupported, needs-review, and execution-error outcomes. `--ignore-code` can suppress issue records while coverage and the original scenario outcomes stay visible. `--screenshot-dir` saves the final page for failed synthetic scenarios, and the event trace carries the intermediate checkpoints.

The runner waits within `timeoutMs` for a visible, editable target and a numeric configured counter. A page script error during navigation is recorded as an execution error. Synthetic insertion uses the field state after the application handles the pre-edit events, and Escape only undoes the harness edit. A canceled composition start receives the required empty composition end event, then stops with `needs-review`. If ordinary typing loses focus, the harness stops typing and does not send the remaining text or subsequent normal key. [UI Events composition cancellation](https://www.w3.org/TR/uievents/#canceling-composition-events)

Counter- or focus-only scenarios omit preloaded field values and printable event data from their traces. If a checkpoint asserts a value, its observations include the field value. Configured test input remains in reproduction metadata.

Screenshots are opt-in and mask common form controls and regions marked `data-private`. IME traces may include text from the selected field and static source excerpts. Use synthetic inputs in a test environment and review output before sharing.

`requiredCoverage` accepts `static`, `synthetic`, and `native`. A completed static review satisfies the source coverage requirement and still counts warnings toward the severity threshold. Required synthetic runs must return a conclusive pass or failure at every planned matrix position. Missing coverage exits with status 1 even with `--fail-on none`. Execution errors exit with status 2. Native coverage is unavailable in the automated runner. An unconfigured optional mode is visible as skipped, and it does not affect the gate.

## Verify a real input method

1. Open [the local IME Doctor demo](http://127.0.0.1:4173/ime.html) in the browser you want to verify. Install and select the OS input source you want to test, such as Microsoft Pinyin, macOS Japanese Romaji, or a Korean two-set keyboard.
2. In the event inspector, select the fixture, fill in the OS version, browser version, and input method, and choose **Start manual run**. Use sample text. The recorder masks text and printable keys by default.
3. Compose using the OS candidate UI. In the chat field, confirm with Enter and press Enter again after commit. Watch the send counter at both steps. In the dialog, press Escape during composition, then press Escape after composition and watch the panel and counter. In the limit fixture, compose four or more code points and inspect the draft before and after commit.
4. Repeat on the corrected fixture and try normal English input and the intended action. Choose the manual outcome and use **Download local trace** to save the environment and events. Attach that trace to the issue or review with the observed behavior. The automatic report continues to show native coverage as unavailable.
5. Use **Run synthetic sample** to compare the demo with scripted events. A trusted event flag alone does not identify a native IME run.

Browser and IME event order can vary. Record the exact environment for each result, particularly when deciding whether a browser-specific workaround applies. See [the research notes](./ime-research.md) for the event model, existing tools, and references.
