const params = new URLSearchParams(location.search);
const caseId = params.get('case');
const variant = params.get('variant');
const runId = params.get('run');
const broken = variant === 'broken';
const byId = (id) => document.getElementById(id);
const textOf = (id) => byId(id).value;
const update = (id, text) => { byId(id).textContent = text; };
const PHONE_VERSION = 'casebook-telephone-gb-1';
const ADDRESS_VERSION = 'casebook-address-us-hk-1';

const cases = {
  'raw-roundtrip': ['text', 'Keep mixed-script text exactly as submitted.'],
  'grapheme-limit': ['text', 'Limit a display label to two whole graphemes.'],
  'nfc-storage': ['text', 'Store a display label in NFC.'],
  'canonical-search': ['tag', 'Search by a canonically equivalent tag spelling.'],
  'canonical-duplicate': ['tag', 'Keep one tag when equivalent spellings are added.'],
  'one-part-name': ['name', 'Save a name with or without multiple parts.'],
  'international-phone': ['phone', 'Keep the same configured number in national and international formats.'],
  'address-country': ['address', 'Apply the selected address country’s field policy.']
};
if (!Object.hasOwn(cases, caseId) || !/^[a-z\d_-]{1,100}$/i.test(runId || '') || !['fixed', 'broken'].includes(variant)) {
  update('ready', 'Select a Casebook scenario or provide case, variant, and run parameters.');
} else {
  const [section, description] = cases[caseId];
  update('case-description', `${description} Fixture: ${broken ? 'intentionally faulty' : 'corrected'}.`);
  byId(`${section}-case`).hidden = false;
  await initialize();
}

async function initialize() {
  let record;
  try {
    record = await loadRecord();
  } catch {
    update('ready', 'Could not load the case record');
    return;
  }
  if (record) {
    byId('text').value = record.text ?? '';
    byId('display-name').value = record.displayName ?? '';
    byId('phone').value = record.phone?.value ?? '';
    byId('country').value = record.address?.value?.country ?? 'US';
    byId('line-one').value = record.address?.value?.lineOne ?? '';
    byId('postal').value = record.address?.value?.postal ?? '';
  }

  const tags = record?.tags || [];
  let tagAttempts = 0;
  update('saved-tag-count', tags.length);
  updateAddressPolicy();

  listen('text-form', async () => {
    const value = textOf('text');
    if (caseId === 'grapheme-limit') {
      const clipped = broken
        ? value.slice(0, 3)
        : Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(value),
          (item) => item.segment).slice(0, 2).join('');
      await saveRecord({ text: clipped });
      return;
    }
    if (caseId === 'nfc-storage') {
      await saveRecord({ text: broken ? value : value.normalize('NFC') });
      return;
    }
    await saveRecord({ text: value }, `unicode-text-${variant}`);
  });

  listen('tag-form', async () => {
    const text = textOf('tag');
    const duplicate = tags.find((item) => tagEquals(item.text, text));
    if (!duplicate) {
      tags.push({ id: `tag-${tags.length + 1}`, text });
      await saveRecord({ tags });
    } else {
      update('status', 'Tag already exists');
    }
    update('saved-tag-count', tags.length);
    update('tag-attempts', ++tagAttempts);
  });

  listen('search-form', () => {
    const matches = tags.filter((item) => tagEquals(item.text, textOf('query'))).map((item) => item.id);
    update('result-ids', JSON.stringify(matches));
    update('status', 'Search complete');
  });

  listen('name-form', async () => {
    const displayName = textOf('display-name');
    const [givenName, ...familyParts] = displayName.trim().split(/\s+/u);
    await saveRecord({ displayName, givenName, familyName: familyParts.join(' ') },
      broken ? 'split-name' : 'display-name');
  });

  listen('phone-form', async () => {
    const raw = textOf('phone').replaceAll(' ', '');
    const value = raw.startsWith('+44') ? raw : `+44${broken ? raw : raw.slice(1)}`;
    await saveRecord({ phone: { version: PHONE_VERSION, value } });
  });

  byId('country').addEventListener('change', () => {
    updateAddressPolicy();
    update('status', 'Idle');
    delete byId('status').dataset.submission;
  });
  byId('address-form').addEventListener('invalid', () => {
    update('status', 'Blocked by field validation');
    byId('status').dataset.submission = 'complete';
  }, true);
  listen('address-form', async () => {
    const country = textOf('country');
    const value = { country, lineOne: textOf('line-one'), postal: country === 'HK' ? null : textOf('postal') };
    await saveRecord({ address: { version: ADDRESS_VERSION, value } });
  });
  update('ready', 'Ready');
}

function listen(id, action) {
  byId(id).addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = byId('status');
    status.dataset.submission = 'pending';
    try {
      await action();
      status.dataset.submission = 'complete';
    } catch {
      update('status', 'The API request could not complete');
    }
  });
}

function endpoint(contract) {
  const path = `/casebook-api/${encodeURIComponent(runId)}`;
  return contract ? `${path}?contract=${contract}` : path;
}

async function loadRecord() {
  const response = await fetch(endpoint(), { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Read failed: ${response.status}`);
  return response.json();
}

async function saveRecord(record, contract) {
  update('status', 'Saving');
  const response = await fetch(endpoint(contract), {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(record)
  });
  update('http-status', response.status);
  update('status', response.ok ? 'Saved' : 'Rejected by API');
}

function tagEquals(left, right) {
  return broken ? left === right : left.normalize('NFC') === right.normalize('NFC');
}

function updateAddressPolicy() {
  byId('postal').required = broken || textOf('country') === 'US';
}
