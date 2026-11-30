const params = new URLSearchParams(location.search);
const fixture = params.get('case');
const broken = params.get('variant') === 'broken';
const runId = params.get('run') || crypto.randomUUID();
const endpoint = `/casebook-api/${encodeURIComponent(runId)}`;
const field = document.querySelector('#value');
const editor = document.querySelector('#editor');
const language = document.querySelector('#language');
const currency = document.querySelector('#currency');
const unit = document.querySelector('#unit');
const status = document.querySelector('#status');
const validation = document.querySelector('#validation');
const save = document.querySelector('#save');

const initial = {
  'localized-money': { title: 'Localized money editing', language: 'fr', market: 'FR', value: { amount: '1234.50', currency: 'EUR' } },
  'focus-blur-precision': { title: 'Precision when leaving an unchanged field', value: '1.23456' },
  'percentage-scale': { title: 'Percentage display and saved ratio', language: 'fr', value: '0.25' },
  'quantity-units': { title: 'Quantity in centimetres and metres', value: { value: '125', unit: 'cm' } },
  'calendar-leap-day': { title: 'Calendar date in a leap year', zone: 'Pacific/Kiritimati', value: '2024-02-28' },
  'instant-offset': { title: 'Same instant in a quarter-hour-offset zone', zone: 'Asia/Kathmandu', value: '2024-02-29T18:00:00Z' },
  'dst-gap': {
    title: 'Nonexistent local time at a spring transition', zone: 'America/New_York',
    value: { local: '2024-03-10T01:30:00', timeZone: 'America/New_York', instant: '2024-03-10T06:30:00Z' }
  },
  'dst-fold': {
    title: 'Repeated local time at an autumn transition', zone: 'America/New_York',
    value: { local: '2024-11-03T02:30:00', timeZone: 'America/New_York', instant: '2024-11-03T07:30:00Z' }
  }
};
const settings = initial[fixture];
if (!settings) throw new Error('Unknown Locale Data Doctor fixture.');
document.getElementById('scenario').textContent = settings.title + (broken ? ' · Faulty example' : ' · Corrected example');
const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
document.getElementById('environment').textContent = `Browser time zone ${browserZone}. App time zone ${settings.zone ?? 'UTC'}.`;
if (fixture === 'calendar-leap-day') field.type = 'date';
if (fixture === 'localized-money') [currency, document.querySelector('#currency-label')].forEach((node) => { node.hidden = false; });
if (fixture === 'quantity-units') [unit, document.querySelector('#unit-label')].forEach((node) => { node.hidden = false; });

const strings = {
  en: ['Interface language', 'Value', 'Currency', 'Save record'],
  fr: ['Langue de l’interface', 'Valeur', 'Devise', 'Enregistrer'],
  de: ['Sprache der Oberfläche', 'Wert', 'Währung', 'Speichern']
};
let record = { value: settings.value, language: settings.language ?? 'en' };

function moneyText(amount, lang) {
  const group = lang === 'fr' ? '\u202f' : lang === 'de' ? '.' : ',';
  const decimal = lang === 'en' ? '.' : ',';
  const [integer, fraction] = amount.split('.');
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, group) + decimal + fraction;
}

function render() {
  language.value = record.language;
  document.documentElement.lang = record.language;
  document.querySelector('#language-label').textContent = strings[record.language][0];
  document.querySelector('#value-label').textContent = strings[record.language][1] + (fixture === 'percentage-scale' ? ' (%)' : '');
  document.querySelector('#currency-label').textContent = strings[record.language][2];
  save.textContent = strings[record.language][3];
  const { value } = record;
  switch (fixture) {
    case 'localized-money':
      currency.value = value.currency;
      field.value = moneyText(value.amount, record.language);
      break;
    case 'focus-blur-precision':
      field.value = Number(value).toFixed(3);
      break;
    case 'percentage-scale':
      field.value = (Number(value) * 100).toFixed(2).replace('.', ',');
      break;
    case 'quantity-units':
      unit.value = value.unit;
      field.value = value.value;
      break;
    case 'instant-offset': {
      const shifted = new Date(Date.parse(value) + 345 * 60_000).toISOString().slice(0, 19);
      field.value = shifted + '+05:45';
      break;
    }
    case 'dst-gap':
    case 'dst-fold':
      field.value = value.local;
      break;
    default:
      field.value = value;
  }
}

language.addEventListener('change', () => {
  record.language = language.value;
  render();
});

if (fixture === 'focus-blur-precision') {
  let edited = false;
  field.addEventListener('focus', () => {
    edited = false;
    if (!broken) field.value = record.value;
  });
  field.addEventListener('input', () => { edited = true; });
  field.addEventListener('blur', () => {
    if (broken || edited) record.value = field.value;
    render();
  });
}

if (fixture === 'quantity-units') {
  unit.addEventListener('change', () => {
    let value = field.value;
    if (!broken && unit.value !== record.value.unit) {
      const factor = unit.value === 'm' ? 0.01 : 100;
      value = String(Number(value) * factor);
    }
    record.value = { value, unit: unit.value };
    render();
  });
}

function nextValue() {
  const raw = field.value;
  switch (fixture) {
    case 'localized-money': {
      if (broken) return { amount: Number.parseFloat(raw).toFixed(2), currency: currency.value };
      const normalized = record.language === 'fr' ? raw.replace(/[\u00a0\u202f ]/g, '').replace(',', '.') :
        record.language === 'de' ? raw.replaceAll('.', '').replace(',', '.') : raw.replaceAll(',', '');
      return { amount: normalized, currency: currency.value };
    }
    case 'focus-blur-precision':
      return record.value;
    case 'percentage-scale': {
      const normalized = raw.replace(',', '.');
      return broken ? normalized : (Number(normalized) / 100).toFixed(4);
    }
    case 'quantity-units':
      return { value: raw, unit: unit.value };
    case 'calendar-leap-day': {
      if (!broken) return raw;
      const date = new Date(raw + 'T00:00:00Z');
      return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    }
    case 'instant-offset':
      return new Date(broken ? raw.replace(/[+-]\d{2}:\d{2}$/, 'Z') : raw).toISOString();
    case 'dst-gap':
    case 'dst-fold': {
      const springGap = raw.startsWith('2024-03-10T02:');
      const repeated = raw.startsWith('2024-11-03T01:');
      if (springGap && !broken) return null;
      const offset = repeated && broken ? '-04:00' : '-05:00';
      return { local: raw, timeZone: settings.zone, instant: new Date(raw + offset).toISOString() };
    }
    default:
      return raw;
  }
}

// A real local API backs the fixture. Reload discards this page's in-memory state.
async function start() {
  const response = await fetch(endpoint, { cache: 'no-store' });
  if (response.ok) record = await response.json();
  else if (response.status !== 404) throw new Error('Could not read the local test record.');
  render();
  status.textContent = 'Ready';
  save.disabled = false;
}

editor.addEventListener('submit', async (event) => {
  event.preventDefault();
  save.disabled = true;
  status.textContent = 'Saving';
  validation.textContent = '';
  try {
    const value = nextValue();
    if (value === null) {
      validation.textContent = 'This local time does not exist';
    } else {
      const outgoing = { ...record, value };
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(outgoing)
      });
      if (!response.ok) throw new Error('Could not write the local test record.');
      record = outgoing;
      render();
      validation.textContent = 'Record saved';
    }
    status.textContent = 'Processed';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    save.disabled = false;
  }
});

start().catch((error) => { status.textContent = error.message; });
