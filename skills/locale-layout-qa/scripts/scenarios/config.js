import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DOCTOR_MODULES = ['data', 'unicode', 'journey', 'a11y'];
const ACTIONS = ['fill', 'click', 'select', 'focus', 'blur', 'press', 'goto', 'reload', 'request', 'adapter'];
const LOCATOR_ACTIONS = ['fill', 'click', 'select', 'focus', 'blur', 'press'];
const SOURCES = ['dom', 'api', 'request', 'storage', 'a11y', 'adapter'];
const DOM_READS = ['value', 'text', 'visible', 'required', 'focused', 'attr', 'count', 'enabled', 'editable', 'lang', 'json'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const ENV_FIELDS = ['uiLanguage', 'browserLocale', 'market', 'addressCountry', 'phoneRegion',
  'currency', 'browserTimeZone', 'appTimeZone'];
const IDENTIFIER = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
export const isSensitiveKey = (key) => /password|passwd|passphrase|token|credential|authorization|cookie|secret|api[-_]?key/i.test(key);
const isObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isText = (value) => typeof value === 'string' && value.trim().length > 0;

function check(condition, label) {
  if (!condition) throw new Error(label);
}

function fields(value, allowed, label) {
  check(isObject(value), `${label} must be an object.`);
  for (const key of Object.keys(value)) check(allowed.includes(key), `${label} has unknown field "${key}".`);
}

function timeout(value, label) {
  check(Number.isInteger(value) && value >= 50 && value <= 30000, `${label} must be between 50 and 30000 ms.`);
}

function relative(value, label) {
  check(isText(value) && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)|[\\\u0000-\u001f]/i.test(value.trim()),
    `${label} must be a same-origin relative path or URL.`);
}

function method(value, label) {
  check(METHODS.includes(value), `${label} must be GET, POST, PUT, PATCH or DELETE.`);
}

function validateEnvironment(env, label) {
  fields(env, ENV_FIELDS, label);
  for (const [key, value] of Object.entries(env)) {
    check(isText(value), `${label}.${key} must be a non-empty string.`);
    if (['uiLanguage', 'browserLocale'].includes(key)) {
      try { Intl.getCanonicalLocales(value); } catch { throw new Error(`${label}.${key} must be a BCP 47 language tag.`); }
    }
    if (['browserTimeZone', 'appTimeZone'].includes(key)) {
      try { new Intl.DateTimeFormat('en', { timeZone: value }); } catch {
        throw new Error(`${label}.${key} must be a supported time zone identifier.`);
      }
    }
    if (['addressCountry', 'phoneRegion'].includes(key)) check(/^[A-Z]{2}$/.test(value), `${label}.${key} must be a two-letter country code.`);
    if (key === 'currency') check(/^[A-Z]{3}$/.test(value), `${label}.currency must be a three-letter code.`);
  }
}

async function validatorFor(module) {
  if (module === 'data') return (await import('../doctors/data.js')).validateDataContract;
  if (module === 'unicode') return (await import('../doctors/unicode.js')).validateUnicodeContract;
}

async function validateObservation(step, label, module, captures) {
  const source = step.source ?? 'dom';
  check(SOURCES.includes(source), `${label}.source is invalid.`);
  if (source === 'dom' || source === 'a11y') check(isText(step.selector), `${label}.selector is required.`);
  if (source === 'dom') check(DOM_READS.includes(step.read), `${label}.read is invalid for DOM observations.`);
  if (step.read === 'attr') check(isText(step.attribute) && !isSensitiveKey(step.attribute), `${label}.attribute must name a non-sensitive attribute.`);
  if (source === 'a11y') {
    check(['name', 'description', 'role', 'state', 'ignored'].includes(step.read), `${label}.read is invalid for accessibility observations.`);
    check(!step.frame, `${label} currently supports accessibility observations in the main document only.`);
  }
  if (source === 'api') {
    relative(step.path, `${label}.path`);
    check(step.read === 'status' || step.field?.length > 0, `${label} API observations require an explicit field or read:status.`);
    check(step.read !== 'status' || step.field === undefined, `${label} cannot read an API status and a JSON field in the same step.`);
  }
  if (source === 'request') {
    check(captures.has(step.name), `${label}.name must refer to an earlier request capture.`);
    check(step.field?.length > 0, `${label} request observations require an explicit field.`);
  }
  if (source === 'storage') {
    check(isText(step.name) && !isSensitiveKey(step.name), `${label}.name must be a non-sensitive storage key.`);
    check(step.read === undefined || ['local', 'session', 'json', 'session-json'].includes(step.read), `${label}.read is invalid for browser storage.`);
  }
  if (source === 'adapter') check(isText(step.name), `${label}.name must identify an adapter operation.`);
  if (step.field !== undefined) {
    check(Array.isArray(step.field) && step.field.length > 0 && step.field.every((key) =>
      typeof key === 'string' ? key && !isSensitiveKey(key) && !['__proto__', 'prototype', 'constructor'].includes(key)
        : Number.isSafeInteger(key) && key >= 0), `${label}.field must be a path of non-sensitive keys or array indices.`);
  }
  check(Object.hasOwn(step, 'expected'), `${label}.expected is required.`);
  if (step.match !== undefined) check(step.match === 'contains' && typeof step.expected === 'string', `${label}.match supports contains with a string.`);
  if (step.contract !== undefined) {
    check(isObject(step.contract) && !step.match, `${label}.contract must be an object and cannot be combined with match.`);
    const validate = await validatorFor(module);
    check(validate, `${label}.contract is available for data and unicode.`);
    try { validate(step.contract, step.expected); } catch (error) { throw new Error(`${label}.contract: ${error.message}`); }
  }
}

async function validateSteps(steps, label, module, { captures = new Set(), cleanup = false, setup = false } = {}) {
  check(Array.isArray(steps), `${label} must be an array.`);
  for (const [index, step] of steps.entries()) {
    const where = `${label}[${index}]`;
    check(isObject(step), `${where} must be an object.`);
    const common = ['op', 'timeoutMs'];
    if (['assert', 'wait'].includes(step.op)) {
      check(!cleanup && !setup, `${where} assertions belong in steps.`);
      fields(step, [...common, 'source', 'read', 'selector', 'frame', 'attribute', 'field', 'path', 'name', 'args',
        'expected', 'contract', 'match', 'waitFor', 'rule', 'recommendation', 'redact'], where);
      await validateObservation(step, where, module, captures);
      if (step.waitFor !== undefined) check(typeof step.waitFor === 'boolean', `${where}.waitFor must be boolean.`);
      if (step.redact !== undefined) check(typeof step.redact === 'boolean', `${where}.redact must be boolean.`);
      if (step.rule !== undefined) check(typeof step.rule === 'string' && /^[A-Z][A-Z0-9_]+$/.test(step.rule), `${where}.rule must be an uppercase rule ID.`);
    } else {
      check(ACTIONS.includes(step.op), `${where}.op is not a supported operation.`);
      if (cleanup || setup) check(['request', 'adapter'].includes(step.op), `${where} accepts request or adapter only.`);
      const keys = LOCATOR_ACTIONS.includes(step.op) ? ['selector', 'frame', 'capture'] : [];
      if (['fill', 'select'].includes(step.op)) keys.push('value');
      if (step.op === 'press') keys.push('key');
      if (step.op === 'goto') keys.push('path');
      if (step.op === 'request') keys.push('path', 'method', 'body', 'status');
      if (step.op === 'adapter') keys.push('name', 'args', 'capture');
      fields(step, [...common, ...keys], where);
      if (LOCATOR_ACTIONS.includes(step.op)) check(isText(step.selector), `${where}.selector is required.`);
      if (['fill', 'select'].includes(step.op)) check(typeof step.value === 'string', `${where}.value must be a string.`);
      if (step.op === 'press') check(isText(step.key), `${where}.key is required.`);
      if (['goto', 'request'].includes(step.op)) relative(step.path, `${where}.path`);
      if (step.op === 'adapter') check(isText(step.name), `${where}.name must identify an adapter operation.`);
      if (step.op === 'request') {
        method(step.method, `${where}.method`);
        if (step.status !== undefined) check(Number.isInteger(step.status) && step.status >= 100 && step.status <= 599, `${where}.status must be an HTTP status.`);
      }
      if (step.capture !== undefined) {
        fields(step.capture, ['method', 'path', 'name'], `${where}.capture`);
        method(step.capture.method, `${where}.capture.method`);
        relative(step.capture.path, `${where}.capture.path`);
        check(IDENTIFIER.test(step.capture.name ?? '') && !captures.has(step.capture.name), `${where}.capture.name must be unique.`);
        captures.add(step.capture.name);
      }
    }
    if (step.frame !== undefined) check(isText(step.frame), `${where}.frame must be a CSS selector.`);
    if (step.timeoutMs !== undefined) timeout(step.timeoutMs, `${where}.timeoutMs`);
  }
}

export async function loadScenarioConfig(input) {
  let root = process.cwd();
  let value = input ?? {};
  if (typeof input === 'string') {
    const file = path.resolve(input);
    root = path.dirname(file);
    try { value = JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) {
      throw new Error(`Could not load scenario config: ${error.message}`);
    }
  }
  fields(value, ['version', 'scenarios', 'requiredCoverage', 'adapter'], 'Scenario config');
  check(value.version === undefined || value.version === 1, 'Scenario config version must be 1.');
  const { scenarios = [], requiredCoverage = [], adapter } = value;
  check(Array.isArray(scenarios), 'Scenario config scenarios must be an array.');
  check(Array.isArray(requiredCoverage) && requiredCoverage.every((module) => DOCTOR_MODULES.includes(module)),
    'Scenario requiredCoverage must list data, unicode, journey or a11y.');
  if (adapter !== undefined) {
    check(isText(adapter) && /\.(?:[cm]?js|[cm]?ts)$/.test(adapter), 'Scenario adapter must be a trusted local JS or TS file.');
  }
  const ids = new Set();
  for (const [index, scenario] of scenarios.entries()) {
    const label = `scenarios[${index}]`;
    fields(scenario, ['id', 'module', 'route', 'environment', 'setup', 'steps', 'cleanup', 'title', 'impact',
      'severity', 'timeoutMs', 'evidence', 'skipReason', 'manualReason', 'origin', 'versions', 'caseId', 'variant'], label);
    check(typeof scenario.id === 'string' && IDENTIFIER.test(scenario.id) && !ids.has(scenario.id), `${label}.id must be unique and URL-safe.`);
    ids.add(scenario.id);
    check(DOCTOR_MODULES.includes(scenario.module), `${label}.module is invalid.`);
    if (scenario.environment !== undefined) validateEnvironment(scenario.environment, `${label}.environment`);
    if (scenario.timeoutMs !== undefined) timeout(scenario.timeoutMs, `${label}.timeoutMs`);
    if (scenario.severity !== undefined) check(['critical', 'warning'].includes(scenario.severity), `${label}.severity is invalid.`);
    if (scenario.evidence !== undefined) check(['none', 'crop', 'page'].includes(scenario.evidence), `${label}.evidence must be none, crop or page.`);
    if (scenario.skipReason !== undefined || scenario.manualReason !== undefined) {
      check((isText(scenario.skipReason) && scenario.manualReason === undefined) ||
        (isText(scenario.manualReason) && scenario.skipReason === undefined), `${label} must give one skip or manual reason.`);
      check(!scenario.steps?.length && !scenario.setup?.length && !scenario.cleanup?.length, `${label} cannot combine a skip/manual reason with operations.`);
      continue;
    }
    if (scenario.route !== undefined) relative(scenario.route, `${label}.route`);
    await validateSteps(scenario.setup ?? [], `${label}.setup`, scenario.module, { setup: true });
    await validateSteps(scenario.steps, `${label}.steps`, scenario.module);
    check(scenario.steps.some(({ op }) => op === 'assert'), `${label}.steps requires at least one assertion.`);
    await validateSteps(scenario.cleanup ?? [], `${label}.cleanup`, scenario.module, { cleanup: true });
    for (const step of [...(scenario.setup ?? []), ...scenario.steps, ...(scenario.cleanup ?? [])]) {
      if (step.op === 'adapter' || step.source === 'adapter') check(adapter, `${label} requires a configured local adapter.`);
    }
  }
  return { scenarios, requiredCoverage: [...new Set(requiredCoverage)], adapter: adapter ? pathToFileURL(path.resolve(root, adapter)).href : null };
}
