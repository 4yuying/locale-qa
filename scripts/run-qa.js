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
import { setTimeout as delay } from 'node:timers/promises';
import { screenshotOptions } from './evidence.js';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { runGeometryProbe } from './probes/geometry.js';
import { runFontForensicsProbe } from './probes/font-forensics.js';
import { applyPseudoLocalization, runIntegrityProbe } from './probes/integrity.js';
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
  if (Array.isArray(report)) return report.map((item) => redactReportLocations(item));
  if (report && typeof report === 'object') {
    return Object.fromEntries(Object.entries(report).map(([field, value]) => [field, redactReportLocations(value, field)]));
  }
  if (typeof report !== 'string') return report;
  if (key === 'url') return redactUrl(report);
  return ['message', 'reason', 'diagnostic'].includes(key) ? redactDiagnostic(report) : report;
}

async function bounded(operation, label, timeout = 30000) {
  const timer = new AbortController();
  try {
    return await Promise.race([
      operation,
      delay(timeout, undefined, { signal: timer.signal }).then(() => {
        throw new Error(`${label} exceeded ${timeout} ms.`);
      })
    ]);
  } finally {
    timer.abort();
  }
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
  --wait-ms <MS>             Extra settle delay after document.fonts.ready (default: 150)
  --concurrency <N>          Parallel browser contexts for matrix runs (1-8, default: 2)
  --ignore-selector <CSS>    CSS selector to exclude from geometry checks
  --ignore-code <C1,C2,...>  Comma-separated defect codes to suppress (e.g. PARENT_BOUNDS_ESCAPE)
  --out <FILE>               Write JSON report to file
  --json                     Print machine-readable JSON report to stdout
  --crop-dir <DIR>           Save 24px-padded red-boxed element crops for failing nodes
  --max-crops <N>            Maximum element crops to save (default: 24)
  --screenshot-dir <DIR>     Save full-page annotated PNG screenshots for failing viewports
  --fail-on <LEVEL>          Exit non-zero on: critical | warning | none (default: critical)`);
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  if (!VALID_FAIL_ON.has(args.failOn)) {
    throw new Error(`Invalid --fail-on "${args.failOn}". Expected: critical | warning | none.`);
  }
  const effectiveMode = args.localeMode || (args.locales ? 'query' : 'none');
  if (!VALID_LOCALE_MODES.has(effectiveMode)) {
    throw new Error(`Invalid --locale-mode "${effectiveMode}". Expected: none | query | path | cookie | storage.`);
  }
  args.localeMode = effectiveMode;

  if (!Number.isFinite(args.waitMs) || args.waitMs < 0) {
    throw new Error('Invalid --wait-ms value. Expected a non-negative number.');
  }
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1 || args.concurrency > 8) {
    throw new Error('Invalid --concurrency value. Expected an integer from 1 to 8.');
  }
  if (!Number.isFinite(args.maxCrops) || args.maxCrops < 0) {
    throw new Error('Invalid --max-crops value. Expected a non-negative number.');
  }
  return args;
}

function parseViewports(str) {
  return str.split(',').map((vp) => {
    const [w, h] = vp.trim().toLowerCase().split('x').map(Number);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      throw new Error(`Invalid viewport "${vp}". Expected WxH (e.g. 1280x800).`);
    }
    return { width: w, height: h, label: `${w}x${h}` };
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

function clampDocumentClip(rect, docBounds, padding = 24) {
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const docX = rect.x + docBounds.scrollX;
  const docY = rect.y + docBounds.scrollY;
  const x = Math.max(0, Math.floor(docX - padding));
  const y = Math.max(0, Math.floor(docY - padding));
  const maxRight = Math.min(docBounds.width, Math.ceil(docX + rect.width + padding));
  const maxBottom = Math.min(docBounds.height, Math.ceil(docY + rect.height + padding));
  const width = Math.max(1, maxRight - x);
  const height = Math.max(1, maxBottom - y);
  if (x >= docBounds.width || y >= docBounds.height) return null;
  return { x, y, width, height, docX, docY };
}

async function captureDefectCrop(page, issue, viewport, cropDir, localIndex, imageOptions = screenshotOptions(page)) {
  const docBounds = await page.evaluate(() => ({
    width: Math.max(document.documentElement.scrollWidth, window.innerWidth),
    height: Math.max(document.documentElement.scrollHeight, window.innerHeight),
    scrollX: window.scrollX,
    scrollY: window.scrollY
  }));

  const clipInfo = clampDocumentClip(issue.rect, docBounds, 24);
  if (!clipInfo) return null;

  const safeLocale = (issue.locale || 'auto').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safeLocale}_${viewport.label}_${String(localIndex).padStart(3, '0')}_${issue.code.toLowerCase()}.png`;
  const fullPath = path.join(cropDir, fileName);

  await page.evaluate(({ item, docX, docY }) => {
    const prev = document.getElementById('__llqa_crop_box');
    if (prev) prev.remove();
    const box = document.createElement('div');
    box.id = '__llqa_crop_box';
    Object.assign(box.style, {
      position: 'absolute',
      left: `${docX}px`,
      top: `${docY}px`,
      width: `${Math.max(item.rect.width, 8)}px`,
      height: `${Math.max(item.rect.height, 8)}px`,
      outline: item.severity === 'critical' ? '2px solid #ef4444' : '2px dashed #f59e0b',
      backgroundColor: item.severity === 'critical' ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)',
      pointerEvents: 'none',
      zIndex: '2147483647',
      boxSizing: 'border-box'
    });
    document.body.appendChild(box);
  }, { item: issue, docX: clipInfo.docX, docY: clipInfo.docY });

  try {
    await page.screenshot({
      ...imageOptions,
      path: fullPath,
      fullPage: true,
      clip: { x: clipInfo.x, y: clipInfo.y, width: clipInfo.width, height: clipInfo.height }
    });
  } finally {
    await page.evaluate(() => {
      const prev = document.getElementById('__llqa_crop_box');
      if (prev) prev.remove();
    });
  }
  return fullPath;
}

async function annotateIssuesOnPage(page, issues) {
  await page.evaluate((items) => {
    for (const item of items) {
      if (!item.rect || item.rect.width <= 0 || item.rect.height <= 0) continue;
      const color = item.severity === 'critical' ? '#ef4444' : '#f59e0b';
      const box = document.createElement('div');
      box.className = '__llqa_overlay';
      box.style.position = 'absolute';
      box.style.left = `${item.rect.x + window.scrollX}px`;
      box.style.top = `${item.rect.y + window.scrollY}px`;
      box.style.width = `${Math.max(item.rect.width, 12)}px`;
      box.style.height = `${Math.max(item.rect.height, 12)}px`;
      box.style.outline = item.severity === 'critical' ? `2px solid ${color}` : `2px dashed ${color}`;
      box.style.outlineOffset = '1px';
      box.style.background = item.severity === 'critical' ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)';
      box.style.zIndex = '2147483647';
      box.style.pointerEvents = 'none';
      box.style.boxSizing = 'border-box';
      box.title = `${item.code}: ${item.message}`;

      const tag = document.createElement('span');
      tag.textContent = item.code;
      Object.assign(tag.style, {
        position: 'absolute',
        top: '-15px',
        right: '-2px',
        padding: '1px 5px',
        fontSize: '10px',
        lineHeight: '12px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontWeight: '700',
        color: '#ffffff',
        background: color,
        borderRadius: '3px',
        whiteSpace: 'nowrap'
      });
      box.appendChild(tag);
      document.body.appendChild(box);
    }
  }, issues);
}

async function runJobs(jobs, concurrency, run) {
  const results = new Array(jobs.length);
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const index = cursor++;
      results[index] = await run(jobs[index]);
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
        throw new Error(`--checks ${module} requires at least one configured ${module} scenario.`);
      }
    }
  }
  const imeConfig = imeEnabled ? await loadImeConfig(options.imeConfig) : null;
  const needsBrowser = localeEnabled || Boolean(imeConfig?.scenarios.length) ||
    doctorScenarios.some((scenario) => !scenario.skipReason && !scenario.manualReason);
  if (needsBrowser && !options.url) {
    throw new Error('--url is required for browser checks.');
  }
  const viewports = parseViewports(options.viewports || '1280x800,390x844');
  const localeMode = options.localeMode || (options.locales ? 'query' : 'none');
  const localeParam = options.localeParam || 'lang';
  const waitMs = options.waitMs ?? 150;
  const maxCrops = options.maxCrops ?? 24;
  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 2));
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

  const selectedLocales = options.locales == null
    ? [options.locale || null]
    : String(options.locales).split(',').map((value) => value.trim()).filter(Boolean);
  if (!selectedLocales.length) throw new Error('--locales must contain at least one locale.');
  const localeList = pseudoLoc ? [options.locale || null] : selectedLocales;

  if (options.cropDir) {
    await fs.mkdir(options.cropDir, { recursive: true });
  }
  if (options.screenshotDir) {
    await fs.mkdir(options.screenshotDir, { recursive: true });
  }

  const jobs = [];
  for (const activeLocale of localeList) {
    for (const vp of viewports) {
      const targetUrl = !options.url || pseudoLoc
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
        await context.addInitScript(({ k, v }) => {
          window.localStorage.setItem(k, v);
        }, { k: localeParam, v: activeLocale });
      }
      return context;
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  async function runLocaleJob(browser, job) {
    const { activeLocale, vp, targetUrl, locale: localeLabel } = job;
    const context = await openContext(browser, job, targetUrl, !pseudoLoc);
    try {
      const page = await context.newPage();
      const response = await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await bounded(page.evaluate(() => document.fonts?.ready), 'Waiting for page fonts');

      const httpStatus = response ? response.status() : null;
      const httpIssues = [];
      if (httpStatus !== null && httpStatus >= 400) {
        httpIssues.push({
          probe: 'network',
          code: 'HTTP_ERROR_STATUS',
          severity: 'critical',
          selector: 'document',
          message: `Target URL "${targetUrl}" returned HTTP ${httpStatus}.`,
          recommendation: `Fix the broken route or server error returning HTTP ${httpStatus} for locale "${localeLabel}".`,
          rect: { x: 0, y: 0, width: vp.width, height: 120 }
        });
      }

      if (pseudoLoc) {
        await bounded(applyPseudoLocalization(page), 'Pseudo-localization');
      }

      if (waitMs > 0) {
        await page.waitForTimeout(waitMs);
      }

      // Run probes sequentially within each page before any screenshot call
      const geometryIssues = await bounded(runGeometryProbe(page, {
        ignoreSelector: options.ignoreSelector || ''
      }), 'Geometry probe');
      const fontIssues = pseudoLoc
        ? []
        : await bounded(runFontForensicsProbe(page, activeLocale), 'Font forensics');
      const integrityIssues = await bounded(runIntegrityProbe(page, {
        locale: activeLocale,
        isPseudo: pseudoLoc
      }), 'Translation integrity probe');

      const vpIssues = [...httpIssues, ...geometryIssues, ...fontIssues, ...integrityIssues]
        .filter((issue) => !ignoredCodes.has(issue.code))
        .map((issue) => ({
          locale: localeLabel,
          viewport: vp.label,
          url: targetUrl,
          ...issue
        }));

      if (options.cropDir) {
        let localCropIdx = 0;
        for (const issue of vpIssues) {
          if (cropBudget.reserved < maxCrops && issue.rect && issue.rect.width > 0 && issue.rect.height > 0) {
            cropBudget.reserved += 1;
            localCropIdx += 1;
            const savedPath = await bounded(captureDefectCrop(page, issue, vp, options.cropDir, localCropIdx), 'Element screenshot');
            if (savedPath) {
              issue.cropPath = savedPath;
            } else {
              cropBudget.reserved -= 1;
              issue.cropPath = null;
            }
          } else {
            issue.cropPath = null;
          }
        }
      }

      if (options.screenshotDir && vpIssues.length > 0) {
        await bounded(annotateIssuesOnPage(page, vpIssues), 'Annotating the page');
        const safeLocale = localeLabel.replace(/[^a-zA-Z0-9_-]/g, '_');
        const shotPath = path.join(options.screenshotDir, `qa-${safeLocale}-${vp.label}.png`);
        await page.screenshot({ ...screenshotOptions(page), path: shotPath, fullPage: true });
      }

      return {
        vpIssues,
        matrixRow: {
          locale: localeLabel,
          viewport: vp.label,
          url: targetUrl,
          totalIssues: vpIssues.length,
          criticalCount: vpIssues.filter((i) => i.severity === 'critical').length
        }
      };
    } finally {
      await context.close();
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
        browser = await chromium.launch();
      } catch (error) {
        if (!imeEnabled && !doctors.length) throw error;
        browserError = error;
        executionErrors.push({ probe: 'browser', message: error.message });
      }
    }
    if (localeEnabled && browser) {
      results = await runJobs(jobs, concurrency, async (job) => {
        try {
          return await runLocaleJob(browser, job);
        } catch (error) {
          if (!imeEnabled && !doctors.length) throw error;
          return { error: { probe: 'locale', url: job.targetUrl, locale: job.locale, viewport: job.vp.label, message: error.message } };
        }
      });
    }
    if (scenarioJobs.length) {
      syntheticResults = await runJobs(
        scenarioJobs.map((job, index) => ({ ...job, index })),
        concurrency,
        (job) => runImeBrowserJob({
          browser, browserError, openContext, job, options: { ...options, localeMode, localeParam }
        })
      );
    }
    doctorResults = await runJobs(doctorJobs, concurrency, ({ scenario, vp }) => runScenarioJob({
      browser, browserError, openContext, scenario, vp, adapter: scenarioConfig.adapter,
      baseURL: localeMode === 'path'
        ? buildTargetUrl(options.url, scenario.environment?.uiLanguage ?? options.locale, localeMode, localeParam)
        : options.url,
      captureEvidence: async (page, locator, row) => {
        const imageOptions = screenshotOptions(page, 3000);
        const safeId = scenario.id;
        if (options.cropDir && scenario.evidence !== 'page' && locator && cropBudget.reserved < maxCrops) {
          const rect = await locator.boundingBox({ timeout: 2000 });
          if (!rect || cropBudget.reserved >= maxCrops) return null;
          const index = ++cropBudget.reserved;
          const cropPath = await bounded(captureDefectCrop(page, {
            rect, severity: scenario.severity ?? 'critical', code: scenario.module, locale: safeId
          }, vp, options.cropDir, index, imageOptions), 'Scenario crop', 3000).catch((error) => {
            cropBudget.reserved--;
            throw error;
          });
          if (!cropPath) cropBudget.reserved--;
          return cropPath ? { step: row.index, cropPath } : null;
        }
        if (options.screenshotDir && scenario.evidence === 'page') {
          const screenshotPath = path.join(options.screenshotDir, `scenario-${safeId}-${vp.label}.png`);
          await page.screenshot({ ...imageOptions, path: screenshotPath, fullPage: true });
          return { step: row.index, screenshotPath };
        }
        return null;
      }
    }));
  } finally {
    await browser?.close();
  }

  // Reassemble in deterministic input order regardless of parallel completion order
  const allIssues = [];
  const matrix = [];
  for (const res of results) {
    if (res.error) {
      executionErrors.push(res.error);
      continue;
    }
    allIssues.push(...res.vpIssues);
    matrix.push(res.matrixRow);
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
      passed: criticalCount === 0 && !hasExecutionError && !ime?.missingRequiredCoverage.length &&
        !scenarioReport?.missingRequiredCoverage.length &&
        (localeEnabled || ime?.results.some((result) => ['passed', 'failed', 'needs-review'].includes(result.outcome)) ||
          doctorResults.some(({ outcome }) => ['passed', 'failed'].includes(outcome)))
    },
    matrix,
    issues: numberedIssues,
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

    if (args.out) {
      await fs.mkdir(path.dirname(path.resolve(args.out)), { recursive: true });
      await fs.writeFile(args.out, JSON.stringify(report, null, 2), 'utf8');
    }

    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n[locale-layout-qa] ${report.url || 'local source'}`);
      const runLabel = report.ime || report.scenarios ? 'Locale QA run(s)' : 'run(s)';
      console.log(
        `Summary: ${report.summary.criticalCount} critical, ${report.summary.warningCount} warning(s) across ${report.summary.runsCompleted} ${runLabel}` +
        (report.summary.cropsSaved ? ` (${report.summary.cropsSaved} crop(s) saved)` : '')
      );
      for (const issue of report.issues) {
        const location = issue.file ? `${issue.file}:${issue.line}:${issue.column}` : `${issue.locale} @ ${issue.viewport}`;
        console.log(`  - [${issue.id}][${issue.severity.toUpperCase()}] (${location}) ${issue.code}: ${issue.message}`);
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
      if (args.out) {
        console.log(`Full JSON report written to: ${args.out}`);
      }
    }

    if (report.executionErrors?.length || report.ime?.status === 'execution-error' ||
        report.scenarios?.results.some(({ outcome }) => outcome === 'execution_error')) {
      process.exitCode = 2;
    } else if (
      report.ime?.missingRequiredCoverage.length ||
      report.scenarios?.missingRequiredCoverage.length ||
      (args.failOn === 'critical' && report.summary.criticalCount > 0) ||
      (args.failOn === 'warning' && report.summary.totalIssues > 0)
    ) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`[locale-layout-qa] Error: ${redactDiagnostic(err.message)}`);
    process.exitCode = 2;
  }
}
