# Using Locale QA on Your Own App, with Coding Agents, and in CI

This guide covers checking a **separate application repository** (Path B), handing Locale QA to a **coding agent** (Path C), and wiring Locale QA into **your own repository's GitHub Actions** (Path D).

For first-time installation and the built-in demo (`broken.html` / `fixed.html`), start with the [README Quick Start](../README.md#quick-start) or the [Getting-Started Tutorial](./getting-started-tutorial.md).

---

## 1. Check your own website (from a separate project directory)

Locale QA is not assumed to be published on npm. Keep a local checkout of `locale-qa` once (for example `~/tools/locale-qa`), install its locked dependencies and Chromium there, and invoke `scripts/run-qa.js` directly from **your application's repository root**.

### One-time setup (in the `locale-qa` checkout)

```bash
git clone https://github.com/4yuying/locale-qa.git ~/tools/locale-qa
cd ~/tools/locale-qa
npm ci
npx playwright install chromium
```

On Linux, install Chromium system dependencies and CJK fonts so font forensics reflects sans-serif rendering:

```bash
sudo apt-get update && sudo apt-get install -y fonts-noto-cjk
npx playwright install --with-deps chromium
```

### Run against your app (in your app's repository)

In **Terminal 1** (inside your application directory, e.g. `~/projects/my-web-app`), start your local development or test server using synthetic/test data:

```bash
npm run dev -- --host 127.0.0.1 --port 3000
```

In **Terminal 2** (still inside `~/projects/my-web-app`), run a read-only page audit:

```bash
node ~/tools/locale-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --locales en,de,ja,zh-TW \
  --locale-mode query --locale-param lang \
  --viewports 1280x800,390x844 \
  --crop-dir ./qa-artifacts/crops \
  --out ./qa-artifacts/qa-report.json
```

This command needs no changes to your app. If your app does not switch language with `?lang=`, choose another `--locale-mode` (`query`, `path`, `cookie`, `storage`) or drop `--locales` for a first single-locale run.

**Optional readiness wait (advanced).** If translations or client bundles load asynchronously, add `--ready-selector '<CSS>'` with a selector that **already exists** in your app once it is ready, for example `--ready-selector '[data-i18n-ready]'`. It waits up to 10 seconds for the first visible match; a selector that never appears ends the run with exit `2`. Omit it otherwise.

### How paths resolve across directories

- `--out`, `--crop-dir`, `--screenshot-dir`, `--scenario-config`, and `--ime-config` resolve relative to your **current working directory** (`~/projects/my-web-app`).
- Inside `--scenario-config`, `"adapter"` resolves relative to the scenario JSON file.
- Inside `--ime-config`, `"sourceFiles"` resolve relative to the IME config JSON file.
- Keep your app's scenario/IME configs in your application repo (for example `qa/scenarios.json`) so they version alongside your UI selectors.

### What each check mode runs & how to confirm coverage

| Invocation | What actually runs | How to verify coverage |
| --- | --- | --- |
| Bare `--url` (default `--checks locale`) | Read-only page probes (`network`, `geometry`, `layout`, `font-forensics`, `integrity`; see [layout health rules](./layout-health.md)) plus uncaught JS `pageerror` collection across navigation, readiness, and probe execution | Inspect `localeCoverage.status`, `localeCoverage.completedRuns / plannedRuns`, and per-run `probes` |
| `--checks ime --ime-config <file>` | Static AST scan on configured `sourceFiles` + synthetic DOM composition scenarios on configured `scenarios` | Inspect `ime.coverage.static` and `ime.coverage.synthetic`; `native` stays `unsupported` (manual OS verification) |
| `--checks data,unicode,journey,a11y --scenario-config <file>` | Only the scenarios configured in your JSON file for the selected modules | Inspect `scenarios.coverage.<module>` (`completed / planned`); pass `--require-coverage` or declare `"requiredCoverage"` in JSON |
| Locale matrix | Page checks run per locale × viewport; Synthetic IME runs per scenario × locale × viewport; Scenario Doctors run per scenario × viewport in each scenario's own `environment` (`--locales` does not repeat them per locale) | Compare `localeCoverage.plannedRuns`, `ime.coverage.synthetic.plannedRuns`, and `scenarios.coverage.<module>.planned` with what you expected |
| `--checks all` | Runs `locale` plus every configured `ime` and scenario module; **unconfigured modules report `not_configured`** and the gate shows `coverage: "partial"` with `incompleteChecks` | Never rely on `exit 0` or `criticalCount === 0` alone—check `checks` / `gate.coverage` or add `--require-coverage` |

### Minimal runnable external scenario config

Copy [references/examples/external-app-scenarios.json](./examples/external-app-scenarios.json) into your application repo (for example `qa/scenarios.json`), adjust the route and selectors for your isolated test page, and run:

```bash
node ~/tools/locale-qa/scripts/run-qa.js \
  --checks locale,journey \
  --url http://127.0.0.1:3000 \
  --viewports 1280x800,390x844 \
  --scenario-config ./qa/scenarios.json \
  --require-coverage journey \
  --crop-dir ./qa-artifacts/crops \
  --out ./qa-artifacts/qa-report.json
```

Only point stateful scenarios at local or disposable test environments with synthetic test records—never run automated write scenarios against live production data.

After fixing defects in your application, re-run the **exact same command** and confirm `gate.exitCode === 0`, `localeCoverage.status === "passed"`, and `scenarios.coverage.journey.status === "passed"`.

---

## 2. Use with a coding agent

Locale QA ships an [Agent Skills](https://agentskills.io/specification)-compliant skill in [`skills/locale-layout-qa/SKILL.md`](../skills/locale-layout-qa/SKILL.md). You can either install it directly with the official `skills` CLI:

```bash
npx skills add 4yuying/locale-qa
cd .agents/skills/locale-layout-qa && npm ci && npx playwright install chromium
```

After `npx skills add`, run Locale QA from your application root:

```bash
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --json
```

Point the agent at `.agents/skills/locale-layout-qa/SKILL.md` (see the installed-skill prompt below). The installed skill provides `npm run qa` and `npm run serve:demo` only; regression tests need a source checkout.

or point your coding agent directly to a cloned `locale-qa` checkout:

1. Give your agent:
   - The path to your `locale-qa` checkout and its [`skills/locale-layout-qa/SKILL.md`](../skills/locale-layout-qa/SKILL.md).
   - Your application directory, start command (or already-running loopback URL), and any `qa/scenarios.json` or `qa/ime.json`.
2. Always invoke `--json` in a way that keeps stdout pure JSON:
   - **From any directory (recommended):** `node /path/to/locale-qa/scripts/run-qa.js --url ... --json`
   - **Inside `locale-qa/`:** `npm run --silent qa -- --url ... --json` *(plain `npm run qa` prints an npm banner before stdout and breaks `JSON.parse()`).*
3. Have the agent check, in order:
   - `gate` (`status`, `exitCode`, `reason`)
   - `executionErrors` (missing browser, network failure, readiness timeout, or uncaught `kind: "pageerror"` during navigation/readiness/probes)
   - `localeCoverage`, `ime.coverage`, and `scenarios.coverage`
   - `issues[]` (`id`, `code`, `selector`, `pixelBudget`, `evidence`, `recommendation`, and `cropPath` when DOM numbers alone are ambiguous)

### Copy-paste prompt for an installed skill

```text
Read .agents/skills/locale-layout-qa/SKILL.md first.
Then, from this application's root directory:
1. Verify that my local test server is running at http://127.0.0.1:3000 (or start it with synthetic test data if needed).
2. Run: node .agents/skills/locale-layout-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --locales en,de,ja,zh-TW --locale-mode query --locale-param lang --viewports 1280x800,390x844 --crop-dir ./qa-artifacts/crops --out ./qa-artifacts/qa-report.json --json
3. Check gate, executionErrors, coverage, and issues[]; fix root causes without weakening assertions.
4. Re-run the exact same command and report the final exit code, verified coverage, and remaining manual checks.
```

### Copy-paste prompt for a cloned checkout

```text
Read /path/to/locale-qa/skills/locale-layout-qa/SKILL.md first.
Then audit my web app in /path/to/my-web-app:
1. Verify that my local test server is running at http://127.0.0.1:3000 (or start it with synthetic test data if needed).
2. Run Locale QA from /path/to/my-web-app using:
   node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --locales en,de,ja,zh-TW --locale-mode query --locale-param lang --viewports 1280x800,390x844 --crop-dir ./qa-artifacts/crops --out ./qa-artifacts/qa-report.json --json
   (If ./qa/scenarios.json or ./qa/ime.json exists, include it with --checks all and --require-coverage.)
3. Parse the JSON report and check gate, executionErrors, localeCoverage / scenario coverage, and issues[]. Inspect cropPath images only where DOM geometry alone is ambiguous.
4. Fix the root causes in /path/to/my-web-app without weakening assertions or suppressing errors.
5. Re-run with the exact same command and flags, then report the final exit code, verified coverage, and any items that still require manual verification (native OS IME, screen readers, Safari/Firefox).
```

---

## 3. Integrate into your own GitHub Actions workflow

Use [references/examples/user-ci-locale-qa.yml](./examples/user-ci-locale-qa.yml) as the template in **your application repository** (`.github/workflows/locale-qa.yml`).

### What to customize before enabling

| Placeholder | Replace with |
| --- | --- |
| `APP_START_CMD` | Your app's local test/preview start command (for example `npm run preview -- --host 127.0.0.1 --port 4173`) |
| `APP_URL` | Your loopback URL (`http://127.0.0.1:<port>`) |
| `ref:` on `4yuying/locale-qa` | A verified, pinned commit SHA from `4yuying/locale-qa` `main` (the template pins one whose CI passed) |
| Optional `--ready-selector` | Only if your app loads translations asynchronously: a selector that exists in your app once it is ready. The template leaves it out. |
| `--locales`, `--viewports`, `--scenario-config`, `--require-coverage` | The exact locales, viewports, and required scenario modules your app must pass |

### Repository access

**Public repository (default).** When `4yuying/locale-qa` is public, the template needs no secret or personal access token: `actions/checkout` reads public repositories anonymously. The workflow requests only `contents: read` and sets `persist-credentials: false` on both checkouts so no token stays in the workspace.

**Private repository (optional alternative).** If you use a private copy or fork, GitHub's default `GITHUB_TOKEN` can only check out the repository running the workflow:

1. Create a fine-grained Personal Access Token (or GitHub App installation token) scoped to that repository with **Contents: Read-only**.
2. Save it in your application repository under **Settings → Secrets and variables → Actions** as `LOCALE_QA_REPO_TOKEN`.
3. Uncomment `token: ${{ secrets.LOCALE_QA_REPO_TOKEN }}` in the Locale QA checkout step (keep `persist-credentials: false`).

### Failure semantics and required gates

- **Do not** set `continue-on-error: true` or append `|| true` on the Locale QA step.
- **Exit `0`** means no blocking findings and no missing required coverage. It does not prove that every check ran or that no bugs exist. Use `--require-coverage` when scenario modules are mandatory so missing configs or skipped scenarios fail with exit **`1`** instead of quietly passing.
- **Exit `1`** fails the job on threshold findings (e.g. clipped German text, leaked i18n keys, failing `api_readback`) or missing required coverage.
- **Exit `2`** fails the job on invalid flags/config, server startup/readiness failure, missing Chromium, or uncaught JavaScript `pageerror` exceptions observed during navigation, readiness, probes, IME runs, or scenario setup, steps and cleanup. Exit `2` wins over assertion failures, `--fail-on none`, and `--ignore-code`; findings established before the error stay in the report.
- The `Upload QA report and failure evidence` step uses `if: always()` so `qa-artifacts/qa-report.json`, element crops, and `app-server.log` remain downloadable after a red build without overriding the step's non-zero exit code.

### Verify your CI setup with both passing and failing cases

Before relying on the workflow:

1. **Confirm a passing run exits `0`** and inspect the uploaded `qa-artifacts/qa-report.json` to verify `localeCoverage.completedRuns === localeCoverage.plannedRuns` and any required `scenarios.coverage.<module>.status === "passed"`.
2. **Confirm a real defect fails the job with exit `1`** (for example, temporarily run against `broken.html` or break a test selector/label) and verify crops + JSON report are uploaded.
3. **Confirm missing coverage fails the job with exit `1`** (for example, pass `--require-coverage journey` without configuring a `journey` scenario) rather than passing silently.
