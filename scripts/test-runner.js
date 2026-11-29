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
    response.end(`<html lang="${locale}"><p>Welcome</p></html>`);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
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
