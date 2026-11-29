/**
 * Integrity, RTL & Pseudo-Localization Probe
 * - Detects leaked raw i18n keys in text nodes, input placeholders, and aria-labels
 *   (filtering out domains, URLs, emails, semver strings, and common technical constants)
 * - Detects unresolved placeholders ({userName}, {{count}}, ${var}, %s, %d, %1$s, %(name)s)
 * - Detects missing dir="rtl" when RTL scripts (Arabic/Hebrew/Persian) or RTL locales are rendered
 * - Provides applyPseudoLocalization(page) for +35% text & placeholder expansion stress testing
 */

export async function applyPseudoLocalization(page) {
  await page.evaluate(() => {
    const MAP = {
      a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú',
      A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú'
    };

    function pseudoize(text) {
      const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!match || !match[2]) return text;
      const [, lead, core, trail] = match;
      // Preserve placeholders so the later integrity probe can still detect them.
      const tokenRe = /\{\{\s*[a-zA-Z0-9_.]+\s*\}\}|\$?\{[a-zA-Z_][a-zA-Z0-9_.]*\}|(\{[a-zA-Z_][a-zA-Z0-9_.]*\s*,\s*(?:plural|select|selectordinal|number|date|time)\b)|(?<!\d)%(?:\d+\$)?(?:\([a-zA-Z0-9_]+\))?[sdf]\b/g;
      const accent = (value) => value.replace(/[aeiouAEIOU]/g, (ch) => MAP[ch]);
      let accented = '';
      let offset = 0;
      for (let token; (token = tokenRe.exec(core));) {
        accented += accent(core.slice(offset, token.index));
        let end = tokenRe.lastIndex;
        if (token[1]) {
          let depth = 1;
          // ICU selectors can have nested branches. Preserve the entire span.
          while (end < core.length && depth > 0) {
            if (core[end] === '{') depth++;
            if (core[end] === '}') depth--;
            end++;
          }
        }
        accented += core.slice(token.index, end);
        offset = tokenRe.lastIndex = end;
      }
      accented += accent(core.slice(offset));
      const padLen = Math.min(18, Math.max(2, Math.ceil(core.length * 0.35)));
      const pad = 'ẽ'.repeat(padLen);
      return `${lead}[!! ${accented} ${pad} !!]${trail}`;
    }

    function collectTextNodes(root, out = []) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let current;
      while ((current = walker.nextNode())) {
        const parent = current.parentElement;
        if (!parent) continue;
        if (parent.closest('script, style, noscript, code, pre, kbd, samp, svg, template')) continue;
        if (current.textContent.trim().length > 0) out.push(current);
      }
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) collectTextNodes(el.shadowRoot, out);
      }
      return out;
    }

    const nodes = collectTextNodes(document.body);
    for (const node of nodes) {
      node.textContent = pseudoize(node.textContent);
    }

    // Also pseudo-localize form placeholders (including inside open Shadow DOM)
    function pseudoizePlaceholders(root) {
      for (const field of root.querySelectorAll('input[placeholder], textarea[placeholder]')) {
        const ph = field.getAttribute('placeholder');
        if (ph && ph.trim()) {
          field.setAttribute('placeholder', pseudoize(ph));
        }
      }
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) pseudoizePlaceholders(el.shadowRoot);
      }
    }
    pseudoizePlaceholders(document.body);
  });
}

export async function runIntegrityProbe(page, options = {}) {
  // Backward-compatible signature: accepts either string locale or { locale, isPseudo }
  const opts = typeof options === 'string' || options === null
    ? { locale: options, isPseudo: false }
    : options;
  const expectedLocale = opts.locale || null;
  const isPseudo = Boolean(opts.isPseudo);

  return page.evaluate(({ locale, pseudoMode }) => {
    const issues = [];

    const COMMON_TLDS = new Set([
      'com', 'org', 'net', 'io', 'dev', 'ai', 'app', 'co', 'gov', 'edu',
      'jp', 'tw', 'uk', 'de', 'cn', 'fr', 'kr', 'ca', 'au', 'nl', 'se',
      'sh', 'gg', 'me', 'xyz', 'info', 'biz', 'local', 'localhost'
    ]);
    const TECH_CONSTANTS = new Set([
      'UTF_8', 'UTF_16', 'ISO_8601', 'HTTP_2', 'HTTP_3', 'NODE_ENV', 'API_KEY', 'JSON_LD', 'BASE_64'
    ]);

    // Require >=2 chars per segment so single-letter abbreviations (m.s.t, u.s.a) do not false-positive
    const DOT_KEY_RE = /\b[a-z][a-z0-9_-]{1,}\.[a-z][a-z0-9_-]{1,}\.[a-z][a-z0-9_-]{1,}\b/g;
    const SCREAMING_KEY_RE = /\b[A-Z]{2,}_[A-Z0-9_]{2,}\b/g;

    const PLACEHOLDER_PATTERNS = [
      /\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/,
      /\{[a-zA-Z_][a-zA-Z0-9_.]*\s*,\s*(?:plural|select|selectordinal|number|date|time)\b[^}]*\}/,
      /\{[a-zA-Z_][a-zA-Z0-9_.]*\}/,
      /\$\{[a-zA-Z_][a-zA-Z0-9_.]*\}/,
      /(?<!\d)%(?:\d+\$)?(?:\([a-zA-Z0-9_]+\))?[sdf]\b/
    ];

    const directionSample = document.createElement('bdi');
    directionSample.dir = 'auto';

    function startsWithRtlText(text) {
      // Use HTML's first-strong direction algorithm on a detached element.
      directionSample.textContent = text;
      return directionSample.matches(':dir(rtl)');
    }

    function isRtlLocale(tag) {
      try {
        const parsed = new Intl.Locale(tag);
        return (parsed.getTextInfo?.() ?? parsed.textInfo).direction === 'rtl';
      } catch (error) {
        if (error instanceof RangeError) return false;
        throw error;
      }
    }

    function getSelector(el) {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const tag = el.tagName.toLowerCase();
      const cls = typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\s+/).slice(0, 2).map((c) => CSS.escape(c)).join('.')
        : '';
      return `${tag}${cls}`;
    }

    function findLeakedKey(text) {
      const cleaned = text
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\S+@\S+\.\S+/g, '');

      for (const m of cleaned.matchAll(DOT_KEY_RE)) {
        const candidate = m[0];
        if (/^v?\d+\.\d+\.\d+$/i.test(candidate)) continue;
        const lastSegment = candidate.split('.').pop().toLowerCase();
        if (COMMON_TLDS.has(lastSegment)) continue;
        return candidate;
      }

      for (const m of cleaned.matchAll(SCREAMING_KEY_RE)) {
        const candidate = m[0];
        if (TECH_CONSTANTS.has(candidate)) continue;
        return candidate;
      }
      return null;
    }

    function findUnresolvedPlaceholder(text) {
      for (const re of PLACEHOLDER_PATTERNS) {
        const match = text.match(re);
        if (match) return match[0];
      }
      return null;
    }

    function inspectString(text, el, selector, rect, sourceLabel = '') {
      if (!text) return;
      const suffix = sourceLabel ? ` (${sourceLabel})` : '';
      const roundedRect = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };

      if (text.includes('\uFFFD')) {
        issues.push({
          probe: 'integrity',
          code: 'ENCODING_CORRUPTION',
          severity: 'critical',
          selector,
          textSample: text.slice(0, 60),
          message: `Unicode replacement character (U+FFFD "") detected in ${selector}${suffix}, indicating broken character encoding (e.g. Big5/Shift-JIS decoded as UTF-8).`,
          recommendation: 'Ensure the file/response uses UTF-8 encoding and <meta charset="UTF-8">.',
          rect: roundedRect
        });
      }

      if (!pseudoMode) {
        const leaked = findLeakedKey(text);
        if (leaked) {
          issues.push({
            probe: 'integrity',
            code: 'LEAKED_I18N_KEY',
            severity: 'critical',
            selector,
            textSample: leaked,
            message: `Possible leaked raw i18n key "${leaked}" found in ${selector}${suffix}.`,
            recommendation: `Add the missing translation entry for "${leaked}" in your locale resource file.`,
            rect: roundedRect
          });
        }
      }

      const ph = findUnresolvedPlaceholder(text);
      if (ph) {
        issues.push({
          probe: 'integrity',
          code: 'UNRESOLVED_PLACEHOLDER',
          severity: 'critical',
          selector,
          textSample: ph,
          message: `Unresolved interpolation placeholder "${ph}" found in ${selector}${suffix}.`,
          recommendation: `Pass the required interpolation variable for "${ph}" when rendering ${selector}.`,
          rect: roundedRect
        });
      }
    }

    // Inspect document <title>
    const docTitle = (document.title || '').trim();
    if (docTitle) {
      inspectString(docTitle, document.head, 'title', { x: 0, y: 0, width: 0, height: 0 }, 'document.title');
    }

    const docIsRtl = window.getComputedStyle(document.body || document.documentElement).direction === 'rtl';

    function collectAllElements(root, out = []) {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) collectAllElements(el.shadowRoot, out);
      }
      return out;
    }

    const els = collectAllElements(document.body);
    for (const el of els) {
      if (el instanceof SVGElement || el.closest('svg, [aria-hidden="true"], template, code, pre, kbd, samp')) continue;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION', 'OPTGROUP'].includes(el.tagName)) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const style = window.getComputedStyle(el);
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clip === 'rect(1px, 1px, 1px, 1px)') continue;

      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      if (rect.bottom + window.scrollY <= 0 || rect.right + window.scrollX <= 0) continue;

      const selector = getSelector(el);

      // Inspect direct text nodes
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent.trim())
        .join(' ')
        .trim();

      if (directText) {
        inspectString(directText, el, selector, rect);

        if (style.direction !== 'rtl' && startsWithRtlText(el.innerText || directText)) {
          // On an already-RTL document, an inline RTL span inside an LTR citation is a minor bidi warning
          const severity = docIsRtl && style.display === 'inline' ? 'warning' : 'critical';
          issues.push({
            probe: 'integrity',
            code: 'MISSING_RTL_DIR',
            severity,
            selector,
            textSample: directText.slice(0, 40),
            message: `RTL script rendered in ${selector} without dir="rtl" (computed direction="${style.direction}").`,
            recommendation: `Add dir="rtl" to ${selector} (or <html> for full RTL pages) and use CSS Logical Properties.`,
            rect: {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            }
          });
        }
      }

      // Inspect input/textarea placeholders & aria-labels
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        const placeholder = (el.getAttribute('placeholder') || '').trim();
        if (placeholder) inspectString(placeholder, el, selector, rect, 'placeholder');
      }
      const ariaLabel = (el.getAttribute('aria-label') || '').trim();
      if (ariaLabel) inspectString(ariaLabel, el, selector, rect, 'aria-label');
    }

    // Validate effective page direction, including CSS overrides of dir.
    if (!pseudoMode && locale && isRtlLocale(locale) && !docIsRtl) {
      issues.push({
        probe: 'integrity',
        code: 'MISSING_HTML_RTL_DIR',
        severity: 'critical',
        selector: 'html',
        message: `Expected RTL locale "${locale}" but the document body renders left to right.`,
        recommendation: `Set <html dir="rtl" lang="${locale}"> and check for styles or body attributes overriding its direction.`,
        rect: { x: 0, y: 0, width: Math.min(window.innerWidth, 400), height: 140 }
      });
    }

    return issues;
  }, { locale: expectedLocale, pseudoMode: isPseudo });
}
