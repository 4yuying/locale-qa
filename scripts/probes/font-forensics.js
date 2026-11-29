/**
 * CDP Font Forensics Probe
 * Uses Chrome DevTools Protocol (CSS.getPlatformFontsForNode) to detect:
 * - Unintended CJK serif fallbacks across macOS, Windows, and Linux
 *   (PMingLiU, MingLiU, SimSun, MS Mincho, Hiragino Mincho ProN, YuMincho, Songti, Noto Serif CJK, etc.)
 * - Missing glyphs / LastResort / Adobe Blank fallback
 * - Missing or mismatched <html lang> attribute (distinguishing zh-Hant vs zh-Hans)
 */

import { randomUUID } from 'node:crypto';

const CJK_LOCALE_RE = /^(ja|zh|ko)(-|$)/i;

const LEGACY_CJK_SERIF_PATTERNS = [
  /mincho/i,          // MS Mincho, MS PMincho, Hiragino Mincho ProN, YuMincho, IPAexMincho
  /mingliu/i,         // PMingLiU, MingLiU
  /simsun/i,          // SimSun, NSimSun
  /songti/i,          // Songti SC, Songti TC
  /stsong/i,
  /uming/i,           // AR PL UMing
  /batang/i,
  /gungsuh/i,
  /noto\s*serif/i,    // Noto Serif CJK JP/TC/SC
  /dejavu\s*serif/i,
  /times(\s*new\s*roman)?/i
];

const SANS_WHITELIST_RE = /sans|gothic|hei|pingfang|meiryo|jhenghei|yahei|malgun|yu\s*gothic|hiragino\s*kaku/i;
const EDITORIAL_SERIF_RE = /\b(serif|georgia|garamond|baskerville|palatino|cambria|didot|bodoni|caslon|merriweather|playfair|lora|crimson|charter|hoefler|cochin|iowan|rockwell|book\s*antiqua)\b/i;
const GENERIC_SANS_KEYWORDS = new Set(['sans-serif', 'system-ui', '-apple-system', 'blinkmacsystemfont', 'ui-sans-serif']);
const GENERIC_SERIF_KEYWORDS = new Set(['serif', 'ui-serif']);
const MISSING_GLYPH_RE = /lastresort|tofu|notdef|adobe\s*blank/i;

const ZH_HANT_RE = /^zh-(hant|tw|hk|mo)(-|$)/i;
const ZH_HANS_RE = /^zh-(hans|cn|sg)(-|$)/i;

function isLocaleCompatible(htmlLang, expectedLocale) {
  const normHtml = htmlLang.toLowerCase();
  const normExp = expectedLocale.toLowerCase();
  if (normHtml === normExp) return true;

  if (ZH_HANT_RE.test(normExp)) return ZH_HANT_RE.test(normHtml);
  if (ZH_HANS_RE.test(normExp)) return ZH_HANS_RE.test(normHtml);

  return normHtml.split('-')[0] === normExp.split('-')[0];
}

function isSerifFamilyName(family) {
  if (!family || SANS_WHITELIST_RE.test(family)) return false;
  return LEGACY_CJK_SERIF_PATTERNS.some((re) => re.test(family)) || EDITORIAL_SERIF_RE.test(family);
}

function isSansIntent(computedFontFamily) {
  const tokens = (computedFontFamily || '')
    .split(',')
    .map((part) => part.trim().replace(/^["']|["']$/g, '').toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return false;
  if (tokens.some((token) => /\bmono(space)?\b/.test(token))) return false;
  if (tokens.some((token) => GENERIC_SANS_KEYWORDS.has(token))) return true;
  if (tokens.some((token) => GENERIC_SERIF_KEYWORDS.has(token))) return false;
  // Without an explicit generic fallback, honor an intentional serif primary family
  // (e.g. "Songti TC", "Georgia") while still catching mixed sans-first stacks ("Inter", "Songti TC").
  if (isSerifFamilyName(tokens[0])) return false;
  return true;
}

function isUnintendedSerifFont(familyName) {
  if (!familyName) return false;
  if (SANS_WHITELIST_RE.test(familyName)) return false;
  return LEGACY_CJK_SERIF_PATTERNS.some((re) => re.test(familyName)) || /\bserif\b/i.test(familyName);
}

export async function runFontForensicsProbe(page, expectedLocale = null, options = {}) {
  const { maxNodes = 80 } = options;
  const issues = [];
  const isCjkLocale = Boolean(expectedLocale && CJK_LOCALE_RE.test(expectedLocale));

  // 1. Check <html lang> attribute
  const langInfo = await page.evaluate(() => ({
    htmlLang: (document.documentElement?.getAttribute('lang') || '').trim(),
    isHtml: !/^(application|text)\/xml$/i.test(document.contentType || '') &&
      document.documentElement?.tagName?.toLowerCase() === 'html',
    hasBody: Boolean(document.body)
  }));

  if (langInfo.isHtml !== false) {
    if (!langInfo.htmlLang) {
      issues.push({
        probe: 'font-forensics',
        code: 'MISSING_HTML_LANG',
        severity: 'critical',
        selector: 'html',
        message: 'Document is missing <html lang="..."> attribute, which breaks CJK glyph selection and screen readers.',
        recommendation: `Set <html lang="${expectedLocale || 'en'}"> dynamically on locale switch.`
      });
    } else if (expectedLocale && !isLocaleCompatible(langInfo.htmlLang, expectedLocale)) {
      issues.push({
        probe: 'font-forensics',
        code: 'MISMATCHED_HTML_LANG',
        severity: isCjkLocale ? 'critical' : 'warning',
        selector: 'html',
        message: `<html lang="${langInfo.htmlLang}"> does not match expected locale "${expectedLocale}".`,
        recommendation: `Update <html lang="${expectedLocale}"> so browsers select the right Han glyph variants and line-breaking rules.`
      });
    }
  }

  if (langInfo.hasBody === false) return issues;

  // 2. CDP platform font inspection on all visible direct-text nodes
  const cdp = await page.context().newCDPSession(page);
  const marker = `data-qa-font-${randomUUID()}`;
  let markingStarted = false;
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    markingStarted = true;
    const tagged = await page.evaluate(({ limit, marker }) => {
      if (!document.body) return [];

      function buildSelector(el) {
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

      const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
      const NON_ASCII = /[^\x00-\x7F]/;
      const cjkPrimary = [];
      const cjkExtra = [];
      const nonAsciiPrimary = [];
      const nonAsciiExtra = [];
      const asciiPrimary = [];
      const asciiExtra = [];
      const seenStacks = { cjk: new Set(), nonAscii: new Set(), ascii: new Set() };
      const els = document.querySelectorAll('body *');

      for (const el of els) {
        if (el instanceof SVGElement || el.closest('svg') || el.closest('[aria-hidden="true"], template, code, pre')) continue;
        const details = el.closest('details:not([open])');
        if (details && !el.closest('summary')) continue;
        const tag = el.tagName.toLowerCase();
        if (['script', 'style', 'noscript', 'option', 'optgroup'].includes(tag)) continue;

        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const style = window.getComputedStyle(el);

        const directText = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent.trim())
          .join('');
        if (!directText) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        if (isClippedSrOnly(style, rect)) continue;
        if (rect.bottom + window.scrollY <= 0 || rect.right + window.scrollX <= 0) continue;
        if (isHiddenByClippingAncestor(el, rect)) continue;

        const hasCJK = CJK.test(directText);
        const hasNonAscii = !hasCJK && NON_ASCII.test(directText);
        const bucket = hasCJK ? 'cjk' : hasNonAscii ? 'nonAscii' : 'ascii';
        const isNewStack = !seenStacks[bucket].has(style.fontFamily);
        const primaryList = hasCJK ? cjkPrimary : hasNonAscii ? nonAsciiPrimary : asciiPrimary;
        const extraList = hasCJK ? cjkExtra : hasNonAscii ? nonAsciiExtra : asciiExtra;

        if (!isNewStack && primaryList.length + extraList.length >= limit) continue;

        const entry = {
          el,
          selector: buildSelector(el),
          fontFamily: style.fontFamily,
          hasCJK,
          textSample: directText.slice(0, 40),
          rawText: directText.slice(0, 120),
          rect: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height)
          }
        };

        if (isNewStack) {
          seenStacks[bucket].add(style.fontFamily);
          primaryList.push(entry);
        } else {
          extraList.push(entry);
        }
      }

      // Prioritize distinct CJK & non-ASCII font stacks before repeats so large homogeneous lists never starve rare stacks
      const selected = [
        ...cjkPrimary, ...nonAsciiPrimary, ...cjkExtra, ...nonAsciiExtra, ...asciiPrimary, ...asciiExtra
      ].slice(0, limit);
      if (selected.length === 0) return [];

      // Cross-platform Canvas .notdef tofu detection (works on Linux, Windows & macOS)
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      const ctx = typeof canvas.getContext === 'function'
        ? canvas.getContext('2d', { willReadFrequently: true })
        : null;
      const notdefCache = new Map();

      function glyphSig(ch, fontStr) {
        ctx.clearRect(0, 0, 32, 32);
        ctx.font = fontStr;
        ctx.fillStyle = '#000';
        ctx.textBaseline = 'top';
        ctx.fillText(ch, 2, 4);
        const d = ctx.getImageData(0, 0, 32, 32).data;
        let nonZero = 0;
        let hash = 2166136261;
        for (let i = 3; i < d.length; i += 4) {
          if (d[i] > 0) nonZero++;
          hash = Math.imul(hash ^ d[i], 16777619);
        }
        return { nonZero, hash: hash >>> 0 };
      }

      function detectMissingGlyphChar(text, fontFamily) {
        if (!ctx) return null;
        const fontStr = `20px ${fontFamily}`;
        let notdefSig = notdefCache.get(fontStr);
        if (!notdefSig) {
          notdefSig = glyphSig('\u0378', fontStr);
          notdefCache.set(fontStr, notdefSig);
        }
        const checked = new Set();
        for (const ch of text) {
          if (checked.has(ch) || /\s/.test(ch)) continue;
          // Skip ASCII printable (always covered) and zero-width format/control chars
          const cp = ch.codePointAt(0);
          if (cp < 0x80 || /\p{Cf}|\p{Cc}|\p{Mn}/u.test(ch)) continue;
          checked.add(ch);
          if (checked.size > 32) break;

          const sig = glyphSig(ch, fontStr);
          if (notdefSig.nonZero > 0) {
            if (sig.hash === notdefSig.hash && sig.nonZero === notdefSig.nonZero) return ch;
          } else if (sig.nonZero === 0 && (/[\p{L}\p{N}\p{Co}\p{Cn}]/u.test(ch) || cp >= 0xE000)) {
            return ch;
          }
        }
        return null;
      }

      return selected.map((entry, idx) => {
        const id = `qa-font-${idx}`;
        entry.el.setAttribute(marker, id);
        return {
          id,
          selector: entry.selector,
          fontFamily: entry.fontFamily,
          hasCJK: entry.hasCJK,
          textSample: entry.textSample,
          missingGlyphChar: detectMissingGlyphChar(entry.rawText, entry.fontFamily),
          rect: entry.rect
        };
      });
    }, { limit: maxNodes, marker });

    if (tagged.length === 0) return issues;

    const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
    const reportedSelectors = new Set();

    for (const item of tagged) {
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `[${marker}="${item.id}"]`
      });
      if (!nodeId) continue;

      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      const wantsSans = isSansIntent(item.fontFamily);

      let flaggedMissing = false;
      for (const font of fonts || []) {
        const family = font.familyName || '';

        if (MISSING_GLYPH_RE.test(family)) {
          flaggedMissing = true;
          issues.push({
            probe: 'font-forensics',
            code: 'MISSING_GLYPH_FALLBACK',
            severity: 'critical',
            selector: item.selector,
            textSample: item.textSample,
            message: `Element ${item.selector} rendered with fallback font "${family}" (missing glyphs).`,
            metrics: { computedFontFamily: item.fontFamily, renderedFonts: fonts },
            recommendation: 'Include a complete fallback font covering this locale script.',
            rect: item.rect
          });
        }
      }

      if (!flaggedMissing && item.missingGlyphChar) {
        const hex = item.missingGlyphChar.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
        issues.push({
          probe: 'font-forensics',
          code: 'MISSING_GLYPH_FALLBACK',
          severity: 'critical',
          selector: item.selector,
          textSample: item.textSample,
          message: `Element ${item.selector} contains missing glyph U+${hex} rendered as .notdef tofu.`,
          metrics: { computedFontFamily: item.fontFamily, missingCodePoint: `U+${hex}` },
          recommendation: 'Add a font supporting this Unicode block or replace the unsupported glyph.',
          rect: item.rect
        });
      }

      if (item.hasCJK && wantsSans) {
        const serifFallbacks = (fonts || []).filter((f) => isUnintendedSerifFont(f.familyName));
        if (serifFallbacks.length > 0 && !reportedSelectors.has(item.selector)) {
          reportedSelectors.add(item.selector);
          const totalGlyphs = (fonts || []).reduce((sum, f) => sum + (f.glyphCount || 0), 0);
          const fallbackGlyphs = serifFallbacks.reduce((sum, f) => sum + (f.glyphCount || 0), 0);

          issues.push({
            probe: 'font-forensics',
            code: 'UNINTENDED_CJK_SERIF_FALLBACK',
            severity: 'critical',
            selector: item.selector,
            textSample: item.textSample,
            message: `CJK text in ${item.selector} intended sans-serif (${item.fontFamily}) but rendered with serif font "${serifFallbacks.map((f) => f.familyName).join(', ')}".`,
            metrics: {
              computedFontFamily: item.fontFamily,
              renderedFonts: (fonts || []).map((f) => ({
                familyName: f.familyName,
                isCustomFont: f.isCustomFont,
                glyphCount: f.glyphCount
              })),
              serifFallbackRatio: totalGlyphs > 0 ? Number((fallbackGlyphs / totalGlyphs).toFixed(2)) : 1
            },
            recommendation: 'Add explicit CJK sans-serif fonts ("Noto Sans JP", "Hiragino Sans", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei") before generic sans-serif.',
            rect: item.rect
          });
        } else if (
          !reportedSelectors.has(item.selector) &&
          LEGACY_CJK_SERIF_PATTERNS.some((re) => re.test(item.fontFamily))
        ) {
          // Catch legacy serif font declared inside a sans-serif font stack even on OSes lacking that font (e.g. PMingLiU on macOS)
          reportedSelectors.add(item.selector);
          issues.push({
            probe: 'font-forensics',
            code: 'UNINTENDED_CJK_SERIF_FALLBACK',
            severity: 'critical',
            selector: item.selector,
            textSample: item.textSample,
            message: `CJK text in ${item.selector} specifies legacy CJK serif font inside a sans-serif stack (${item.fontFamily}).`,
            metrics: { computedFontFamily: item.fontFamily, renderedFonts: fonts || [] },
            recommendation: 'Remove legacy serif fonts (PMingLiU, SimSun, MS Mincho, Hiragino Mincho) from sans-serif font stacks.',
            rect: item.rect
          });
        }
      }
    }
  } finally {
    if (markingStarted) {
      await page.evaluate((attr) => {
        document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
      }, marker).catch(() => {});
    }
    await cdp.detach().catch(() => {});
  }

  return issues;
}
