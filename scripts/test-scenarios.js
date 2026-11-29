import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runQA } from './run-qa.js';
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

test('casebook proves paired app behavior across all four modules', async () => {
  const args = ['--viewports', '1280x800', '--concurrency', '4', '--require-coverage', modules.join(','), '--json'];
  const fixedRun = await runCli(['--casebook', 'fixed', ...args]);
  assert.equal(fixedRun.code, 0, fixedRun.stderr || fixedRun.stdout.slice(0, 2000));
  const brokenRun = await runCli(['--casebook', 'broken', ...args]);
  assert.equal(brokenRun.code, 1, brokenRun.stderr || brokenRun.stdout.slice(0, 2000));
  const fixed = JSON.parse(fixedRun.stdout);
  const broken = JSON.parse(brokenRun.stdout);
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
  assert.ok(broken.issues.some(({ evidence }) => evidence.source === 'browser_accessibility'));
  assert.ok(broken.issues.some(({ evidence }) => evidence.source === 'api_readback'));
  assert.ok(broken.issues.some(({ evidence }) => evidence.source === 'request_payload'));
  assert.equal(fixed.scenarios.coverage.a11y.evidenceCoverage.native, 'manual_required');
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
