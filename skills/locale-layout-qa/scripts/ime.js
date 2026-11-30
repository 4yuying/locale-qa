import { formatBrowserError, screenshotOptions } from './evidence.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MODES = ['static', 'synthetic', 'native'];
const PHASES = {
  compose: ['duringComposition', 'afterComposition', 'afterNormalAction'],
  english: ['afterTyping', 'afterNormalAction']
};
const OUTCOMES = ['passed', 'failed', 'skipped', 'unsupported', 'needs-review', 'execution-error'];
const SYNTHETIC_LIMIT = 'Composition uses scripted DOM events. Browser automation does not exercise an operating-system IME or its candidate window.';
const NATIVE_LIMIT = 'Native IME verification is manual. Record the OS, browser version, input method and scenario using the demo or a local test page.';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isInteger = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function requireFields(value, allowed, label) {
  if (!isRecord(value)) throw new Error(`${label} must be an object.`);
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) throw new Error(`Unknown ${label} field "${field}".`);
  }
}

function validateExpectations(scenario, label) {
  requireFields(scenario.expect, PHASES[scenario.type], `${label}.expect`);
  const phases = Object.entries(scenario.expect);
  if (phases.length === 0) throw new Error(`${label}.expect must declare at least one checkpoint.`);
  if (Boolean(scenario.normalKey) !== Object.hasOwn(scenario.expect, 'afterNormalAction')) {
    throw new Error(`${label}.normalKey and expect.afterNormalAction must be configured together.`);
  }
  if (scenario.compositionKey && !Object.hasOwn(scenario.expect, 'duringComposition')) {
    throw new Error(`${label}.compositionKey requires expect.duringComposition.`);
  }

  for (const [phase, checkpoint] of phases) {
    const name = `${label}.expect.${phase}`;
    const checkpoints = Array.isArray(checkpoint) ? checkpoint : [checkpoint];
    if (Array.isArray(checkpoint) && checkpoints.length !== scenario.repeat) {
      throw new Error(`${name} must have one expectation per repetition.`);
    }
    for (const expected of checkpoints) {
      requireFields(expected, ['value', 'focused', 'visible', 'actionCount'], name);
      if (Object.keys(expected).length === 0) throw new Error(`${name} must declare an observable outcome.`);
      if (Object.hasOwn(expected, 'value') && typeof expected.value !== 'string') {
        throw new Error(`${name}.value must be a string.`);
      }
      if (Object.hasOwn(expected, 'focused') && typeof expected.focused !== 'boolean') {
        throw new Error(`${name}.focused must be a boolean.`);
      }
      if (Object.hasOwn(expected, 'visible') && (typeof expected.visible !== 'boolean' || !scenario.visibilitySelector)) {
        throw new Error(`${name}.visible requires a boolean and a visibilitySelector.`);
      }
      if (Object.hasOwn(expected, 'actionCount') && (!isInteger(expected.actionCount, 0, Number.MAX_SAFE_INTEGER) || !scenario.counterSelector)) {
        throw new Error(`${name}.actionCount requires a non-negative integer and a counterSelector.`);
      }
    }
  }
}

function validateScenario(value, index) {
  const label = `scenarios[${index}]`;
  requireFields(value, [
    'id', 'type', 'selector', 'text', 'route', 'compositionKey', 'normalKey', 'repeat',
    'counterSelector', 'visibilitySelector', 'settleMs', 'timeoutMs', 'expect', 'severity', 'recommendation'
  ], label);
  for (const field of ['id', 'selector', 'text']) {
    if (!isText(value[field])) throw new Error(`${label}.${field} must be a non-empty string.`);
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value.id)) {
    throw new Error(`${label}.id must contain 1 to 64 letters, digits, underscores or hyphens, starting with a letter or digit.`);
  }
  if (!Object.hasOwn(PHASES, value.type)) throw new Error(`${label}.type must be compose or english.`);
  if (value.type === 'english' && !/^[ -~]+$/.test(value.text)) {
    throw new Error(`${label}.text must be printable ASCII for english scenarios.`);
  }
  for (const field of ['route', 'counterSelector', 'visibilitySelector', 'recommendation']) {
    if (Object.hasOwn(value, field) && !isText(value[field])) throw new Error(`${label}.${field} must be a non-empty string.`);
  }
  if (value.route && /^(?:[a-z][a-z0-9+.-]*:|\/\/)|\\/i.test(value.route.trim())) {
    throw new Error(`${label}.route must be relative to --url, for example /test/chat.`);
  }
  if (Object.hasOwn(value, 'compositionKey') && (
    value.type !== 'compose' || !['Enter', 'Escape', 'ArrowUp', 'ArrowDown'].includes(value.compositionKey)
  )) {
    throw new Error(`${label}.compositionKey must be Enter, Escape, ArrowUp or ArrowDown on a compose scenario.`);
  }
  if (Object.hasOwn(value, 'normalKey') && !['Enter', 'Escape'].includes(value.normalKey)) {
    throw new Error(`${label}.normalKey must be Enter or Escape.`);
  }
  if (Object.hasOwn(value, 'severity') && !['critical', 'warning'].includes(value.severity)) {
    throw new Error(`${label}.severity must be critical or warning.`);
  }

  const scenario = { repeat: 1, settleMs: 0, timeoutMs: 3000, severity: 'critical', ...value };
  for (const [field, min, max] of [['repeat', 1, 10], ['settleMs', 0, 5000], ['timeoutMs', 100, 30000]]) {
    if (!isInteger(scenario[field], min, max)) throw new Error(`${label}.${field} must be an integer from ${min} to ${max}.`);
  }
  validateExpectations(scenario, label);
  return scenario;
}

export async function loadImeConfig(input) {
  let root = process.cwd();
  let value = input ?? {};
  if (typeof input === 'string') {
    const file = path.resolve(input);
    root = path.dirname(file);
    try {
      value = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (error) {
      throw new Error(`Could not load IME config "${file}": ${error.message}`);
    }
  }
  requireFields(value, ['sourceFiles', 'scenarios', 'requiredCoverage'], 'IME config');
  const { sourceFiles = [], scenarios = [], requiredCoverage = [] } = value;
  if (!Array.isArray(sourceFiles) || !sourceFiles.every(isText)) {
    throw new Error('IME config sourceFiles must be an array of non-empty file paths.');
  }
  if (!Array.isArray(scenarios)) throw new Error('IME config scenarios must be an array.');
  if (!Array.isArray(requiredCoverage) || !requiredCoverage.every((mode) => MODES.includes(mode))) {
    throw new Error('IME config requiredCoverage must contain static, synthetic or native.');
  }
  const validatedScenarios = scenarios.map(validateScenario);
  const ids = new Set();
  for (const { id } of validatedScenarios) {
    if (ids.has(id.toLowerCase())) throw new Error(`Duplicate IME scenario id "${id}".`);
    ids.add(id.toLowerCase());
  }
  return {
    sourceFiles: [...new Set(sourceFiles.map((file) => path.resolve(root, file)))],
    scenarios: validatedScenarios,
    requiredCoverage: [...new Set(requiredCoverage)]
  };
}

export async function runImeSources(files) {
  if (files.length === 0) return { results: [], issues: [] };
  const { runImeStatic } = await import('./probes/ime-static.js');
  return runImeStatic({ files });
}

export function resolveImeUrl(target, scenario, { activeLocale, localeMode, localeParam }) {
  const base = new URL(target);
  if (!['http:', 'https:'].includes(base.protocol)) {
    throw new Error('Synthetic IME scenarios require an HTTP(S) development or test URL.');
  }
  if (!scenario.route) return target;
  if (scenario.route.includes('{locale}') && !activeLocale) {
    throw new Error(`IME scenario "${scenario.id}" route contains "{locale}" and requires --locale or --locales.`);
  }
  const route = scenario.route.replaceAll('{locale}', encodeURIComponent(activeLocale || ''));
  const resolved = new URL(route, base);
  if (resolved.origin !== base.origin) throw new Error('IME scenario route must stay on the --url origin.');
  if (activeLocale && localeMode === 'query') resolved.searchParams.set(localeParam, activeLocale);
  return resolved.href;
}

export async function runImeBrowserJob({ browser, browserError, openContext, job, options }) {
  const { scenario, activeLocale, locale, vp, targetUrl, index } = job;
  const environment = {
    browser: 'chromium',
    browserVersion: browser ? browser.version() : null,
    headless: true,
    platform: os.platform(),
    osRelease: os.release(),
    locale,
    viewport: vp.label,
    url: targetUrl
  };
  const base = {
    id: scenario.id,
    mode: 'synthetic',
    type: scenario.type,
    selector: scenario.selector,
    expected: scenario.expect,
    environment,
    reproduction: {
      type: scenario.type,
      text: scenario.text,
      compositionKey: scenario.compositionKey || null,
      normalKey: scenario.normalKey || null,
      repeat: scenario.repeat,
      counterSelector: scenario.counterSelector || null,
      visibilitySelector: scenario.visibilitySelector || null,
      settleMs: scenario.settleMs,
      timeoutMs: scenario.timeoutMs
    }
  };

  try {
    environment.url = resolveImeUrl(targetUrl, scenario, { ...options, activeLocale });
    if (browserError) throw browserError;
    const context = await openContext(browser, { activeLocale, vp }, environment.url);
    try {
      const { runImeScenario } = await import('./probes/ime-runtime.js');
      const page = await context.newPage();
      const pageErrors = [];
      const onLoadError = (error) => {
        if (pageErrors.length < 5) pageErrors.push({ phase: 'navigation', message: error.message });
      };
      page.on('pageerror', onLoadError);
      try {
        const response = await page.goto(environment.url, { waitUntil: 'load', timeout: scenario.timeoutMs });
        if (response && response.status() >= 400) {
          throw new Error(`IME test route returned HTTP ${response.status()}.`);
        }
        if (new URL(page.url()).origin !== new URL(environment.url).origin) {
          throw new Error('IME test page redirected away from the configured test origin.');
        }
      } finally {
        page.off('pageerror', onLoadError);
      }
      if (pageErrors.length) {
        return {
          ...base, outcome: 'execution-error', pageErrors,
          reason: `The page threw during navigation: ${pageErrors[0].message}`
        };
      }
      const result = { ...base, ...await runImeScenario(page, scenario) };
      if (options.screenshotDir && hasMismatch(result)) {
        const suffix = options.runId ? `-${options.runId}` : '';
        const filename = `ime-${index + 1}-${scenario.id}-${vp.label}${suffix}.png`;
        const screenshotPath = path.join(options.screenshotDir, filename);
        try {
          await page.screenshot({ ...screenshotOptions(page, scenario.timeoutMs), path: screenshotPath, fullPage: true });
          result.screenshotPath = screenshotPath;
        } catch (error) {
          result.evidenceNote = `Could not save screenshot: ${error.message}`;
        }
      }
      return result;
    } finally {
      await context.close();
    }
  } catch (error) {
    return { ...base, outcome: 'execution-error', diagnostic: formatBrowserError(error) };
  }
}

function hasMismatch(result) {
  return result.outcome === 'failed' || result.assertionOutcome === 'failed';
}

export function imeRuntimeIssue(result, scenario) {
  if (!hasMismatch(result)) return null;
  const { environment, screenshotPath } = result;
  return {
    probe: 'ime',
    code: 'IME_SCENARIO_MISMATCH',
    severity: scenario.severity,
    evidenceMode: 'synthetic',
    outcome: 'failed',
    scenarioId: scenario.id,
    locale: environment.locale,
    viewport: environment.viewport,
    url: environment.url,
    selector: scenario.selector,
    message: `IME scenario "${scenario.id}" observed an outcome that differed from the configured expectation.`,
    recommendation: scenario.recommendation ||
      'Inspect the mismatched checkpoints and event trace, then verify the component’s value, focus and action handling with the same scenario.',
    evidence: { expected: result.expected, actual: result.actual },
    ...(screenshotPath ? { screenshotPath } : {})
  };
}

function coverageStatus(counts) {
  if (counts['execution-error']) return 'execution-error';
  if (counts.failed) return 'failed';
  if (counts['needs-review'] || (counts.passed && counts.unsupported)) return 'needs-review';
  if (counts.passed) return 'passed';
  if (counts.unsupported) return 'unsupported';
  return 'skipped';
}

export function summarizeIme(config, results, syntheticRuns) {
  const coverage = {};
  for (const mode of MODES) {
    const matches = results.filter((result) => result.mode === mode);
    const counts = Object.fromEntries(OUTCOMES.map((outcome) => [
      outcome,
      matches.filter((result) => result.outcome === outcome).length
    ]));
    const completed = counts.passed + counts.failed + counts['needs-review'];
    coverage[mode] = {
      status: mode === 'native' ? 'unsupported' : coverageStatus(counts),
      configured: mode === 'static' ? config.sourceFiles.length : mode === 'synthetic' ? config.scenarios.length : 0,
      plannedRuns: mode === 'static' ? config.sourceFiles.length : mode === 'synthetic' ? syntheticRuns : 0,
      completed,
      outcomes: counts
    };
  }
  if (!config.sourceFiles.length) coverage.static.detail = 'No source files configured.';
  if (!config.scenarios.length) coverage.synthetic.detail = 'No synthetic scenarios configured.';
  coverage.synthetic.limitation = SYNTHETIC_LIMIT;
  coverage.native.detail = NATIVE_LIMIT;
  const missingRequiredCoverage = config.requiredCoverage.filter((mode) => {
    const { completed, plannedRuns, outcomes } = coverage[mode];
    return !plannedRuns || completed !== plannedRuns || (mode === 'synthetic' && outcomes['needs-review'] > 0);
  });
  const automatedResults = results.filter((result) => result.mode !== 'native');
  const counts = Object.fromEntries(OUTCOMES.map((outcome) => [
    outcome,
    automatedResults.filter((result) => result.outcome === outcome).length
  ]));
  return {
    status: coverageStatus(counts),
    coverage,
    requiredCoverage: config.requiredCoverage,
    missingRequiredCoverage,
    results
  };
}
