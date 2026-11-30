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
    if (!document.body) return;
    const MAP = {
      a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú',
      A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú'
    };

    function pseudoize(text) {
      const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!match || !match[2]) return text;
      const [, lead, core, trail] = match;
      // Preserve placeholders (including positional {0} and ICU blocks) so the later integrity probe can still detect them.
      const tokenRe = /\{\{\s*[a-zA-Z0-9_.]+\s*\}\}|\$?\{(?:[a-zA-Z_][a-zA-Z0-9_.]*|\d+)\}|(\{(?:[a-zA-Z_][a-zA-Z0-9_.]*|\d+)\s*,\s*(?:plural|select|selectordinal|number|date|time)\b)|(?<!\d)%(?:\d+\$)?(?:\([a-zA-Z0-9_]+\))?[sdf]\b/g;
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
      'sh', 'gg', 'me', 'xyz', 'info', 'biz', 'local', 'localhost',
      'eu', 'ch', 'hk', 'sg', 'nz', 'pl', 'dk', 'fi', 'cz', 'mx', 'za', 'il', 'br',
      'cloud', 'tech'
    ]);
    const COMMON_FILE_EXTENSIONS = new Set([
      'pdf', 'json', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'less',
      'html', 'htm', 'xml', 'yml', 'yaml', 'toml', 'md', 'txt', 'csv', 'tsv',
      'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'ico',
      'mp4', 'webm', 'mp3', 'wav', 'zip', 'gz', 'tar', 'tgz', 'wasm',
      'docx', 'xlsx', 'pptx', 'woff', 'woff2', 'ttf', 'otf', 'dmg', 'exe', 'apk', 'sql', 'sqlite'
    ]);
    const TECH_CONSTANTS = new Set([
      'UTF_8', 'UTF_16', 'UTF_32', 'ISO_8601', 'ISO_8859_1', 'RFC_3339',
      'HTTP_2', 'HTTP_3', 'TLS_1_2', 'TLS_1_3', 'SHA_256', 'SHA_512', 'AES_256',
      'NODE_ENV', 'API_KEY', 'JSON_LD', 'BASE_64'
    ]);

    // Require >=2 chars per segment so single-letter abbreviations (m.s.t, u.s.a) do not false-positive
    const DOT_KEY_RE = /\b[a-z][a-z0-9_-]{1,}\.[a-z][a-z0-9_-]{1,}\.[a-z][a-z0-9_-]{1,}\b/g;
    const SCREAMING_KEY_RE = /\b[A-Z]{2,}_[A-Z0-9_]{2,}\b/g;

    const PLACEHOLDER_PATTERNS = [
      /\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/,
      /\{(?:[a-zA-Z_][a-zA-Z0-9_.]*|\d+)\s*,\s*(?:plural|select|selectordinal|number|date|time)\b[^}]*\}/,
      /\{(?:[a-zA-Z_][a-zA-Z0-9_.]*|\d+)\}/,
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
      if (!el || el.nodeType !== 1) return 'unknown';
      if (el.id) return `#${CSS.escape(el.id)}`;
      const parts = [];
      let cur = el;
      while (cur && cur.nodeType === 1 && parts.length < 4) {
        if (cur.id) {
          parts.unshift(`#${CSS.escape(cur.id)}`);
          break;
        }
        let part = cur.tagName.toLowerCase();
        if (cur.classList && cur.classList.length > 0) {
          const cls = Array.from(cur.classList)
            .filter((c) => !c.startsWith('__llqa'))
            .slice(0, 2)
            .map((c) => `.${CSS.escape(c)}`)
            .join('');
          part += cls;
        }
        const parent = cur.parentElement;
        if (parent) {
          const sameTag = Array.from(parent.children).filter((s) => s.tagName === cur.tagName);
          if (sameTag.length > 1) {
            part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
          }
        }
        parts.unshift(part);
        cur = parent;
      }
      return parts.join(' > ');
    }

    function isClippedSrOnly(style, rect) {
      if (rect.width <= 1 || rect.height <= 1) return true;
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clip === 'rect(1px, 1px, 1px, 1px)') return true;
      if (style.clipPath && /^inset\((50|100)%/.test(style.clipPath)) return true;
      return false;
    }

    function composedParent(el) {
      return el.assignedSlot || el.parentElement || el.getRootNode().host || null;
    }

    function isHiddenByClippingAncestor(el, rect) {
      let cur = composedParent(el);
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = window.getComputedStyle(cur);
        if (st.display === 'contents') {
          cur = composedParent(cur);
          continue;
        }
        const cr = cur.getBoundingClientRect();
        if (isClippedSrOnly(st, cr)) return true;
        const clipsX = ['hidden', 'clip'].includes(st.overflowX);
        const clipsY = ['hidden', 'clip'].includes(st.overflowY);
        if (clipsX && (cr.width <= 1 || rect.right <= cr.left + 1 || rect.left >= cr.right - 1)) {
          return true;
        }
        if (clipsY && (cr.height <= 1 || rect.bottom <= cr.top + 1 || rect.top >= cr.bottom - 1)) {
          return true;
        }
        cur = composedParent(cur);
      }
      return false;
    }

    function collectUnisolatedText(root) {
      let out = '';
      for (const node of root.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          out += node.textContent;
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          if (node instanceof SVGElement || node.matches('[aria-hidden="true"], script, style, noscript, template')) continue;
          if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const childStyle = window.getComputedStyle(node);
          if (childStyle.direction === 'rtl' || node.tagName === 'BDI') {
            continue;
          }
          out += collectUnisolatedText(node);
        }
      }
      return out;
    }

    function findLeakedKey(text) {
      const cleaned = text
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\S+@\S+\.\S+/g, '');

      for (const m of cleaned.matchAll(DOT_KEY_RE)) {
        const candidate = m[0];
        if (/^v?\d+\.\d+\.\d+$/i.test(candidate)) continue;
        const lastSegment = candidate.split('.').pop().toLowerCase();
        if (COMMON_TLDS.has(lastSegment) || COMMON_FILE_EXTENSIONS.has(lastSegment)) continue;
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

    const docIsRtl = document.body || document.documentElement
      ? window.getComputedStyle(document.body || document.documentElement).direction === 'rtl'
      : false;

    function collectAllElements(root, out = []) {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) collectAllElements(el.shadowRoot, out);
      }
      return out;
    }

    if (document.body) {
      const els = collectAllElements(document.body);
      for (const el of els) {
        if (el instanceof SVGElement || el.closest('svg, [aria-hidden="true"], template, code, pre, kbd, samp')) continue;
        const details = el.closest('details:not([open])');
        if (details && !el.closest('summary')) continue;
        if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION', 'OPTGROUP'].includes(el.tagName)) continue;
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const style = window.getComputedStyle(el);

        const rect = el.getBoundingClientRect();
        if (isClippedSrOnly(style, rect)) continue;
        if (rect.bottom + window.scrollY <= 0 || rect.right + window.scrollX <= 0) continue;
        if (isHiddenByClippingAncestor(el, rect)) continue;

        const selector = getSelector(el);

        // Inspect direct text nodes
        const directText = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent.trim())
          .join(' ')
          .trim();

        if (directText) {
          inspectString(directText, el, selector, rect);

          const effectiveText = collectUnisolatedText(el).trim() || directText;
          if (style.direction !== 'rtl' && startsWithRtlText(effectiveText)) {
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

        // Inspect input/textarea placeholders, button-type input labels & aria-labels
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          const placeholder = (el.getAttribute('placeholder') || '').trim();
          if (placeholder) inspectString(placeholder, el, selector, rect, 'placeholder');
        }
        if (el.tagName === 'INPUT') {
          const inputType = (el.getAttribute('type') || 'text').toLowerCase();
          if (['submit', 'button', 'reset'].includes(inputType)) {
            const btnValue = (el.getAttribute('value') || '').trim();
            if (btnValue) inspectString(btnValue, el, selector, rect, 'value');
          }
        }
        const ariaLabel = (el.getAttribute('aria-label') || '').trim();
        if (ariaLabel) inspectString(ariaLabel, el, selector, rect, 'aria-label');
      }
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
