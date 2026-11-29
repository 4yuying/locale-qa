const route = '/casebook-unicode.html?case=';
const record = '/casebook-api/{runId}';
const rawText = "中文𠮷、かな・한글 — مُرَحَّبًا — Ame\u0301lie O'Connor-Sato 👩🏽‍💻";
const composedTag = 'Caf\u00e9';
const decomposedTag = 'Cafe\u0301';
const composedName = 'Am\u00e9lie';
const decomposedName = 'Ame\u0301lie';
const fullLabel = '甲👩🏽‍💻乙';
const version = { fixture: 'unicode-form-1', unicodeExamples: '17.0.0' };

const fill = (selector, value) => ({ op: 'fill', selector, value });
const click = (selector, capture) => ({ op: 'click', selector, ...(capture ? { capture } : {}) });
const dom = (selector, read, expected, contract) => ({
  op: 'assert', source: 'dom', selector, read, expected, ...(contract ? { contract } : {})
});
const stored = (key, expected, contract) => ({
  op: 'assert', source: 'api', path: record, field: [key], expected, ...(contract ? { contract } : {})
});
const payload = (name, key, expected, contract) => ({
  op: 'assert', source: 'request', name, field: [key], expected, ...(contract ? { contract } : {})
});
const observed = (selector, expected) => ({
  ...dom(selector, 'text', expected), waitFor: true, timeoutMs: 1500
});
const ready = () => observed('#ready', 'Ready');
const saved = () => observed('#status', 'Saved');
const submissionComplete = {
  op: 'wait', selector: '#status', read: 'attr', attribute: 'data-submission', expected: 'complete'
};
const exactText = { kind: 'text', normalization: 'preserve' };
const nfcText = { kind: 'text', normalization: 'NFC' };
const rules = {
  'raw-roundtrip': ['UNICODE_TEXT_ROUNDTRIP', 'Compare the captured payload with the API read-back and remove any unintended storage rewrite.'],
  'grapheme-limit': ['UNICODE_GRAPHEME_SPLIT', 'Apply the declared length limit at whole grapheme boundaries.'],
  'nfc-storage': ['UNICODE_NORMALIZATION_MISMATCH', 'Apply NFC at this field’s declared storage boundary.'],
  'canonical-search': ['UNICODE_SEARCH_RECORD_MISMATCH', 'Use the same canonical lookup policy for saved tags and search input.'],
  'canonical-duplicate': ['UNICODE_CANONICAL_DUPLICATE', 'Enforce the declared canonical uniqueness policy when adding a tag.'],
  'one-part-name': ['FORM_SINGLE_NAME_REJECTED', 'Keep the display name intact and align this endpoint’s required fields with the supported name policy.'],
  'international-phone': ['FORM_PHONE_CANONICAL_MISMATCH', 'Use the declared phone region and a versioned formatter to derive the canonical stored value.'],
  'address-country': ['FORM_COUNTRY_FIELD_POLICY', 'Update visibility and required fields when the address country changes.']
};

function defineCase(options) {
  const [rule, recommendation] = rules[options.id];
  return {
    ...options,
    versions: { ...version, ...options.versions },
    route: `${route}${options.id}&variant={variant}&run={runId}`,
    cleanup: [{ op: 'request', method: 'DELETE', path: record, status: 204 }],
    steps: [ready(), ...options.steps.map((step) => step.op === 'assert'
      ? { ...step, rule, recommendation } : step)]
  };
}

export const cases = [
  defineCase({
    id: 'raw-roundtrip',
    title: 'Preserve mixed-script text across submission and reload',
    impact: 'The server can accept valid text and silently remove uncommon Han characters or emoji.',
    origin: {
      type: 'synthetic',
      note: 'Original MIT fixture. The local API accepts the payload, then its intentionally faulty storage adapter removes supplementary code points.'
    },
    environment: { uiLanguage: 'en', browserLocale: 'zh-TW' },
    steps: [
      fill('#text', rawText),
      click('#save-text', { method: 'PUT', name: 'save-text', path: `${record}?contract=unicode-text-{variant}` }),
      payload('save-text', 'text', rawText, exactText),
      saved(),
      { op: 'reload' },
      ready(),
      stored('text', rawText, exactText),
      dom('#text', 'value', rawText, exactText)
    ]
  }),
  defineCase({
    id: 'grapheme-limit',
    title: 'Enforce a two-grapheme display-label limit',
    impact: 'A code-unit slice can split a visible emoji into part of a character or a lone surrogate.',
    origin: {
      type: 'standard', url: 'https://www.unicode.org/reports/tr29/tr29-47.html',
      note: 'Original MIT data inspired by UAX #29. The expected prefix is a pinned literal.'
    },
    steps: [
      fill('#text', fullLabel),
      click('#save-text'),
      saved(),
      stored('text', '甲👩🏽‍💻', { ...exactText, unit: 'graphemes', max: 2, input: fullLabel })
    ]
  }),
  defineCase({
    id: 'nfc-storage',
    title: 'Apply the product’s declared NFC storage policy',
    impact: 'A display label can look right while remaining in the wrong normalization form in storage.',
    origin: {
      type: 'standard', url: 'https://www.unicode.org/reports/tr15/tr15-57.html',
      note: 'Original MIT fixture based on canonical composition, with no copy of Unicode test data.'
    },
    steps: [
      fill('#text', decomposedName),
      click('#save-text'),
      saved(),
      stored('text', composedName, nfcText),
      { op: 'reload' },
      ready(),
      dom('#text', 'value', composedName, nfcText)
    ]
  }),
  defineCase({
    id: 'canonical-search',
    title: 'Find the same record through a canonically equivalent spelling',
    impact: 'A search can miss an existing tag when its input comes from another keyboard or paste source.',
    origin: {
      type: 'standard', url: 'https://www.unicode.org/reports/tr15/tr15-57.html',
      note: 'Original MIT fixture. The product contract requires search by canonical equivalence for tags.'
    },
    steps: [
      fill('#tag', composedTag),
      click('#add-tag'),
      observed('#tag-attempts', '1'),
      fill('#query', decomposedTag),
      click('#search'),
      dom('#status', 'text', 'Search complete'),
      dom('#result-ids', 'json', ['tag-1'], { kind: 'record-ids' })
    ]
  }),
  defineCase({
    id: 'canonical-duplicate',
    title: 'Prevent duplicate tags created in NFC and NFD',
    impact: 'Users can see two indistinguishable tags and split their content across them.',
    origin: {
      type: 'inspired_by', url: 'https://github.com/laurent22/joplin/pull/14599',
      note: 'Original MIT fixture inspired by the Joplin deduplication change merged to dev on 2026-03-21. This pair tests canonical forms only.'
    },
    steps: [
      fill('#tag', composedTag),
      click('#add-tag'),
      observed('#tag-attempts', '1'),
      fill('#tag', decomposedTag),
      click('#add-tag'),
      observed('#tag-attempts', '2'),
      stored('tags', [{ id: 'tag-1', text: composedTag }])
    ]
  }),
  defineCase({
    id: 'one-part-name',
    title: 'Keep an API rejection from blocking a valid single-part name',
    impact: 'A form accepts a non-Latin mononym, then the server rejects it for having no surname.',
    origin: {
      type: 'inspired_by', url: 'https://github.com/woocommerce/woocommerce-gateway-stripe/issues/5913',
      note: 'Original MIT fixture inspired by the express checkout issue closed as completed via #5918 on 2026-09-08. It calls only a local test API.'
    },
    environment: { uiLanguage: 'en', browserLocale: 'ja-JP' },
    steps: [
      fill('#display-name', "Amélie O'Connor-Sato"),
      click('#save-name'),
      saved(),
      stored('displayName', "Amélie O'Connor-Sato", exactText),
      fill('#display-name', '雪'),
      dom('#display-name', 'value', '雪', exactText),
      click('#save-name'),
      submissionComplete,
      dom('#status', 'text', 'Saved'),
      dom('#http-status', 'text', '200'),
      stored('displayName', '雪', exactText)
    ]
  }),
  defineCase({
    id: 'international-phone',
    title: 'Store national and international formats as one phone value',
    impact: 'An extra national trunk prefix in a saved international number can break routing or deduplication.',
    origin: {
      type: 'standard', url: 'https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama',
      note: 'Original MIT fixture using a reserved London sample. The pinned policy tests one representation, with no assignment or reachability check.'
    },
    versions: { telephone: 'casebook-telephone-gb-1' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', phoneRegion: 'GB' },
    steps: [
      fill('#phone', '020 7946 0958'),
      click('#save-phone'),
      saved(),
      stored('phone', '+442079460958', { kind: 'reference', version: 'casebook-telephone-gb-1' }),
      fill('#phone', '+44 20 7946 0958'),
      click('#save-phone'),
      saved(),
      stored('phone', '+442079460958', { kind: 'reference', version: 'casebook-telephone-gb-1' })
    ]
  }),
  defineCase({
    id: 'address-country',
    title: 'Change postal-code requirements when the address country changes',
    impact: 'An English-language form can block an address when rules for the previous country stay active.',
    origin: {
      type: 'standard', url: 'https://github.com/google/libaddressinput/wiki/AddressValidationMetadata',
      note: 'Original MIT fixture. The pinned two-country product policy illustrates country-specific required fields and makes no delivery claim.'
    },
    versions: { address: 'casebook-address-us-hk-1' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', addressCountry: 'HK' },
    steps: [
      dom('#postal', 'required', true),
      fill('#line-one', '1 QA Way'),
      fill('#postal', '99999'),
      click('#save-address'),
      saved(),
      { op: 'select', selector: '#country', value: 'HK' },
      dom('#postal', 'required', false),
      fill('#postal', ''),
      fill('#line-one', '測試路 1 號'),
      click('#save-address'),
      submissionComplete,
      dom('#status', 'text', 'Saved'),
      stored('address', { country: 'HK', lineOne: '測試路 1 號', postal: null },
        { kind: 'reference', version: 'casebook-address-us-hk-1' }),
      { op: 'reload' },
      ready(),
      dom('#country', 'value', 'HK'),
      dom('#postal', 'required', false)
    ]
  })
];
