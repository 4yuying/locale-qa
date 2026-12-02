import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export function decideGate({ failOn, performed, hasExecutionError, missingCoverage, criticalCount, totalIssues }) {
  if (hasExecutionError) return { status: 'execution_error', exitCode: 2, failOn, reason: 'execution_error' };
  if (missingCoverage) return { status: 'failed', exitCode: 1, failOn, reason: 'missing_required_coverage' };
  if ((failOn === 'critical' && criticalCount > 0) || (failOn === 'warning' && totalIssues > 0)) {
    return { status: 'failed', exitCode: 1, failOn, reason: 'severity_threshold' };
  }
  if (!performed) return { status: 'not_run', exitCode: 0, failOn, reason: 'no_completed_check' };
  return { status: 'passed', exitCode: 0, failOn };
}

const CONCLUSIVE = new Set(['passed', 'failed']);
const NORMALIZED = {
  'execution-error': 'execution_error',
  'needs-review': 'needs_review'
};
const normalize = (status) => NORMALIZED[status] ?? status;

function countLine(outcomes) {
  return Object.entries(outcomes ?? {})
    .filter(([, count]) => count > 0)
    .map(([outcome, count]) => `${count} ${normalize(outcome)}`)
    .join(', ');
}

/**
 * One status per selected or required module, using a single vocabulary:
 * passed | failed | execution_error | skipped | not_configured | unsupported |
 * manual_required | needs_review. `complete` is true only when every planned
 * run reached a conclusive passed/failed result.
 */
export function summarizeChecks({ localeCoverage, ime, scenarios, pseudoNote }) {
  const checks = {};
  if (localeCoverage) {
    const contentSkipped = localeCoverage.runs.filter(({ probes }) =>
      probes && ['geometry', 'layout', 'integrity'].some((probe) => probes[probe] === 'skipped')).length;
    const partialLoads = localeCoverage.runs.filter(({ loadComplete }) => loadComplete === false).length;
    const complete = localeCoverage.status !== 'execution_error' &&
      localeCoverage.completedRuns === localeCoverage.plannedRuns && contentSkipped === 0 && partialLoads === 0;
    const details = [`${localeCoverage.completedRuns}/${localeCoverage.plannedRuns} page run(s) completed`];
    if (contentSkipped) details.push(`content probes skipped on ${contentSkipped} run(s)`);
    if (partialLoads) details.push(`page load event did not finish on ${partialLoads} run(s)`);
    if (pseudoNote) details.push(pseudoNote);
    checks.locale = { status: localeCoverage.status, complete, detail: details.join('; ') };
  }
  if (ime) {
    const automated = ['static', 'synthetic'].map((mode) => ime.coverage[mode]);
    const configured = automated.some(({ configured }) => configured > 0);
    const status = configured ? normalize(ime.status) : 'not_configured';
    const complete = configured && automated.every(({ plannedRuns, completed, status: modeStatus }) =>
      plannedRuns === 0 || (completed === plannedRuns && !['needs-review', 'execution-error'].includes(modeStatus)));
    const detail = configured
      ? ['static', 'synthetic'].filter((mode) => ime.coverage[mode].plannedRuns)
        .map((mode) => `${mode}: ${countLine(ime.coverage[mode].outcomes)}`).join('; ') +
        '; native OS IME: manual_required'
      : 'No --ime-config sourceFiles or scenarios. Pass --ime-config <file>.';
    checks.ime = { status, complete, detail };
  }
  for (const [module, coverage] of Object.entries(scenarios?.coverage ?? {})) {
    const complete = coverage.planned > 0 && coverage.completed === coverage.planned &&
      coverage.status !== 'execution_error';
    checks[module] = {
      status: coverage.status,
      complete,
      detail: coverage.planned
        ? `${coverage.completed}/${coverage.planned} run(s) conclusive (${countLine(coverage.outcomes)})`
        : 'No scenarios configured. Pass --scenario-config <file> or try --casebook fixed.'
    };
  }
  return checks;
}

export function coverageScope(checks) {
  const entries = Object.entries(checks);
  if (!entries.length) return { coverage: 'none', incompleteChecks: [] };
  const incompleteChecks = entries.filter(([, check]) => !check.complete).map(([module]) => module);
  const anyConclusive = entries.some(([, check]) => CONCLUSIVE.has(check.status) || check.complete);
  return {
    coverage: incompleteChecks.length === 0 ? 'complete' : anyConclusive ? 'partial' : 'none',
    incompleteChecks
  };
}

function gateLine(report) {
  const { gate, summary } = report;
  const parts = [];
  if (gate.reason === 'severity_threshold') {
    parts.push(`findings met --fail-on ${gate.failOn}`);
  } else if (gate.reason === 'missing_required_coverage') {
    parts.push('required coverage is missing');
  } else if (gate.reason === 'execution_error') {
    parts.push('a check could not run to completion (see execution errors below)');
  } else if (gate.reason === 'no_completed_check') {
    parts.push('no check produced a conclusive result');
  } else if (gate.reason) {
    parts.push(gate.reason);
  }
  if (gate.status === 'passed' && summary.totalIssues > 0) {
    parts.push(`${summary.totalIssues} finding(s) reported; --fail-on ${gate.failOn} does not block them`);
  }
  if (gate.coverage === 'partial' && gate.incompleteChecks?.length) {
    parts.push(`partial coverage — not fully checked: ${gate.incompleteChecks.join(', ')}`);
  }
  return `Gate: ${gate.status} (exit ${gate.exitCode})${parts.length ? ` — ${parts.join('; ')}` : ''}`;
}

export async function writeJsonReport(file, content) {
  const target = path.resolve(file);
  const directory = path.dirname(target);
  await fs.mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(target)}-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, content, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

function previewValue(value) {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return String(value);
  return serialized.length > 120 ? `${serialized.slice(0, 117)}...` : serialized;
}

export function formatTextReport(report, savedPath = null) {
  const lines = [
    `\n[locale-layout-qa] ${report.url || 'local source'}`,
    gateLine(report)
  ];
  const runLabel = report.ime || report.scenarios ? 'Locale QA run(s)' : 'run(s)';
  const runSuffix = report.localeCoverage ? ` across ${report.summary.runsCompleted} ${runLabel}` : '';
  lines.push(
    `Summary: ${report.summary.criticalCount} critical, ${report.summary.warningCount} warning(s)${runSuffix}` +
    (report.summary.cropsSaved ? ` (${report.summary.cropsSaved} crop(s) saved)` : '')
  );

  const checkEntries = Object.entries(report.checks ?? {});
  if (checkEntries.length) {
    lines.push('Checks run:');
    const width = Math.max(...checkEntries.map(([module]) => module.length));
    for (const [module, check] of checkEntries) {
      lines.push(`  ${module.padEnd(width)}  ${check.status}${check.detail ? ` — ${check.detail}` : ''}`);
    }
  }

  if (report.localeCoverage) {
    const { status, completedRuns, plannedRuns, runs } = report.localeCoverage;
    lines.push(`Page coverage: ${status} (${completedRuns}/${plannedRuns} completed)`);
    for (const run of runs) {
      const skipped = Object.entries(run.probes).filter(([, value]) => value === 'skipped').map(([probe]) => probe);
      if (skipped.length) lines.push(`  ${run.locale} @ ${run.viewport}: skipped ${skipped.join(', ')}`);
      if (run.pageErrors?.length) {
        const total = run.pageErrorCount ?? run.pageErrors.length;
        lines.push(`  ${run.locale} @ ${run.viewport}: ${total} uncaught page error(s) observed`);
      }
      for (const warning of run.evidenceWarnings ?? []) lines.push(`  Evidence warning: ${warning}`);
    }
  }

  for (const issue of report.issues) {
    const location = issue.file ? `${issue.file}:${issue.line}:${issue.column}` : `${issue.locale} @ ${issue.viewport}`;
    lines.push(`  - [${issue.id}][${issue.severity.toUpperCase()}] (${location}) ${issue.code}: ${issue.message}`);
    if (issue.scenarioId && issue.step != null) {
      lines.push(`      Scenario ${issue.scenarioId}, step ${issue.step}${issue.selector ? ` (${issue.selector})` : ''}`);
      if (issue.evidence?.source) {
        const httpPart = issue.evidence.httpStatus != null ? ` (HTTP ${issue.evidence.httpStatus})` : '';
        const capturePart = issue.evidence.capture ? ` (${issue.evidence.method} capture "${issue.evidence.capture}")` : '';
        lines.push(`      Evidence: ${issue.evidence.source}${httpPart}${capturePart}`);
      }
      if (Object.hasOwn(issue, 'expected') || Object.hasOwn(issue, 'actual')) {
        lines.push(`      Expected: ${previewValue(issue.expected)} | Observed: ${previewValue(issue.actual)}`);
      }
    }
    if (issue.recommendation) lines.push(`      Next: ${issue.recommendation}`);
    const image = issue.cropPath || issue.screenshotPath;
    if (image) lines.push(`      Image: ${image}`);
  }

  if (report.ime && report.checks?.ime?.status !== 'not_configured') {
    lines.push(`IME Doctor: ${report.ime.status}`);
    for (const [mode, coverage] of Object.entries(report.ime.coverage)) {
      const counts = Object.entries(coverage.outcomes).filter(([, count]) => count > 0)
        .map(([outcome, count]) => `${count} ${outcome}`).join(', ');
      lines.push(`  ${mode}: ${coverage.status}${counts ? ` (${counts})` : ''}${coverage.detail ? ` — ${coverage.detail}` : ''}`);
      if (mode === 'synthetic' && coverage.plannedRuns && coverage.limitation) {
        lines.push(`    Evidence boundary: ${coverage.limitation}`);
      }
    }
    if (report.ime.missingRequiredCoverage.length) {
      lines.push(`  Missing required coverage: ${report.ime.missingRequiredCoverage.join(', ')}`);
    }
    for (const result of report.ime.results) {
      const detail = result.diagnostic || result.reason || result.detail;
      const environment = result.mode === 'synthetic'
        ? ` (${result.environment.locale} @ ${result.environment.viewport})`
        : '';
      lines.push(`  - [${result.mode}][${result.outcome}] ${result.id}${environment}${detail ? `: ${detail}` : ''}`);
      for (const { iteration, phase, mismatches } of result.mode === 'synthetic' ? result.actual || [] : []) {
        for (const { property, expected, observed } of mismatches) {
          lines.push(`      Run ${iteration}, ${phase}, ${property}: expected ${JSON.stringify(expected)}, observed ${JSON.stringify(observed)}`);
        }
      }
    }
  }

  if (report.scenarios && (report.scenarios.results.length || report.scenarios.missingRequiredCoverage.length)) {
    lines.push('Scenario doctors');
    for (const [module, coverage] of Object.entries(report.scenarios.coverage)) {
      if (!coverage.planned && report.checks?.[module]) continue;
      lines.push(`  ${module}: ${coverage.status} (${coverage.completed}/${coverage.planned} completed)`);
    }
    if (report.scenarios.missingRequiredCoverage.length) {
      lines.push(`  Missing required coverage: ${report.scenarios.missingRequiredCoverage.join(', ')}`);
    }
    for (const result of report.scenarios.results) {
      lines.push(`  - [${result.module}][${result.outcome}] ${result.id} @ ${result.environment.viewport}${result.reason ? `: ${result.reason}` : ''}`);
      if (['execution_error', 'unsupported', 'needs_review'].includes(result.outcome)) {
        const step = [...(result.steps ?? [])].reverse().find(({ outcome }) => outcome === result.outcome);
        if (step?.op) {
          const where = step.phase && step.phase !== 'step' ? `${step.phase} ` : '';
          lines.push(`      At ${where}step ${step.index ?? '?'}: ${step.op}${step.selector ? ` ${step.selector}` : ''}`);
        } else if (step?.phase) {
          lines.push(`      At ${step.phase}`);
        }
      }
      if (result.evidenceNote) lines.push(`      Note: ${result.evidenceNote}`);
    }
    if (report.scenarios.coverage.a11y?.planned) {
      lines.push('  Evidence boundary (a11y): Chromium accessibility tree via CDP; screen readers (VoiceOver, NVDA, JAWS) were not exercised.');
    }
  }

  for (const error of report.executionErrors || []) {
    const where = [
      error.locale && error.viewport ? `${error.locale} @ ${error.viewport}` : null,
      error.stage || null
    ].filter(Boolean).join(', ');
    lines.push(`  - [execution-error] ${error.probe}${where ? ` (${where})` : ''}: ${error.message}`);
  }
  if (savedPath) {
    lines.push(`Full JSON report written to: ${savedPath}`);
  }
  let demoPage = null;
  try {
    const parsed = new URL(report.url);
    if (['127.0.0.1', 'localhost'].includes(parsed.hostname)) demoPage = parsed.pathname;
  } catch { /* local source or no URL */ }
  const brokenCasebook = report.scenarios?.results.length > 0 &&
    report.scenarios.results.every(({ variant }) => variant === 'broken');
  if (report.gate.status === 'failed' && brokenCasebook) {
    lines.push('This is the broken Bug Casebook variant: these findings and exit 1 are expected. Run --casebook fixed to see a pass.');
  } else if (report.gate.status === 'failed' && demoPage === '/broken.html') {
    lines.push('This is the built-in broken demo: these findings and exit 1 are expected. Run fixed.html to see a pass.');
  } else if (report.gate.status === 'failed') {
    lines.push('Next: fix the findings above (or supply the missing coverage), then re-run this exact command to confirm.');
  } else if (report.gate.status === 'execution_error') {
    lines.push('Next: resolve the execution errors first. Checks that did not finish are not counted as passed.');
  } else if (report.gate.status === 'not_run') {
    lines.push('Next: nothing was checked. Pass --url <URL>, a config file, or try --casebook fixed.');
  }
  return lines.join('\n');
}
