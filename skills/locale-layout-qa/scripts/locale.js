import path from 'node:path';
import {
  annotateIssuesOnPage, bounded, captureDefectCrop, describePageError, formatBrowserError, screenshotOptions
} from './evidence.js';
import { runGeometryProbe } from './probes/geometry.js';
import { runLayoutProbe } from './probes/layout.js';
import { runFontForensicsProbe } from './probes/font-forensics.js';
import { applyPseudoLocalization, runIntegrityProbe } from './probes/integrity.js';

const MAX_PAGE_ERRORS = 5;
const NAVIGATION_TIMEOUT_MS = 30000;
// After the document is parsed, wait this long for the window load event.
// A single stalled subresource (an analytics pixel, a third-party image)
// must not make an otherwise rendered page uncheckable.
const LOAD_EVENT_TIMEOUT_MS = 15000;

export async function runLocaleJob(browser, job, {
  openContext, options, pseudoLoc, waitMs, ignoredCodes, cropBudget, maxCrops, waitForEvidence, runId
}) {
  const { activeLocale, vp, targetUrl, locale } = job;
  const location = { locale, viewport: vp.label, url: targetUrl };
  const coverage = {
    ...location, status: 'execution_error',
    probes: { network: 'skipped', geometry: 'skipped', layout: 'skipped', 'font-forensics': 'skipped', integrity: 'skipped' }
  };
  const issues = [];
  const errors = [];
  const pageErrors = [];
  let pageErrorCount = 0;
  let context;
  let page;
  let stage = 'context';
  const earlyWarnings = [];

  const onPageError = (error) => {
    pageErrorCount++;
    if (pageErrors.length < MAX_PAGE_ERRORS) {
      pageErrors.push({ stage, ...describePageError(error) });
    }
  };

  function recordError(probe, error) {
    errors.push({ ...location, probe: 'locale', stage: probe, message: formatBrowserError(error) });
    if (Object.hasOwn(coverage.probes, probe)) coverage.probes[probe] = 'execution_error';
  }

  function flushPageErrors() {
    if (!pageErrors.length) return;
    coverage.pageErrors = pageErrors;
    if (pageErrorCount > pageErrors.length) coverage.pageErrorCount = pageErrorCount;
    for (const item of pageErrors) {
      errors.push({
        ...location,
        probe: 'locale',
        stage: item.stage,
        kind: 'pageerror',
        name: item.name,
        ...(item.location ? { location: item.location } : {}),
        message: item.location
          ? `Uncaught page error during ${item.stage}: ${item.message} (${item.location})`
          : `Uncaught page error during ${item.stage}: ${item.message}`
      });
    }
  }

  function addIssues(findings) {
    issues.push(...findings.filter(({ code }) => !ignoredCodes.has(code)).map((issue) => ({ ...location, ...issue })));
  }

  async function check(probe, operation) {
    stage = probe;
    try {
      const findings = await bounded(operation(), probe);
      coverage.probes[probe] = findings.length ? 'failed' : 'passed';
      addIssues(findings);
    } catch (error) { recordError(probe, error); }
  }

  try {
    context = await openContext(browser, job, targetUrl);
    stage = 'network';
    page = await context.newPage();
    page.on('pageerror', onPageError);
    try {
      const response = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
      const httpStatus = response?.status() ?? null;
      coverage.httpStatus = httpStatus;
      coverage.probes.network = httpStatus >= 400 ? 'failed' : 'passed';
      if (httpStatus >= 400) {
        addIssues([{
          probe: 'network',
          code: 'HTTP_ERROR_STATUS',
          severity: 'critical',
          selector: 'document',
          message: `Target URL "${targetUrl}" returned HTTP ${httpStatus}.`,
          recommendation: `Check the route and respond successfully for locale "${locale}" before auditing its layout.`,
          rect: { x: 0, y: 0, width: vp.width, height: 120 }
        }]);
      } else {
        stage = 'load';
        const loaded = await page.waitForLoadState('load', { timeout: LOAD_EVENT_TIMEOUT_MS }).then(() => true, (error) => {
          if (error.name !== 'TimeoutError') throw error;
          return false;
        });
        if (!loaded) {
          coverage.loadComplete = false;
          earlyWarnings.push(`The window load event did not fire within ${LOAD_EVENT_TIMEOUT_MS} ms (a subresource may be stalled). Probes ran on the rendered document; images or fonts still loading can change the layout.`);
        }
        stage = 'readiness';
        if (options.readySelector) {
          await page.locator(options.readySelector).first().waitFor({ state: 'visible', timeout: 10000 });
        } else {
          // Compatibility fallback for pages without a readiness signal.
          await page.waitForLoadState('networkidle', { timeout: 5000 }).catch((error) => {
            if (error.name !== 'TimeoutError') throw error;
          });
        }
        if (pseudoLoc) await bounded(applyPseudoLocalization(page), 'Pseudo-localization');
        if (waitMs > 0) await page.waitForTimeout(waitMs);
        await bounded(page.evaluate(() => document.fonts?.ready), 'Waiting for page fonts');

        await check('geometry', () => runGeometryProbe(page, { ignoreSelector: options.ignoreSelector || '' }));
        await check('layout', () => runLayoutProbe(page, { ignoreSelector: options.ignoreSelector || '' }));
        if (!pseudoLoc) await check('font-forensics', () => runFontForensicsProbe(page, activeLocale));
        await check('integrity', () => runIntegrityProbe(page, { locale: activeLocale, isPseudo: pseudoLoc }));
      }
    } finally {
      page.off('pageerror', onPageError);
      flushPageErrors();
    }

    const evidenceWarnings = [...earlyWarnings];
    if (options.cropDir && issues.length) {
      await waitForEvidence();
      for (const [index, issue] of issues.entries()) {
        issue.cropPath = null;
        if (cropBudget.reserved >= maxCrops || !(issue.rect?.width > 0 && issue.rect.height > 0)) continue;
        cropBudget.reserved++;
        try {
          issue.cropPath = await bounded(
            captureDefectCrop(page, issue, vp, options.cropDir, index + 1, runId), 'Element screenshot'
          );
        } catch (error) {
          evidenceWarnings.push(`Element crop for ${issue.code}: ${error.message}`);
        } finally {
          if (!issue.cropPath) cropBudget.reserved--;
        }
      }
    }
    if (options.screenshotDir && issues.length) {
      try {
        await bounded(annotateIssuesOnPage(page, issues), 'Annotating the page');
        const safeLocale = locale.replace(/[^a-zA-Z0-9_-]/g, '_');
        const screenshotPath = path.join(options.screenshotDir, `qa-${safeLocale}-${vp.label}-${runId}.png`);
        await page.screenshot({ ...screenshotOptions(page), path: screenshotPath, fullPage: true });
        coverage.screenshotPath = screenshotPath;
      } catch (error) {
        evidenceWarnings.push(`Page screenshot: ${error.message}`);
      }
    }
    if (evidenceWarnings.length) coverage.evidenceWarnings = evidenceWarnings;
  } catch (error) {
    recordError(stage, error);
  } finally {
    page?.off('pageerror', onPageError);
    if (context) {
      try { await context.close(); } catch (error) { recordError('cleanup', error); }
    }
  }

  coverage.status = errors.length ? 'execution_error'
    : Object.values(coverage.probes).includes('failed') ? 'failed' : 'passed';

  return {
    coverage,
    errors,
    issues,
    row: errors.length ? null : {
      ...location,
      totalIssues: issues.length,
      criticalCount: issues.filter(({ severity }) => severity === 'critical').length
    }
  };
}

export function summarizeLocaleRuns(jobs, results) {
  const runs = results.length ? results.map(({ coverage }) => coverage) : jobs.map((job) => ({
    locale: job.locale, viewport: job.vp.label, url: job.targetUrl, status: 'execution_error',
    probes: { network: 'skipped', geometry: 'skipped', layout: 'skipped', 'font-forensics': 'skipped', integrity: 'skipped' }
  }));
  return {
    status: runs.find(({ status }) => status === 'execution_error') ? 'execution_error'
      : runs.find(({ status }) => status === 'failed') ? 'failed' : 'passed',
    plannedRuns: jobs.length,
    completedRuns: results.filter(({ row }) => row !== null).length,
    runs
  };
}
