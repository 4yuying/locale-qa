#!/usr/bin/env node
/**
 * locale-layout-qa runner
 * Orchestrates Playwright + CDP probes across a locale x viewport matrix,
 * generates token-efficient 24px-padded element crops, and outputs deterministic JSON.
 *
 * Exit codes:
 *   0 = No blocking findings or missing required coverage
 *   1 = Findings met the severity threshold or required coverage was missing
 *   2 = CLI usage, configuration or execution error
 */

import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { captureDefectCrop, screenshotOptions, bounded } from './evidence.js';
import { runLocaleJob, summarizeLocaleRuns } from './locale.js';
import { decideGate, writeJsonReport } from './output.js';
import { pathToFileURL } from 'node:url';
import {
  imeRuntimeIssue, loadImeConfig, runImeBrowserJob, runImeSources, summarizeIme
} from './ime.js';
import { DOCTOR_MODULES, loadScenarioConfig } from './scenarios/config.js';
import { runScenarioJob } from './scenarios/runtime.js';
import { redactDiagnostic, redactUrl, scenarioIssues, summarizeScenarios } from './scenarios/report.js';

const VALID_LOCALE_MODES = new Set(['none', 'query', 'path', 'cookie', 'storage']);
const VALID_FAIL_ON = new Set(['critical', 'warning', 'none']);
const CHECK_MODULES = ['locale', 'ime', ...DOCTOR_MODULES];

function redactReportLocations(report, key) {
  if (Array.isArray(report)) return report.map((item) => redactReportLocations(item, key));
  if (report && typeof report === 'object') {
    return Object.fromEntries(Object.entries(report).map(([field, value]) => [field, redactReportLocations(value, field)]));
  }
  if (typeof report !== 'string') return report;
  if (key === 'url') return redactUrl(report);
  return ['message', 'reason', 'diagnostic', 'evidenceNote', 'evidenceWarnings'].includes(key) ? redactDiagnostic(report) : report;
}

function requireValue(flag, argv, index) {
  const next = argv[index + 1];
  if (next === undefined || next.startsWith('--')) {
    throw new Error(`Option ${flag} requires a value.`);
  }
  return next;
}

function validateBaseUrl(url, mode) {
  const probeUrl = mode === 'path' ? url.replaceAll('{locale}', 'en') : url;
  let parsed;
  try {
    parsed = new URL(probeUrl);
  } catch {
    throw new Error(`Invalid --url "${url}". Expected a valid URL (e.g. http://localhost:4173).`);
  }
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Expected http:, https:, or file:.`);
  }
  if ((mode === 'cookie' || mode === 'storage') && parsed.protocol === 'file:') {
    throw new Error(`--locale-mode ${mode} is not supported with file:// URLs.`);
  }
  if (mode === 'path' && !url.includes('{locale}')) {
    throw new Error('When using --locale-mode path, --url must contain "{locale}".');
  }
}

function parseArgs(argv) {
  const args = {
    url: null,
    locale: null,
    locales: null,
    localeMode: null,
    localeParam: 'lang',
    viewports: null,
    pseudoLoc: false,
    waitMs: 150,
    concurrency: 2,
    out: null,
    json: false,
    cropDir: null,
    maxCrops: 24,
    screenshotDir: null,
    ignoreSelector: '',
    ignoreCodes: '',
    failOn: 'critical'
  };

  for (let i = 2; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--url') { args.url = requireValue(flag, argv, i); i++; }
    else if (flag === '--locale') { args.locale = requireValue(flag, argv, i); i++; }
    else if (flag === '--locales') { args.locales = requireValue(flag, argv, i); i++; }
    else if (flag === '--locale-mode') { args.localeMode = requireValue(flag, argv, i); i++; }
    else if (flag === '--locale-param') { args.localeParam = requireValue(flag, argv, i); i++; }
    else if (flag === '--viewports') { args.viewports = requireValue(flag, argv, i); i++; }
    else if (flag === '--pseudo-loc' || flag === '--pseudo') { args.pseudoLoc = true; }
    else if (flag === '--ready-selector') { args.readySelector = requireValue(flag, argv, i); i++; }
    else if (flag === '--wait-ms') { args.waitMs = Number(requireValue(flag, argv, i)); i++; }
    else if (flag === '--concurrency') { args.concurrency = Number(requireValue(flag, argv, i)); i++; }
    else if (flag === '--out') { args.out = requireValue(flag, argv, i); i++; }
    else if (flag === '--json') { args.json = true; }
    else if (flag === '--crop-dir') { args.cropDir = requireValue(flag, argv, i); i++; }
    else if (flag === '--max-crops') { args.maxCrops = Number(requireValue(flag, argv, i)); i++; }
    else if (flag === '--screenshot-dir') { args.screenshotDir = requireValue(flag, argv, i); i++; }
    else if (flag === '--ignore-selector') { args.ignoreSelector = requireValue(flag, argv, i); i++; }
    else if (flag === '--ignore-code') { args.ignoreCodes = requireValue(flag, argv, i); i++; }
    else if (flag === '--fail-on') { args.failOn = requireValue(flag, argv, i); i++; }
    else if (flag === '--checks') { args.checks = requireValue(flag, argv, i); i++; }
    else if (flag === '--ime-config') { args.imeConfig = requireValue(flag, argv, i); i++; }
    else if (flag === '--scenario-config') { args.scenarioConfig = requireValue(flag, argv, i); i++; }
    else if (flag === '--require-coverage') { args.requireCoverage = requireValue(flag, argv, i); i++; }
    else if (flag === '--casebook') { args.casebook = requireValue(flag, argv, i); i++; }
    else if (flag === '--case') { args.caseFilter = requireValue(flag, argv, i); i++; }
    else if (flag === '--help' || flag === '-h') {
      console.log(`Usage: node scripts/run-qa.js [options]

Options:
  --url <URL>                Target URL for browser checks (supports {locale} in path mode)
  --checks <SET>             Comma-separated locale,ime,data,unicode,journey,a11y, or all
                             Default: all with a config, otherwise locale
  --ime-config <FILE>        JSON file for IME Doctor source files, scenarios and required coverage
  --scenario-config <FILE>   JSON file for data, unicode, journey and a11y scenarios
  --require-coverage <SET>   New doctor modules that must complete every configured scenario
  --casebook <VARIANT>        Run fixed or broken fixtures on an isolated loopback server
  --case <ID>                Run one casebook case by stable ID
  --locale <LOCALE>          Single expected locale code (e.g. zh-TW, ja, de, ar)
  --locales <L1,L2,...>      Comma-separated locales for matrix audit (e.g. en,ja,zh-Hant,de,ar)
  --locale-mode <MODE>       none | query | path | cookie | storage (default: query if --locales set, else none)
  --locale-param <NAME>      Query param, cookie, or localStorage key (default: lang)
  --viewports <WxH,...>      Comma-separated viewports (default: 1280x800,390x844)
  --pseudo-loc, --pseudo     Inject +35% pseudo-localization text expansion
  --ready-selector <CSS>     Wait up to 10 s for a visible marker before page probes
  --wait-ms <MS>             Extra page settle delay before waiting for fonts (0-30000, default: 150)
  --concurrency <N>          Parallel browser contexts for matrix runs (1-8, default: 2)
  --ignore-selector <CSS>    CSS selector to exclude from geometry checks
  --ignore-code <C1,C2,...>  Comma-separated defect codes to suppress (e.g. PARENT_BOUNDS_ESCAPE)
  --out <FILE>               Write JSON report to file
  --json                     Print only JSON to stdout (use node directly or npm run --silent qa)
  --crop-dir <DIR>           Save 24px-padded red-boxed element crops for failing nodes
  --max-crops <N>            Maximum element crops to save (default: 24)
  --screenshot-dir <DIR>     Save full-page annotated PNG screenshots for failing viewports
  --fail-on <LEVEL>          Exit non-zero on: critical | warning | none (default: critical)`);
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  return args;
}

function parseViewports(input) {
  const viewports = new Map();
  for (const value of input.split(',')) {
    const match = value.trim().match(/^(\d+)x(\d+)$/i);
    const [width, height] = match ? match.slice(1).map(Number) : [];
    if (![width, height].every((size) => Number.isSafeInteger(size) && size > 0)) {
      throw new Error(`Invalid viewport "${value}". Expected two positive integers (e.g. 1280x800).`);
    }
    const label = `${width}x${height}`;
    viewports.set(label, { width, height, label });
  }
  return [...viewports.values()];
}

function parseLocales(options) {
  const values = options.locales == null
    ? [options.locale || null]
    : String(options.locales).split(',').map((value) => value.trim()).filter(Boolean);
  if (!values.length) throw new Error('--locales must contain at least one locale.');
  const seen = new Set();
  return values.filter((value) => {
    if (value === null) return true;
    let canonical;
    try { [canonical] = Intl.getCanonicalLocales(value); } catch {
      throw new Error(`Invalid locale "${value}". Use a language tag such as en, zh-TW or ja.`);
    }
    if (seen.has(canonical)) return false;
    seen.add(canonical);
    return true;
  });
}

function buildTargetUrl(baseUrl, locale, mode, paramName) {
  if (!locale || mode === 'none' || mode === 'cookie' || mode === 'storage') {
    return baseUrl;
  }
  if (mode === 'path') {
    return baseUrl.replaceAll('{locale}', encodeURIComponent(locale));
  }
  if (mode === 'query') {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set(paramName, locale);
    return parsed.toString();
  }
  return baseUrl;
}

async function runJobs(jobs, concurrency, run, orderedEvidence = false) {
  const results = new Array(jobs.length);
  let cursor = 0;
  let previous = Promise.resolve();
  async function worker() {
    while (cursor < jobs.length) {
      const index = cursor++;
      const turn = previous;
      let release;
      if (orderedEvidence) previous = new Promise((resolve) => { release = resolve; });
      try {
        results[index] = await run(jobs[index], () => turn);
      } finally {
        if (release) {
          await turn;
          release();
        }
      }
    }
  }
  const workers = await Promise.allSettled(Array.from(
    { length: Math.min(concurrency, jobs.length) }, () => worker()
  ));
  const failure = workers.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
  return results;
}

export async function runQA(options) {
  if (options.caseFilter && !options.casebook) throw new Error('--case requires --casebook.');
  if (options.casebook) {
    if (options.url || options.scenarioConfig != null) throw new Error('--casebook supplies its own local URL and scenario config.');
    const { loadCasebook } = await import('./casebook/index.js');
    const { startDemoServer } = await import('./serve-demo.js');
    const scenarioConfig = await loadCasebook(options.casebook, options.caseFilter);
    const checks = options.checks ?? [...new Set(scenarioConfig.scenarios.map(({ module }) => module))].join(',');
    const { server, url } = await startDemoServer(0);
    try {
      return await runQA({ ...options, checks, casebook: null, caseFilter: null, scenarioConfig, url: `${url}/fixed.html`,
        viewports: options.viewports ?? '1280x800' });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
  const selection = options.checks ?? (options.imeConfig != null || options.scenarioConfig != null ? 'all' : 'locale');
  const checks = String(selection).split(',').map((item) => item.trim());
  const allChecks = checks.length === 1 && checks[0] === 'all';
  if (!allChecks && !checks.every((check) => CHECK_MODULES.includes(check))) {
    throw new Error('Invalid --checks. Use locale,ime,data,unicode,journey,a11y or all.');
  }
  const selected = allChecks ? CHECK_MODULES : checks;
  const localeEnabled = selected.includes('locale');
  const imeEnabled = selected.includes('ime');
  if (options.readySelector && !localeEnabled) throw new Error('--ready-selector requires selecting locale or all.');
  if (!imeEnabled && options.imeConfig != null) throw new Error('--ime-config requires selecting ime or all.');
  const doctors = DOCTOR_MODULES.filter((module) => selected.includes(module));
  if (!doctors.length && options.scenarioConfig != null) throw new Error('--scenario-config requires selecting a scenario doctor.');
  const scenarioConfig = await loadScenarioConfig(options.scenarioConfig);
  const doctorScenarios = scenarioConfig.scenarios.filter(({ module }) => doctors.includes(module));
  const requiredCoverage = [...new Set([...scenarioConfig.requiredCoverage, ...(
    options.requireCoverage == null ? [] : String(options.requireCoverage).split(',').map((item) => item.trim())
  )])];
  if (!requiredCoverage.every((module) => DOCTOR_MODULES.includes(module))) {
    throw new Error('--require-coverage must list data, unicode, journey or a11y.');
  }
  if (!allChecks) {
    for (const module of doctors) {
      if (!doctorScenarios.some((scenario) => scenario.module === module)) {
        throw new Error(`--checks ${module} requires at least one configured ${module} scenario. Pass --scenario-config <file> or try --casebook fixed.`);
      }
    }
  }
  const imeConfig = imeEnabled ? await loadImeConfig(options.imeConfig) : null;
  const needsBrowser = localeEnabled || Boolean(imeConfig?.scenarios.length) ||
    doctorScenarios.some((scenario) => !scenario.skipReason && !scenario.manualReason);
  if (needsBrowser && !options.url) {
    throw new Error('--url is required for browser checks.');
  }
  const viewports = parseViewports(options.viewports ?? '1280x800,390x844');
  const localeMode = options.localeMode || (options.locales ? 'query' : 'none');
  const localeParam = options.localeParam || 'lang';
  const waitMs = options.waitMs ?? 150;
  const maxCrops = options.maxCrops ?? 24;
  const concurrency = options.concurrency ?? 2;
  const failOn = options.failOn ?? 'critical';
  if (!VALID_FAIL_ON.has(failOn)) throw new Error(`Invalid --fail-on "${failOn}". Expected: critical | warning | none.`);
  if (!VALID_LOCALE_MODES.has(localeMode)) throw new Error(`Invalid --locale-mode "${localeMode}". Expected: none | query | path | cookie | storage.`);
  if (!Number.isFinite(waitMs) || waitMs < 0 || waitMs > 30000) {
    throw new Error('Invalid --wait-ms value. Expected a number between 0 and 30000.');
  }
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
    throw new Error('Invalid --concurrency value. Expected an integer from 1 to 8.');
  }
  if (!Number.isInteger(maxCrops) || maxCrops < 0) {
    throw new Error('Invalid --max-crops value. Expected a non-negative integer.');
  }
  const pseudoLoc = Boolean(options.pseudoLoc);
  const ignoredCodes = new Set(
    String(options.ignoreCodes || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );

  if (options.url) validateBaseUrl(options.url, localeMode);
  if (doctorScenarios.some((scenario) => !scenario.skipReason && !scenario.manualReason) &&
      !/^https?:\/\//i.test(options.url ?? '')) {
    throw new Error('Scenario doctors require an HTTP(S) test URL.');
  }

  const selectedLocales = parseLocales(options);
  const localeList = pseudoLoc ? [options.locale || null] : selectedLocales;
  if (localeMode === 'path' && ((localeEnabled && !localeList[0]) || (imeConfig?.scenarios.length && !selectedLocales[0]))) {
    throw new Error('Path locale mode requires --locale or --locales. Use --locale for a pseudo-localized page.');
  }
  const runId = randomUUID();

  if (options.cropDir) {
    await fs.mkdir(options.cropDir, { recursive: true });
  }
  if (options.screenshotDir) {
    await fs.mkdir(options.screenshotDir, { recursive: true });
  }

  const jobs = [];
  for (const activeLocale of localeList) {
    for (const vp of viewports) {
      const targetUrl = !options.url || (pseudoLoc && localeMode !== 'path')
        ? options.url
        : buildTargetUrl(options.url, activeLocale, localeMode, localeParam);
      jobs.push({ activeLocale, vp, targetUrl, locale: activeLocale || (pseudoLoc ? 'pseudo' : 'auto') });
    }
  }

  const cropBudget = { reserved: 0 };
  const staticAudit = imeEnabled ? await runImeSources(imeConfig.sourceFiles) : { issues: [], results: [] };
  const executionErrors = [];

  async function openContext(browser, { activeLocale, vp }, targetUrl, applyLocale = true, contextOptions = {}) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      locale: activeLocale || undefined,
      ...contextOptions
    });
    try {
      if (applyLocale && activeLocale && localeMode === 'cookie') {
        await context.addCookies([{
          name: localeParam,
          value: activeLocale,
          domain: new URL(targetUrl).hostname,
          path: '/'
        }]);
      }
      if (applyLocale && activeLocale && localeMode === 'storage') {
        await context.addInitScript(({ origin, key, value }) => {
          if (location.origin === origin && window.localStorage.getItem(key) === null) {
            window.localStorage.setItem(key, value);
          }
        }, { origin: new URL(targetUrl).origin, key: localeParam, value: activeLocale });
      }
      return context;
    } catch (error) {
      await context.close();
      throw error;
    }
  }


  let browser;
  let browserError;
  let results = [];
  let syntheticResults = [];
  let doctorResults = [];
  const doctorJobs = doctorScenarios.flatMap((scenario) => viewports.map((vp) => ({ scenario, vp })));
  const scenarioJobs = imeEnabled ? selectedLocales.flatMap((activeLocale) => viewports.flatMap(
    (vp) => imeConfig.scenarios.map((scenario) => ({
      activeLocale, vp, scenario, locale: activeLocale || 'auto',
      targetUrl: buildTargetUrl(options.url, activeLocale, localeMode, localeParam)
    }))
  )) : [];
  try {
    if (needsBrowser) {
      try {
        const { chromium } = await import('playwright');
        browser = await chromium.launch();
      } catch (error) {
        const hint = error.code === 'ERR_MODULE_NOT_FOUND'
          ? 'Install the locked dependencies with npm ci, then run npx playwright install chromium.'
          : error.message.includes('Executable doesn') ? 'Install Chromium with npx playwright install chromium.' : '';
        browserError = new Error([error.message, hint].filter(Boolean).join('\n'));
        executionErrors.push({ probe: 'browser', message: browserError.message });
      }
    }
    if (localeEnabled && browser) {
      results = await runJobs(jobs, concurrency, (job, waitForEvidence) => runLocaleJob(browser, job, {
        openContext: (instance, current, url) => openContext(instance, current, url, !pseudoLoc),
        options, pseudoLoc, waitMs, ignoredCodes, cropBudget, maxCrops, waitForEvidence, runId
      }), Boolean(options.cropDir && maxCrops));
    }
    if (scenarioJobs.length) {
      syntheticResults = await runJobs(
        scenarioJobs.map((job, index) => ({ ...job, index })),
        concurrency,
        (job) => runImeBrowserJob({
          browser, browserError, openContext, job, options: { ...options, localeMode, localeParam, runId }
        })
      );
    }
    doctorResults = await runJobs(doctorJobs, concurrency, ({ scenario, vp }, waitForEvidence) => runScenarioJob({
      browser, browserError, openContext, scenario, vp, adapter: scenarioConfig.adapter,
      baseURL: localeMode === 'path'
        ? buildTargetUrl(options.url, scenario.environment?.uiLanguage ?? options.locale, localeMode, localeParam)
        : options.url,
      captureEvidence: async (page, locator, row) => {
        const imageOptions = screenshotOptions(page, 3000);
        const safeId = scenario.id;
        if (options.cropDir && scenario.evidence !== 'page' && locator) {
          await waitForEvidence();
          if (cropBudget.reserved >= maxCrops) return null;
          const rect = await locator.boundingBox({ timeout: 2000 });
          if (!rect || cropBudget.reserved >= maxCrops) return null;
          const index = ++cropBudget.reserved;
          const cropPath = await bounded(captureDefectCrop(page, {
            rect, severity: scenario.severity ?? 'critical', code: scenario.module, locale: safeId
          }, vp, options.cropDir, index, runId, imageOptions), 'Scenario crop', 3000).catch((error) => {
            cropBudget.reserved--;
            throw error;
          });
          if (!cropPath) cropBudget.reserved--;
          return cropPath ? { step: row.index, cropPath } : null;
        }
        if (options.screenshotDir && scenario.evidence === 'page') {
          const screenshotPath = path.join(options.screenshotDir, `scenario-${safeId}-${vp.label}-${runId}.png`);
          await page.screenshot({ ...imageOptions, path: screenshotPath, fullPage: true });
          return { step: row.index, screenshotPath };
        }
        return null;
      }
    }), Boolean(options.cropDir && maxCrops));
  } finally {
    try { await browser?.close(); } catch (error) {
      executionErrors.push({ probe: 'browser', stage: 'cleanup', message: error.message });
    }
  }

  // Reassemble in deterministic input order regardless of parallel completion order
  const allIssues = [];
  const matrix = [];
  for (const res of results) {
    executionErrors.push(...res.errors);
    allIssues.push(...res.issues);
    if (res.row) matrix.push(res.row);
  }
  const ime = imeEnabled ? summarizeIme(imeConfig, [...staticAudit.results, ...syntheticResults], scenarioJobs.length) : null;
  if (ime) {
    const runtimeIssues = syntheticResults.map((result, index) => imeRuntimeIssue(result, scenarioJobs[index].scenario));
    allIssues.push(...[...staticAudit.issues, ...runtimeIssues].filter((issue) => issue && !ignoredCodes.has(issue.code)));
  }
  const scenarioReport = doctors.length || requiredCoverage.length
    ? summarizeScenarios(doctors, requiredCoverage, doctorJobs, doctorResults)
    : null;
  allIssues.push(...scenarioIssues(doctorResults, doctorJobs).filter((issue) => !ignoredCodes.has(issue.code)));

  const numberedIssues = allIssues.map((issue, idx) => ({
    id: `LLQA-${String(idx + 1).padStart(3, '0')}`,
    ...issue
  }));

  const criticalCount = numberedIssues.filter((i) => i.severity === 'critical').length;
  const warningCount = numberedIssues.filter((i) => i.severity === 'warning').length;
  const cropsSaved = numberedIssues.filter((i) => Boolean(i.cropPath)).length;
  const hasExecutionError = executionErrors.length > 0 || ime?.status === 'execution-error' ||
    doctorResults.some(({ outcome }) => outcome === 'execution_error');

  const localeCoverage = localeEnabled ? summarizeLocaleRuns(jobs, results) : null;
  const gate = decideGate({
    failOn,
    performed: matrix.length > 0 ||
      Boolean(ime?.results.some(({ mode, outcome }) => ['passed', 'failed'].includes(outcome) ||
        (mode === 'static' && outcome === 'needs-review'))) ||
      doctorResults.some(({ outcome }) => ['passed', 'failed'].includes(outcome)),
    hasExecutionError,
    missingCoverage: Boolean(ime?.missingRequiredCoverage.length || scenarioReport?.missingRequiredCoverage.length),
    criticalCount,
    totalIssues: numberedIssues.length
  });
  const report = {
    url: options.url ?? null,
    locales: localeList.map((l) => l || (pseudoLoc ? 'pseudo' : 'auto')),
    pseudoLoc,
    timestamp: new Date().toISOString(),
    summary: {
      totalIssues: numberedIssues.length,
      criticalCount,
      warningCount,
      runsCompleted: matrix.length,
      cropsSaved,
      passed: gate.status === 'passed'
    },
    matrix,
    issues: numberedIssues,
    gate,
    ...(localeCoverage ? { localeCoverage } : {}),
    ...(ime ? { ime } : {}),
    ...(scenarioReport ? { schemaVersion: 2, scenarios: scenarioReport } : {}),
    ...(executionErrors.length ? { executionErrors } : {})
  };
  return redactReportLocations(report);
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fsSync.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    const args = parseArgs(process.argv);
    const report = await runQA(args);

    let saved = false;
    if (args.out) {
      try {
        await writeJsonReport(args.out, JSON.stringify(report, null, 2));
        saved = true;
      } catch (error) {
        report.gate = decideGate({ failOn: args.failOn, hasExecutionError: true });
        report.summary.passed = false;
        report.executionErrors ??= [];
        report.executionErrors.push({ probe: 'output', message: redactDiagnostic(error.message) });
      }
    }

    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n[locale-layout-qa] ${report.url || 'local source'}`);
      console.log(`Gate: ${report.gate.status} (exit ${report.gate.exitCode})${report.gate.reason ? ` — ${report.gate.reason}` : ''}`);
      const runLabel = report.ime || report.scenarios ? 'Locale QA run(s)' : 'run(s)';
      console.log(
        `Summary: ${report.summary.criticalCount} critical, ${report.summary.warningCount} warning(s) across ${report.summary.runsCompleted} ${runLabel}` +
        (report.summary.cropsSaved ? ` (${report.summary.cropsSaved} crop(s) saved)` : '')
      );
      if (report.localeCoverage) {
        const { status, completedRuns, plannedRuns, runs } = report.localeCoverage;
        console.log(`Page coverage: ${status} (${completedRuns}/${plannedRuns} completed)`);
        for (const run of runs) {
          const skipped = Object.entries(run.probes).filter(([, value]) => value === 'skipped').map(([probe]) => probe);
          if (skipped.length) console.log(`  ${run.locale} @ ${run.viewport}: skipped ${skipped.join(', ')}`);
          for (const warning of run.evidenceWarnings ?? []) console.log(`  Evidence warning: ${warning}`);
        }
      }
      for (const issue of report.issues) {
        const location = issue.file ? `${issue.file}:${issue.line}:${issue.column}` : `${issue.locale} @ ${issue.viewport}`;
        console.log(`  - [${issue.id}][${issue.severity.toUpperCase()}] (${location}) ${issue.code}: ${issue.message}`);
        if (issue.scenarioId && issue.step != null) console.log(`      Scenario ${issue.scenarioId}, step ${issue.step}${issue.selector ? ` (${issue.selector})` : ''}`);
        if (issue.recommendation) console.log(`      Next: ${issue.recommendation}`);
      }
      if (report.ime) {
        console.log(`IME Doctor: ${report.ime.status}`);
        for (const [mode, coverage] of Object.entries(report.ime.coverage)) {
          const counts = Object.entries(coverage.outcomes).filter(([, count]) => count > 0)
            .map(([outcome, count]) => `${count} ${outcome}`).join(', ');
          console.log(`  ${mode}: ${coverage.status}${counts ? ` (${counts})` : ''}${coverage.detail ? ` — ${coverage.detail}` : ''}`);
        }
        if (report.ime.missingRequiredCoverage.length) {
          console.log(`  Missing required coverage: ${report.ime.missingRequiredCoverage.join(', ')}`);
        }
        for (const result of report.ime.results) {
          const detail = result.diagnostic || result.reason || result.detail;
          const environment = result.mode === 'synthetic'
            ? ` (${result.environment.locale} @ ${result.environment.viewport})`
            : '';
          console.log(`  - [${result.mode}][${result.outcome}] ${result.id}${environment}${detail ? `: ${detail}` : ''}`);
          for (const { iteration, phase, mismatches } of result.mode === 'synthetic' ? result.actual || [] : []) {
            for (const { property, expected, observed } of mismatches) {
              console.log(`      Run ${iteration}, ${phase}, ${property}: expected ${JSON.stringify(expected)}, observed ${JSON.stringify(observed)}`);
            }
          }
        }
      }
      if (report.scenarios) {
        console.log('Scenario doctors');
        for (const [module, coverage] of Object.entries(report.scenarios.coverage)) {
          console.log(`  ${module}: ${coverage.status} (${coverage.completed}/${coverage.planned} completed)`);
        }
        if (report.scenarios.missingRequiredCoverage.length) {
          console.log(`  Missing required coverage: ${report.scenarios.missingRequiredCoverage.join(', ')}`);
        }
        for (const result of report.scenarios.results) {
          console.log(`  - [${result.module}][${result.outcome}] ${result.id} @ ${result.environment.viewport}${result.reason ? `: ${result.reason}` : ''}`);
        }
      }
      for (const error of report.executionErrors || []) {
        console.log(`  - [execution-error] ${error.probe}: ${error.message}`);
      }
      if (saved) {
        console.log(`Full JSON report written to: ${args.out}`);
      }
    }

    process.exitCode = report.gate.exitCode;
  } catch (err) {
    const message = redactDiagnostic(err.code === 'ERR_MODULE_NOT_FOUND'
      ? `${err.message} Run npm ci to install the locked dependencies.`
      : err.message);
    console.error(`[locale-layout-qa] Error: ${message}`);
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify({
        gate: { status: 'execution_error', exitCode: 2, reason: 'cli_error' },
        executionErrors: [{ probe: 'cli', message }]
      }, null, 2));
    }
    process.exitCode = 2;
  }
}
