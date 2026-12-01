/**
 * Layout Health Probe
 * Catches visual breakage that is common right after a site is built or translated:
 * - HORIZONTAL_SCROLL_CULPRIT: which element makes the page scroll sideways
 * - INTERACTIVE_OCCLUDED: links, buttons and inputs covered by another layer
 * - TEXT_IMAGE_COLLISION: text drawn over an image or touching it with no gap
 * - ORPHAN_WRAP: a heading, nav link or button whose last line is one word
 * - NAV_UNINTENDED_WRAP: a horizontal header/nav menu that broke onto a second row
 * - CRUSHED_ELEMENT: a text box squeezed so narrow that words break per character
 * - BROKEN_IMAGE / IMAGE_ASPECT_DISTORTION: failed images and stretched photos
 * - SILENT_CLIPPING: text cut in half by an overflow:hidden container with no ellipsis
 * - INVISIBLE_TEXT: text whose color nearly matches its background (contrast < 2.0)
 *
 * Every rule ignores hidden, sr-only, aria-hidden and fully clipped content, and
 * reports rects in viewport coordinates at the page's original scroll position.
 */

export const LAYOUT_RULES = Object.freeze([
  'HORIZONTAL_SCROLL_CULPRIT',
  'INTERACTIVE_OCCLUDED',
  'TEXT_IMAGE_COLLISION',
  'ORPHAN_WRAP',
  'NAV_UNINTENDED_WRAP',
  'CRUSHED_ELEMENT',
  'BROKEN_IMAGE',
  'IMAGE_ASPECT_DISTORTION',
  'SILENT_CLIPPING',
  'INVISIBLE_TEXT'
]);

export async function runLayoutProbe(page, options = {}) {
  const { ignoreSelector = '' } = options;

  return page.evaluate(async ({ ignoreSel }) => {
    const issues = [];
    const MAX_PER_RULE = 20;
    const counts = new Map();
    function report(issue) {
      const count = counts.get(issue.code) ?? 0;
      if (count >= MAX_PER_RULE) return;
      counts.set(issue.code, count + 1);
      issues.push({ probe: 'layout', ...issue });
    }

    if (!document.body) return issues;
    if (ignoreSel) {
      try {
        document.querySelector(ignoreSel);
      } catch {
        throw new Error(`Invalid CSS selector for --ignore-selector: "${ignoreSel}"`);
      }
    }

    // ---------------------------------------------------------------- helpers
    const styleCache = new Map();
    const css = (el) => {
      let style = styleCache.get(el);
      if (!style) {
        style = window.getComputedStyle(el);
        styleCache.set(el, style);
      }
      return style;
    };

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
        const cls = Array.from(cur.classList || [])
          .filter((c) => !c.startsWith('__llqa'))
          .slice(0, 2)
          .map((c) => `.${CSS.escape(c)}`)
          .join('');
        part += cls;
        const parent = cur.parentElement;
        if (parent) {
          const sameTag = Array.from(parent.children).filter((s) => s.tagName === cur.tagName);
          if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
        }
        parts.unshift(part);
        cur = parent;
      }
      return parts.join(' > ');
    }

    const composedParent = (el) => el.assignedSlot || el.parentElement || el.getRootNode().host || null;

    function isClippedSrOnly(style, rect) {
      if (rect.width <= 1 || rect.height <= 1) return true;
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clip === 'rect(1px, 1px, 1px, 1px)') return true;
      if (style.clipPath && /^inset\((50|100)%/.test(style.clipPath)) return true;
      return false;
    }

    function isHiddenByClippingAncestor(el, rect) {
      let cur = composedParent(el);
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = css(cur);
        if (st.display === 'contents') {
          cur = composedParent(cur);
          continue;
        }
        const cr = cur.getBoundingClientRect();
        if (isClippedSrOnly(st, cr)) return true;
        const clipsX = st.overflowX !== 'visible';
        const clipsY = st.overflowY !== 'visible';
        if (clipsX && (cr.width <= 1 || rect.right <= cr.left + 1 || rect.left >= cr.right - 1)) return true;
        if (clipsY && (cr.height <= 1 || rect.bottom <= cr.top + 1 || rect.top >= cr.bottom - 1)) return true;
        cur = composedParent(cur);
      }
      return false;
    }

    const visibleCache = new Map();
    function isVisible(el) {
      if (visibleCache.has(el)) return visibleCache.get(el);
      let visible = true;
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') visible = false;
      else if (el.closest('[aria-hidden="true"], template')) visible = false;
      else if (ignoreSel && el.closest(ignoreSel)) visible = false;
      else {
        const details = el.closest('details:not([open])');
        if (details && !el.closest('summary')) visible = false;
        else if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) visible = false;
        else {
          const rect = el.getBoundingClientRect();
          if (isClippedSrOnly(css(el), rect)) visible = false;
          else if (rect.bottom + window.scrollY <= 0 || rect.right + window.scrollX <= 0) visible = false;
          else if (isHiddenByClippingAncestor(el, rect)) visible = false;
        }
      }
      visibleCache.set(el, visible);
      return visible;
    }

    function clipRectToAncestors(rect, el) {
      let { left, top, right, bottom } = rect;
      let cur = composedParent(el);
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = css(cur);
        if (st.display !== 'contents') {
          const clipsX = st.overflowX !== 'visible';
          const clipsY = st.overflowY !== 'visible';
          if (clipsX || clipsY) {
            const cr = cur.getBoundingClientRect();
            if (clipsX) {
              left = Math.max(left, cr.left);
              right = Math.min(right, cr.right);
            }
            if (clipsY) {
              top = Math.max(top, cr.top);
              bottom = Math.min(bottom, cr.bottom);
            }
            if (right - left <= 1 || bottom - top <= 1) return null;
          }
        }
        cur = composedParent(cur);
      }
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }

    function roundRect(r) {
      return {
        x: Math.round(r.left ?? r.x),
        y: Math.round(r.top ?? r.y),
        width: Math.round(r.width),
        height: Math.round(r.height)
      };
    }

    function unionRects(rects) {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const r of rects) {
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      }
      return left === Infinity ? null : { left, top, right, bottom, width: right - left, height: bottom - top };
    }

    const hasDirectText = (el) => Array.from(el.childNodes)
      .some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0);

    const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'br', 'hr', 'template', 'option', 'optgroup', 'datalist', 'head', 'meta', 'link', 'title']);
    const FORM_TAGS = new Set(['input', 'textarea', 'select', 'option']);

    function collectAllElements(root, out = []) {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) collectAllElements(el.shadowRoot, out);
      }
      return out;
    }

    const allElements = collectAllElements(document.body)
      .filter((el) => !SKIP_TAGS.has(el.tagName.toLowerCase()));

    // Visible text line boxes for an element (optionally only its direct text nodes)
    function textLineRects(el, directOnly = false) {
      const rects = [];
      const nodes = [];
      if (directOnly) {
        for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) nodes.push(n);
      } else {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
          if (!n.textContent.trim()) continue;
          const parent = n.parentElement;
          if (!parent || (parent !== el && !isVisible(parent))) continue;
          nodes.push(n);
        }
      }
      for (const node of nodes) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width > 0.5 && r.height > 0.5) rects.push(r);
        }
      }
      return rects;
    }

    // Groups line-box fragments into visual lines by vertical center.
    function groupLines(rects) {
      const sorted = [...rects].sort((a, b) => (a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
      const lines = [];
      for (const r of sorted) {
        const mid = (r.top + r.bottom) / 2;
        const line = lines[lines.length - 1];
        if (line && Math.abs(mid - line.mid) < Math.max(2, Math.min(r.height, line.height) / 2)) {
          line.rects.push(r);
        } else {
          lines.push({ mid, height: r.height, rects: [r] });
        }
      }
      return lines;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const startScrollX = window.scrollX;
    const startScrollY = window.scrollY;

    // ------------------------------------------- 1. HORIZONTAL_SCROLL_CULPRIT
    const scrollWidth = document.documentElement.scrollWidth;
    if (scrollWidth > vw + 1) {
      const rtl = css(document.documentElement).direction === 'rtl';
      const crossesViewport = (r) => (rtl ? r.left < -1 - startScrollX : r.right > vw + 1 - startScrollX);
      const excessOf = (r) => Math.round(rtl ? -(r.left + startScrollX) : r.right + startScrollX - vw);
      const insideFixedOrClipped = (el) => {
        for (let cur = composedParent(el); cur && cur !== document.documentElement; cur = composedParent(cur)) {
          const st = css(cur);
          if (st.position === 'fixed') return true;
          if (cur !== document.body && st.display !== 'contents' && st.overflowX !== 'visible') return true;
        }
        return false;
      };
      const culprits = [];
      for (const el of allElements) {
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
        if (ignoreSel && el.closest(ignoreSel)) continue;
        const st = css(el);
        if (st.position === 'fixed' || st.display === 'contents') continue;
        if (!el.checkVisibility({ visibilityProperty: true })) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) continue;
        let crossing = crossesViewport(rect) ? rect : null;
        let viaText = false;
        if (!crossing && st.overflowX === 'visible' && hasDirectText(el)) {
          const text = unionRects(textLineRects(el, true));
          if (text && crossesViewport(text)) {
            crossing = text;
            viaText = true;
          }
        }
        if (!crossing || insideFixedOrClipped(el)) continue;
        // Report only where the overflow starts: the element crosses while its parent box fits.
        const parent = composedParent(el);
        if (parent && parent !== document.body && parent !== document.documentElement && !viaText) {
          const parentStyle = css(parent);
          if (parentStyle.display !== 'contents' && crossesViewport(parent.getBoundingClientRect())) continue;
        }
        culprits.push({ el, rect: crossing, viaText, excessPx: excessOf(crossing) });
      }
      culprits.sort((a, b) => b.excessPx - a.excessPx);
      for (const { el, rect, viaText, excessPx } of culprits.slice(0, 5)) {
        const st = css(el);
        const selector = buildSelector(el);
        const hint = viaText
          ? 'an unbreakable string (allow wrapping with overflow-wrap: anywhere, or scroll it with overflow-x: auto)'
          : st.width && /px$/.test(st.width) && parseFloat(st.width) > vw
            ? `a width of ${Math.round(parseFloat(st.width))}px wider than the viewport (use max-width: 100%)`
            : 'a box wider than the viewport (check fixed widths, min-width, flex children without min-width: 0, wide tables and <pre>)';
        report({
          code: 'HORIZONTAL_SCROLL_CULPRIT',
          severity: 'critical',
          selector,
          textSample: (el.innerText || '').trim().slice(0, 60) || undefined,
          message: `${selector} extends ${excessPx}px past the ${vw}px viewport and makes the page scroll horizontally; cause: ${hint}.`,
          pixelBudget: { maxWidthPx: vw, contentWidthPx: Math.round(rect.width), excessPx },
          recommendation: 'Constrain this element (max-width: 100%, min-width: 0 on flex/grid children, overflow-wrap: anywhere for long strings, or overflow-x: auto for tables and code).',
          rect: roundRect(rect)
        });
      }
    }

    // ------------------------------------------------ 2. INTERACTIVE_OCCLUDED
    {
      const controls = allElements.filter((el) => {
        if (!el.matches('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"]')) return false;
        if (el.matches(':disabled, [aria-disabled="true"], [inert], [inert] *')) return false;
        if (css(el).pointerEvents === 'none') return false;
        return isVisible(el);
      }).slice(0, 400);

      const scrollable = document.documentElement.scrollHeight > vh + 1;
      const occluders = new Map();
      const pointTarget = (el, x, y) => {
        const root = el.getRootNode();
        const finder = root.elementsFromPoint ? root : document;
        return finder.elementsFromPoint(x, y)[0] ?? null;
      };

      for (const el of controls) {
        let rect = el.getBoundingClientRect();
        let visible = clipRectToAncestors(rect, el);
        if (!visible || visible.width < 8 || visible.height < 8) continue;
        let dy = 0;
        let cy = (visible.top + visible.bottom) / 2;
        if ((cy < 0 || cy > vh) && scrollable && css(el).position !== 'fixed') {
          const target = window.scrollY + cy - vh / 2;
          window.scrollTo({ left: startScrollX, top: target, behavior: 'instant' });
          dy = window.scrollY - startScrollY;
          rect = el.getBoundingClientRect();
          visible = clipRectToAncestors(rect, el);
          if (!visible || visible.width < 8 || visible.height < 8) continue;
          cy = (visible.top + visible.bottom) / 2;
        }
        const cx = (visible.left + visible.right) / 2;
        if (cx < 0 || cx > vw || cy < 0 || cy > vh) continue;
        const top = pointTarget(el, cx, cy);
        if (!top || top === el || el.contains(top) || top.contains(el)) continue;
        if (top.shadowRoot && top.shadowRoot.contains(el)) continue;
        if (top.tagName.toLowerCase() === 'label' && top.control === el) continue;
        if (el.labels && Array.from(el.labels).includes(top)) continue;
        // Group by the covering fixed/sticky layer when there is one, so a header reports once.
        const layerRoot = overlayLayerRoot(top);
        const occluder = layerRoot && !layerRoot.contains(el) ? layerRoot : top;
        const pageRect = { left: rect.left, top: rect.top + dy, width: rect.width, height: rect.height };
        if (!occluders.has(occluder)) occluders.set(occluder, { occluder, items: [] });
        occluders.get(occluder).items.push({ el, rect: pageRect });
      }
      if (window.scrollX !== startScrollX || window.scrollY !== startScrollY) {
        window.scrollTo({ left: startScrollX, top: startScrollY, behavior: 'instant' });
      }

      for (const { occluder, items } of occluders.values()) {
        const occluderSelector = buildSelector(occluder);
        const covered = items.map(({ el }) => buildSelector(el));
        const first = items[0];
        const position = css(occluder).position;
        const layer = ['fixed', 'sticky'].includes(position) ? `${position} ` : '';
        report({
          code: 'INTERACTIVE_OCCLUDED',
          severity: 'critical',
          selector: covered.length === 1 ? covered[0] : `${covered[0]} (+${covered.length - 1} more)`,
          textSample: (first.el.innerText || first.el.value || first.el.getAttribute('aria-label') || '').trim().slice(0, 60) || undefined,
          occludedBy: occluderSelector,
          occludedElements: covered.slice(0, 10),
          message: `${covered.length} interactive element(s) cannot be clicked at their center because ${layer}${occluderSelector} is on top: ${covered.slice(0, 3).join(', ')}${covered.length > 3 ? ', …' : ''}.`,
          recommendation: 'Leave room for fixed/sticky headers (scroll-padding-top, padding-top on the content), move floating buttons out of the way, or fix the z-index/stacking context so the control is on top.',
          rect: roundRect(first.rect)
        });
      }
    }

    function overlayLayerRoot(el) {
      for (let cur = el; cur && cur !== document.body && cur !== document.documentElement; cur = composedParent(cur)) {
        const pos = css(cur).position;
        if (pos === 'fixed' || pos === 'sticky') return cur;
      }
      return null;
    }

    function hasBoxChrome(style) {
      const bg = style.backgroundColor;
      const hasBg = Boolean(bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') || style.backgroundImage !== 'none';
      return hasBg || ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(style[`border${s}Width`]) > 0);
    }

    // Text placed on purpose over an image: a badge, tooltip or caption box with its own background.
    function isPositionedChip(textEl, imageEl) {
      for (let cur = textEl; cur && cur !== document.body; cur = composedParent(cur)) {
        if (cur.contains(imageEl)) return false;
        const st = css(cur);
        if (['absolute', 'fixed'].includes(st.position) && hasBoxChrome(st)) return true;
      }
      return false;
    }

    // ------------------------------------------------ 3. TEXT_IMAGE_COLLISION
    {
      const images = allElements.filter((el) => {
        const tag = el.tagName.toLowerCase();
        if (tag !== 'img' && !(tag === 'svg' && !el.parentElement?.closest('svg'))) return false;
        if (!isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 24 && r.height >= 24;
      }).slice(0, 300).map((el) => {
        const rect = clipRectToAncestors(el.getBoundingClientRect(), el);
        return rect ? { el, rect, layer: overlayLayerRoot(el), selector: buildSelector(el) } : null;
      }).filter(Boolean);

      if (images.length) {
        const textEls = allElements.filter((el) => hasDirectText(el) && !FORM_TAGS.has(el.tagName.toLowerCase()) && isVisible(el)).slice(0, 2000);
        const seen = new Set();
        for (const textEl of textEls) {
          const lines = textLineRects(textEl, true)
            .map((r) => clipRectToAncestors(r, textEl))
            .filter(Boolean);
          if (!lines.length) continue;
          const layer = overlayLayerRoot(textEl);
          for (const img of images) {
            if (img.layer !== layer) continue;
            if (img.el.contains(textEl)) continue;
            const ir = img.rect;
            let worst = null;
            for (const lr of lines) {
              if (lr.right < ir.left - 3 || lr.left > ir.right + 3 || lr.bottom < ir.top - 3 || lr.top > ir.bottom + 3) continue;
              const overlapX = Math.min(lr.right, ir.right) - Math.max(lr.left, ir.left);
              const overlapY = Math.min(lr.bottom, ir.bottom) - Math.max(lr.top, ir.top);
              if (overlapX > 2 && overlapY > 2) {
                const area = overlapX * overlapY;
                if (!worst || worst.kind !== 'overlap' || area > worst.area) worst = { kind: 'overlap', lr, overlapX, overlapY, area };
              } else if (!worst) {
                // Side by side with real vertical overlap, or stacked with real horizontal overlap.
                const gapX = Math.max(ir.left - lr.right, lr.left - ir.right);
                const gapY = Math.max(ir.top - lr.bottom, lr.top - ir.bottom);
                if (gapX >= -2 && gapX <= 2 && overlapY > 4) worst = { kind: 'touch', lr, gap: Math.max(0, gapX) };
                else if (gapY >= -2 && gapY <= 2 && overlapX > 4) worst = { kind: 'touch', lr, gap: Math.max(0, gapY) };
              }
            }
            if (!worst) continue;
            if (worst.kind === 'overlap') {
              const textBox = unionRects(lines);
              const contained = textBox.left >= ir.left - 1 && textBox.right <= ir.right + 1 &&
                textBox.top >= ir.top - 1 && textBox.bottom <= ir.bottom + 1;
              const imageIsBackdrop = ir.width * ir.height >= 4 * textBox.width * textBox.height;
              if (contained && imageIsBackdrop) continue; // caption or hero text laid over a large image
              if (isPositionedChip(textEl, img.el)) continue;
            }
            const textSelector = buildSelector(textEl);
            const key = `${textSelector}||${img.selector}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const union = unionRects([worst.lr, ir]);
            const overlap = worst.kind === 'overlap';
            report({
              code: 'TEXT_IMAGE_COLLISION',
              severity: overlap ? 'critical' : 'warning',
              selector: `${textSelector} <-> ${img.selector}`,
              textSample: textEl.textContent.trim().slice(0, 60),
              message: overlap
                ? `Text in ${textSelector} overlaps ${img.selector} by ${Math.round(worst.overlapX)}x${Math.round(worst.overlapY)}px.`
                : `Text in ${textSelector} touches ${img.selector} with a ${Math.round(worst.gap)}px gap.`,
              pixelBudget: overlap ? { requiredGapPx: Math.round(worst.overlapX), excessPx: Math.round(worst.overlapX) } : { requiredGapPx: 8, excessPx: Math.round(8 - worst.gap) },
              recommendation: overlap
                ? 'Reserve space for the image (padding on the text side, flex/grid gap) instead of absolute offsets or negative margins, so longer translations cannot run under it.'
                : 'Add spacing between the text and the image (gap, margin or padding of at least 4-8px).',
              rect: roundRect(union)
            });
          }
        }
      }
    }

    // --------------------------------------------------------- 4. ORPHAN_WRAP
    {
      const CJK = /[぀-ヿ㐀-鿿豈-﫿가-힯]/u;
      const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(document.documentElement.lang || undefined, { granularity: 'word' }) : null;
      const targets = allElements.filter((el) => el.matches('h1, h2, h3, header a, nav a, button, [role="button"]'));
      for (const el of targets) {
        if (!isVisible(el) || el.querySelector('br')) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 300 || !segmenter) continue;
        const st = css(el);
        if (st.writingMode !== 'horizontal-tb' || st.whiteSpace === 'nowrap' || st.whiteSpace === 'pre') continue;
        // Collect word segments with their line positions.
        const words = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.textContent.trim()) continue;
          if (node.parentElement !== el && !isVisible(node.parentElement)) continue;
          for (const seg of segmenter.segment(node.textContent)) {
            if (!seg.isWordLike) continue;
            const range = document.createRange();
            range.setStart(node, seg.index);
            range.setEnd(node, seg.index + seg.segment.length);
            const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
            if (!rects.length) continue;
            const r = rects[rects.length - 1];
            words.push({ text: seg.segment, rect: r, rects });
          }
        }
        if (words.length < 2) continue;
        const lines = groupLines(words.flatMap((w) => w.rects.map((r) => Object.assign(r, { __word: w }))));
        if (lines.length < 2) continue;
        const last = lines[lines.length - 1];
        const lastWords = [...new Set(last.rects.map((r) => r.__word))];
        const lastText = lastWords.map((w) => w.text).join('');
        const isCjk = CJK.test(lastText);
        const orphan = isCjk ? [...lastText].filter((ch) => CJK.test(ch)).length <= 2 : lastWords.length === 1;
        if (!orphan) continue;
        // A word that starts on an earlier line and wraps onto the last line is not an orphan.
        if (lastWords.some((w) => w.rects.length > 1)) continue;
        let container = el;
        while (container && css(container).display.startsWith('inline') && container.parentElement) container = container.parentElement;
        const cst = css(container);
        const containerWidth = container.clientWidth - (parseFloat(cst.paddingLeft) || 0) - (parseFloat(cst.paddingRight) || 0);
        const lastBox = unionRects(last.rects);
        if (!(containerWidth > 0) || lastBox.width >= containerWidth * 0.25) continue;
        const selector = buildSelector(el);
        report({
          code: 'ORPHAN_WRAP',
          severity: 'warning',
          selector,
          textSample: text.slice(0, 60),
          message: `${selector} wraps onto ${lines.length} lines and the last line holds only "${lastText}" (${Math.round(lastBox.width)}px of ${Math.round(containerWidth)}px).`,
          pixelBudget: { containerWidthPx: Math.round(containerWidth), contentWidthPx: Math.round(lastBox.width), excessPx: Math.round(lastBox.width) },
          recommendation: 'Use text-wrap: balance (headings) or text-wrap: pretty, reduce the font size at this breakpoint, widen the container, or shorten the copy.',
          rect: roundRect(el.getBoundingClientRect())
        });
      }
    }

    // ------------------------------------------------- 5. NAV_UNINTENDED_WRAP
    {
      // Site header and primary navigation only: link groups inside page content
      // (resource chips, tag lists, footers) are allowed to wrap.
      const CONTENT = 'main, article, aside, section, details, footer, [role="main"], [role="contentinfo"], [role="complementary"]';
      const isSiteHeader = (header) => Boolean(header) && !header.parentElement?.closest(CONTENT);
      const roots = allElements.filter((el) => {
        if (el.matches('header, [role="banner"]')) return isSiteHeader(el) && isVisible(el);
        if (el.matches('nav, [role="navigation"]')) {
          return (isSiteHeader(el.closest('header, [role="banner"]')) || !el.closest(CONTENT)) && isVisible(el);
        }
        return false;
      });
      const groups = new Map();
      for (const root of roots) {
        for (const link of root.querySelectorAll('a[href], button, [role="menuitem"], [role="tab"]')) {
          if (!isVisible(link)) continue;
          const li = link.closest('li');
          const item = li && root.contains(li) ? li : link;
          const parent = item.parentElement;
          if (!parent) continue;
          if (!groups.has(parent)) groups.set(parent, new Set());
          groups.get(parent).add(item);
        }
      }
      for (const [parent, itemSet] of groups) {
        const items = [...itemSet];
        if (items.length < 3) continue;
        const pst = css(parent);
        const flexRow = pst.display.includes('flex') && pst.flexDirection.startsWith('row');
        const inlineRow = items.every((item) => {
          const ist = css(item);
          return ist.display.startsWith('inline') || ist.float !== 'none';
        });
        if (!flexRow && !inlineRow) continue;
        const boxes = items.map((item) => ({ item, rect: item.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0);
        if (boxes.length < 3) continue;
        const height = Math.min(...boxes.map(({ rect }) => rect.height));
        const firstTop = Math.min(...boxes.map(({ rect }) => rect.top));
        const wrapped = boxes.filter(({ rect }) => rect.top - firstTop > height * 0.5);
        if (!wrapped.length) continue;
        const rowTops = [];
        for (const { rect } of [...boxes].sort((a, b) => a.rect.top - b.rect.top)) {
          if (!rowTops.length || rect.top - rowTops[rowTops.length - 1] > height * 0.5) rowTops.push(rect.top);
        }
        const selector = buildSelector(parent);
        const union = unionRects(boxes.map(({ rect }) => rect));
        const wrappedWidth = Math.round(wrapped.reduce((sum, { rect }) => sum + rect.width, 0));
        const names = wrapped.map(({ item }) => (item.innerText || '').trim()).filter(Boolean).slice(0, 4);
        report({
          code: 'NAV_UNINTENDED_WRAP',
          severity: 'warning',
          selector,
          textSample: names.join(' | ').slice(0, 60) || undefined,
          message: `Navigation ${selector} breaks onto ${rowTops.length} rows; ${wrapped.length} of ${boxes.length} items moved to a lower row${names.length ? ` (${names.join(', ')})` : ''}.`,
          pixelBudget: { containerWidthPx: Math.round(parent.clientWidth), contentWidthPx: Math.round(union.width), excessPx: wrappedWidth },
          recommendation: 'Collapse the menu into a "More" dropdown or hamburger at this width, reduce item padding/gap, or allow horizontal scrolling (overflow-x: auto; flex-wrap: nowrap).',
          rect: roundRect(union)
        });
      }
    }

    // ----------------------------------------------------- 6. CRUSHED_ELEMENT
    for (const el of allElements) {
      if (!hasDirectText(el) || FORM_TAGS.has(el.tagName.toLowerCase())) continue;
      const st = css(el);
      if (st.display.startsWith('inline') && st.display !== 'inline-block' && st.display !== 'inline-flex') continue;
      if (st.writingMode !== 'horizontal-tb' || st.display === 'contents') continue;
      const text = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim();
      if ([...text].length < 3) continue;
      const fontSize = parseFloat(st.fontSize) || 16;
      const contentWidth = el.clientWidth - (parseFloat(st.paddingLeft) || 0) - (parseFloat(st.paddingRight) || 0);
      if (!(contentWidth >= 0) || contentWidth >= fontSize * 2) continue;
      if (!isVisible(el)) continue;
      const lines = groupLines(textLineRects(el, true));
      if (lines.length < 3) continue;
      const selector = buildSelector(el);
      report({
        code: 'CRUSHED_ELEMENT',
        severity: 'warning',
        selector,
        textSample: text.slice(0, 60),
        message: `${selector} is squeezed to ${Math.round(contentWidth)}px (less than 2x its ${Math.round(fontSize)}px font) and its text breaks across ${lines.length} lines, one or two characters per line.`,
        pixelBudget: { containerWidthPx: Math.round(contentWidth), contentWidthPx: Math.round(fontSize * 2), excessPx: Math.round(fontSize * 2 - contentWidth) },
        recommendation: 'Give the element a min-width (or flex-shrink: 0 / a minmax() grid track), let its siblings shrink with min-width: 0, or wrap the row at narrow widths.',
        rect: roundRect(el.getBoundingClientRect())
      });
    }

    // ------------------------------------- 7. BROKEN_IMAGE / IMAGE_ASPECT_DISTORTION
    {
      const imgs = allElements.filter((el) => el.tagName.toLowerCase() === 'img' && !(ignoreSel && el.closest(ignoreSel)));
      for (const img of imgs) {
        if (!img.checkVisibility()) continue;
        if (img.closest('[aria-hidden="true"], template')) continue;
        const source = img.currentSrc || img.getAttribute('src') || '';
        const rect = img.getBoundingClientRect();
        const selector = buildSelector(img);
        if (img.complete && img.naturalWidth === 0 && (img.getAttribute('src') || img.getAttribute('srcset'))) {
          if (rect.width * rect.height <= 4) continue; // tracking pixels and collapsed decorative images
          const decoded = await img.decode().then(() => true, () => false);
          if (decoded) continue; // e.g. an SVG with no intrinsic size
          report({
            code: 'BROKEN_IMAGE',
            severity: 'critical',
            selector,
            textSample: img.alt?.slice(0, 60) || undefined,
            message: `Image ${selector} failed to load or decode (${source.slice(0, 120) || 'no source'}).`,
            recommendation: 'Fix the image path (relative paths, letter case, locale-specific asset folders) or the server response, and give it alt text and explicit dimensions.',
            rect: roundRect(rect)
          });
          continue;
        }
        if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) continue;
        if (/\.svg(?:[?#]|$)|^data:image\/svg/i.test(source)) continue; // SVG keeps its aspect ratio
        const st = css(img);
        if (st.objectFit !== 'fill') continue;
        if (!isVisible(img)) continue;
        const w = rect.width - (parseFloat(st.paddingLeft) || 0) - (parseFloat(st.paddingRight) || 0) -
          (parseFloat(st.borderLeftWidth) || 0) - (parseFloat(st.borderRightWidth) || 0);
        const h = rect.height - (parseFloat(st.paddingTop) || 0) - (parseFloat(st.paddingBottom) || 0) -
          (parseFloat(st.borderTopWidth) || 0) - (parseFloat(st.borderBottomWidth) || 0);
        if (w < 8 || h < 8) continue;
        const natural = img.naturalWidth / img.naturalHeight;
        const rendered = w / h;
        const error = Math.abs(rendered / natural - 1);
        if (error <= 0.15) continue;
        report({
          code: 'IMAGE_ASPECT_DISTORTION',
          severity: 'warning',
          selector,
          textSample: img.alt?.slice(0, 60) || undefined,
          message: `Image ${selector} is ${rendered > natural ? 'stretched wide' : 'squashed'}: rendered ${Math.round(w)}x${Math.round(h)} (ratio ${rendered.toFixed(2)}) vs. natural ${img.naturalWidth}x${img.naturalHeight} (ratio ${natural.toFixed(2)}), ${Math.round(error * 100)}% off.`,
          pixelBudget: { containerWidthPx: Math.round(w), contentWidthPx: Math.round(h * natural), excessPx: Math.round(Math.abs(w - h * natural)) },
          recommendation: 'Add object-fit: cover (or contain), or set only one dimension and height: auto / aspect-ratio so the image keeps its proportions.',
          rect: roundRect(rect)
        });
      }
    }

    // ----------------------------------------------------- 8. SILENT_CLIPPING
    {
      const isLineClamped = (st) => parseInt(st.lineClamp, 10) > 0 || parseInt(st.webkitLineClamp, 10) > 0;
      const isInlineTextWrapper = (el) => el.children.length > 0 && !el.shadowRoot &&
        Array.from(el.children).every((child) => {
          const cs = css(child);
          return SKIP_TAGS.has(child.tagName.toLowerCase()) || ['absolute', 'fixed'].includes(cs.position) ||
            cs.display === 'none' || cs.display.startsWith('inline');
        });
      const clippers = allElements.filter((el) => {
        const st = css(el);
        const clipsX = ['hidden', 'clip'].includes(st.overflowX);
        const clipsY = ['hidden', 'clip'].includes(st.overflowY);
        if (!clipsX && !clipsY) return false;
        if (st.textOverflow === 'ellipsis' || isLineClamped(st)) return false;
        if (st.maskImage && st.maskImage !== 'none') return false;
        if (st.webkitMaskImage && st.webkitMaskImage !== 'none') return false;
        // Elements whose own text is clipped are reported by the geometry probe.
        if (hasDirectText(el) || isInlineTextWrapper(el)) return false;
        const overX = clipsX && el.scrollWidth > el.clientWidth + 2;
        const overY = clipsY && el.scrollHeight > el.clientHeight + 2;
        return (overX || overY) && isVisible(el);
      });
      for (const el of clippers) {
        const st = css(el);
        const box = el.getBoundingClientRect();
        const clip = {
          left: box.left + (parseFloat(st.borderLeftWidth) || 0),
          top: box.top + (parseFloat(st.borderTopWidth) || 0),
          right: box.left + (parseFloat(st.borderLeftWidth) || 0) + el.clientWidth,
          bottom: box.top + (parseFloat(st.borderTopWidth) || 0) + el.clientHeight
        };
        const clipsX = ['hidden', 'clip'].includes(st.overflowX);
        const clipsY = ['hidden', 'clip'].includes(st.overflowY);
        let cut = null;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        let scanned = 0;
        while (!cut && (node = walker.nextNode()) && scanned < 400) {
          if (!node.textContent.trim()) continue;
          const parent = node.parentElement;
          if (!parent || parent.closest('svg, [aria-hidden="true"]')) continue;
          if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          // Only the innermost clipping container reports a cut line.
          let inner = null;
          for (let cur = parent; cur && cur !== el; cur = composedParent(cur)) {
            const cs = css(cur);
            if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || ['absolute', 'fixed'].includes(cs.position)) {
              inner = cur;
              break;
            }
          }
          if (inner) continue;
          scanned++;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) {
            if (r.width <= 1 || r.height <= 1) continue;
            const straddleY = clipsY && ((r.top < clip.bottom - 2 && r.bottom > clip.bottom + 1) || (r.bottom > clip.top + 2 && r.top < clip.top - 1)) &&
              r.right > clip.left && r.left < clip.right;
            const straddleX = clipsX && ((r.left < clip.right - 2 && r.right > clip.right + 1) || (r.right > clip.left + 2 && r.left < clip.left - 1)) &&
              r.bottom > clip.top && r.top < clip.bottom;
            if (straddleY || straddleX) {
              cut = { node, rect: r, axis: straddleY ? 'y' : 'x' };
              break;
            }
          }
        }
        if (!cut) continue;
        const selector = buildSelector(el);
        const excessPx = cut.axis === 'y' ? Math.round(el.scrollHeight - el.clientHeight) : Math.round(el.scrollWidth - el.clientWidth);
        report({
          code: 'SILENT_CLIPPING',
          severity: 'warning',
          selector,
          textSample: cut.node.textContent.trim().slice(0, 60),
          message: `${selector} (overflow: hidden, no ellipsis) cuts text ${cut.axis === 'y' ? 'at its bottom/top edge' : 'at its side edge'}; ${excessPx}px of content is hidden without any visual hint.`,
          pixelBudget: cut.axis === 'y'
            ? { containerHeightPx: Math.round(el.clientHeight), contentHeightPx: Math.round(el.scrollHeight), excessPx }
            : { containerWidthPx: Math.round(el.clientWidth), contentWidthPx: Math.round(el.scrollWidth), excessPx },
          recommendation: 'Replace the fixed height/width with min-height or let the box grow; if truncation is intended, use text-overflow: ellipsis or line-clamp so readers can tell text is missing.',
          rect: roundRect(box)
        });
      }
    }

    // ------------------------------------------------------ 9. INVISIBLE_TEXT
    {
      // OffscreenCanvas also works in XML documents, where createElement('canvas') is not an HTML canvas.
      const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;
      const colorCache = new Map();
      function rgba(color) {
        if (colorCache.has(color)) return colorCache.get(color);
        let value = null;
        if (ctx && color) {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = '#000';
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          value = a === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r, g, b, a: a / 255 };
        }
        colorCache.set(color, value);
        return value;
      }
      const over = (top, bottom) => {
        const a = top.a + bottom.a * (1 - top.a);
        if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
        const mix = (c) => (top[c] * top.a + bottom[c] * bottom.a * (1 - top.a)) / a;
        return { r: mix('r'), g: mix('g'), b: mix('b'), a };
      };
      const luminance = ({ r, g, b }) => {
        const ch = (v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
      };
      const contrast = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      // Effective background from ancestors; null when it cannot be known (images, gradients, positioned layers).
      function effectiveBackground(el) {
        const layers = [];
        for (let cur = el; cur; cur = composedParent(cur)) {
          const st = css(cur);
          if (st.display === 'contents') continue;
          if (st.backgroundImage !== 'none') return null;
          if (st.filter !== 'none' || st.mixBlendMode !== 'normal' || st.backdropFilter && st.backdropFilter !== 'none') return null;
          const bg = rgba(st.backgroundColor);
          if (bg && bg.a > 0) {
            layers.push(bg);
            if (bg.a >= 1) return layers.reduceRight((acc, layer) => over(layer, acc));
          }
          // A positioned layer without its own opaque background sits over unknown content.
          if (['absolute', 'fixed'].includes(st.position) && cur !== document.documentElement) return null;
          if (cur === document.documentElement) break;
        }
        const canvasColor = { r: 255, g: 255, b: 255, a: 1 };
        return layers.reduceRight((acc, layer) => over(layer, acc), canvasColor);
      }
      const textEls = allElements.filter((el) => hasDirectText(el) && !FORM_TAGS.has(el.tagName.toLowerCase())).slice(0, 2500);
      for (const el of textEls) {
        if (el.matches(':disabled, [aria-disabled="true"]')) continue;
        const st = css(el);
        if (st.textShadow !== 'none') continue;
        if (parseFloat(st.webkitTextStrokeWidth) > 0) continue;
        if (st.webkitBackgroundClip === 'text' || st.backgroundClip === 'text') continue;
        const fill = st.webkitTextFillColor && st.webkitTextFillColor !== st.color ? st.webkitTextFillColor : st.color;
        const fg = rgba(fill);
        if (!fg || fg.a === 0) continue;
        if (!isVisible(el)) continue;
        const background = effectiveBackground(el);
        if (!background) continue;
        const blended = over(fg, background);
        const ratio = contrast(blended, background);
        if (ratio >= 2) continue;
        const selector = buildSelector(el);
        const toHex = ({ r, g, b }) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
        report({
          code: 'INVISIBLE_TEXT',
          severity: 'warning',
          selector,
          textSample: el.textContent.trim().slice(0, 60),
          message: `Text in ${selector} is nearly invisible: ${toHex(blended)} on ${toHex(background)} has a contrast ratio of ${ratio.toFixed(2)}:1 (below 2.0).`,
          contrastRatio: Math.round(ratio * 100) / 100,
          recommendation: 'Set a text color for this theme/state (check dark mode and color-scheme overrides); aim for at least 4.5:1 (WCAG AA).',
          rect: roundRect(el.getBoundingClientRect())
        });
      }
    }

    return issues.map((issue) => Object.fromEntries(Object.entries(issue).filter(([, value]) => value !== undefined)));
  }, { ignoreSel: ignoreSelector });
}
