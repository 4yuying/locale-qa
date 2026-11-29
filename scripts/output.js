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
