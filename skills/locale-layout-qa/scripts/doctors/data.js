const KINDS = new Set(['decimal', 'money', 'percentage', 'quantity', 'calendarDate', 'instant', 'zonedDateTime']);
const NUMERIC = new Set(['decimal', 'money', 'percentage', 'quantity']);
const ROUNDING = new Set(['reject', 'halfExpand', 'halfEven', 'trunc', 'ceil', 'floor']);
const DISAMBIGUATION = new Set(['earlier', 'later', 'compatible', 'reject']);
const DECIMAL = /^(?<sign>-?)(?<integer>\d+)(?:\.(?<fraction>\d+))?$/;
const CALENDAR = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/;
const INSTANT = /^(?<local>.+)(?<offset>Z|[+-]\d{2}:\d{2})$/;
const CANONICAL = { decimalSeparator: '.', groupSeparators: [], grouping: [3], allowPlus: false, trim: false };
const MAX_DIGITS = 256;
const NANOS_PER_SECOND = 1_000_000_000n;

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object.`);
}

function knownFields(value, fields, label) {
  record(value, label);
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) throw new Error(`Unknown ${label} field "${key}".`);
  }
}

function nonempty(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  return value;
}

function groupingSizes(grouping) {
  if (!Array.isArray(grouping) || grouping.length < 1 || grouping.length > 2 ||
      grouping.some((size) => !Number.isInteger(size) || size < 1 || size > 9)) {
    throw new Error('data.format.grouping must have one or two integers from 1 to 9, counted from the right.');
  }
}

function validateFormat(format) {
  knownFields(format, Object.keys(CANONICAL), 'data.format');
  const { decimalSeparator, groupSeparators, grouping, allowPlus, trim } = { ...CANONICAL, ...format };
  const isSeparator = (value) => typeof value === 'string' && Array.from(value).length === 1 && !/[0-9\-+\r\n\t]/.test(value);
  if (!isSeparator(decimalSeparator) || /\s/.test(decimalSeparator)) throw new Error('data.format.decimalSeparator must be one non-whitespace separator.');
  if (!Array.isArray(groupSeparators) || new Set(groupSeparators).size !== groupSeparators.length ||
      groupSeparators.some((separator) => !isSeparator(separator) || separator === decimalSeparator)) {
    throw new Error('data.format.groupSeparators must contain distinct separators other than decimalSeparator.');
  }
  groupingSizes(grouping);
  if ([allowPlus, trim].some((value) => typeof value !== 'boolean')) throw new Error('data.format.allowPlus and trim must be booleans.');
}

function parseDecimal(input, format = CANONICAL) {
  if (typeof input !== 'string' || input.length > MAX_DIGITS * 3) {
    throw new Error('Expected a decimal string rather than a JSON number or oversize value.');
  }
  const { decimalSeparator, groupSeparators, grouping, allowPlus, trim } = { ...CANONICAL, ...format };
  let text = trim ? input.trim() : input;
  if (allowPlus && text.startsWith('+')) {
    text = text.slice(1);
    if (text.startsWith('-')) throw new Error('Invalid consecutive signs.');
  }
  const isNegative = text.startsWith('-');
  if (isNegative) text = text.slice(1);
  const parts = text.split(decimalSeparator);
  if (parts.length > 2) throw new Error('More than one decimal separator.');
  let [integer, fraction] = parts;
  const separators = groupSeparators.filter((separator) => integer.includes(separator));
  if (separators.length > 1) throw new Error('Mixed grouping separators.');
  if (separators.length) {
    const groups = integer.split(separators[0]).reverse();
    const [primary, secondary = primary] = grouping;
    if (groups.some((part, index) => !/^\d+$/.test(part) || (
      index === groups.length - 1 ? part.length > secondary : part.length !== (index === 0 ? primary : secondary)
    ))) throw new Error('Invalid grouping positions.');
    integer = groups.reverse().join('');
  }
  const normalized = (isNegative ? '-' : '') + integer + (parts.length === 2 ? '.' + fraction : '');
  const match = DECIMAL.exec(normalized);
  if (!match || integer.length + (fraction?.length ?? 0) > MAX_DIGITS) throw new Error('Invalid decimal syntax or more than 256 digits.');
  fraction ??= '';
  return { units: BigInt(integer + fraction) * (isNegative ? -1n : 1n), scale: fraction.length };
}

function power10(exponent) {
  return 10n ** BigInt(exponent);
}

function equalDecimal(a, b) {
  const scale = Math.max(a.scale, b.scale);
  return a.units * power10(scale - a.scale) === b.units * power10(scale - b.scale);
}

function multiply(a, b) {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}

function round(decimal, scale, mode) {
  if (scale === undefined || decimal.scale <= scale || mode === 'reject') return decimal;
  const divisor = power10(decimal.scale - scale);
  const whole = decimal.units / divisor;
  const remainder = decimal.units % divisor;
  const sign = decimal.units < 0n ? -1n : 1n;
  const absRemainder = remainder * sign;
  const tie = absRemainder * 2n === divisor;
  const increment =
    (mode === 'floor' && remainder < 0n) ||
    (mode === 'ceil' && remainder > 0n) ||
    ((mode === 'halfExpand' || mode === 'halfEven') && (
      absRemainder * 2n > divisor || (tie && (mode === 'halfExpand' || whole % 2n !== 0n))
    ));
  return { units: whole + (increment ? sign : 0n), scale };
}

function calendarMilliseconds(date) {
  const match = typeof date === 'string' && CALENDAR.exec(date);
  if (!match) throw new Error('Expected a Gregorian calendar date in YYYY-MM-DD form.');
  const [year, month, day] = match.slice(1).map(Number);
  const reference = new Date(0);
  reference.setUTCFullYear(year, month - 1, day);
  if (reference.getUTCFullYear() !== year || reference.getUTCMonth() !== month - 1 || reference.getUTCDate() !== day) {
    throw new Error('Invalid Gregorian calendar date.');
  }
  return reference.getTime();
}

function localNanoseconds(value) {
  const match = typeof value === 'string' && LOCAL.exec(value);
  if (!match) throw new Error('Expected YYYY-MM-DDTHH:mm:ss with optional fraction.');
  const [, date, hour, minute, second, fraction = ''] = match;
  if (+hour > 23 || +minute > 59 || +second > 59) throw new Error('Invalid time fields (leap seconds are unsupported).');
  const seconds = BigInt(calendarMilliseconds(date) / 1000 + +hour * 3600 + +minute * 60 + +second);
  return seconds * NANOS_PER_SECOND + BigInt(fraction.padEnd(9, '0'));
}

function instantNanoseconds(value) {
  const match = typeof value === 'string' && INSTANT.exec(value);
  if (!match) throw new Error('An instant requires Z or an explicit ±HH:mm offset.');
  const { local, offset } = match.groups;
  let minutes = 0;
  if (offset !== 'Z') {
    const hours = Number(offset.slice(1, 3));
    const remainder = Number(offset.slice(4, 6));
    if (hours > 23 || remainder > 59 || offset === '-00:00') throw new Error('Invalid or unknown UTC offset.');
    minutes = (hours * 60 + remainder) * (offset[0] === '-' ? -1 : 1);
  }
  return localNanoseconds(local) - BigInt(minutes * 60) * NANOS_PER_SECOND;
}

function parseZoned(value, disambiguation) {
  knownFields(value, ['local', 'timeZone', 'instant', 'rejected'], 'zoned value');
  const timeZone = nonempty(value.timeZone, 'timeZone');
  if (/^[+-]/.test(timeZone)) throw new Error('Use a named time zone (for example Asia/Kathmandu or UTC).');
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new Error('Unknown IANA time-zone identifier in this runtime.');
  }
  const local = localNanoseconds(value.local);
  if (value.rejected === true) {
    if (disambiguation !== 'reject' || value.instant !== undefined) {
      throw new Error('A rejected zoned time requires reject disambiguation and no instant.');
    }
    return { local, timeZone, rejected: true };
  }
  if (value.rejected !== undefined && value.rejected !== false) throw new Error('Invalid rejected field.');
  return { local, timeZone, instant: instantNanoseconds(value.instant), rejected: false };
}

function numericValue(raw, contract, format) {
  if (contract.kind === 'money') {
    record(raw, 'money value');
    if (typeof raw.currency !== 'string' || !/^[A-Z]{3}$/.test(raw.currency)) throw new Error('Money requires a three-letter uppercase currency code.');
    return { decimal: parseDecimal(raw.amount, format), discriminator: raw.currency };
  }
  if (contract.kind === 'quantity') {
    record(raw, 'quantity value');
    return { decimal: parseDecimal(raw.value, format), discriminator: nonempty(raw.unit, 'unit') };
  }
  return { decimal: parseDecimal(raw, format) };
}

function invalidShape(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'invalid'));
}

function absent(value, contract) {
  return value === null || (value === '' && contract.empty === 'null');
}

export function validateDataContract(contract, expected) {
  record(contract, 'data contract');
  if (!KINDS.has(contract.kind)) throw new Error('Unknown data contract kind.');
  const fields = ['kind', 'allowNull', 'empty'];
  if (NUMERIC.has(contract.kind)) fields.push('format', 'storagePrecision', 'displayPrecision', 'rounding', 'invalid');
  if (contract.kind === 'percentage') fields.push('actualScale');
  if (contract.kind === 'quantity') fields.push('unitConversions');
  if (contract.kind === 'zonedDateTime') fields.push('disambiguation');
  knownFields(contract, fields, 'data contract');

  if ('allowNull' in contract && typeof contract.allowNull !== 'boolean') throw new Error('data.allowNull must be a boolean.');
  if (!(contract.empty === undefined || ['reject', 'null'].includes(contract.empty))) throw new Error('data.empty must be reject or null.');
  if (contract.empty === 'null' && !contract.allowNull) throw new Error('data.empty=null requires allowNull=true.');
  if (contract.format !== undefined) validateFormat(contract.format);
  const scales = [contract.storagePrecision, contract.displayPrecision].filter((precision) => precision !== undefined);
  if (scales.length > 1 || scales.some((precision) => !Number.isInteger(precision) || precision < 0 || precision > 100)) {
    throw new Error('Specify at most one of storagePrecision or displayPrecision, an integer from 0 to 100.');
  }
  if (contract.rounding !== undefined && (!ROUNDING.has(contract.rounding) || scales.length === 0)) {
    throw new Error('data.rounding needs a supported rounding rule and a declared precision.');
  }
  if (contract.invalid !== undefined && !['reject', 'preserve'].includes(contract.invalid)) {
    throw new Error('data.invalid must be reject or preserve.');
  }
  if (contract.kind === 'percentage' && !['ratio', 'percent'].includes(contract.actualScale)) {
    throw new Error('Percentage requires actualScale ratio or percent. Its expected value is a canonical ratio.');
  }
  if (contract.unitConversions !== undefined) {
    record(contract.unitConversions, 'data.unitConversions');
    for (const [unit, factor] of Object.entries(contract.unitConversions)) {
      if (!unit.trim() || parseDecimal(factor).units <= 0n) throw new Error('Unit conversions require a unit and positive decimal factor.');
    }
    if (contract.rounding && contract.rounding !== 'reject') {
      throw new Error('For converted quantities, supply the expected canonical value after rounding.');
    }
  }
  if (contract.kind === 'zonedDateTime' && !DISAMBIGUATION.has(contract.disambiguation)) {
    throw new Error('A zonedDateTime contract requires earlier, later, compatible or reject disambiguation.');
  }

  if (expected === null) {
    if (!contract.allowNull) throw new Error('A null expected value requires allowNull=true.');
    return;
  }
  if (invalidShape(expected)) {
    knownFields(expected, ['invalid'], 'preserved invalid value');
    if (contract.invalid !== 'preserve' || !NUMERIC.has(contract.kind) || typeof expected.invalid !== 'string' || absent(expected.invalid, contract)) {
      throw new Error('An invalid expected value requires a numeric contract with invalid=preserve and a raw invalid string.');
    }
    let parses = false;
    try {
      parseDecimal(expected.invalid, contract.format);
      parses = true;
    } catch {
      // The declared input must actually be invalid under this format.
    }
    if (parses) throw new Error('A preserved invalid value must not parse as a decimal under the configured format.');
    return;
  }
  if (NUMERIC.has(contract.kind)) numericValue(expected, contract);
  else if (contract.kind === 'calendarDate') calendarMilliseconds(expected);
  else if (contract.kind === 'instant') instantNanoseconds(expected);
  else parseZoned(expected, contract.disambiguation);
}

function compareNumeric(actual, expected, contract) {
  const actualValue = numericValue(actual, contract, contract.format);
  const expectedValue = numericValue(expected, contract);
  const storage = contract.storagePrecision;
  const display = contract.displayPrecision;
  let canonical = actualValue.decimal;
  if ((storage !== undefined && canonical.scale > storage) || (display !== undefined && canonical.scale !== display)) {
    return { passed: false, detail: 'The observed value has a different number of fraction digits than the precision contract allows.' };
  }
  let targetScale = storage ?? display;
  if (contract.kind === 'percentage' && contract.actualScale === 'percent') {
    canonical = multiply(canonical, { units: 1n, scale: 2 });
    if (targetScale !== undefined) targetScale += 2;
  }
  if (actualValue.discriminator !== expectedValue.discriminator) {
    if (contract.kind === 'money') return { passed: false, detail: 'The observed currency differs from the expected currency.' };
    const conversions = contract.unitConversions;
    if (!conversions || !Object.hasOwn(conversions, actualValue.discriminator)) {
      return { passed: false, detail: 'The observed unit has no configured conversion to the expected unit.' };
    }
    canonical = multiply(canonical, parseDecimal(conversions[actualValue.discriminator]));
  }
  return {
    passed: equalDecimal(canonical, round(expectedValue.decimal, targetScale, contract.rounding ?? 'reject')),
    detail: 'Compared exact base-10 values using the declared format, precision and unit or scale rules.'
  };
}

export function compareData(actual, expected, contract) {
  validateDataContract(contract, expected);
  if (expected === null || absent(actual, contract)) return {
    passed: expected === null && absent(actual, contract),
    detail: 'Compared the observed null or empty value under the declared policy.'
  };
  if (invalidShape(expected)) return { passed: actual === expected.invalid, detail: 'Compared the explicitly preserved invalid string.' };
  try {
    if (NUMERIC.has(contract.kind)) return compareNumeric(actual, expected, contract);
    if (contract.kind === 'calendarDate') return {
      passed: calendarMilliseconds(actual) === calendarMilliseconds(expected),
      detail: 'Compared the Gregorian date without attaching a local time-zone offset.'
    };
    if (contract.kind === 'instant') return {
      passed: instantNanoseconds(actual) === instantNanoseconds(expected),
      detail: 'Compared epoch nanoseconds after resolving the explicit ISO offsets.'
    };
    const observed = parseZoned(actual, contract.disambiguation);
    const target = parseZoned(expected, contract.disambiguation);
    return {
      passed: observed.local === target.local && observed.timeZone === target.timeZone &&
        observed.rejected === target.rejected && observed.instant === target.instant,
      detail: `Compared the local time, IANA zone and configured reference instant or rejection (disambiguation: ${contract.disambiguation}).`
    };
  } catch (error) {
    return { passed: false, detail: `The observed value does not meet the contract. ${error.message}` };
  }
}
