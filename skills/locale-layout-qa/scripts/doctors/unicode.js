import { isDeepStrictEqual } from 'node:util';

const NORMALIZATION = new Set(['preserve', 'NFC', 'NFD', 'NFKC', 'NFKD']);
const LENGTH_UNITS = new Set(['utf8-bytes', 'utf16-code-units', 'code-points', 'graphemes']);
const BOUNDARIES = new Set(['code-points', 'graphemes']);
const CONTRACT_FIELDS = {
  text: ['kind', 'normalization', 'unit', 'max', 'input', 'boundary'],
  'record-ids': ['kind', 'ordered'],
  reference: ['kind', 'version']
};

// Use the host Unicode implementation. Record its version alongside each run.
let segmenter;
function graphemes(value) {
  segmenter ??= new Intl.Segmenter('und', { granularity: 'grapheme' });
  return Array.from(segmenter.segment(value), ({ segment }) => segment);
}

function textLength(value, unit) {
  switch (unit) {
    case 'utf8-bytes': return Buffer.byteLength(value, 'utf8');
    case 'utf16-code-units': return value.length;
    case 'code-points': return Array.from(value).length;
    case 'graphemes': return graphemes(value).length;
  }
}

function isText(value) {
  return typeof value === 'string' && value.isWellFormed();
}

function isRecordIds(value) {
  return Array.isArray(value) && value.every((id) =>
    (typeof id === 'string' && id.length > 0) || Number.isSafeInteger(id)
  ) && new Set(value).size === value.length;
}

function normalize(value, form) {
  return form === 'preserve' ? value : value.normalize(form);
}

function truncate(value, { unit, max, boundary }) {
  const chunks = boundary === 'graphemes' || unit === 'graphemes' ? graphemes(value) : Array.from(value);
  let length = 0;
  let offset = 0;
  for (const chunk of chunks) {
    length += textLength(chunk, unit);
    if (length > max) break;
    offset += chunk.length;
  }
  return value.slice(0, offset);
}

export function unicodeRuntimeVersions() {
  const { unicode, icu } = process.versions;
  return { unicode, icu };
}

export function validateUnicodeContract(contract, expected) {
  const kind = contract?.kind;
  if (!contract || typeof contract !== 'object' || !Object.hasOwn(CONTRACT_FIELDS, kind)) {
    throw new Error('Unicode contract kind must be text, record-ids, or reference.');
  }
  for (const field of Object.keys(contract)) {
    if (!CONTRACT_FIELDS[kind].includes(field)) throw new Error(`Unknown Unicode ${kind} contract field "${field}".`);
  }

  if (kind === 'record-ids') {
    if (!isRecordIds(expected)) throw new Error('Unicode expected record IDs must be unique strings or safe integers.');
    if (Object.hasOwn(contract, 'ordered') && typeof contract.ordered !== 'boolean') {
      throw new Error('Unicode record-ids ordered must be a boolean.');
    }
    return;
  }
  if (kind === 'reference') {
    if (typeof contract.version !== 'string' || !contract.version.trim() || expected === undefined) {
      throw new Error('Unicode reference requires a pinned version and an expected value.');
    }
    return;
  }

  const { normalization, unit, max, boundary, input } = contract;
  if (!NORMALIZATION.has(normalization)) {
    throw new Error('Unicode text requires normalization preserve, NFC, NFD, NFKC, or NFKD.');
  }
  if (!isText(expected) || normalize(expected, normalization) !== expected) {
    throw new Error('Unicode expected text must be a well-formed string in its declared normalization form.');
  }
  if (Object.hasOwn(contract, 'unit') || Object.hasOwn(contract, 'max')) {
    if (!LENGTH_UNITS.has(unit) || !Number.isSafeInteger(max) || max < 0) {
      throw new Error('Unicode length requires a unit and a non-negative safe integer max.');
    }
    if (textLength(expected, unit) > max) throw new Error('Unicode expected text exceeds the declared length.');
  }
  if (Object.hasOwn(contract, 'boundary') && (!BOUNDARIES.has(boundary) || unit === undefined || input === undefined ||
      (unit === 'graphemes' && boundary !== 'graphemes'))) {
    throw new Error('Unicode boundary requires truncation input and a compatible length unit.');
  }
  if (Object.hasOwn(contract, 'input') && (!isText(input) || unit === undefined)) {
    throw new Error('Unicode truncation requires well-formed input and a length unit.');
  }
}

export function compareUnicode(actual, expected, contract) {
  validateUnicodeContract(contract, expected);
  if (contract.kind === 'reference') {
    if (typeof actual?.version !== 'string' || !Object.hasOwn(actual, 'value')) {
      return { passed: false, detail: 'Observed reference must contain version and value.' };
    }
    if (actual.version !== contract.version) {
      return {
        passed: false, outcome: 'needs_review',
        detail: `Reference version mismatch. Expected ${contract.version}, observed ${actual.version}. Verify against an equivalent dataset before comparing values.`
      };
    }
    return {
      passed: isDeepStrictEqual(actual.value, expected),
      detail: `Compare the observed value using reference version ${contract.version}.`
    };
  }
  if (contract.kind === 'record-ids') {
    const matches = isRecordIds(actual) && actual.length === expected.length &&
      (contract.ordered ? actual.every((id, index) => id === expected[index]) : expected.every((id) => actual.includes(id)));
    return { passed: matches, detail: 'Compare the observed record IDs, including extra and duplicate records.' };
  }

  if (contract.input !== undefined) {
    const canonicalInput = normalize(contract.input, contract.normalization);
    if (truncate(canonicalInput, contract) !== expected) {
      return {
        passed: false, outcome: 'needs_review',
        detail: 'The pinned expectation and this runtime’s truncation result differ. Check Unicode and ICU versions and the configured cutoff.'
      };
    }
  }
  if (!isText(actual)) return { passed: false, detail: 'Observed value must be well-formed Unicode text with no lone surrogates.' };
  if (contract.unit && textLength(actual, contract.unit) > contract.max) {
    return { passed: false, detail: `Observed length exceeds ${contract.max} ${contract.unit}.` };
  }
  return {
    passed: actual === expected,
    detail: contract.normalization === 'preserve'
      ? 'Compare the exact observed and expected text without normalization.'
      : `Compare the observed text exactly against the ${contract.normalization} expectation.`
  };
}
