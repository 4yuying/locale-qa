import test from 'node:test';
import assert from 'node:assert/strict';
import { compareData, validateDataContract } from './doctors/data.js';

const decimal = { kind: 'decimal' };
const instant = { kind: 'instant' };
const calendar = { kind: 'calendarDate' };

test('decimal comparison is exact beyond safe integer and binary floating-point precision', () => {
  assert.equal(compareData('12345678901234567890.100', '12345678901234567890.1', decimal).passed, true);
  assert.equal(compareData('12345678901234567890.101', '12345678901234567890.1', decimal).passed, false);
  assert.equal(compareData('0.30000000000000004', '0.3', decimal).passed, false);
  assert.equal(compareData(0.3, '0.3', decimal).passed, false);
  assert.equal(compareData('-0.000', '0', decimal).passed, true);
});

test('localized decimal syntax requires the declared separator and valid grouping', () => {
  const french = { ...decimal, format: { decimalSeparator: ',', groupSeparators: [' ', '\u00a0', '\u202f'] } };
  for (const separator of french.format.groupSeparators) {
    assert.equal(compareData(`-1${separator}234,50`, '-1234.5', french).passed, true);
  }
  assert.equal(compareData('1 234\u00a0567,50', '1234567.5', french).passed, false);
  assert.equal(compareData('12 34,50', '1234.5', french).passed, false);
  assert.equal(compareData('1.234,50', '1234.5', french).passed, false);
  const indian = { ...decimal, format: { groupSeparators: [','], grouping: [3, 2], allowPlus: true } };
  assert.equal(compareData('+12,34,567.50', '1234567.5', indian).passed, true);
  assert.equal(compareData('+-1.50', '-1.50', indian).passed, false);
});

test('display precision and rounding are independent of storage precision', () => {
  const display = { ...decimal, displayPrecision: 2, rounding: 'halfEven' };
  assert.equal(compareData('1.24', '1.235', display).passed, true);
  assert.equal(compareData('-1.24', '-1.245', display).passed, true);
  assert.equal(compareData('1.20', '1.204', display).passed, true);
  assert.equal(compareData('1.2', '1.204', display).passed, false);
  assert.equal(compareData('1.23456', '1.23456', { ...decimal, storagePrecision: 5 }).passed, true);
  assert.equal(compareData('1.235', '1.23456', { ...decimal, storagePrecision: 5 }).passed, false);
  assert.equal(compareData('-1.24', '-1.235', { ...decimal, storagePrecision: 2, rounding: 'halfExpand' }).passed, true);
  assert.equal(compareData('-1.23', '-1.239', { ...decimal, storagePrecision: 2, rounding: 'ceil' }).passed, true);
  assert.equal(compareData('-1.24', '-1.239', { ...decimal, storagePrecision: 2, rounding: 'floor' }).passed, true);
  assert.equal(compareData('-1.23', '-1.239', { ...decimal, storagePrecision: 2, rounding: 'trunc' }).passed, true);
});

test('money, percent and quantity compare the declared semantic units', () => {
  const money = { kind: 'money' };
  assert.equal(compareData({ amount: '12', currency: 'EUR' }, { amount: '12.00', currency: 'EUR' }, money).passed, true);
  assert.equal(compareData({ amount: '12', currency: 'USD' }, { amount: '12.00', currency: 'EUR' }, money).passed, false);
  const ratio = { kind: 'percentage', actualScale: 'ratio' };
  const percent = { kind: 'percentage', actualScale: 'percent', displayPrecision: 2, rounding: 'halfExpand' };
  assert.equal(compareData('12.50', '0.125', percent).passed, true);
  assert.equal(compareData('12.50', '0.125', ratio).passed, false);
  assert.equal(compareData('1.24', '0.01235', percent).passed, true);
  const quantity = { kind: 'quantity', unitConversions: { mm: '0.001' } };
  assert.equal(compareData({ value: '12', unit: 'mm' }, { value: '0.012', unit: 'm' }, quantity).passed, true);
  assert.equal(compareData({ value: '12', unit: 'cm' }, { value: '0.012', unit: 'm' }, quantity).passed, false);
});

test('null, empty and invalid values only pass according to the explicit policy', () => {
  assert.throws(() => validateDataContract(decimal, null), /allowNull/);
  assert.equal(compareData('', null, { ...decimal, allowNull: true, empty: 'null' }).passed, true);
  assert.equal(compareData('', null, { ...decimal, allowNull: true }).passed, false);
  assert.equal(compareData('1,2,3', { invalid: '1,2,3' }, { ...decimal, invalid: 'preserve' }).passed, true);
  assert.equal(compareData('', { invalid: '1,2,3' }, { ...decimal, invalid: 'preserve' }).passed, false);
  assert.throws(() => validateDataContract({ ...decimal, invalid: 'preserve' }, { invalid: '4' }), /must not parse/);
});

test('calendar values remain date-only and instant comparison accounts for offsets and submillisecond precision', () => {
  assert.equal(compareData('2024-02-29', '2024-02-29', calendar).passed, true);
  assert.equal(compareData('2024-02-28T23:00:00Z', '2024-02-29', calendar).passed, false);
  assert.throws(() => validateDataContract(calendar, '2023-02-29'), /Gregorian/);
  assert.equal(compareData('2024-03-01T00:10:00.000000009+05:45', '2024-02-29T18:25:00.000000009Z', instant).passed, true);
  assert.equal(compareData('2024-03-01T00:10:00.000000001+05:45', '2024-02-29T18:25:00.000000009Z', instant).passed, false);
  assert.equal(compareData('2024-02-29T18:25:00', '2024-02-29T18:25:00Z', instant).passed, false);
});

test('zoned values preserve the specified DST resolution, wall time, and named zone', () => {
  const contract = { kind: 'zonedDateTime', disambiguation: 'later' };
  const later = { local: '2024-11-03T01:30:00', timeZone: 'America/New_York', instant: '2024-11-03T06:30:00Z' };
  assert.equal(compareData({ ...later, instant: '2024-11-03T01:30:00-05:00' }, later, contract).passed, true);
  assert.equal(compareData({ ...later, instant: '2024-11-03T01:30:00-04:00' }, later, contract).passed, false);
  assert.equal(compareData({ ...later, timeZone: 'America/Toronto' }, later, contract).passed, false);
  const rejected = { local: '2024-03-10T02:30:00', timeZone: 'America/New_York', rejected: true };
  assert.throws(() => validateDataContract(contract, rejected), /reject disambiguation/);
  assert.equal(compareData(rejected, rejected, { ...contract, disambiguation: 'reject' }).passed, true);
});

test('misconfigured data contracts fail validation before running a browser', () => {
  assert.throws(() => validateDataContract({ kind: 'percentage' }, '0.5'), /actualScale/);
  assert.throws(() => validateDataContract({ ...decimal, displayPrecision: 2, storagePrecision: 2 }, '1'), /at most one/);
  assert.throws(() => validateDataContract({ ...decimal, format: { decimalSeparator: ',', groupSeparators: [','] } }, '1'), /distinct/);
  assert.throws(() => validateDataContract({ ...decimal, rounding: 'halfEven' }, '1'), /declared precision/);
  assert.throws(() => validateDataContract({ ...decimal, fallback: 'guess' }, '1'), /Unknown/);
});
