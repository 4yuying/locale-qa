const path = '/casebook-api/{runId}';
const cleanup = [{ op: 'request', method: 'DELETE', path }];
const status = (expected) => ({ op: 'wait', selector: '#status', read: 'text', expected });
const ready = status('Ready');
const reload = [{ op: 'reload' }, ready];
const save = (name) => [
  { op: 'click', selector: '#save', ...(name && { capture: { method: 'PUT', path, name } }) },
  status('Processed')
];
const fill = (value) => ({ op: 'fill', selector: '#value', value });
const dom = (expected, contract, selector = '#value') => ({
  op: 'assert', source: 'dom', selector, read: 'value', expected, ...(contract && { contract })
});
const text = (expected, selector) => ({ op: 'assert', source: 'dom', selector, read: 'text', expected });
const request = (name, expected, contract) => ({
  op: 'assert', source: 'request', name, field: ['value'], expected, contract
});
const api = (expected, contract) => ({ op: 'assert', source: 'api', path, field: ['value'], expected, contract });
const decimal = { kind: 'decimal' };
const money = { kind: 'money', storagePrecision: 2 };
const localizedFrench = {
  ...decimal, displayPrecision: 2,
  format: { decimalSeparator: ',', groupSeparators: ['\u0020', '\u00a0', '\u202f'] }
};
const localizedGerman = {
  ...decimal, displayPrecision: 2,
  format: { decimalSeparator: ',', groupSeparators: ['.'] }
};
const ratio = { kind: 'percentage', actualScale: 'ratio', storagePrecision: 4 };
const percent = { kind: 'percentage', actualScale: 'percent', displayPrecision: 2, format: { decimalSeparator: ',' } };
const quantity = { kind: 'quantity' };
const calendar = { kind: 'calendarDate' };
const instant = { kind: 'instant' };
const zoned = (disambiguation) => ({ kind: 'zonedDateTime', disambiguation });
const newYork = 'America/New_York';
const gapBaseline = { local: '2024-03-10T01:30:00', timeZone: newYork, instant: '2024-03-10T06:30:00Z' };
const foldLater = { local: '2024-11-03T01:30:00', timeZone: newYork, instant: '2024-11-03T06:30:00Z' };
const ISO_BOUNDARY = '2024-02-29T18:25:00Z';
const FIXTURE_VERSION = '1';
const FIXTURE_DATA = { fixtures: FIXTURE_VERSION, license: 'MIT', localeSamples: 'authored literal samples v1' };

const definitions = [
  {
    id: 'localized-money',
    title: 'Localized money survives editing and language switching',
    impact: 'A localized amount can save with the wrong magnitude when the editor interprets a different decimal separator.',
    origin: {
      type: 'inspired_by',
      url: 'https://github.com/twentyhq/twenty/issues/18355',
      note: 'Original issue closed as completed via #18469. This authored fixture exercises a related save path, not the original application.'
    },
    environment: { uiLanguage: 'fr', browserLocale: 'fr-FR', market: 'FR', currency: 'EUR' },
    steps: [
      ready,
      dom('1234.50', localizedFrench),
      fill('-1\u00a0234,56'),
      ...save('french'),
      request('french', { amount: '-1234.56', currency: 'EUR' }, money),
      api({ amount: '-1234.56', currency: 'EUR' }, money),
      ...reload,
      dom('-1234.56', localizedFrench),
      { op: 'select', selector: '#language', value: 'de' },
      { op: 'assert', source: 'dom', selector: 'html', read: 'attr', attribute: 'lang', expected: 'de' },
      dom('-1234.56', localizedGerman),
      dom('EUR', null, '#currency'),
      fill('1.234,57'),
      ...save('german'),
      request('german', { amount: '1234.57', currency: 'EUR' }, money),
      api({ amount: '1234.57', currency: 'EUR' }, money),
      ...reload,
      dom('1234.57', localizedGerman)
    ]
  },
  {
    id: 'focus-blur-precision',
    title: 'Focusing and leaving an unchanged amount preserves stored precision',
    impact: 'Reviewing a field can silently replace the stored fifth decimal place with the rounded display.',
    origin: {
      type: 'inspired_by',
      url: 'https://github.com/mui/base-ui/issues/1817',
      note: 'Original issue closed as completed via #1905. This fixture models one related focus and blur scenario.'
    },
    environment: { uiLanguage: 'en', browserLocale: 'en-US' },
    steps: [
      ready,
      dom('1.23456', { ...decimal, displayPrecision: 3, rounding: 'halfEven' }),
      { op: 'focus', selector: '#value' },
      { op: 'blur', selector: '#value' },
      ...save('unchanged'),
      request('unchanged', '1.23456', { ...decimal, storagePrecision: 5 }),
      api('1.23456', { ...decimal, storagePrecision: 5 }),
      ...reload,
      dom('1.23456', { ...decimal, displayPrecision: 3, rounding: 'halfEven' })
    ]
  },
  {
    id: 'percentage-scale',
    title: 'A displayed percentage saves as the declared ratio',
    impact: 'An application can store a discount one hundred times larger than the amount shown.',
    origin: {
      type: 'standard',
      url: 'https://www.unicode.org/reports/tr35/tr35-79/tr35-numbers.html',
      note: 'CLDR 49 number pattern semantics. This fixture pins the app-specific ratio contract and literal French formats.'
    },
    versions: { ...FIXTURE_DATA, reference: 'UTS #35 Part 3, CLDR 49' },
    environment: { uiLanguage: 'fr', browserLocale: 'fr-FR', market: 'FR' },
    steps: [
      ready, dom('0.25', percent), fill('12,75'), ...save('ratio'),
      request('ratio', '0.1275', ratio), api('0.1275', ratio),
      ...reload, dom('0.1275', percent)
    ]
  },
  {
    id: 'quantity-units',
    title: 'Changing units preserves the physical quantity',
    impact: 'Changing centimetres to metres can make an unchanged length one hundred times larger.',
    origin: { type: 'synthetic', note: 'Authored conversion fixture. The case declares 100 centimetres per metre.' },
    environment: { uiLanguage: 'en', browserLocale: 'en-GB' },
    steps: [
      ready, dom('125', decimal), { op: 'select', selector: '#unit', value: 'm' },
      ...save('metres'),
      request('metres', { value: '125', unit: 'cm' }, { ...quantity, unitConversions: { m: '100' } }),
      api({ value: '1.25', unit: 'm' }, quantity),
      ...reload, dom('1.25', decimal), dom('m', null, '#unit')
    ]
  },
  {
    id: 'calendar-leap-day',
    title: 'A leap-day calendar date survives time-zone differences',
    impact: 'A date-only field can store the previous day when treated as midnight in a different time zone.',
    origin: {
      type: 'inspired_by',
      url: 'https://github.com/Hacker0x01/react-datepicker/issues/6193',
      note: 'Original issue closed as completed via #6206. This related calendar fixture uses a separate leap-day example.'
    },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', browserTimeZone: 'America/Los_Angeles', appTimeZone: 'Pacific/Kiritimati' },
    steps: [
      ready,
      text('Browser time zone America/Los_Angeles. App time zone Pacific/Kiritimati.', '#environment'),
      fill('2024-02-29'), ...save('date'),
      request('date', '2024-02-29', calendar), api('2024-02-29', calendar),
      ...reload, dom('2024-02-29', calendar)
    ]
  },
  {
    id: 'instant-offset',
    title: 'A quarter-hour offset near midnight represents the same instant',
    impact: 'Discarding a +05:45 offset can shift the scheduled instant across the UTC date boundary.',
    origin: {
      type: 'standard',
      url: 'https://www.rfc-editor.org/rfc/rfc3339#section-4.2',
      note: 'UTC offset semantics, with fixed expected UTC rollover from a non-hour offset.'
    },
    environment: { uiLanguage: 'en', browserLocale: 'en-GB', browserTimeZone: 'UTC', appTimeZone: 'Asia/Kathmandu' },
    steps: [
      ready, fill('2024-03-01T00:10:00+05:45'), ...save('instant'),
      request('instant', ISO_BOUNDARY, instant), api(ISO_BOUNDARY, instant),
      ...reload, dom(ISO_BOUNDARY, instant)
    ]
  },
  {
    id: 'dst-gap',
    title: 'Rejecting a spring-forward gap leaves the persisted appointment unchanged',
    impact: 'A nonexistent local time can be accepted and overwrite a valid appointment when the contract requires rejection.',
    origin: {
      type: 'standard',
      url: 'https://tc39.es/proposal-temporal/docs/zoneddatetime.html',
      note: 'Fixed 2024 New York spring transition. Explicit reject policy and pre-existing reference record.'
    },
    versions: { ...FIXTURE_DATA, reference: 'America/New_York 2024 spring transition, Temporal reject policy' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', browserTimeZone: 'UTC', appTimeZone: newYork },
    steps: [
      ready, { op: 'request', method: 'PUT', path, body: { language: 'en', value: gapBaseline } },
      ...reload, fill('2024-03-10T02:30:00'), ...save(),
      text('This local time does not exist', '#validation'),
      api(gapBaseline, zoned('reject')), ...reload, dom(gapBaseline.local)
    ]
  },
  {
    id: 'dst-fold',
    title: 'A repeated wall time resolves to the configured later instant',
    impact: 'A duplicated fall-back time can save an appointment one hour earlier than the agreed choice.',
    origin: {
      type: 'standard',
      url: 'https://tc39.es/proposal-temporal/docs/zoneddatetime.html',
      note: 'Fixed 2024 New York fall transition with two different offsets. The expected instant comes from the later occurrence.'
    },
    versions: { ...FIXTURE_DATA, reference: 'America/New_York 2024 fall transition, Temporal later policy' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', browserTimeZone: 'UTC', appTimeZone: newYork },
    steps: [
      ready, fill('2024-11-03T01:30:00'), ...save('fold'),
      request('fold', foldLater, zoned('later')), api(foldLater, zoned('later')),
      ...reload, dom(foldLater.local)
    ]
  }
];

export const cases = definitions.map((definition) => ({
  versions: FIXTURE_DATA,
  ...definition,
  route: `/casebook-data.html?case=${definition.id}&variant={variant}&run={runId}`,
  cleanup
}));
