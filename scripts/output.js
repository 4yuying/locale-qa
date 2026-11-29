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
    `Gate: ${report.gate.status} (exit ${report.gate.exitCode})${report.gate.reason ? ` — ${report.gate.reason}` : ''}`
  ];
  const runLabel = report.ime || report.scenarios ? 'Locale QA run(s)' : 'run(s)';
  const runSuffix = report.localeCoverage ? ` across ${report.summary.runsCompleted} ${runLabel}` : '';
  lines.push(
    `Summary: ${report.summary.criticalCount} critical, ${report.summary.warningCount} warning(s)${runSuffix}` +
    (report.summary.cropsSaved ? ` (${report.summary.cropsSaved} crop(s) saved)` : '')
  );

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
  }

  if (report.ime) {
    lines.push(`IME Doctor: ${report.ime.status}`);
    for (const [mode, coverage] of Object.entries(report.ime.coverage)) {
      const counts = Object.entries(coverage.outcomes).filter(([, count]) => count > 0)
        .map(([outcome, count]) => `${count} ${outcome}`).join(', ');
      lines.push(`  ${mode}: ${coverage.status}${counts ? ` (${counts})` : ''}${coverage.detail ? ` — ${coverage.detail}` : ''}`);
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

  if (report.scenarios) {
    lines.push('Scenario doctors');
    for (const [module, coverage] of Object.entries(report.scenarios.coverage)) {
      lines.push(`  ${module}: ${coverage.status} (${coverage.completed}/${coverage.planned} completed)`);
    }
    if (report.scenarios.missingRequiredCoverage.length) {
      lines.push(`  Missing required coverage: ${report.scenarios.missingRequiredCoverage.join(', ')}`);
    }
    for (const result of report.scenarios.results) {
      lines.push(`  - [${result.module}][${result.outcome}] ${result.id} @ ${result.environment.viewport}${result.reason ? `: ${result.reason}` : ''}`);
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
  return lines.join('\n');
}
