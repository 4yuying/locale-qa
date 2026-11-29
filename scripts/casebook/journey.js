const route = (scenario) => `/casebook-journey.html?case=${scenario}&variant={variant}&run={runId}`;
const recordPath = '/casebook-api/{runId}';
const captureSave = { method: 'PUT', path: recordPath, name: 'save' };
const cleanup = [{ op: 'request', method: 'DELETE', path: recordPath }];
const dom = (selector, read, expected, options = {}) => ({ op: 'assert', source: 'dom', selector, read, expected, ...options });
const api = (field, expected) => ({ op: 'assert', source: 'api', path: recordPath, field: [field], expected });
const payload = (field, expected) => ({ op: 'assert', source: 'request', name: 'save', field: [field], expected });
const language = (expected, frame) => dom('html', 'attr', expected, {
  attribute: 'lang',
  ...(frame ? { frame } : {})
});

export const cases = [
  {
    id: 'journey-cart-language',
    title: 'Draft, item identity and quantity survive a language switch',
    impact: 'Shoppers lose their delivery instructions or submit one item instead of the quantity they chose.',
    origin: { type: 'synthetic', note: 'Local fixture with browser-scoped draft storage and a separate local order API. Fixture license MIT.' },
    versions: { fixture: '1', productData: 'synthetic-v1' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', market: 'JP', addressCountry: 'JP', currency: 'JPY' },
    route: route('cart-language'),
    steps: [
      language('en'),
      { op: 'fill', selector: '#quantity', value: '3' },
      { op: 'fill', selector: '#draft', value: '玄関前に置いてください' },
      { op: 'select', selector: '#language', value: 'ja' },
      language('ja'),
      dom('#cart-title', 'text', 'カート'),
      dom('#draft', 'value', '玄関前に置いてください', {
        rule: 'JOURNEY_DRAFT_PRESERVED',
        recommendation: 'Keep the delivery note in cart state across interface-language changes.'
      }),
      dom('#quantity', 'value', '3'),
      dom('#cart-item', 'text', 'tea-set-01'),
      { op: 'reload' },
      language('ja'),
      dom('#language', 'value', 'ja'),
      dom('#draft', 'value', '玄関前に置いてください'),
      dom('#quantity', 'value', '3'),
      { op: 'click', selector: '#cart-save', capture: captureSave },
      { op: 'wait', selector: '#cart-status', read: 'text', expected: '注文を保存しました' },
      payload('note', '玄関前に置いてください'),
      payload('items', [{ id: 'tea-set-01', quantity: 3 }]),
      { op: 'reload' },
      api('language', 'ja'),
      api('note', '玄関前に置いてください'),
      api('items', [{ id: 'tea-set-01', quantity: 3 }])
    ],
    cleanup
  },
  {
    id: 'journey-country-required-region',
    title: 'A newly required region field is visible and operable',
    impact: 'A shopper cannot submit because the country-specific validation requires a field that is still hidden.',
    origin: {
      type: 'inspired_by',
      url: 'https://github.com/woocommerce/woocommerce/issues/69352',
      note: 'The issue closed as completed in #69395 on 2026-10-05. The local MIT fixture uses a synthetic CY-to-US form contract and includes a country-switch workaround, independent of the upstream country combinations and checkout code.'
    },
    versions: { fixture: '1', addressRequirements: 'synthetic-v1' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', market: 'US', addressCountry: 'CY' },
    route: route('country-region'),
    steps: [
      dom('#country', 'value', 'CY'),
      dom('#region', 'visible', false),
      dom('#region', 'required', false),
      { op: 'select', selector: '#country', value: 'US' },
      dom('#country', 'value', 'US'),
      dom('#region', 'required', true),
      dom('#region', 'visible', true, {
        rule: 'JOURNEY_REQUIRED_FIELD_VISIBLE',
        recommendation: 'Recompute region-field visibility and requirement together when the address country changes.'
      }),
      dom('#region', 'editable', true),
      { op: 'click', selector: '#address-save' },
      dom('#address-status', 'text', 'State is required'),
      dom('#region', 'focused', true),
      { op: 'select', selector: '#country', value: 'CA' },
      { op: 'select', selector: '#country', value: 'US' },
      { op: 'fill', selector: '#region', value: 'CA' },
      { op: 'click', selector: '#address-save', capture: captureSave },
      { op: 'wait', selector: '#address-status', read: 'text', expected: 'Address saved' },
      payload('region', 'CA'),
      api('country', 'US'),
      api('region', 'CA')
    ],
    cleanup
  },
  {
    id: 'journey-embedded-language',
    title: 'A local booking frame follows an RTL language switch',
    impact: 'The page switches to Arabic but the embedded booking controls stay in English.',
    origin: { type: 'synthetic', note: 'Local same-origin booking simulation. The test checks an observable slot selection. No external provider participates. Fixture license MIT.' },
    versions: { fixture: '1', embedProtocol: 'local-v1' },
    environment: { uiLanguage: 'en', browserLocale: 'en-US', market: 'AE', addressCountry: 'AE', currency: 'AED' },
    route: route('embedded-language'),
    steps: [
      { op: 'wait', selector: '#embed-status', read: 'attr', attribute: 'data-ready', expected: 'true' },
      language('en'),
      language('en', '#booking-widget'),
      { op: 'select', selector: '#embed-language', value: 'ar' },
      language('ar'),
      dom('html', 'attr', 'rtl', { attribute: 'dir' }),
      { op: 'wait', selector: '#embed-status', read: 'attr', attribute: 'data-ready', expected: 'true' },
      dom('html', 'attr', 'ar', {
        attribute: 'lang',
        frame: '#booking-widget',
        rule: 'JOURNEY_EMBED_LANGUAGE',
        recommendation: 'Send the selected interface language to the booking frame and verify the frame document language.'
      }),
      dom('html', 'attr', 'rtl', { attribute: 'dir', frame: '#booking-widget' }),
      dom('#booking-slot', 'text', '13:00', { frame: '#booking-widget' }),
      { op: 'click', selector: '#book', frame: '#booking-widget' },
      dom('#booking-status', 'text', 'تم اختيار الموعد', { frame: '#booking-widget' })
    ]
  }
];
