import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { formatBrowserError } from '../evidence.js';
import { isSensitiveKey } from './config.js';
import { redactDiagnostic, redactUrl } from './report.js';

const SOURCE_LABELS = {
  dom: 'dom', request: 'request_payload', api: 'api_readback',
  storage: 'browser_storage', a11y: 'browser_accessibility', adapter: 'adapter'
};

function safeValue(value, depth = 0) {
  if (depth > 8) return '[nested value omitted]';
  if (typeof value === 'string' && value.length > 2048) return value.slice(0, 2048) + ' [truncated]';
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => safeValue(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).slice(0, 100).map(([key, item]) => [
    key, isSensitiveKey(key) ? '[redacted]' : safeValue(item, depth + 1)
  ]));
}

function urlFor(baseURL, relative, runId) {
  const url = new URL(relative?.replaceAll('{runId}', runId) || baseURL, baseURL);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== new URL(baseURL).origin || url.username || url.password) {
    throw new Error('Scenario navigation and API paths must stay on the configured HTTP(S) test origin.');
  }
  return url.href;
}

function accessField(value, field) {
  for (const key of field ?? []) {
    if (value == null || typeof value !== 'object' || !Object.hasOwn(value, key)) {
      throw new Error(`Observation did not contain the configured field "${field.join('.')}".`);
    }
    value = value[key];
  }
  return value;
}

function compactError(error) {
  return redactDiagnostic(formatBrowserError(error)).slice(0, 500);
}

function isUnsupported(error) {
  return ['AX_UNSUPPORTED', 'SCENARIO_UNSUPPORTED'].includes(error?.code);
}

async function bound(promise, ms, timeoutMessage = `Operation timed out after ${ms} ms.`) {
  const abort = new AbortController();
  try {
    return await Promise.race([promise, delay(ms, undefined, { signal: abort.signal }).then(() => {
      abort.abort();
      throw new Error(timeoutMessage);
    })]);
  } finally {
    abort.abort();
  }
}

function browserLocator(page, step) {
  return (step.frame ? page.frameLocator(step.frame) : page).locator(step.selector);
}

async function inspectDom(page, step, timeout) {
  const element = browserLocator(page, step);
  if (step.read === 'count') return element.count();
  await element.waitFor({ state: 'attached', timeout });
  if (step.read === 'visible') return element.isVisible();
  if (step.read === 'enabled') return element.isEnabled({ timeout });
  if (step.read === 'editable') return element.isEditable({ timeout });
  if (step.read === 'attr' && step.attribute.toLowerCase() === 'value') {
    return element.evaluate((node) => {
      if (node.tagName === 'INPUT' && node.type === 'password') throw new Error('Password observations are unsupported.');
      return node.getAttribute('value');
    }, undefined, { timeout });
  }
  if (step.read === 'attr') return element.getAttribute(step.attribute, { timeout });
  return element.evaluate((node, read) => {
    if (read === 'value') {
      if (node.tagName === 'INPUT' && node.type === 'password') throw new Error('Password observations are unsupported.');
      if (typeof node.value !== 'string') throw new Error('The element has no readable string value.');
      return node.value;
    }
    if (read === 'focused') return node === node.getRootNode().activeElement;
    if (read === 'required') return node.required === true || node.getAttribute('aria-required') === 'true';
    if (read === 'lang') {
      for (let element = node; element; element = element.parentElement ?? element.getRootNode().host) {
        const language = element.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang') ?? element.getAttribute('lang');
        if (language !== null) return language;
      }
      return null;
    }
    if (read === 'json') return JSON.parse(node.textContent);
    return (node.innerText ?? node.textContent).trim();
  }, step.read, { timeout });
}

function requestBody(request) {
  const type = (request.headers()['content-type'] ?? '').toLowerCase();
  if (type.includes('application/json') || type.includes('+json') || type.includes('application/x-www-form-urlencoded')) {
    try {
      return request.postDataJSON();
    } catch {
      throw new Error(`Captured request payload could not be parsed as ${type.includes('json') ? 'JSON' : 'form data'}.`);
    }
  }
  throw new Error('Capture supports JSON and URL-encoded form payloads. Use an adapter for other formats.');
}

async function adapterCall(state, step, timeout) {
  const deadline = performance.now() + timeout;
  const adapter = await bound(import(state.adapter), timeout);
  if (!adapter.default || !Object.hasOwn(adapter.default, step.name) || typeof adapter.default[step.name] !== 'function') {
    throw new Error(`Adapter does not export the configured operation "${step.name}".`);
  }
  const remaining = Math.ceil(deadline - performance.now());
  if (remaining <= 0) throw new Error(`Adapter did not load before the ${timeout} ms step deadline.`);
  const abort = new AbortController();
  const { page, context, environment, baseURL, runId } = state;
  try {
    return await bound(Promise.resolve(adapter.default[step.name](
      { page, context, environment, baseURL, runId, signal: abort.signal },
      step.args
    )), remaining);
  } finally {
    abort.abort();
  }
}

async function navigate(state, pathname, timeout, reload = false) {
  const options = { timeout, waitUntil: 'load' };
  const response = reload ? await state.page.reload(options) :
    await state.page.goto(urlFor(state.baseURL, pathname, state.runId), options);
  if (response && !response.ok()) throw new Error(`Page returned HTTP ${response.status()}.`);
  if (new URL(state.page.url()).origin !== new URL(state.baseURL).origin) {
    throw new Error('The page redirected away from the configured test origin.');
  }
}

async function perform(state, step, timeout) {
  const { page, context, baseURL, runId } = state;
  if (step.op === 'goto' || step.op === 'reload') return navigate(state, step.path, timeout, step.op === 'reload');
  if (step.op === 'adapter') return adapterCall(state, step, timeout);
  if (step.op === 'request') {
    const response = await context.request.fetch(urlFor(baseURL, step.path, runId), {
      method: step.method, data: step.body, timeout, maxRedirects: 0
    });
    try {
      if (step.status === undefined ? !response.ok() : response.status() !== step.status) {
        throw new Error(`Configured ${step.method} operation returned HTTP ${response.status()}.`);
      }
      return { httpStatus: response.status() };
    } finally {
      await response.dispose();
    }
  }

  const input = browserLocator(page, step);
  if (step.op === 'fill') return input.fill(step.value, { timeout });
  if (step.op === 'select') return input.selectOption(step.value, { timeout });
  if (step.op === 'press') return input.press(step.key, { timeout });
  await input[step.op]({ timeout });
}

async function act(state, step, timeout) {
  if (!step.capture) return perform(state, step, timeout);
  const { method, path, name } = step.capture;
  const url = urlFor(state.baseURL, path, state.runId);
  const deadline = performance.now() + timeout;
  let captured;
  let resolveCapture;
  const pending = new Promise((resolve) => { resolveCapture = resolve; });
  const record = (request) => {
    if (!captured && performance.now() <= deadline && request.method() === method && request.url() === url) {
      captured = request;
      resolveCapture();
    }
  };
  state.page.on('request', record);
  try {
    const operation = await perform(state, step, timeout);
    if (!captured) {
      const remaining = Math.ceil(deadline - performance.now());
      const message = `No ${method} request matched capture "${name}" before the ${timeout} ms step deadline.`;
      if (remaining <= 0) throw new Error(message);
      await bound(pending, remaining, message);
    }
    state.payloads.set(name, { request: captured, method });
    return operation;
  } finally {
    state.page.off('request', record);
  }
}

async function observe(state, step, timeout) {
  const source = step.source ?? 'dom';
  const { page, context, baseURL, runId } = state;
  let value;
  let evidence = { source: SOURCE_LABELS[source] };
  if (source === 'dom') value = await inspectDom(page, step, timeout);
  if (source === 'a11y') {
    const { readAccessibility } = await import('../doctors/a11y.js');
    value = await readAccessibility(page, step.selector, step.read, timeout);
  }
  if (source === 'api') {
    const response = await context.request.get(urlFor(baseURL, step.path, runId), { timeout, maxRedirects: 0 });
    try {
      evidence = { ...evidence, httpStatus: response.status() };
      if (step.read === 'status') value = response.status();
      else {
        if (!response.ok()) throw new Error(`API read-back returned HTTP ${response.status()}.`);
        value = await response.json();
      }
    } finally {
      await response.dispose();
    }
  }
  if (source === 'request') {
    const captured = state.payloads.get(step.name);
    if (!captured) throw new Error('The configured request was not captured.');
    value = requestBody(captured.request);
    evidence = { ...evidence, capture: step.name, method: captured.method };
  }
  if (source === 'storage') {
    value = await page.evaluate(({ name, read }) => {
      const store = read?.startsWith('session') ? sessionStorage : localStorage;
      const text = store.getItem(name);
      return read?.endsWith('json') && text !== null ? JSON.parse(text) : text;
    }, { name: step.name, read: step.read });
  }
  if (source === 'adapter') {
    const observed = await adapterCall(state, step, timeout);
    // Adapters may label declared external evidence but never attach raw responses.
    const types = ['database', 'api_readback', 'browser_storage', 'manual', 'simulator', 'native_tool'];
    if (observed && Object.hasOwn(observed, 'value') && types.includes(observed.evidenceType)) {
      value = observed.value;
      evidence = { ...evidence, source: observed.evidenceType, adapter: step.name };
    } else value = observed;
  }
  return { value: accessField(value, step.field), evidence };
}

async function compare(module, actual, step) {
  if (step.contract) {
    if (module === 'data') return (await import('../doctors/data.js')).compareData(actual, step.expected, step.contract);
    return (await import('../doctors/unicode.js')).compareUnicode(actual, step.expected, step.contract);
  }
  const passed = step.match === 'contains' ? typeof actual === 'string' && actual.includes(step.expected)
    : isDeepStrictEqual(actual, step.expected);
  return { passed, detail: step.match === 'contains' ? 'Expected substring' : 'Exact comparison' };
}

async function checkStep(state, step, timeout) {
  const poll = step.waitFor || step.op === 'wait';
  const deadline = performance.now() + timeout;
  const pollInterval = Math.min(40, Math.floor(timeout / 4));
  let observation;
  let readError;
  do {
    const remaining = Math.max(1, Math.ceil(deadline - performance.now()));
    if ((observation || readError) && remaining < pollInterval) break;
    try {
      const { value, evidence } = await bound(observe(state, step, remaining), remaining);
      const comparison = await compare(state.module, value, step);
      observation = {
        outcome: comparison.outcome ?? (comparison.passed ? 'passed' : 'failed'),
        detail: step.redact ? 'Comparison details were redacted.' : comparison.detail,
        actual: step.redact ? '[redacted]' : safeValue(value),
        expected: step.redact ? '[redacted]' : safeValue(step.expected),
        evidence
      };
      readError = undefined;
      if (observation.outcome !== 'failed' || !poll) return observation;
    } catch (error) {
      if (!poll || isUnsupported(error)) throw error;
      readError = { cause: error };
    }
    const untilDeadline = Math.ceil(deadline - performance.now());
    // Reserve a polling interval for the next read. A last-millisecond retry
    // would replace a usable response or error with a timeout of our own making.
    if (untilDeadline <= pollInterval) break;
    await delay(Math.min(pollInterval, untilDeadline - pollInterval));
  } while (performance.now() < deadline);
  if (readError) throw readError.cause;
  if (step.op === 'wait' || !observation) {
    throw Object.assign(new Error('The configured observation did not become ready before the timeout.'), { observation });
  }
  return observation;
}

function checkpoint(step, index) {
  const { op, selector, frame, read, source, name, attribute, field } = step;
  return { index, op, selector, frame, read, source, name, attribute, field };
}

export async function runScenarioJob({ browser, browserError, openContext, scenario, vp, baseURL, adapter, captureEvidence }) {
  const result = {
    id: scenario.id, module: scenario.module, caseId: scenario.caseId, variant: scenario.variant,
    title: scenario.title, impact: scenario.impact, origin: scenario.origin, versions: scenario.versions,
    environment: {
      ...scenario.environment, viewport: vp.label, browser: 'chromium', browserVersion: browser?.version() ?? null,
      platform: os.platform(), osRelease: os.release(), node: process.versions.node, icu: process.versions.icu,
      unicode: process.versions.unicode, tzData: process.versions.tz
    },
    steps: [], cleanup: []
  };
  if (scenario.skipReason || scenario.manualReason) {
    return { ...result, outcome: scenario.skipReason ? 'skipped' : 'manual_required', reason: scenario.skipReason ?? scenario.manualReason };
  }

  const runId = randomUUID();
  const timeoutMs = scenario.timeoutMs ?? 3000;
  const pageErrors = [];
  let state;
  let current;
  let outcome = 'passed';
  const onPageError = (error) => {
    if (pageErrors.length < 5) {
      pageErrors.push({
        phase: current?.phase ?? 'step',
        ...(current?.index != null ? { step: current.index } : {}),
        message: compactError(error)
      });
    }
  };
  try {
    if (browserError) throw browserError;
    const target = urlFor(baseURL, scenario.route, runId);
    result.url = redactUrl(target);
    const context = await openContext(browser, { activeLocale: null, vp }, target, false, {
      locale: scenario.environment?.browserLocale,
      timezoneId: scenario.environment?.browserTimeZone
    });
    state = { context, module: scenario.module, baseURL, runId, adapter, environment: result.environment, payloads: new Map() };
    state.page = await context.newPage();
    state.page.on('pageerror', onPageError);
    for (const [index, step] of (scenario.setup ?? []).entries()) {
      current = { ...checkpoint(step, index + 1), phase: 'setup' };
      result.steps.push({ ...current, outcome: 'passed', ...await act(state, step, step.timeoutMs ?? timeoutMs) });
    }
    current = { phase: 'navigation' };
    await navigate(state, target, timeoutMs);
    const observedEnv = await bound(state.page.evaluate(() => ({
      browserLocale: navigator.language,
      browserTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
    })), timeoutMs);
    result.environment.observedBrowserLocale = observedEnv.browserLocale;
    result.environment.observedBrowserTimeZone = observedEnv.browserTimeZone;
    for (const [index, step] of scenario.steps.entries()) {
      current = checkpoint(step, index + 1);
      if (new URL(state.page.url()).origin !== new URL(baseURL).origin) throw new Error('The scenario left the configured test origin.');
      if (step.op === 'assert' || step.op === 'wait') {
        const observed = await checkStep(state, step, step.timeoutMs ?? timeoutMs);
        const observedUiLanguage = await state.page.locator('html').getAttribute('lang', { timeout: 250 }).catch(() => null);
        const row = { ...current, ...observed, observedUiLanguage, rule: step.rule, recommendation: step.recommendation };
        result.steps.push(row);
        if (row.outcome === 'failed' && outcome === 'passed') outcome = 'failed';
        if (row.outcome === 'needs_review') {
          outcome = 'needs_review';
          if (step.op === 'wait') {
            result.reason = row.detail;
            break;
          }
        }
        if (row.outcome === 'failed' && captureEvidence && !result.screenshot && scenario.evidence !== 'none') {
          try {
            const screenshot = await captureEvidence(state.page, step.selector ? browserLocator(state.page, step) : null, row, result, scenario);
            if (screenshot) result.screenshot = screenshot;
          } catch (error) { row.evidenceNote = `Screenshot capture was unavailable: ${compactError(error)}`; }
        }
      } else {
        const response = await act(state, step, step.timeoutMs ?? timeoutMs);
        result.steps.push({ ...current, outcome: 'passed', ...(step.op === 'request' ? response : {}) });
      }
    }
    if (new URL(state.page.url()).origin !== new URL(baseURL).origin) throw new Error('The scenario left the configured test origin.');
  } catch (error) {
    outcome = isUnsupported(error) ? 'unsupported' : 'execution_error';
    result.reason = compactError(error);
    if (current) result.steps.push({ ...current, ...error?.observation, outcome, detail: result.reason });
  } finally {
    if (state) {
      for (const [index, step] of (scenario.cleanup ?? []).entries()) {
        const row = { index: index + 1, op: step.op };
        current = { phase: 'cleanup', index: index + 1 };
        try {
          result.cleanup.push({ ...row, outcome: 'passed', ...await act(state, step, step.timeoutMs ?? timeoutMs) });
        } catch (error) {
          outcome = 'execution_error';
          result.cleanup.push({ ...row, outcome, detail: compactError(error) });
        }
      }
      state.page?.off('pageerror', onPageError);
      try { await state.context.close(); } catch (error) {
        outcome = 'execution_error';
        result.reason = compactError(error);
      }
    }
    // An uncaught page error makes the run incomplete whatever the assertions
    // found. Failed assertion rows stay in result.steps and remain findings.
    if (pageErrors.length) {
      result.pageErrors = pageErrors;
      if (outcome !== 'execution_error') {
        if (outcome !== 'passed') result.assertionOutcome = outcome;
        outcome = 'execution_error';
        const first = pageErrors[0];
        const where = first.phase === 'cleanup' ? `cleanup step ${first.step}` : first.step != null ? `step ${first.step}` : first.phase;
        result.reason = `The page threw an uncaught error during ${where}: ${first.message}`;
      }
    }
  }
  if (['data', 'unicode'].includes(scenario.module) && outcome === 'passed' &&
      !result.steps.some(({ op, evidence }) => op === 'assert' && evidence?.source &&
        !['dom', 'request_payload', 'browser_accessibility'].includes(evidence.source))) {
    // A page value or an outgoing payload does not show what the server kept.
    result.evidenceNote = 'No read-back source (api, storage or adapter) was asserted, so this result does not show that the data was saved.';
  }
  return { ...result, outcome };
}
