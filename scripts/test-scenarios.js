import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runQA } from './run-qa.js';
import { loadScenarioConfig } from './scenarios/config.js';
import { runScenarioJob } from './scenarios/runtime.js';
import { startDemoServer } from './serve-demo.js';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('./run-qa.js', import.meta.url));
const modules = ['data', 'unicode', 'journey', 'a11y'];

async function runCli(args, env = process.env) {
  try {
    const { stdout, stderr } = await run(process.execPath, [cli, ...args], { env, maxBuffer: 8 * 1024 * 1024 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

function readCasebookRun(run, expectedOutcome, expectedExitCode) {
  let report;
  try {
    report = JSON.parse(run.stdout);
  } catch {
    assert.fail(`Casebook did not return JSON (exit ${run.code}): ${run.stderr || run.stdout.slice(0, 2000)}`);
  }
  const unexpected = (report.scenarios?.results ?? [])
    .filter(({ outcome }) => outcome !== expectedOutcome)
    .map(({ id, outcome, reason, steps, cleanup }) => ({
      id, outcome, reason,
      steps: steps.filter(({ outcome: stepOutcome }) => stepOutcome !== 'passed'),
      cleanup: cleanup.filter(({ outcome: stepOutcome }) => stepOutcome !== 'passed')
    }));
  assert.equal(run.code, expectedExitCode, JSON.stringify({
    gate: report.gate, coverage: report.scenarios?.coverage, errors: report.executionErrors, unexpected, stderr: run.stderr
  }, null, 2));
  return report;
}

test('casebook proves paired app behavior across all four modules', async () => {
  const args = ['--viewports', '1280x800', '--concurrency', '4', '--require-coverage', modules.join(','), '--json'];
  const fixed = readCasebookRun(await runCli(['--casebook', 'fixed', ...args]), 'passed', 0);
  const broken = readCasebookRun(await runCli(['--casebook', 'broken', ...args]), 'failed', 1);
  assert.equal(fixed.schemaVersion, 2);
  assert.equal(fixed.summary.passed, true);
  assert.equal(broken.summary.passed, false);
  assert.equal(fixed.issues.length, 0);
  assert.deepEqual(broken.scenarios.missingRequiredCoverage, []);
  assert.deepEqual(Object.keys(fixed.scenarios.coverage), modules);
  const fixedCases = fixed.scenarios.results;
  const brokenCases = broken.scenarios.results;
  assert.ok(fixedCases.length >= 12);
  assert.equal(new Set(fixedCases.map(({ caseId }) => caseId)).size, fixedCases.length);
  assert.deepEqual(brokenCases.map(({ caseId }) => caseId), fixedCases.map(({ caseId }) => caseId));
  for (const result of fixedCases) {
    assert.equal(result.outcome, 'passed', JSON.stringify(result));
    assert.ok(result.impact && result.origin.type && Object.keys(result.versions).length);
    assert.ok(result.steps.some((step) => step.op === 'assert' && step.evidence));
  }
  for (const result of brokenCases) {
    assert.equal(result.outcome, 'failed', JSON.stringify(result));
    assert.ok(broken.issues.some(({ scenarioId }) => scenarioId === result.id));
    assert.ok(result.cleanup.every(({ outcome }) => outcome === 'passed'));
  }
  assert.ok(broken.issues.some(({ caseId, actual }) =>
    caseId === 'address-country' && actual === 'Blocked by field validation'));
  assert.ok(broken.issues.some(({ evidence }) => evidence.source === 'browser_accessibility'));
  assert.ok(broken.issues.some(({ evidence }) => evidence.source === 'api_readback'));
  assert.ok(broken.issues.some(({ evidence }) => evidence.source === 'request_payload'));
  assert.equal(fixed.scenarios.coverage.a11y.evidenceCoverage.native, 'manual_required');
});

test('casebook records a rejected submission without polling for success', async (t) => {
  const { server, url } = await startDemoServer(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const [serveDemo] = server.listeners('request');
  const fixture = await fs.readFile(new URL('../demo/casebook-unicode.html', import.meta.url), 'utf8');
  // Simulate an observation becoming unavailable after the first read of
  // the terminal rejection. Re-reading this outcome should be unnecessary.
  const page = fixture.replace('</body>', `<script>
    const status = document.getElementById('status');
    const readText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText').get;
    let rejectionReads = 0;
    Object.defineProperty(status, 'innerText', {
      get() {
        const value = readText.call(this);
        if (value === 'Rejected by API' && ++rejectionReads > 1) {
          throw new Error('Fixture status read unavailable');
        }
        return value;
      }
    });
  </script></body>`);
  server.removeListener('request', serveDemo);
  server.on('request', (request, response) => {
    if (new URL(request.url, url).pathname !== '/casebook-unicode.html') return serveDemo(request, response);
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  });
  const { loadCasebook } = await import('./casebook/index.js');
  for (const [variant, outcome, exitCode] of [['broken', 'failed', 1], ['fixed', 'passed', 0]]) {
    const report = await runQA({
      url, checks: 'unicode', viewports: '800x600',
      scenarioConfig: await loadCasebook(variant, 'one-part-name')
    });
    const [result] = report.scenarios.results;
    assert.equal(report.gate.exitCode, exitCode, JSON.stringify(result));
    assert.equal(result.outcome, outcome);
    assert.deepEqual(report.issues.map(({ actual }) => actual),
      variant === 'broken' ? ['Rejected by API', '400', "Amélie O'Connor-Sato"] : []);
    assert.equal(result.cleanup[0].outcome, 'passed');
  }
});

test('shared report combines Locale QA, IME Doctor, and explicitly configured scenarios', async () => {
  const response = await runCli([
    '--checks', 'all', '--casebook', 'fixed', '--case', 'localized-money', '--locale', 'zh-TW',
    '--ime-config', 'demo/ime-scenarios.json', '--json'
  ]);
  assert.equal(response.code, 1, response.stderr);
  const report = JSON.parse(response.stdout);
  assert.equal(report.matrix[0].criticalCount, 0);
  assert.ok(report.ime.results.some(({ outcome }) => outcome === 'passed'));
  assert.equal(report.scenarios.coverage.data.status, 'passed');
  for (const module of ['unicode', 'journey', 'a11y']) {
    assert.equal(report.scenarios.coverage[module].status, 'not_configured');
  }
  assert.ok(report.issues.some(({ probe }) => probe === 'ime'));
  assert.equal(report.scenarios.results.length, 1);
});

test('coverage gate differentiates missing, manual, skipped, unsupported, drift and errors', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-doctors-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const { server, url } = await startDemoServer(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const missing = await runCli(['--checks', 'data']);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /requires at least one configured data scenario/);
  const notConfigured = await runCli([
    '--checks', 'all', '--url', `${url}/fixed.html`, '--viewports', '1280x800',
    '--require-coverage', 'data', '--fail-on', 'none', '--json'
  ]);
  assert.equal(notConfigured.code, 1);
  const emptyReport = JSON.parse(notConfigured.stdout);
  assert.equal(emptyReport.scenarios.coverage.data.status, 'not_configured');
  assert.deepEqual(emptyReport.scenarios.missingRequiredCoverage, ['data']);

  const adapter = path.join(temp, 'local-adapter.mjs');
  await fs.writeFile(adapter, `export default {
    unavailable() {
      throw Object.assign(new Error('Fixture has no native accessibility provider'), { code: 'SCENARIO_UNSUPPORTED' });
    },
    reference() {
      return { value: { version: 'fixture-2', value: '+442079460958' }, evidenceType: 'database' };
    }
  }`);
  const filename = path.join(temp, 'scenarios.json');
  await fs.writeFile(filename, JSON.stringify({
    adapter: 'local-adapter.mjs', requiredCoverage: ['a11y', 'journey', 'unicode'],
    scenarios: [
      { id: 'native', module: 'a11y', manualReason: 'Screen reader walkthrough' },
      { id: 'skip', module: 'journey', skipReason: 'Fixture service disabled' },
      { id: 'unsupported', module: 'a11y', route: '/fixed.html', steps: [
        { op: 'assert', source: 'adapter', name: 'unavailable', expected: true }
      ] },
      { id: 'version-drift', module: 'unicode', route: '/fixed.html', steps: [
        { op: 'assert', source: 'adapter', name: 'reference', contract: { kind: 'reference', version: 'fixture-1' },
          expected: '+442079460958' }
      ] }
    ]
  }));
  const audit = await runCli([
    '--checks', 'a11y,journey,unicode', '--url', url,
    '--scenario-config', filename, '--viewports', '1280x800', '--json'
  ]);
  assert.equal(audit.code, 1, audit.stderr);
  const report = JSON.parse(audit.stdout);
  assert.deepEqual(report.scenarios.results.map(({ outcome }) => outcome), ['manual_required', 'skipped', 'unsupported', 'needs_review']);
  assert.equal(report.scenarios.results.at(-1).steps[0].evidence.source, 'database');
  assert.deepEqual(report.scenarios.missingRequiredCoverage, ['a11y', 'journey', 'unicode']);
  assert.equal(report.issues.length, 0);
  assert.equal(report.summary.passed, false);

  await fs.writeFile(filename, JSON.stringify({ scenarios: [{
    id: 'unsafe', module: 'data', route: 'https://example.com/', steps: [{ op: 'assert' }]
  }] }));
  const invalid = await runCli(['--checks', 'data', '--scenario-config', filename, '--url', url]);
  assert.equal(invalid.code, 2);
  assert.match(invalid.stderr, /same-origin relative/);
});

test('runner preserves source boundaries, redacts evidence, and cleans up after an error', async (t) => {
  const { server, url } = await startDemoServer(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const api = '/casebook-api/{runId}';
  const report = await runQA({
    url: `${url}/?access_token=ignore-this-value`, viewports: '1280x800', checks: 'journey', scenarioConfig: {
      scenarios: [{
        id: 'cleanup', module: 'journey', timeoutMs: 1500, route: '/fixed.html?run={runId}&cookie=hide-this-value',
        environment: { uiLanguage: 'zh-TW', browserLocale: 'ja-JP', market: 'HK', browserTimeZone: 'Asia/Kathmandu' },
        setup: [{ op: 'request', method: 'PUT', path: api, body: {
          record: { id: 'test-1', authToken: 'should-never-appear' }
        } }],
        steps: [
          { op: 'assert', source: 'api', path: api, field: ['record'],
            expected: { id: 'test-1', authToken: 'should-never-appear' } },
          { op: 'assert', source: 'dom', selector: '#missing-field', read: 'value', expected: 'expected', timeoutMs: 100 }
        ],
        cleanup: [{ op: 'request', method: 'DELETE', path: api }]
      }]
    }
  });
  const [result] = report.scenarios.results;
  assert.equal(result.outcome, 'execution_error');
  assert.equal(result.environment.observedBrowserLocale, 'ja-JP');
  // Chromium may normalize the IANA zone to an alias.
  assert.match(result.environment.observedBrowserTimeZone, /^Asia\/Kat(hmandu|mandu)$/);
  assert.equal(result.cleanup[0].httpStatus, 204);
  assert.ok(JSON.stringify(report).includes('[redacted]'));
  const serialized = JSON.stringify(report);
  for (const secret of ['should-never-appear', 'ignore-this-value', 'hide-this-value']) {
    assert.ok(!serialized.includes(secret));
  }
  const { searchParams } = new URL(result.url);
  assert.equal((await fetch(`${url}/casebook-api/${searchParams.get('run')}`)).status, 404);
});

test('scenario faults can save one crop through the shared screenshot budget', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-doctors-crop-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const audit = await runCli([
    '--checks', 'a11y', '--casebook', 'broken', '--case', 'a11y-dialog-focus-language',
    '--crop-dir', directory, '--max-crops', '1', '--json'
  ]);
  assert.equal(audit.code, 1, audit.stderr);
  const report = JSON.parse(audit.stdout);
  assert.equal(report.summary.cropsSaved, 1);
  assert.equal((await fs.readdir(directory)).length, 1);
  const [{ cropPath }] = report.issues.filter((issue) => issue.cropPath);
  const png = await fs.readFile(cropPath);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
});

async function serveFixture(t, handle) {
  const server = createServer(handle);
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('journey language observations honor shadow hosts and explicit overrides', async (t) => {
  const url = await serveFixture(t, (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><body>
      <div id="host" lang="ja"></div>
      <script>
      document.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML =
        '<span id="inherited">日本語</span><span lang="" id="unknown">?</span>' +
        '<span lang="fr" id="override">Bonjour</span>';
      </script></body></html>`);
  });
  const lang = (selector, expected) => ({ op: 'assert', selector, read: 'lang', expected });
  const report = await runQA({
    url, viewports: '800x600', checks: 'journey',
    scenarioConfig: { scenarios: [
      { id: 'language-inheritance', module: 'journey', steps: [
        lang('#inherited', 'ja'), lang('#override', 'fr'), lang('#unknown', '')
      ] },
      { id: 'incorrect-expected-language', module: 'journey', steps: [lang('#inherited', 'en')] }
    ] }
  });
  assert.deepEqual(report.scenarios.results.map(({ outcome }) => outcome), ['passed', 'failed']);
  assert.deepEqual(report.issues.map(({ scenarioId, actual }) => [scenarioId, actual]), [
    ['incorrect-expected-language', 'ja']
  ]);
});

test('inconclusive readiness stops actions and incomplete scenarios retain only proven defects', async (t) => {
  let submissions = 0;
  const url = await serveFixture(t, (request, response) => {
    if (request.url === '/submit') {
      submissions++;
      response.end('ok');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><body>
      <pre id="current">{"version":"fixture-1","value":"same"}</pre>
      <pre id="stale">{"version":"sensitive-fixture-version","value":"same"}</pre>
      <button id="submit" onclick="fetch('/submit', { method: 'POST' })">Submit</button>
      </body></html>`);
  });
  const reference = (selector) => ({
    selector, read: 'json', contract: { kind: 'reference', version: 'fixture-1' }, expected: 'same'
  });
  const report = await runQA({
    url, viewports: '800x600', checks: 'unicode',
    scenarioConfig: { requiredCoverage: ['unicode'], scenarios: [
      { id: 'abort-on-readiness', module: 'unicode', steps: [
        { op: 'wait', ...reference('#stale'), redact: true }, { op: 'click', selector: '#submit' },
        { op: 'assert', ...reference('#current') }
      ] },
      { id: 'partly-inconclusive', module: 'unicode', steps: [
        { op: 'assert', selector: '#submit', read: 'visible', expected: false },
        { op: 'assert', ...reference('#stale'), redact: true }
      ] },
      { id: 'ready', module: 'unicode', steps: [
        { op: 'wait', ...reference('#current') },
        { op: 'assert', ...reference('#current') }
      ] }
    ] }
  });
  assert.equal(submissions, 0);
  assert.deepEqual(report.scenarios.results.map(({ outcome }) => outcome), ['needs_review', 'needs_review', 'passed']);
  assert.deepEqual(report.scenarios.results[0].steps.map(({ op }) => op), ['wait']);
  assert.equal(report.scenarios.coverage.unicode.completed, 1);
  assert.deepEqual(report.scenarios.missingRequiredCoverage, ['unicode']);
  assert.deepEqual(report.issues.map(({ scenarioId }) => scenarioId), ['partly-inconclusive']);
  assert.ok(!JSON.stringify(report).includes('sensitive-fixture-version'));
});

test('polling reports the last read failure rather than a stale mismatch and still resolves readiness', async (t) => {
  const attempts = new Map();
  const url = await serveFixture(t, (request, response) => {
    const count = (attempts.get(request.url) ?? 0) + 1;
    attempts.set(request.url, count);
    if (request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><html lang=en><title>Polling fixture</title></html>');
      return;
    }
    if (request.url === '/unavailable' && count > 1) {
      response.writeHead(503).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ status: request.url === '/recovers' && count > 1 ? 'ready' : 'draft' }));
  });
  const report = await runQA({
    url, viewports: '800x600', checks: 'journey',
    scenarioConfig: { scenarios: ['unavailable', 'mismatch', 'recovers'].map((id) => ({
      id, module: 'journey', steps: [
        { op: 'assert', source: 'api', path: `/${id}`, field: ['status'], expected: 'ready', waitFor: true, timeoutMs: 750 }
      ]
    })) }
  });
  assert.deepEqual(report.scenarios.results.map(({ outcome }) => outcome), ['execution_error', 'failed', 'passed']);
  assert.match(report.scenarios.results[0].reason, /503/);
  assert.deepEqual(report.issues.map(({ scenarioId, actual }) => [scenarioId, actual]), [['mismatch', 'draft']]);
  for (const id of ['unavailable', 'mismatch', 'recovers']) assert.ok(attempts.get(`/${id}`) >= 2);
});

test('request capture releases its listener before cleanup on failed actions and timeouts', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-capture-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const adapter = path.join(directory, 'adapter.mjs');
  await fs.writeFile(adapter, `import { writeFile } from 'node:fs/promises';
const listeners = new WeakMap();
export default {
  setup({ page }) { listeners.set(page, page.listenerCount('request')); },
  reject() { throw new Error('Fixture action rejected'); },
  send({ page }) { return page.locator('#send').click(); },
  noop() {},
  cleanup({ page }, { file }) {
    return writeFile(file, String(page.listenerCount('request') - listeners.get(page)));
  }
};`);
  let submitCount = 0;
  const url = await serveFixture(t, (request, response) => {
    if (request.url === '/submit') {
      submitCount++;
      response.writeHead(204).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><body>
      <button id="send" onclick="fetch('/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ field: 'sent' })
      })">Send</button>
      </body></html>`);
  });
  const versions = ['reject', 'noop', 'send'];
  const report = await runQA({
    url, viewports: '800x600', checks: 'journey',
    scenarioConfig: { adapter, scenarios: versions.map((name) => ({
      id: name, module: 'journey',
      setup: [{ op: 'adapter', name: 'setup' }],
      steps: [
        { op: 'adapter', name, timeoutMs: name === 'noop' ? 150 : 3000,
          capture: { method: 'POST', path: '/submit', name: 'captured' } },
        { op: 'assert', source: 'request', name: 'captured', field: ['field'], expected: 'sent' }
      ],
      cleanup: [{ op: 'adapter', name: 'cleanup', args: { file: path.join(directory, name) } }]
    })) }
  });
  assert.deepEqual(report.scenarios.results.map(({ outcome }) => outcome), ['execution_error', 'execution_error', 'passed']);
  assert.match(report.scenarios.results[0].reason, /Fixture action rejected/);
  assert.match(report.scenarios.results[1].reason, /No POST request matched capture "captured"/);
  assert.equal(report.scenarios.results[2].steps.at(-1).evidence.source, 'request_payload');
  assert.equal(submitCount, 1);
  assert.deepEqual(await Promise.all(versions.map((name) =>
    fs.readFile(path.join(directory, name), 'utf8'))), ['0', '0', '0']);
});

test('API status and JSON field assertions require separate steps before executing a scenario', async () => {
  const step = { op: 'assert', source: 'api', path: '/api/order' };
  const scenario = { id: 'order-result', module: 'journey' };
  await assert.rejects(loadScenarioConfig({ scenarios: [{ ...scenario, steps: [
    { ...step, read: 'status', field: ['orderId'], expected: 200 }
  ] }] }), /cannot read an API status and a JSON field/);
  const steps = [{ ...step, read: 'status', expected: 200 }, { ...step, field: ['orderId'], expected: 'a1' }];
  assert.deepEqual((await loadScenarioConfig({ scenarios: [{ ...scenario, steps }] })).scenarios[0].steps, steps);
});

test('uncaught page errors during scenario steps prevent false passes and still run cleanup', async (t) => {
  let cleaned = false;
  const url = await serveFixture(t, (request, response) => {
    if (request.method === 'DELETE' && request.url.startsWith('/cleanup/')) {
      cleaned = true;
      response.writeHead(204).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><body>
      <button id="go" onclick="document.getElementById('status').textContent = 'Saved'; throw new TypeError('Uncaught step crash');">Go</button>
      <p id="status">Idle</p>
    </body></html>`);
  });
  const report = await runQA({
    url, viewports: '800x600', checks: 'journey',
    scenarioConfig: {
      requiredCoverage: ['journey'],
      scenarios: [{
        id: 'uncaught-step-error',
        module: 'journey',
        steps: [
          { op: 'click', selector: '#go' },
          { op: 'assert', source: 'dom', selector: '#status', read: 'text', expected: 'Saved' }
        ],
        cleanup: [{ op: 'request', method: 'DELETE', path: '/cleanup/{runId}' }]
      }]
    }
  });
  const [result] = report.scenarios.results;
  assert.equal(report.gate.exitCode, 2);
  assert.equal(report.summary.passed, false);
  assert.equal(result.outcome, 'execution_error');
  assert.match(result.reason, /Uncaught step crash/);
  assert.equal(result.pageErrors.length, 1);
  assert.equal(result.pageErrors[0].step, 1);
  assert.match(result.pageErrors[0].message, /Uncaught step crash/);
  assert.equal(cleaned, true);
  assert.equal(result.cleanup[0].outcome, 'passed');
});

test('request capture handles uppercase Content-Type headers and surfaces malformed JSON cleanly', async (t) => {
  const url = await serveFixture(t, (request, response) => {
    if (request.url === '/save-upper' || request.url === '/save-bad') {
      response.writeHead(204).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><body>
      <button id="upper" onclick="fetch('/save-upper', {
        method: 'POST', headers: { 'Content-Type': 'APPLICATION/JSON; charset=utf-8' },
        body: JSON.stringify({ locale: 'zh-TW' })
      })">Upper</button>
      <button id="bad" onclick="fetch('/save-bad', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: '{not-valid-json'
      })">Bad</button>
    </body></html>`);
  });
  const report = await runQA({
    url, viewports: '800x600', checks: 'journey',
    scenarioConfig: {
      scenarios: [
        {
          id: 'uppercase-json',
          module: 'journey',
          steps: [
            { op: 'click', selector: '#upper', capture: { method: 'POST', path: '/save-upper', name: 'saved' } },
            { op: 'assert', source: 'request', name: 'saved', field: ['locale'], expected: 'zh-TW' }
          ]
        },
        {
          id: 'malformed-json',
          module: 'journey',
          steps: [
            { op: 'click', selector: '#bad', capture: { method: 'POST', path: '/save-bad', name: 'broken' } },
            { op: 'assert', source: 'request', name: 'broken', field: ['locale'], expected: 'zh-TW' }
          ]
        }
      ]
    }
  });
  assert.deepEqual(report.scenarios.results.map(({ outcome }) => outcome), ['passed', 'execution_error']);
  assert.match(report.scenarios.results[1].reason, /could not be parsed as JSON/);
});

test('failing scenario preserves screenshot error detail in evidenceNote without masking the defect', async (t) => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const url = await serveFixture(t, (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><html lang="en"><body><p id="msg">Actual</p></body></html>');
  });
  const result = await runScenarioJob({
    browser,
    openContext: (instance, { vp }) => instance.newContext({ viewport: { width: vp.width, height: vp.height } }),
    vp: { width: 800, height: 600, label: '800x600' },
    baseURL: url,
    scenario: {
      id: 'shot-error',
      module: 'journey',
      evidence: 'page',
      steps: [{ op: 'assert', source: 'dom', selector: '#msg', read: 'text', expected: 'Expected' }]
    },
    captureEvidence: async () => {
      throw new Error('Disk full while writing PNG');
    }
  });
  assert.equal(result.outcome, 'failed');
  assert.equal(result.steps[0].outcome, 'failed');
  assert.equal(result.steps[0].evidenceNote, 'Screenshot capture was unavailable: Disk full while writing PNG');
});
