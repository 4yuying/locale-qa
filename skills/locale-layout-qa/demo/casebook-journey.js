const query = new URLSearchParams(location.search);
const broken = query.get('variant') === 'broken';
const run = query.get('run');
const selectedCase = query.get('case') ?? 'cart-language';
const byId = (id) => document.getElementById(id);
byId('variant').textContent = broken ? 'Intentionally faulty fixture' : 'Corrected fixture';

async function saveRecord(value, status, success) {
  if (!run) {
    status.textContent = 'Missing casebook run ID';
    return;
  }
  status.textContent = 'Saving';
  try {
    const response = await fetch(`/casebook-api/${encodeURIComponent(run)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value)
    });
    status.textContent = response.ok ? success : 'Save failed';
  } catch {
    status.textContent = 'Save failed';
  }
}

function cartScenario() {
  byId('cart-case').hidden = false;
  const language = byId('language');
  const draft = byId('draft');
  const quantity = byId('quantity');
  const preference = `journey-preference:${run}`;
  const cartDraft = `journey-cart:${run}`;
  const saved = JSON.parse(localStorage.getItem(cartDraft) ?? 'null');
  draft.value = saved?.draft ?? '';
  quantity.value = saved?.quantity ?? '1';

  const writeCart = () => {
    localStorage.setItem(cartDraft, JSON.stringify({ draft: draft.value, quantity: quantity.value }));
  };
  draft.addEventListener('input', writeCart);
  quantity.addEventListener('input', writeCart);

  const labels = {
    en: ['Your cart', 'Delivery note', 'Quantity', 'Save order', 'Order saved'],
    ja: ['カート', '配送メモ', '数量', '注文を保存', '注文を保存しました']
  };
  function applyLanguage(lang) {
    const [title, note, count, save] = labels[lang];
    language.value = lang;
    document.documentElement.lang = lang;
    byId('language-label').textContent = lang === 'ja' ? '表示言語' : 'Interface language';
    byId('cart-title').textContent = title;
    byId('draft-label').textContent = note;
    byId('quantity-label').textContent = count;
    byId('cart-save').textContent = save;
  }

  applyLanguage(localStorage.getItem(preference) === 'ja' ? 'ja' : 'en');
  language.addEventListener('change', () => {
    if (broken) {
      draft.value = '';
      quantity.value = '1';
      writeCart();
    }
    localStorage.setItem(preference, language.value);
    applyLanguage(language.value);
  });
  byId('cart-save').addEventListener('click', () => {
    const order = {
      language: language.value,
      note: draft.value,
      items: [{ id: byId('cart-item').textContent, quantity: quantity.valueAsNumber }]
    };
    void saveRecord(order, byId('cart-status'), labels[language.value][4]);
  });
}

function countryScenario() {
  byId('country-case').hidden = false;
  const country = byId('country');
  const region = byId('region');
  const row = byId('region-row');
  const status = byId('address-status');

  country.addEventListener('change', () => {
    region.required = country.value === 'US';
    if (!broken || !region.required) row.hidden = country.value === 'CY';
  });
  byId('address-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (region.required && !region.value.trim()) {
      status.textContent = 'State is required';
      region.focus();
      return;
    }
    void saveRecord({ country: country.value, region: region.value.trim() }, status, 'Address saved');
  });
}

function embedScenario() {
  byId('embed-case').hidden = false;
  const language = byId('embed-language');
  const widget = byId('booking-widget');
  const status = byId('embed-status');
  const title = byId('booking-title');

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== widget.contentWindow ||
        event.data?.type !== 'casebook-booking-ready' || event.data.language !== language.value) return;
    status.textContent = language.value === 'ar' ? 'تم تحميل المعاينة' : 'Preview loaded';
    status.dataset.ready = 'true';
  });
  function applyLanguage(lang) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    title.textContent = lang === 'ar' ? 'احجز زيارة' : 'Book a visit';
    byId('embed-language-label').textContent = lang === 'ar' ? 'لغة الواجهة' : 'Interface language';
    widget.title = lang === 'ar' ? 'معاينة الحجز المحلية' : 'Local booking preview';
    if (!broken || !widget.getAttribute('src')) {
      status.dataset.ready = 'false';
      status.textContent = lang === 'ar' ? 'جارٍ تحميل المعاينة' : 'Loading preview';
      widget.src = `/casebook-journey-frame.html?language=${encodeURIComponent(lang)}`;
    } else {
      status.textContent = lang === 'ar' ? 'تم تحميل المعاينة' : 'Preview loaded';
    }
  }
  applyLanguage('en');
  language.addEventListener('change', () => applyLanguage(language.value));
}

if (selectedCase === 'cart-language') cartScenario();
if (selectedCase === 'country-region') countryScenario();
if (selectedCase === 'embedded-language') embedScenario();
