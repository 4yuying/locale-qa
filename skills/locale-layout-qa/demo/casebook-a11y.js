const query = new URLSearchParams(location.search);
const broken = query.get('variant') === 'broken';
const selectedCase = query.get('case') ?? 'collection-name';
const byId = (id) => document.getElementById(id);
byId('variant').textContent = broken ? 'Intentionally faulty fixture' : 'Corrected fixture';

function collectionScenario() {
  const lang = 'de';
  document.documentElement.lang = lang;
  byId('collection-case').hidden = false;
  const collection = { en: 'Pages', de: 'Seiten' };
  const button = byId('create-page');
  button.textContent = `${collection[lang]} neu erstellen`;
  button.setAttribute('aria-label', `${broken ? collection : collection[lang]} neu erstellen`);
}

function validationScenario() {
  byId('validation-case').hidden = false;
  const language = byId('form-language');
  const input = byId('profile-name');
  const error = byId('profile-error');
  const strings = {
    en: ['Name', 'Enter your name', 'Save profile'],
    fr: ['Nom', 'Saisissez votre nom', 'Enregistrer le profil']
  };
  let invalid = false;

  function render() {
    const [label, message, submit] = strings[language.value];
    document.documentElement.lang = language.value;
    byId('form-language-label').textContent = language.value === 'fr' ? 'Langue de l’interface' : 'Interface language';
    byId('profile-label').textContent = label;
    byId('profile-save').textContent = submit;
    // The old name override masks the now-translated native label.
    if (broken) input.setAttribute('aria-label', strings.en[0]);
    if (invalid) {
      error.textContent = message;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      // A translated error is visible, but the old ID no longer resolves.
      const errorId = broken && language.value === 'fr' ? 'profile-error-en' : error.id;
      input.setAttribute('aria-describedby', errorId);
      input.setAttribute('aria-errormessage', errorId);
    }
  }

  language.addEventListener('change', render);
  byId('profile-form').addEventListener('submit', (event) => {
    event.preventDefault();
    invalid = !input.value.trim();
    if (invalid) {
      render();
      input.focus();
    } else {
      error.hidden = true;
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      input.removeAttribute('aria-errormessage');
    }
  });
  render();
}

function dialogScenario() {
  byId('dialog-case').hidden = false;
  const settings = byId('settings-dialog');
  byId('dialog-open').addEventListener('click', () => settings.showModal());
  byId('dialog-close').addEventListener('click', () => settings.close());
  byId('dialog-language').addEventListener('click', (event) => {
    byId('dialog-title').textContent = '設定';
    byId('dialog-label').textContent = '表示名';
    byId('dialog-close').textContent = '閉じる';
    byId('dialog-open').textContent = '設定を開く';
    if (broken) {
      // Replacing the focused language button sends focus to the document.
      const staleButton = event.currentTarget.cloneNode();
      staleButton.textContent = '日本語';
      event.currentTarget.replaceWith(staleButton);
      return;
    }
    document.documentElement.lang = 'ja';
    event.currentTarget.textContent = '日本語';
    byId('dialog-name').focus();
  });
}

if (selectedCase === 'collection-name') collectionScenario();
if (selectedCase === 'validation-language') validationScenario();
if (selectedCase === 'dialog-focus-language') dialogScenario();
