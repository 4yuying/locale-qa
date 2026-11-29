import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { runImeScenario } from './probes/ime-runtime.js';
import { runQA } from './run-qa.js';
import { startDemoServer } from './serve-demo.js';

const exec = promisify(execFile);
const runner = fileURLToPath(new URL('./run-qa.js', import.meta.url));
const exampleConfig = fileURLToPath(new URL('../demo/ime-scenarios.json', import.meta.url));
let demo;
let temp;

before(async () => {
  temp = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-ime-'));
  demo = await startDemoServer(0);
});

after(async () => {
  if (demo) await new Promise((resolve, reject) => demo.server.close((error) => error ? reject(error) : resolve()));
  if (temp) await fs.rm(temp, { recursive: true, force: true });
});

async function runCli(args, env = process.env) {
  try {
    const { stdout, stderr } = await exec(process.execPath, [runner, ...args], { env, maxBuffer: 4 * 1024 * 1024 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

function scenario(id, overrides = {}) {
  return {
    id, route: '/ime.html', type: 'compose', selector: `#${id}`, text: '注音輸入',
    expect: { duringComposition: { value: '注音輸入', focused: true } },
    ...overrides
  };
}

test('shared CLI and report show faulty versus corrected chat behavior', async () => {
  const reportPath = path.join(temp, 'nested', 'report.json');
  const screenshotDir = path.join(temp, 'screenshots');
  const response = await runCli([
    '--checks', 'all', '--url', `${demo.url}/fixed.html`, '--locale', 'zh-TW',
    '--viewports', '1280x800', '--ime-config', exampleConfig, '--out', reportPath,
    '--screenshot-dir', screenshotDir, '--json'
  ]);
  assert.equal(response.code, 1, response.stderr || response.stdout);
  const report = JSON.parse(response.stdout);
  assert.deepEqual(JSON.parse(await fs.readFile(reportPath, 'utf8')), report);
  assert.equal(report.matrix.length, 1);
  assert.match(report.matrix[0].url, /\/fixed\.html$/);
  assert.equal(report.summary.criticalCount, 1);
  assert.equal(report.summary.passed, false);
  assert.deepEqual(report.ime.missingRequiredCoverage, []);
  assert.equal(report.ime.coverage.native.status, 'unsupported');
  assert.equal(report.ime.coverage.static.status, 'needs-review');
  assert.deepEqual(report.issues.filter(({ evidenceMode }) => evidenceMode === 'static').map(({ code }) => code), [
    'IME_ENTER_SUBMIT', 'IME_ESCAPE_DISMISS', 'IME_COMPOSING_VALUE_REWRITE'
  ]);
  assert.deepEqual(report.ime.results.filter(({ mode }) => mode === 'synthetic').map(({ id, outcome }) => [id, outcome]), [
    ['chat-faulty', 'failed'], ['chat-corrected', 'passed']
  ]);
  const [bad, good] = report.ime.results.filter(({ mode }) => mode === 'synthetic');
  assert.match(bad.environment.url, /\/ime\.html$/);
  assert.ok(bad.environment.browserVersion);
  assert.equal(good.actual.find(({ phase }) => phase === 'afterNormalAction').observations.actionCount, 1);
  assert.ok(bad.events.some((event) => event.key === 'Enter' && event.isComposing && !event.isTrusted));
  const issue = report.issues.find((finding) => finding.code === 'IME_SCENARIO_MISMATCH');
  assert.match(issue.id, /^LLQA-\d+$/);
  assert.equal(issue.evidenceMode, 'synthetic');
  assert.equal(issue.scenarioId, 'chat-faulty');
  assert.equal(issue.screenshotPath, bad.screenshotPath);
  assert.ok((await fs.stat(issue.screenshotPath)).size > 500);
});

test('synthetic input checks Escape, text preservation, repeated sessions, English and app policy', async () => {
  const scenarios = [
    ...['faulty', 'corrected'].map((variant) => {
      const id = `escape-${variant}`;
      return scenario(id, {
        compositionKey: 'Escape',
        normalKey: 'Escape',
        counterSelector: `#${id}-count`,
        visibilitySelector: `#${id}-modal`,
        expect: {
          duringComposition: { visible: true, actionCount: 0 },
          afterComposition: { value: '', focused: true, visible: true },
          afterNormalAction: { visible: false, actionCount: 1 }
        }
      });
    }),
    ...['faulty', 'corrected'].map((variant) => scenario(`transform-${variant}`, {
      expect: {
        duringComposition: { value: '注音輸入', focused: true },
        afterComposition: { value: '注音輸', focused: true }
      }
    })),
    ...['faulty', 'corrected'].map((variant) => scenario(`chat-${variant}`, {
      id: `repeat-${variant}`, text: '한글', compositionKey: 'Enter', normalKey: 'Enter', repeat: 2,
      counterSelector: `#chat-${variant}-count`,
      expect: {
        duringComposition: [{ actionCount: 0, value: '한글' }, { actionCount: 1, value: '한글한글' }],
        afterNormalAction: [{ actionCount: 1 }, { actionCount: 2 }]
      }
    })),
    ...['faulty', 'corrected'].map((variant) => scenario(`chat-${variant}`, {
      id: `english-${variant}`, type: 'english', text: 'Hello', normalKey: 'Enter',
      counterSelector: `#chat-${variant}-count`,
      expect: {
        afterTyping: { value: 'Hello', focused: true, actionCount: 0 },
        afterNormalAction: { value: 'Hello', focused: true, actionCount: 1 }
      }
    })),
    ...['live', 'delayed'].map((variant) => scenario(`search-${variant}`, {
      counterSelector: `#search-${variant}-count`,
      expect: { duringComposition: { actionCount: variant === 'live' ? 1 : 0 }, afterComposition: { actionCount: 1 } }
    })),
    scenario('replace-safe', {
      expect: {
        duringComposition: { value: '注音輸入', focused: true },
        afterComposition: { value: '注音輸入', focused: true }
      }
    })
  ];
  const report = await runQA({
    checks: 'ime', url: demo.url, viewports: '840x780', concurrency: 4,
    imeConfig: { scenarios, requiredCoverage: ['synthetic'] }
  });
  assert.deepEqual(report.matrix, []);
  assert.equal(report.ime.coverage.synthetic.configured, scenarios.length);
  assert.deepEqual(report.ime.missingRequiredCoverage, []);
  const results = new Map(report.ime.results.map((result) => [result.id, result]));
  for (const { id } of scenarios) {
    const shouldFail = ['escape-faulty', 'transform-faulty', 'repeat-faulty'].includes(id);
    assert.equal(results.get(id).outcome, shouldFail ? 'failed' : 'passed', JSON.stringify(results.get(id)));
  }
  assert.equal(results.get('repeat-faulty').actual.at(-1).observations.actionCount, 4);
  const replacement = results.get('replace-safe').actual.at(-1).observations.input;
  assert.equal(replacement.replaced, true);
  assert.equal(replacement.focused, true);
  assert.equal(replacement.selection.start, '注音輸入'.length);
  assert.ok(results.get('english-corrected').events.some(({ type, key }) => type === 'keydown' && key === 'H'));
});

test('unconfigured, unsupported, failed execution and required coverage stay visible', async () => {
  const empty = await runCli(['--checks', 'ime', '--json']);
  const skipped = JSON.parse(empty.stdout);
  assert.equal(empty.code, 0);
  assert.equal(skipped.summary.passed, false);
  assert.equal(skipped.ime.coverage.synthetic.status, 'skipped');

  const config = path.join(temp, 'required.json');
  await fs.writeFile(config, JSON.stringify({ requiredCoverage: ['synthetic', 'native'] }));
  const missing = await runCli(['--checks', 'ime', '--ime-config', config, '--fail-on', 'none', '--json']);
  assert.equal(missing.code, 1);
  assert.deepEqual(JSON.parse(missing.stdout).ime.missingRequiredCoverage, ['synthetic', 'native']);

  const unsupported = await runQA({
    checks: 'ime', url: demo.url, viewports: '840x780',
    imeConfig: { scenarios: [scenario('unsupported', { selector: 'h1' })], requiredCoverage: ['synthetic'] }
  });
  assert.equal(unsupported.ime.coverage.synthetic.status, 'unsupported');
  assert.deepEqual(unsupported.ime.missingRequiredCoverage, ['synthetic']);
  assert.equal(unsupported.summary.passed, false);

  await fs.writeFile(config, JSON.stringify({ scenarios: [scenario('missing-counter', {
    selector: '#chat-corrected', counterSelector: '#missing', expect: { duringComposition: { actionCount: 0 } }
  })] }));
  const args = ['--checks', 'ime', '--ime-config', config, '--url', demo.url, '--viewports', '840x780', '--json'];
  const executionError = await runCli(args);
  assert.equal(executionError.code, 2);
  const report = JSON.parse(executionError.stdout);
  assert.equal(report.summary.passed, false);
  assert.equal(report.ime.results[0].outcome, 'execution-error');
  assert.match(report.ime.results[0].reason, /Counter/);

  const browserError = await runCli(args, { ...process.env, PLAYWRIGHT_BROWSERS_PATH: path.join(temp, 'no-browser') });
  assert.equal(browserError.code, 2);
  const unavailable = JSON.parse(browserError.stdout);
  assert.equal(unavailable.summary.passed, false);
  assert.equal(unavailable.ime.coverage.synthetic.status, 'execution-error');
  assert.equal(unavailable.executionErrors[0].probe, 'browser');
});

test('validates scenario expectations and resolves sources beside the JSON file', async () => {
  const file = path.join(temp, 'source.js');
  const config = path.join(temp, 'static.json');
  await fs.writeFile(file, `const input = document.querySelector('textarea');
input.addEventListener('keydown', event => {
  if (event.key === 'Enter') event.currentTarget.form.requestSubmit();
});
`);
  await fs.writeFile(config, JSON.stringify({ sourceFiles: ['source.js'], requiredCoverage: ['static'] }));
  const args = ['--checks', 'ime', '--ime-config', config, '--fail-on', 'warning'];
  const staticCheck = await runCli([...args, '--json']);
  assert.equal(staticCheck.code, 1, staticCheck.stderr || staticCheck.stdout);
  const report = JSON.parse(staticCheck.stdout);
  assert.equal(report.url, null);
  assert.equal(report.ime.coverage.static.status, 'needs-review');
  assert.equal(report.ime.coverage.synthetic.status, 'skipped');
  assert.deepEqual(report.ime.missingRequiredCoverage, []);
  const finding = report.issues.find(({ code }) => code === 'IME_ENTER_SUBMIT');
  assert.equal(finding.evidenceMode, 'static');
  assert.equal(finding.severity, 'warning');
  assert.equal(path.basename(finding.file), 'source.js');
  assert.ok(finding.line > 0);

  await fs.writeFile(config, JSON.stringify({ scenarios: [scenario('bad', {
    expect: { duringComposition: { actionCount: 0 } }
  })] }));
  const invalid = await runCli(args);
  assert.equal(invalid.code, 2);
  assert.match(invalid.stderr, /requires a non-negative integer and a counterSelector/);
  const invalidLocales = await runCli(['--url', demo.url, '--locales', ',,,']);
  assert.equal(invalidLocales.code, 2);
  assert.match(invalidLocales.stderr, /at least one locale/);
});

test('combined pseudo-localization preserves the declared synthetic locale matrix', async () => {
  const report = await runQA({
    checks: 'all', url: `${demo.url}/fixed.html`, locales: 'en,ja',
    viewports: '1280x800', pseudoLoc: true,
    imeConfig: { scenarios: [scenario('search-live', {
      compositionKey: 'ArrowDown', counterSelector: '#search-live-count',
      expect: { duringComposition: { actionCount: 1, value: '注音輸入', focused: true } }
    })], requiredCoverage: ['synthetic'] }
  });
  assert.deepEqual(report.matrix.map(({ locale }) => locale), ['pseudo']);
  assert.equal(report.ime.coverage.synthetic.plannedRuns, 2);
  assert.deepEqual(report.ime.results.map(({ outcome, environment }) => [
    outcome, environment.locale, new URL(environment.url).searchParams.get('lang')
  ]), [['passed', 'en', 'en'], ['passed', 'ja', 'ja']]);
  assert.ok(report.ime.results[0].events.some(({ type, key, isComposing }) =>
    type === 'keyup' && key === 'ArrowDown' && isComposing
  ));
  assert.deepEqual(report.ime.missingRequiredCoverage, []);
});


test('counter-only checks wait for hydration without collecting draft text', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const state = 'private draft present before the test';
  await page.setContent(`<input id="target" value="${state}" disabled><p id="counter">Loading</p>
    <script>
      setTimeout(() => {
        document.getElementById('target').disabled = false;
        document.getElementById('counter').textContent = '0';
      }, 300);
    </script>`);
  const result = await runImeScenario(page, scenario('target', {
    compositionKey: 'Enter', counterSelector: '#counter', expect: { duringComposition: { actionCount: 0 } }
  }));
  assert.equal(result.outcome, 'passed', JSON.stringify(result));
  assert.ok(result.events.some(({ type, key }) => type === 'keydown' && key === 'Enter'));
  assert.equal(result.valueEvidence, 'not-requested');
  assert.equal(result.initial.value, null);
  assert.ok(!JSON.stringify(result).includes(state));
  assert.ok(result.events.every((event) => event.data === null));

  const valueCheck = await runImeScenario(page, scenario('target', {
    text: '追加', expect: { duringComposition: { value: 'expected origin for mismatch evidence' } }
  }));
  assert.equal(valueCheck.outcome, 'failed');
  assert.equal(valueCheck.valueEvidence, 'recorded');
  assert.match(valueCheck.initial.value, /private draft/);
  assert.ok(valueCheck.events.some((event) => event.data === '追加'));
});

test('a canceled composition does not evaluate checkpoints or send a regular Enter', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<input id="target"><p id="counter">0</p><script>
    const field = document.getElementById('target');
    const count = document.getElementById('counter');
    field.addEventListener('compositionstart', (event) => event.preventDefault());
    field.addEventListener('compositionend', () => count.textContent = '1');
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) count.textContent = '2';
    });
  </script>`);
  const result = await runImeScenario(page, scenario('target', {
    compositionKey: 'Enter', normalKey: 'Enter', counterSelector: '#counter', repeat: 2,
    expect: { duringComposition: { actionCount: 0 }, afterComposition: { actionCount: 0 }, afterNormalAction: { actionCount: 1 } }
  }));
  assert.equal(result.outcome, 'needs-review', JSON.stringify(result));
  assert.equal(result.actual.length, 0);
  assert.match(result.notes[0].message, /canceled compositionstart/);
  assert.deepEqual(result.events.filter(({ type }) => type.startsWith('composition')).map(({ type }) => type),
    ['compositionstart', 'compositionend']);
  assert.ok(!result.events.some(({ type }) => type === 'keydown'));
  assert.equal(await page.locator('#counter').textContent(), '1');
});

test('synthetic edits expose app changes before insertion and Escape only undoes the synthetic edit', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  async function prepare(onStart) {
    await page.setContent(`<input id="target" value="existing ">${onStart ? `<script>
      document.getElementById('target').addEventListener('compositionstart', ${onStart});
    </script>` : ''}`);
    await page.locator('#target').evaluate((input) => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  const preserve = scenario('target', {
    text: '日本語', expect: { duringComposition: { value: 'existing 日本語' } }
  });
  await prepare('({ target }) => { target.value = ""; }');
  const broken = await runImeScenario(page, preserve);
  assert.equal(broken.outcome, 'failed', JSON.stringify(broken));
  assert.equal(broken.actual[0].observations.value, '日本語');

  await prepare('');
  const corrected = await runImeScenario(page, preserve);
  assert.equal(corrected.outcome, 'passed', JSON.stringify(corrected));

  await prepare('({ target }) => { target.value = "updated "; }');
  const canceled = await runImeScenario(page, scenario('target', {
    text: '日本語',
    compositionKey: 'Escape',
    expect: { duringComposition: { value: 'updated 日本語' }, afterComposition: { value: 'updated ' } }
  }));
  assert.equal(canceled.outcome, 'passed', JSON.stringify(canceled));
});

test('ordinary typing stops when the application moves focus to an unrelated field', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<input id="target"><input id="other"><script>
    document.getElementById('target').addEventListener('input', () => document.getElementById('other').focus(), { once: true });
  </script>`);
  const partial = await runImeScenario(page, scenario('target', {
    type: 'english', text: 'bye', expect: { afterTyping: { value: 'b', focused: false } }
  }));
  assert.equal(partial.outcome, 'needs-review');
  assert.match(partial.notes[0].message, /lost focus/);
  assert.equal(await page.locator('#target').inputValue(), 'b');
  assert.equal(await page.locator('#other').inputValue(), '');

  await page.setContent('<input id="target"><input id="other">');
  const stable = await runImeScenario(page, scenario('target', {
    type: 'english', text: 'bye', expect: { afterTyping: { value: 'bye', focused: true } }
  }));
  assert.equal(stable.outcome, 'passed', JSON.stringify(stable));
  assert.equal(await page.locator('#other').inputValue(), '');
});

test('a page exception during navigation cannot count as a passing IME scenario', async (t) => {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<input id="target"><script>throw new Error("Startup fixture failed")</script>');
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const report = await runQA({
    checks: 'ime', url: `http://127.0.0.1:${server.address().port}`, viewports: '640x480',
    imeConfig: {
      scenarios: [scenario('target', { route: '/fixture' })],
      requiredCoverage: ['synthetic']
    }
  });
  assert.equal(report.summary.passed, false);
  assert.equal(report.ime.results[0].outcome, 'execution-error');
  assert.deepEqual(report.ime.results[0].pageErrors, [{ phase: 'navigation', message: 'Startup fixture failed' }]);
  assert.deepEqual(report.ime.missingRequiredCoverage, ['synthetic']);
});

test('IME scenario route containing {locale} requires --locale or --locales and resolves when provided', async (t) => {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/ja/chat') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><html lang="ja"><body><input id="target"></body></html>');
      return;
    }
    response.writeHead(404).end('Not found');
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const configPath = path.join(temp, 'locale-route.json');
  await fs.writeFile(configPath, JSON.stringify({
    scenarios: [scenario('target', { route: '/{locale}/chat' })],
    requiredCoverage: ['synthetic']
  }));

  const missingLocale = await runCli(['--checks', 'ime', '--ime-config', configPath, '--url', baseUrl, '--viewports', '640x480']);
  assert.equal(missingLocale.code, 2);
  assert.match(missingLocale.stderr, /route contains "\{locale\}" and requires --locale or --locales/);

  const withLocale = await runCli([
    '--checks', 'ime', '--ime-config', configPath, '--url', baseUrl,
    '--locale', 'ja', '--viewports', '640x480', '--json'
  ]);
  assert.equal(withLocale.code, 0, withLocale.stderr || withLocale.stdout);
  const report = JSON.parse(withLocale.stdout);
  assert.equal(report.ime.results[0].outcome, 'passed');
  assert.match(report.ime.results[0].environment.url, /\/ja\/chat$/);
});
