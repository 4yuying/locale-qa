import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const runner = fileURLToPath(new URL('./run-qa.js', import.meta.url));

async function cliRaw(args, env = process.env) {
  try {
    return { ...await exec(process.execPath, [runner, ...args], { env }), code: 0 };
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    return error;
  }
}

async function cli(args, env = process.env) {
  return cliRaw([...args, '--json'], env);
}

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-runner-'));
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const locale = url.searchParams.get('lang') || 'en';
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (url.pathname === '/lost' && locale === 'ja') {
      request.socket.destroy();
      return;
    }
    if (url.pathname === '/missing') {
      response.writeHead(404);
      response.end('<p>error.checkout.title</p>');
      return;
    }
    if (url.pathname === '/delayed') {
      response.end(`<html lang="en"><p id="copy">checkout.action.save</p><script>
        setTimeout(() => {
          const copy = document.querySelector('p');
          copy.textContent = 'Save';
          copy.id = 'ready';
        }, 1500);
      </script></html>`);
      return;
    }
    if (url.pathname === '/multi-ready') {
      response.end('<html lang="en"><body><div class="ready-card">Card 1</div><div class="ready-card">Card 2</div></body></html>');
      return;
    }
    if (url.pathname.startsWith('/i18n/')) {
      const pathLocale = url.pathname.split('/')[2] || 'en';
      response.end(`<html lang="${pathLocale}"><body><p id="locale-marker">${pathLocale}</p></body></html>`);
      return;
    }
    if (url.pathname === '/crop') {
      const html = `<html lang="${locale}"><h2 id="overflow" style="width:80px;
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap">International settings</h2></html>`;
      if (locale === 'en') setTimeout(() => response.end(html), 350);
      else response.end(html);
      return;
    }
    if (url.pathname === '/sync-crash') {
      response.end(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>App</title></head>
        <body><main><p id="status">Loading...</p></main>
        <script>
          function initApp() {
            throw new TypeError('Bootstrap failed: Bearer tok_secret_1 https://api.example/init?token=secret99');
          }
          initApp();
        </script></body></html>`);
      return;
    }
    if (url.pathname === '/async-crash') {
      response.end(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>Async App</title></head>
        <body><main>
          <button id="clipped" style="width:80px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">International settings</button>
          <p id="status">Loading...</p>
        </main>
        <script>
          window.addEventListener('load', () => {
            setTimeout(() => { throw new Error('Async readiness crash'); }, 20);
            setTimeout(() => {
              const ready = document.createElement('div');
              ready.id = 'app-ready';
              ready.textContent = 'Ready';
              document.body.appendChild(ready);
            }, 60);
          });
        </script></body></html>`);
      return;
    }
    if (url.pathname === '/console-error-only') {
      response.end(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>Console Error</title></head>
        <body><main><p>Welcome</p></main>
        <script>
          console.error('Expected non-fatal diagnostic message');
          window.addEventListener('load', () => console.error('Post-load console diagnostic'));
        </script></body></html>`);
      return;
    }
    if (url.pathname === '/locale-crash') {
      const crashScript = locale === 'ja'
        ? `<script>throw new ReferenceError('Missing ja bundle for ${locale}');</script>`
        : '';
      response.end(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>Locale App</title></head>
        <body><main><p>Welcome (${locale})</p></main>${crashScript}</body></html>`);
      return;
    }
    if (url.pathname === '/many-crashes') {
      response.end(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>Many</title></head>
        <body><main><p>Loading...</p></main>
        <script>
          for (let i = 1; i <= 7; i++) {
            setTimeout(() => { throw new Error('Burst crash #' + i); }, i * 5);
          }
          setTimeout(() => {
            const done = document.createElement('div');
            done.id = 'burst-done';
            done.textContent = 'Done';
            document.body.appendChild(done);
          }, 80);
        </script></body></html>`);
      return;
    }
    if (url.pathname === '/stalled.png') return; // never answers
    if (url.pathname === '/stalled-image') {
      response.end(`<html lang="${locale}"><body><p>Stalled tracking pixel below</p>
        <div style="width:80px;overflow:hidden;white-space:nowrap"><span>Einstellungen verwalten</span></div>
        <img src="/stalled.png" width="1" height="1" alt=""></body></html>`);
      return;
    }
    response.end(`<html lang="${locale}"><p>Welcome</p></html>`);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  return { dir, url: `http://127.0.0.1:${server.address().port}` };
}

test('severity gate and missing coverage are consistent in JSON and the exit code', async (t) => {
  const { dir, url } = await fixture(t);
  const config = path.join(dir, 'ime.json');
  const source = fileURLToPath(new URL('../demo/ime.js', import.meta.url));
  await fs.writeFile(config, JSON.stringify({ sourceFiles: [source] }));
  const warning = await cli(['--checks', 'ime', '--ime-config', config, '--fail-on', 'warning']);
  const report = JSON.parse(warning.stdout);
  assert.equal(warning.code, 1);
  assert.equal(report.summary.criticalCount, 0);
  assert.ok(report.summary.warningCount > 0);
  assert.equal(report.summary.passed, false);
  assert.equal(report.gate.exitCode, warning.code);
  assert.equal(report.gate.reason, 'severity_threshold');

  const noThreshold = await cli(['--checks', 'ime', '--ime-config', config, '--fail-on', 'none']);
  const noThresholdReport = JSON.parse(noThreshold.stdout);
  assert.equal(noThreshold.code, 0);
  assert.ok(noThresholdReport.summary.warningCount > 0);
  assert.equal(noThresholdReport.summary.passed, true);

  const noChecks = await cli(['--checks', 'ime']);
  assert.equal(noChecks.code, 0);
  assert.equal(JSON.parse(noChecks.stdout).gate.status, 'not_run');

  const required = await cli([
    '--checks', 'all', '--url', url, '--viewports', '800x600',
    '--require-coverage', 'data', '--fail-on', 'none'
  ]);
  const requiredReport = JSON.parse(required.stdout);
  assert.equal(required.code, 1);
  assert.equal(requiredReport.gate.reason, 'missing_required_coverage');
  assert.equal(requiredReport.scenarios.coverage.data.status, 'not_configured');
});

test('a disconnected matrix page retains completed results and a parseable report', async (t) => {
  const { dir, url } = await fixture(t);
  const out = path.join(dir, 'report.json');
  const run = await cli(['--url', url + '/lost', '--locales', 'en,ja', '--viewports', '800x600', '--out', out]);
  assert.equal(run.code, 2);
  const report = JSON.parse(run.stdout);
  assert.deepEqual(JSON.parse(await fs.readFile(out, 'utf8')), report);
  assert.equal(report.gate.status, 'execution_error');
  assert.equal(report.summary.passed, false);
  assert.equal(report.summary.runsCompleted, 1);
  assert.deepEqual(report.localeCoverage.runs.map(({ locale, status }) => [locale, status]), [
    ['en', 'passed'], ['ja', 'execution_error']
  ]);
  assert.equal(report.executionErrors[0].stage, 'network');

  const config = path.join(dir, 'scenario.json');
  await fs.writeFile(config, JSON.stringify({ scenarios: [{
    id: 'independent',
    module: 'journey',
    route: '/',
    steps: [{ op: 'assert', source: 'dom', selector: 'p', read: 'text', expected: 'Welcome' }]
  }] }));
  const combined = await cli([
    '--checks', 'all', '--url', url + '/lost', '--locales', 'en,ja',
    '--viewports', '800x600', '--scenario-config', config
  ]);
  assert.equal(combined.code, 2);
  const combinedReport = JSON.parse(combined.stdout);
  assert.equal(combinedReport.localeCoverage.completedRuns, 1);
  assert.equal(combinedReport.scenarios.results[0].outcome, 'passed');
  assert.equal(combinedReport.ime.status, 'skipped');
});

test('HTTP errors have network evidence and skip page probes', async (t) => {
  const { dir, url } = await fixture(t);
  const options = ['--url', url + '/missing', '--viewports', '800x600'];
  const run = await cli(options);
  const report = JSON.parse(run.stdout);
  assert.equal(run.code, 1);
  assert.deepEqual(report.issues.map(({ code }) => code), ['HTTP_ERROR_STATUS']);
  assert.equal(report.localeCoverage.runs[0].httpStatus, 404);
  assert.equal(report.localeCoverage.runs[0].probes.integrity, 'skipped');

  const noReportFile = await cli([...options, '--out', dir]);
  assert.equal(noReportFile.code, 2, noReportFile.stderr);
  const preserved = JSON.parse(noReportFile.stdout);
  assert.equal(preserved.gate.status, 'execution_error');
  assert.equal(preserved.executionErrors[0].probe, 'output');
  assert.equal(preserved.issues[0].code, 'HTTP_ERROR_STATUS');
});

test('readiness selector waits for late translations and exposes invalid selectors', async (t) => {
  const { url } = await fixture(t);
  const options = ['--url', url + '/delayed', '--viewports', '800x600', '--wait-ms', '0'];
  const ready = await cli([...options, '--ready-selector', '#ready']);
  assert.equal(ready.code, 0, ready.stderr || ready.stdout);
  assert.equal(JSON.parse(ready.stdout).localeCoverage.runs[0].probes.integrity, 'passed');

  const multi = await cli(['--url', url + '/multi-ready', '--viewports', '800x600', '--wait-ms', '0', '--ready-selector', '.ready-card']);
  assert.equal(multi.code, 0, multi.stderr || multi.stdout);
  assert.equal(JSON.parse(multi.stdout).localeCoverage.runs[0].probes.integrity, 'passed');

  const invalid = await cli([...options, '--ready-selector', '[=']);
  const report = JSON.parse(invalid.stdout);
  assert.equal(invalid.code, 2);
  assert.equal(report.executionErrors[0].stage, 'readiness');
  assert.equal(report.localeCoverage.runs[0].probes.geometry, 'skipped');
});

test('invalid flags emit JSON and a missing browser includes an install hint', async (t) => {
  const { dir, url } = await fixture(t);
  for (const args of [
    ['--viewports', '800x600xextra'], ['--viewports', '800.5x600'],
    ['--max-crops', '1.5'], ['--locale', 'zh_TW']
  ]) {
    const result = await cli(['--url', url, ...args]);
    assert.equal(result.code, 2);
    assert.equal(JSON.parse(result.stdout).gate.status, 'execution_error');
  }
  const unavailable = await cli(['--url', url, '--viewports', '800x600'], {
    ...process.env, PLAYWRIGHT_BROWSERS_PATH: path.join(dir, 'no-browsers')
  });
  const report = JSON.parse(unavailable.stdout);
  assert.equal(unavailable.code, 2);
  assert.equal(report.localeCoverage.completedRuns, 0);
  assert.match(report.executionErrors[0].message, /npx playwright install chromium/);
});

test('the crop budget is stable across slow jobs and concurrent reports do not overwrite images', async (t) => {
  const { dir, url } = await fixture(t);
  const out = path.join(dir, 'shared-report.json');
  const screenshots = path.join(dir, 'shots');
  const options = [
    '--url', url + '/crop', '--locales', 'en,EN,ja', '--viewports', '800x600,800X600',
    '--concurrency', '2', '--crop-dir', dir, '--max-crops', '1', '--screenshot-dir', screenshots,
    '--out', out
  ];
  const reports = await Promise.all([cli(options), cli(options)]).then((runs) => runs.map((run) => {
    assert.equal(run.code, 1, run.stderr);
    return JSON.parse(run.stdout);
  }));
  for (const report of reports) {
    assert.equal(report.localeCoverage.plannedRuns, 2);
    assert.deepEqual(report.issues.filter(({ cropPath }) => cropPath).map(({ locale }) => locale), ['en']);
  }
  const retained = JSON.parse(await fs.readFile(out, 'utf8'));
  assert.ok(reports.some((report) => JSON.stringify(report) === JSON.stringify(retained)));
  const cropPaths = reports.flatMap(({ issues }) => issues.filter(({ cropPath }) => cropPath).map(({ cropPath }) => cropPath));
  assert.equal(new Set(cropPaths).size, 2);
  assert.equal((await fs.readdir(screenshots)).length, 4);
  for (const file of cropPaths) assert.ok((await fs.stat(file)).size > 0);
});

test('required coverage for unselected modules, path-mode scenarios, and actionable CLI errors stay consistent', async (t) => {
  const { dir, url } = await fixture(t);

  // --require-coverage on a module not included in --checks still appears as not_configured
  const unselected = await cli([
    '--checks', 'locale', '--url', url, '--viewports', '800x600', '--require-coverage', 'data', '--fail-on', 'none'
  ]);
  assert.equal(unselected.code, 1);
  const unselectedReport = JSON.parse(unselected.stdout);
  assert.equal(unselectedReport.gate.reason, 'missing_required_coverage');
  assert.equal(unselectedReport.scenarios.coverage.data.status, 'not_configured');
  assert.deepEqual(unselectedReport.scenarios.missingRequiredCoverage, ['data']);

  // --locale-mode path with --locales expands {locale} for scenario doctors without explicit uiLanguage
  const scenarioFile = path.join(dir, 'path-scenario.json');
  await fs.writeFile(scenarioFile, JSON.stringify({
    scenarios: [{
      id: 'path-check',
      module: 'journey',
      steps: [{ op: 'assert', source: 'dom', selector: '#locale-marker', read: 'text', expected: 'en' }]
    }]
  }));
  const pathMode = await cli([
    '--checks', 'all', '--url', `${url}/i18n/{locale}`, '--locales', 'en,ja',
    '--locale-mode', 'path', '--viewports', '800x600', '--scenario-config', scenarioFile
  ]);
  assert.equal(pathMode.code, 0, pathMode.stderr || pathMode.stdout);
  const pathReport = JSON.parse(pathMode.stdout);
  assert.equal(pathReport.scenarios.results[0].outcome, 'passed');
  assert.match(pathReport.scenarios.results[0].url, /\/i18n\/en$/);

  const missingPathLocale = await cli([
    '--checks', 'journey', '--url', `${url}/i18n/{locale}`,
    '--locale-mode', 'path', '--viewports', '800x600', '--scenario-config', scenarioFile
  ]);
  assert.equal(missingPathLocale.code, 2);
  assert.match(missingPathLocale.stderr, /Path locale mode requires --locale or --locales/);

  // Actionable first-time CLI errors
  const noArgs = await cliRaw([]);
  assert.equal(noArgs.code, 2);
  assert.match(noArgs.stderr, /--casebook fixed/);
  assert.match(noArgs.stderr, /--help/);

  const badCasebookChecks = await cliRaw(['--casebook', 'fixed', '--checks', 'ime']);
  assert.equal(badCasebookChecks.code, 2);
  assert.match(badCasebookChecks.stderr, /--casebook provides .* scenarios/);

  const unknownCase = await cliRaw(['--casebook', 'fixed', '--case', 'does-not-exist']);
  assert.equal(unknownCase.code, 2);
  assert.match(unknownCase.stderr, /Available cases \(\d+\):/);
  assert.match(unknownCase.stderr, /raw-roundtrip/);

  const conflictingLocales = await cliRaw(['--url', url, '--locale', 'en', '--locales', 'en,ja']);
  assert.equal(conflictingLocales.code, 2);
  assert.match(conflictingLocales.stderr, /Use either --locale or --locales/);

  // Unreachable local server produces a compact single-line error with demo server hint
  const deadServer = http.createServer();
  await new Promise((resolve) => deadServer.listen(0, '127.0.0.1', resolve));
  const deadPort = deadServer.address().port;
  await new Promise((resolve) => deadServer.close(resolve));
  const refused = await cli(['--url', `http://127.0.0.1:${deadPort}/broken.html`, '--viewports', '800x600']);
  assert.equal(refused.code, 2);
  const refusedReport = JSON.parse(refused.stdout);
  assert.match(refusedReport.executionErrors[0].message, /ERR_CONNECTION_REFUSED/);
  assert.match(refusedReport.executionErrors[0].message, /npm run serve:demo/);
  assert.ok(!refusedReport.executionErrors[0].message.includes('\n'));

  // Human-readable output surfaces scenario evidence source and expected vs observed values
  const textCasebook = await cliRaw(['--casebook', 'broken', '--case', 'raw-roundtrip']);
  assert.equal(textCasebook.code, 1);
  assert.match(textCasebook.stdout, /Evidence: api_readback \(HTTP 200\)/);
  assert.match(textCasebook.stdout, /Expected: .* \| Observed: /);
});

test('default page checks capture uncaught JS pageerrors, redact secrets, ignore console.error, and isolate parallel jobs', async (t) => {
  const { dir, url } = await fixture(t);

  // 1. Healthy normal page still passes with exit 0
  const okRun = await cli(['--url', url, '--viewports', '800x600']);
  assert.equal(okRun.code, 0, okRun.stderr || okRun.stdout);
  const okReport = JSON.parse(okRun.stdout);
  assert.equal(okReport.gate.status, 'passed');
  assert.equal(okReport.summary.passed, true);
  assert.equal(okReport.executionErrors, undefined);
  assert.equal(okReport.localeCoverage.runs[0].pageErrors, undefined);

  // 2. Synchronous throw during init fails with exit 2, execution_error, and secret redaction
  const syncOut = path.join(dir, 'sync-crash.json');
  const syncRun = await cli(['--url', `${url}/sync-crash`, '--viewports', '800x600', '--out', syncOut]);
  assert.equal(syncRun.code, 2);
  const syncReport = JSON.parse(syncRun.stdout);
  assert.deepEqual(JSON.parse(await fs.readFile(syncOut, 'utf8')), syncReport);
  assert.equal(syncReport.gate.status, 'execution_error');
  assert.equal(syncReport.gate.exitCode, 2);
  assert.equal(syncReport.summary.passed, false);
  assert.equal(syncReport.summary.runsCompleted, 0);
  assert.equal(syncReport.localeCoverage.status, 'execution_error');
  assert.equal(syncReport.localeCoverage.completedRuns, 0);
  assert.equal(syncReport.localeCoverage.runs[0].status, 'execution_error');
  assert.equal(syncReport.localeCoverage.runs[0].pageErrors.length, 1);
  assert.equal(syncReport.localeCoverage.runs[0].pageErrors[0].stage, 'network');
  assert.equal(syncReport.localeCoverage.runs[0].pageErrors[0].name, 'TypeError');
  assert.equal(syncReport.executionErrors.length, 1);
  assert.equal(syncReport.executionErrors[0].kind, 'pageerror');
  assert.equal(syncReport.executionErrors[0].stage, 'network');
  assert.equal(syncReport.executionErrors[0].locale, 'auto');
  assert.equal(syncReport.executionErrors[0].viewport, '800x600');
  assert.equal(syncReport.executionErrors[0].url, `${url}/sync-crash`);
  assert.match(syncReport.executionErrors[0].message, /Bootstrap failed: Bearer \[redacted\]/);
  assert.match(syncReport.executionErrors[0].message, /token=\[redacted\]/);
  assert.ok(!syncRun.stdout.includes('tok_secret_1'));
  assert.ok(!syncRun.stdout.includes('secret99'));

  // Text mode reports the same execution_error and exit 2
  const syncText = await cliRaw(['--url', `${url}/sync-crash`, '--viewports', '800x600']);
  assert.equal(syncText.code, 2);
  assert.match(syncText.stdout, /Gate: execution_error \(exit 2\)/);
  assert.match(syncText.stdout, /1 uncaught page error\(s\) observed/);
  assert.match(syncText.stdout, /\[execution-error\] locale \(auto @ 800x600, network\):/);

  // 3. --fail-on none cannot turn an uncaught pageerror into exit 0
  const failOnNoneOut = path.join(dir, 'fail-on-none.json');
  const failOnNone = await cli(['--url', `${url}/sync-crash`, '--viewports', '800x600', '--fail-on', 'none', '--out', failOnNoneOut]);
  assert.equal(failOnNone.code, 2);
  const failOnNoneReport = JSON.parse(failOnNone.stdout);
  assert.deepEqual(JSON.parse(await fs.readFile(failOnNoneOut, 'utf8')), failOnNoneReport);
  assert.equal(failOnNoneReport.gate.status, 'execution_error');
  assert.equal(failOnNoneReport.gate.failOn, 'none');
  assert.equal(failOnNoneReport.summary.passed, false);

  // 4. Async throw during readiness is captured AND layout findings observed on the page are preserved
  const asyncRun = await cli([
    '--url', `${url}/async-crash`, '--viewports', '800x600', '--ready-selector', '#app-ready', '--wait-ms', '0'
  ]);
  assert.equal(asyncRun.code, 2);
  const asyncReport = JSON.parse(asyncRun.stdout);
  assert.equal(asyncReport.gate.status, 'execution_error');
  assert.equal(asyncReport.executionErrors[0].stage, 'readiness');
  assert.equal(asyncReport.executionErrors[0].kind, 'pageerror');
  assert.match(asyncReport.executionErrors[0].message, /Async readiness crash/);
  assert.ok(asyncReport.issues.some(({ code }) => code === 'TEXT_TRUNCATED'));
  assert.equal(asyncReport.localeCoverage.runs[0].probes.geometry, 'failed');

  // 5. console.error() alone does NOT fail a healthy page
  const consoleRun = await cli(['--url', `${url}/console-error-only`, '--viewports', '800x600']);
  assert.equal(consoleRun.code, 0, consoleRun.stderr || consoleRun.stdout);
  const consoleReport = JSON.parse(consoleRun.stdout);
  assert.equal(consoleReport.gate.status, 'passed');
  assert.equal(consoleReport.summary.passed, true);
  assert.equal(consoleReport.executionErrors, undefined);
  assert.equal(consoleReport.localeCoverage.runs[0].pageErrors, undefined);

  // 6. Parallel multi-locale + multi-viewport isolation: failing locale does not contaminate healthy locale
  const matrixRun = await cli([
    '--url', `${url}/locale-crash`, '--locales', 'en,ja', '--viewports', '800x600,390x844', '--concurrency', '2'
  ]);
  assert.equal(matrixRun.code, 2);
  const matrixReport = JSON.parse(matrixRun.stdout);
  assert.equal(matrixReport.gate.status, 'execution_error');
  assert.equal(matrixReport.summary.runsCompleted, 2);
  assert.equal(matrixReport.localeCoverage.plannedRuns, 4);
  assert.equal(matrixReport.localeCoverage.completedRuns, 2);
  assert.deepEqual(
    matrixReport.localeCoverage.runs.map(({ locale, viewport, status }) => [locale, viewport, status]),
    [
      ['en', '800x600', 'passed'],
      ['en', '390x844', 'passed'],
      ['ja', '800x600', 'execution_error'],
      ['ja', '390x844', 'execution_error']
    ]
  );
  for (const enRun of matrixReport.localeCoverage.runs.filter(({ locale }) => locale === 'en')) {
    assert.equal(enRun.pageErrors, undefined);
  }
  assert.equal(matrixReport.matrix.length, 2);
  assert.ok(matrixReport.matrix.every(({ locale }) => locale === 'en'));
  assert.equal(matrixReport.executionErrors.length, 2);
  assert.deepEqual(
    matrixReport.executionErrors.map(({ locale, viewport, kind }) => [locale, viewport, kind]),
    [
      ['ja', '800x600', 'pageerror'],
      ['ja', '390x844', 'pageerror']
    ]
  );

  // 7. Page error burst is capped at 5 retained entries while preserving total count
  const burstRun = await cli([
    '--url', `${url}/many-crashes`, '--viewports', '800x600', '--ready-selector', '#burst-done', '--wait-ms', '0'
  ]);
  assert.equal(burstRun.code, 2);
  const burstReport = JSON.parse(burstRun.stdout);
  assert.equal(burstReport.localeCoverage.runs[0].pageErrors.length, 5);
  assert.equal(burstReport.localeCoverage.runs[0].pageErrorCount, 7);
  assert.equal(burstReport.executionErrors.length, 5);
});

test('reports show which checks actually ran, so a zero-finding run is not mistaken for full coverage', async (t) => {
  const { dir, url } = await fixture(t);

  // Page checks only: the one selected module completed, so coverage is complete.
  const pageOnly = JSON.parse((await cli(['--url', url, '--viewports', '800x600'])).stdout);
  assert.equal(pageOnly.gate.status, 'passed');
  assert.equal(pageOnly.gate.coverage, 'complete');
  assert.deepEqual(Object.keys(pageOnly.checks), ['locale']);
  assert.equal(pageOnly.checks.locale.complete, true);

  // --checks all without configs still exits 0 (compatible), but every unconfigured module is named.
  const all = await cli(['--checks', 'all', '--url', url, '--viewports', '800x600']);
  assert.equal(all.code, 0);
  const allReport = JSON.parse(all.stdout);
  assert.equal(allReport.gate.status, 'passed');
  assert.equal(allReport.gate.coverage, 'partial');
  assert.deepEqual(allReport.gate.incompleteChecks, ['ime', 'data', 'unicode', 'journey', 'a11y']);
  assert.equal(allReport.checks.ime.status, 'not_configured');
  assert.equal(allReport.checks.data.status, 'not_configured');
  const allText = await cliRaw(['--checks', 'all', '--url', url, '--viewports', '800x600']);
  assert.match(allText.stdout, /Gate: passed \(exit 0\) — partial coverage — not fully checked: ime, data, unicode, journey, a11y/);
  assert.match(allText.stdout, /Checks run:\n\s+locale\s+passed/);

  // An HTTP error skips content probes; the run is a finding, not complete page coverage.
  const missing = JSON.parse((await cli(['--url', `${url}/missing`, '--viewports', '800x600'])).stdout);
  assert.equal(missing.checks.locale.status, 'failed');
  assert.equal(missing.checks.locale.complete, false);
  assert.match(missing.checks.locale.detail, /content probes skipped on 1 run/);

  // Findings below the threshold are stated in the gate line rather than silently passing.
  const config = path.join(dir, 'ime-static.json');
  await fs.writeFile(config, JSON.stringify({ sourceFiles: [fileURLToPath(new URL('../demo/ime.js', import.meta.url))] }));
  const belowThreshold = await cliRaw(['--checks', 'ime', '--ime-config', config]);
  assert.equal(belowThreshold.code, 0);
  assert.match(belowThreshold.stdout, /\d+ finding\(s\) reported; --fail-on critical does not block them/);

  // Pseudo-localization with --locales says that page checks ran once.
  const pseudo = JSON.parse((await cli(['--url', url, '--viewports', '800x600', '--locales', 'en,ja', '--pseudo-loc'])).stdout);
  assert.deepEqual(pseudo.matrix.map(({ locale }) => locale), ['pseudo']);
  assert.match(pseudo.checks.locale.detail, /pseudo-localization runs once per viewport; --locales en,ja expands Synthetic IME jobs; Scenario Doctors use each scenario's configured environment/);
});

test('scenario reports locate the failing step and mark results without a read-back source', async (t) => {
  const { dir, url } = await fixture(t);
  const config = path.join(dir, 'steps.json');
  await fs.writeFile(config, JSON.stringify({ scenarios: [
    { id: 'missing-control', module: 'journey', route: '/multi-ready', timeoutMs: 300, steps: [
      { op: 'click', selector: '#not-on-page' },
      { op: 'assert', source: 'dom', selector: 'body', read: 'visible', expected: true }
    ] },
    { id: 'display-only', module: 'data', route: '/multi-ready', steps: [
      { op: 'assert', source: 'dom', selector: 'html', read: 'lang', expected: 'en' }
    ] }
  ] }));
  const run = await cliRaw(['--checks', 'journey,data', '--url', url, '--viewports', '800x600', '--scenario-config', config]);
  assert.equal(run.code, 2);
  assert.match(run.stdout, /\[journey\]\[execution_error\] missing-control @ 800x600: locator\.click: Timeout 300ms exceeded\.\n\s+At step 1: click #not-on-page/);
  assert.match(run.stdout, /\[data\]\[passed\] display-only @ 800x600\n\s+Note: No read-back source/);
  const report = JSON.parse((await cli(['--checks', 'journey,data', '--url', url, '--viewports', '800x600', '--scenario-config', config])).stdout);
  assert.equal(report.checks.journey.status, 'execution_error');
  assert.equal(report.checks.data.status, 'passed');
  assert.match(report.scenarios.results.find(({ id }) => id === 'display-only').evidenceNote, /does not show that the data was saved/);
});

test('a stalled subresource does not make a rendered page uncheckable, and coverage says the load was partial', async (t) => {
  const { url } = await fixture(t);
  const run = await cli(['--url', `${url}/stalled-image`, '--viewports', '800x600', '--wait-ms', '0']);
  const report = JSON.parse(run.stdout);
  // The clipped label is still found, so the run is a finding rather than an execution error.
  assert.equal(run.code, 1, run.stdout);
  assert.equal(report.executionErrors, undefined);
  assert.ok(report.issues.some(({ code }) => code === 'HORIZONTAL_OVERFLOW'));
  const [pageRun] = report.localeCoverage.runs;
  assert.equal(pageRun.loadComplete, false);
  assert.match(pageRun.evidenceWarnings[0], /load event did not fire/);
  assert.equal(report.checks.locale.complete, false);
  assert.match(report.checks.locale.detail, /page load event did not finish on 1 run/);
});
