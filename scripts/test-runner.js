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

async function cli(args, env = process.env) {
  try {
    return { ...await exec(process.execPath, [runner, ...args, '--json'], { env }), code: 0 };
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    return error;
  }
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
