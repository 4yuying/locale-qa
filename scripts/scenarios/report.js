import { isSensitiveKey } from './config.js';

const OUTCOMES = ['passed', 'failed', 'execution_error', 'not_configured', 'unsupported', 'manual_required', 'skipped', 'needs_review'];
const isConclusive = (outcome) => ['passed', 'failed'].includes(outcome);

export function redactUrl(input) {
  let url;
  try { url = new URL(input); } catch { return input; }
  let changed = false;
  if (url.username || url.password) {
    url.username = '';
    url.password = '';
    changed = true;
  }
  for (const key of [...url.searchParams.keys()]) {
    if (!isSensitiveKey(key)) continue;
    url.searchParams.set(key, '[redacted]');
    changed = true;
  }
  if (url.hash && [...new URLSearchParams(url.hash.slice(1)).keys()].some(isSensitiveKey)) {
    url.hash = '';
    changed = true;
  }
  return changed ? url.href : input;
}

export function redactDiagnostic(input) {
  if (!input) return input;
  return input.replace(/\bBearer\s+[^\s,]+/gi, 'Bearer [redacted]')
    .replace(/https?:\/\/[^\s"'<>\])]+/gi, redactUrl)
    .replace(/([?&#])([^=&#\s]+)=([^&#\s]+)/g, (match, delimiter, key) =>
      isSensitiveKey(key) ? `${delimiter}${key}=[redacted]` : match);
}

function status(counts, planned) {
  if (!planned) return 'not_configured';
  for (const outcome of ['execution_error', 'failed', 'needs_review']) if (counts[outcome]) return outcome;
  if (counts.passed === planned) return 'passed';
  for (const outcome of ['manual_required', 'unsupported', 'skipped']) if (counts[outcome] === planned) return outcome;
  return 'needs_review';
}

export function summarizeScenarios(modules, requiredCoverage, jobs, results) {
  const coverage = Object.fromEntries(modules.map((module) => {
    const relevant = results.filter((result) => result.module === module);
    const planned = jobs.filter(({ scenario }) => scenario.module === module).length;
    const outcomes = Object.fromEntries(OUTCOMES.map((outcome) => [
      outcome, relevant.filter((result) => result.outcome === outcome).length
    ]));
    return [module, {
      status: status(outcomes, planned),
      planned,
      completed: relevant.filter(({ outcome }) => isConclusive(outcome)).length,
      outcomes,
      ...(module === 'a11y' ? {
        evidenceCoverage: {
          browser: 'Chromium accessibility tree and DOM',
          simulator: 'not_configured',
          native: 'manual_required',
          manual: 'manual_required'
        }
      } : {})
    }];
  }));
  return {
    coverage,
    requiredCoverage,
    missingRequiredCoverage: requiredCoverage.filter((module) =>
      !coverage[module]?.planned || coverage[module].completed !== coverage[module].planned),
    results
  };
}

export function scenarioIssues(results, scenarios) {
  return results.flatMap((result, index) => result.steps.filter(({ outcome, op }) => outcome === 'failed' && op === 'assert').map((step) => {
    const { environment } = result;
    const screenshot = result.screenshot?.step === step.index ? result.screenshot : {};
    return {
      probe: result.module,
      module: result.module,
      code: step.rule ?? `${result.module.toUpperCase()}_CONTRACT_MISMATCH`,
      severity: scenarios[index].scenario.severity ?? 'critical',
      outcome: step.outcome,
      scenarioId: result.id,
      caseId: result.caseId,
      step: step.index,
      locale: step.observedUiLanguage || environment.uiLanguage || 'auto',
      viewport: environment.viewport,
      environment: { ...environment, observedUiLanguage: step.observedUiLanguage },
      url: result.url,
      selector: step.selector ?? '',
      message: `Scenario "${result.id}" did not meet its contract at step ${step.index}.`,
      recommendation: step.recommendation ?? 'Repeat the configured steps and compare the reported evidence with the field or workflow contract.',
      reproduction: { scenarioId: result.id, steps: result.steps.filter(({ index }) => index <= step.index)
        .map(({ index, op, selector }) => ({ index, op, selector })) },
      evidence: step.evidence,
      expected: step.expected,
      actual: step.actual,
      detail: step.detail,
      ...(screenshot.cropPath ? { cropPath: screenshot.cropPath } : {}),
      ...(screenshot.screenshotPath ? { screenshotPath: screenshot.screenshotPath } : {})
    };
  }));
}
