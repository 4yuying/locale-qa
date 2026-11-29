import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareUnicode, unicodeRuntimeVersions, validateUnicodeContract
} from './doctors/unicode.js';

const preserve = { kind: 'text', normalization: 'preserve' };

test('round-trip comparison preserves mixed scripts, marks and supplemental characters', () => {
  const raw = "中文𠮷・かな・한글 👩🏽‍💻 عربي Ame\u0301lie O'Connor-Sato";
  assert.equal(compareUnicode(raw, raw, preserve).passed, true);
  assert.equal(compareUnicode(raw.normalize('NFC'), raw, preserve).passed, false);
  assert.equal(compareUnicode(raw.replace('𠮷', ''), raw, preserve).passed, false);
  assert.match(compareUnicode('\ud842', '𠮷', preserve).detail, /no lone surrogates/);
});

test('explicit normalization compares stored code points against the declared form', () => {
  const expected = 'Amélie';
  const different = 'Ame\u0301lie';
  const nfc = { kind: 'text', normalization: 'NFC' };
  const nfd = { kind: 'text', normalization: 'NFD' };
  assert.equal(compareUnicode(different, expected, nfc).passed, false);
  assert.equal(compareUnicode(expected, expected, nfc).passed, true);
  assert.equal(compareUnicode(different, different, nfd).passed, true);
  assert.equal(compareUnicode('Ａ', 'A', { kind: 'text', normalization: 'NFKC' }).passed, false);
  assert.throws(() => validateUnicodeContract(nfc, different), /declared normalization/);
});

test('length budgets distinguish bytes, UTF-16 units, code points and graphemes', () => {
  const text = '𠮷e\u0301👩🏽‍💻';
  const lengths = {
    'utf8-bytes': 22,
    'utf16-code-units': 11,
    'code-points': 7,
    graphemes: 3
  };
  for (const [unit, max] of Object.entries(lengths)) {
    assert.equal(compareUnicode(text, text, { ...preserve, unit, max }).passed, true, unit);
    assert.match(compareUnicode(text, '', { ...preserve, unit, max: max - 1 }).detail, /exceeds/, unit);
  }
  assert.ok(unicodeRuntimeVersions().unicode);
  assert.ok(unicodeRuntimeVersions().icu);
});

test('truncation preserves configured boundaries and notices reference drift', () => {
  const byteBound = { ...preserve, unit: 'utf8-bytes', max: 5, input: '𠮷甲' };
  assert.equal(compareUnicode('𠮷', '𠮷', byteBound).passed, true);
  assert.equal(compareUnicode('𠮷甲', '𠮷', byteBound).passed, false);
  const unitBound = { ...preserve, unit: 'utf16-code-units', max: 1, input: '𠮷A' };
  assert.equal(compareUnicode('', '', unitBound).passed, true);
  assert.equal(compareUnicode('\ud842', '', unitBound).passed, false);
  const markBound = { ...preserve, unit: 'code-points', max: 2, boundary: 'graphemes', input: 'Ae\u0301C' };
  assert.equal(compareUnicode('A', 'A', markBound).passed, true);
  assert.equal(compareUnicode('Ae', 'A', markBound).passed, false);

  const graphemeBound = { ...preserve, unit: 'graphemes', max: 2, input: '甲👩🏽‍💻乙' };
  assert.equal(compareUnicode('甲👩🏽‍💻', '甲👩🏽‍💻', graphemeBound).passed, true);
  assert.equal(compareUnicode('甲👩🏽', '甲👩🏽‍💻', graphemeBound).passed, false);
  assert.equal(compareUnicode('甲👩🏽‍💻', '甲', graphemeBound).outcome, 'needs_review');
});

test('search and deduplication contracts compare actual record identity', () => {
  const unordered = { kind: 'record-ids' };
  assert.equal(compareUnicode(['t-2', 1], [1, 't-2'], unordered).passed, true);
  assert.equal(compareUnicode(['1', 't-2'], [1, 't-2'], unordered).passed, false);
  assert.equal(compareUnicode(['t-2', 't-2'], ['t-2'], unordered).passed, false);
  assert.equal(compareUnicode(['t-2', 1], [1, 't-2'], { ...unordered, ordered: true }).passed, false);
  assert.throws(() => validateUnicodeContract(unordered, ['t-1', 't-1']), /unique/);
});

test('reference policy mismatch needs review and cannot satisfy a value contract', () => {
  const contract = { kind: 'reference', version: 'fixture-1' };
  assert.equal(compareUnicode({ version: 'fixture-1', value: { country: 'HK' } }, { country: 'HK' }, contract).passed, true);
  assert.equal(compareUnicode({ version: 'fixture-1', value: 'unexpected' }, 'expected', contract).passed, false);
  const drift = compareUnicode({ version: 'fixture-2', value: 'expected' }, 'expected', contract);
  assert.equal(drift.passed, false);
  assert.equal(drift.outcome, 'needs_review');
  assert.match(drift.detail, /fixture-1.*fixture-2/);
  assert.equal(compareUnicode(null, 'expected', contract).passed, false);
});

test('invalid Unicode policies produce configuration errors', () => {
  assert.throws(() => validateUnicodeContract({ kind: 'text' }, 'test'), /requires normalization/);
  assert.throws(() => validateUnicodeContract({ ...preserve, unit: 'graphemes' }, 'test'), /requires a unit/);
  assert.throws(() => validateUnicodeContract({ ...preserve, unit: 'bytes', max: 4 }, 'test'), /requires a unit/);
  assert.throws(() => validateUnicodeContract({ ...preserve, max: 0, unit: 'utf8-bytes' }, 'test'), /exceeds/);
  assert.throws(() => validateUnicodeContract({ ...preserve, input: 'test' }, 'test'), /requires well-formed input/);
  assert.throws(() => validateUnicodeContract({ ...preserve, boundary: 'graphemes' }, 'test'), /requires truncation/);
  assert.throws(() => validateUnicodeContract({ ...preserve, unsupported: true }, 'test'), /Unknown/);
});
