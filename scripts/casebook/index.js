import { DOCTOR_MODULES } from '../scenarios/config.js';

export async function loadCasebook(variant, caseId) {
  if (!['fixed', 'broken'].includes(variant)) throw new Error('--casebook expects fixed or broken.');
  const catalogs = await Promise.all([
    import('./data.js'), import('./unicode.js'), import('./journey.js'), import('./a11y.js')
  ]);
  const catalog = catalogs.flatMap(({ cases }, index) => cases.map((item) => ({ ...item, module: DOCTOR_MODULES[index] })));
  const chosen = caseId ? catalog.filter((entry) => entry.id === caseId) : catalog;
  if (!chosen.length) {
    const available = catalog.map(({ id }) => id).join(', ');
    throw new Error(`Unknown casebook case "${caseId}". Available cases (${catalog.length}): ${available}`);
  }
  const expandVariant = (value) => {
    if (typeof value === 'string') return value.replaceAll('{variant}', variant);
    if (Array.isArray(value)) return value.map(expandVariant);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expandVariant(item)]));
    }
    return value;
  };
  return {
    version: 1,
    scenarios: chosen.map((item) => expandVariant({ ...item, caseId: item.id, id: `${item.id}-${variant}`, variant }))
  };
}
