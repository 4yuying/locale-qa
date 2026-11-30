const route = (scenario) => `/casebook-a11y.html?case=${scenario}&variant={variant}&run={runId}`;
const dom = (selector, read, expected, options = {}) => ({ op: 'assert', source: 'dom', selector, read, expected, ...options });
const computed = (selector, read, expected, options = {}) => ({ op: 'assert', source: 'a11y', selector, read, expected, ...options });
const state = (selector, name, expected) => computed(selector, 'state', expected, { field: [name] });
const language = (expected) => dom('html', 'attr', expected, { attribute: 'lang' });

export const cases = [
  {
    id: 'a11y-collection-translation-object',
    title: 'A translated collection label survives accessible name computation',
    impact: 'Assistive technology receives an object converted to text instead of the name of the action.',
    origin: {
      type: 'inspired_by',
      url: 'https://github.com/payloadcms/payload/issues/17069',
      note: 'Payload reported the collection-card fix in both release lines and included the 3.x backport in v3.93.0 (#19116). The local MIT fixture demonstrates the same interpolation mistake independently.'
    },
    versions: { fixture: '1', localizationData: 'synthetic-v1' },
    environment: { uiLanguage: 'de', browserLocale: 'de-DE' },
    route: route('collection-name'),
    steps: [
      language('de'),
      dom('#create-page', 'text', 'Seiten neu erstellen'),
      computed('#create-page', 'role', 'button'),
      computed('#create-page', 'name', 'Seiten neu erstellen', {
        match: 'contains',
        rule: 'A11Y_LOCALIZED_LABEL_IN_NAME',
        recommendation: 'Resolve the collection label to German before composing the button name.'
      })
    ]
  },
  {
    id: 'a11y-validation-translation',
    title: 'An invalid field keeps its name and error association after switching language',
    impact: 'A user navigating by named controls gets a stale name or has no associated description for a translated validation error.',
    origin: {
      type: 'standard',
      url: 'https://www.w3.org/TR/2026/WD-accname-1.2-20261104/',
      note: 'Original MIT fixture tests native label computation and a translated describedby/errormessage association using real Chromium AX data.'
    },
    versions: { fixture: '1', localizationData: 'synthetic-v1', standard: 'AccName 1.2 Working Draft, 2026-11-04' },
    environment: { uiLanguage: 'en', browserLocale: 'fr-CA' },
    route: route('validation-language'),
    steps: [
      computed('#profile-name', 'role', 'textbox'),
      computed('#profile-name', 'name', 'Name'),
      { op: 'click', selector: '#profile-save' },
      dom('#profile-name', 'focused', true),
      computed('#profile-name', 'description', 'Enter your name'),
      state('#profile-name', 'invalid', true),
      { op: 'select', selector: '#form-language', value: 'fr' },
      language('fr'),
      dom('#profile-label', 'text', 'Nom'),
      dom('#profile-error', 'text', 'Saisissez votre nom'),
      dom('#profile-error', 'visible', true),
      computed('#profile-name', 'name', 'Nom', {
        rule: 'A11Y_LOCALIZED_CONTROL_NAME',
        recommendation: 'Remove the stale override or derive the computed name from the current localized label.'
      }),
      computed('#profile-name', 'description', 'Saisissez votre nom', {
        rule: 'A11Y_LOCALIZED_ERROR_DESCRIPTION',
        recommendation: 'Keep the error element association valid when translating its content.'
      }),
      state('#profile-name', 'describedby', ['profile-error']),
      state('#profile-name', 'invalid', true)
    ]
  },
  {
    id: 'a11y-dialog-focus-language',
    title: 'An open modal keeps a usable focus target and current language',
    impact: 'After switching to Japanese, the user lands outside the expected edit field and the new text retains the previous language metadata.',
    origin: {
      type: 'standard',
      url: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
      note: 'Local MIT fixture declares the edit field as the expected focus target after switching. Focus expectations depend on the application flow.'
    },
    versions: { fixture: '1', localizationData: 'synthetic-v1' },
    environment: { uiLanguage: 'en', browserLocale: 'ja-JP' },
    route: route('dialog-focus-language'),
    steps: [
      language('en'),
      { op: 'click', selector: '#dialog-open' },
      computed('#settings-dialog', 'role', 'dialog'),
      computed('#settings-dialog', 'name', 'Settings'),
      state('#settings-dialog', 'modal', true),
      dom('#dialog-name', 'focused', true),
      { op: 'fill', selector: '#dialog-name', value: '山田' },
      { op: 'click', selector: '#dialog-language' },
      computed('#settings-dialog', 'name', '設定'),
      computed('#dialog-name', 'name', '表示名'),
      dom('#dialog-name', 'value', '山田'),
      dom('html', 'attr', 'ja', {
        attribute: 'lang',
        rule: 'A11Y_DOCUMENT_LANGUAGE',
        recommendation: 'Update the document language in the same transition that localizes the dialog.'
      }),
      dom('#dialog-name', 'focused', true, {
        rule: 'A11Y_DIALOG_FOCUS_AFTER_LANGUAGE_CHANGE',
        recommendation: 'Move focus to the declared edit field inside the open dialog after the language switch.'
      }),
      { op: 'click', selector: '#dialog-close' },
      dom('#settings-dialog', 'visible', false),
      dom('#dialog-open', 'focused', true)
    ]
  }
];
