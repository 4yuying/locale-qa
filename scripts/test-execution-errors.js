// Regression tests: an uncaught page error must end the run with exit 2 no
// matter what the assertions found, the --fail-on level or --ignore-code, while
// findings and evidence already established stay in the report.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('./run-qa.js', import.meta.url));

const PAGES = {
  // Clicking #go sets the status to "Saved" and then throws.
  '/crash': `<!doctype html><html lang="en"><body>
    <button id="go" onclick="document.getElementById('status').textContent='Saved'; throw new TypeError('Fixture step crash');">Go</button>
    <button id="ok" onclick="document.getElementById('status').textContent='Saved'">OK</button>
    <button id="late" onclick="document.getElementById('status').textContent='Saved'; setTimeout(() => { throw new Error('Fixture cleanup crash'); }, 300)">Late</button>
    <p id="status">Idle</p></body></html>`,
  // Every input event throws; the IME expectation below never matches.
  '/ime-crash': `<!doctype html><html lang="en"><body>
    <input id="target" oninput="throw new Error('Fixture IME crash')"></body></html>`,
  '/ime-ok': `<!doctype html><html lang="en"><body><input id="target"></body></html>`
};

let server;
let base;
let temp;

before(async () => {
  temp = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-exec-'));
  server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    // A slow cleanup endpoint keeps the run in its cleanup phase while the
    // page's delayed exception fires.
    if (pathname.startsWith('/slow-cleanup/')) { setTimeout(() => response.writeHead(204).end(), 900); return; }
    const page = PAGES[pathname];
    if (!page) { response.writeHead(204).end(); return; }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(temp, { recursive: true, force: true });
});

async function writeConfig(name, value) {
  const file = path.join(temp, `${name}.json`);
  await fs.writeFile(file, JSON.stringify(value));
  return file;
}

async function runCli(args) {
  let code = 0;
  let stdout;
  let stderr;
  try {
    ({ stdout, stderr } = await exec(process.execPath, [cli, ...args], { maxBuffer: 8 * 1024 * 1024 }));
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    ({ code, stdout, stderr } = error);
  }
  let report;
  try { report = JSON.parse(stdout); } catch { assert.fail(`No JSON on stdout (exit ${code}): ${stderr}`); }
  // JSON, the process exit code and the summary must agree.
  assert.equal(report.gate.exitCode, code, JSON.stringify(report.gate));
  assert.equal(report.summary.passed, code === 0);
  return { code, report };
}

function journey(id, { severity = 'critical', click = '#go', expected = 'Done', rule, cleanup = [] } = {}) {
  return {
    id, module: 'journey', route: '/crash', severity,
    steps: [
      { op: 'click', selector: click },
      { op: 'assert', source: 'dom', selector: '#status', read: 'text', expected, ...(rule ? { rule } : {}) }
    ],
    cleanup
  };
}

async function runJourney(scenario, extra = []) {
  const config = await writeConfig(scenario.id, { scenarios: [scenario] });
  return runCli(['--url', base, '--viewports', '800x600', '--checks', 'journey',
    '--scenario-config', config, '--json', ...extra]);
}

test('warning assertion failure plus page error exits 2 under --fail-on critical', async () => {
  const { code, report } = await runJourney(journey('warn-crash', { severity: 'warning' }), ['--fail-on', 'critical']);
  assert.equal(code, 2);
  const [result] = report.scenarios.results;
  assert.equal(result.outcome, 'execution_error');
  assert.equal(result.assertionOutcome, 'failed');
  assert.match(result.reason, /Fixture step crash/);
  assert.equal(report.issues.length, 1, 'the established warning finding is kept');
  assert.equal(report.issues[0].severity, 'warning');
  assert.equal(report.scenarios.coverage.journey.completed, 0, 'an incomplete run is not counted as complete');
});

test('assertion failure plus page error exits 2 under --fail-on none', async () => {
  const { code, report } = await runJourney(journey('none-crash'), ['--fail-on', 'none']);
  assert.equal(code, 2);
  assert.equal(report.gate.status, 'execution_error');
  assert.equal(report.issues.length, 1);
});

test('an ignored finding plus page error still exits 2', async () => {
  const { code, report } = await runJourney(journey('ignored-crash', { rule: 'FIXTURE_RULE' }),
    ['--ignore-code', 'FIXTURE_RULE']);
  assert.equal(code, 2);
  assert.equal(report.issues.length, 0, '--ignore-code still hides the finding');
  assert.equal(report.scenarios.results[0].outcome, 'execution_error');
});

test('an uncaught error during scenario cleanup exits 2', async () => {
  const { code, report } = await runJourney(journey('cleanup-crash', {
    click: '#late', expected: 'Saved', cleanup: [{ op: 'request', method: 'DELETE', path: '/slow-cleanup/{runId}' }]
  }));
  assert.equal(code, 2);
  const [result] = report.scenarios.results;
  assert.equal(result.outcome, 'execution_error');
  assert.equal(result.pageErrors[0].phase, 'cleanup');
  assert.match(result.reason, /cleanup step 1: .*Fixture cleanup crash/);
});

test('assertion failure without a page error keeps the severity gate', async () => {
  const scenario = { ...journey('plain-fail', { click: '#ok', severity: 'warning' }) };
  const critical = await runJourney(scenario, ['--fail-on', 'critical']);
  assert.equal(critical.code, 0);
  assert.equal(critical.report.issues.length, 1);
  const warning = await runJourney(scenario, ['--fail-on', 'warning']);
  assert.equal(warning.code, 1);
  assert.equal(warning.report.scenarios.results[0].outcome, 'failed');
  assert.equal(warning.report.scenarios.results[0].pageErrors, undefined);
});

test('passing assertions without a page error exit 0', async () => {
  const { code, report } = await runJourney(journey('plain-pass', { click: '#ok', expected: 'Saved' }));
  assert.equal(code, 0);
  assert.equal(report.scenarios.results[0].outcome, 'passed');
  assert.equal(report.scenarios.coverage.journey.completed, 1);
});

test('execution errors keep confirmed findings and their crop evidence', async () => {
  const crops = path.join(temp, 'crops');
  const { code, report } = await runJourney(journey('evidence-crash'), ['--crop-dir', crops]);
  assert.equal(code, 2);
  const [issue] = report.issues;
  assert.equal(issue.actual, 'Saved');
  assert.equal(issue.expected, 'Done');
  assert.ok(issue.cropPath, JSON.stringify(issue));
  await fs.access(issue.cropPath);
});

test('IME mismatch plus page error exits 2 and keeps the mismatch finding', async () => {
  const config = await writeConfig('ime-crash', {
    scenarios: [{
      id: 'ime-crash', route: '/ime-crash', type: 'compose', selector: '#target', text: '注音',
      expect: { duringComposition: { value: 'not-the-value' } }
    }]
  });
  const { code, report } = await runCli(['--url', base, '--viewports', '640x480', '--checks', 'ime',
    '--ime-config', config, '--fail-on', 'none', '--json']);
  assert.equal(code, 2);
  const [result] = report.ime.results;
  assert.equal(result.outcome, 'execution-error');
  assert.equal(result.assertionOutcome, 'failed');
  assert.match(result.reason, /Fixture IME crash/);
  assert.ok(report.issues.some(({ code: issueCode }) => issueCode === 'IME_SCENARIO_MISMATCH'));
});

test('a passing IME scenario without a page error exits 0', async () => {
  const config = await writeConfig('ime-ok', {
    scenarios: [{
      id: 'ime-ok', route: '/ime-ok', type: 'compose', selector: '#target', text: '注音',
      expect: { duringComposition: { value: '注音' } }
    }]
  });
  const { code, report } = await runCli(['--url', base, '--viewports', '640x480', '--checks', 'ime',
    '--ime-config', config, '--json']);
  assert.equal(code, 0, JSON.stringify(report.ime.results));
  assert.equal(report.ime.results[0].outcome, 'passed');
});
