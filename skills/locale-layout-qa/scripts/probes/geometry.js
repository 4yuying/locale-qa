/**
 * Geometry & Collision Probe
 * Detects:
 * - Page-level horizontal overflow
 * - Horizontal & vertical text overflow (clipped and unclipped) and ellipsis truncation
 * - Parent container bounds escapes
 * - True visual AABB collisions using Range text line-boxes (float-safe & inline-wrap-safe)
 * Automatically filters SVG internals, aria-hidden decorative nodes, sr-only, and clipped/collapsed drawers.
 */

export async function runGeometryProbe(page, options = {}) {
  const { ignoreSelector = '' } = options;

  return page.evaluate(({ ignoreSel }) => {
    const issues = [];
    const EPSILON = 2;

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
        // A display:contents ancestor (including a slot) has no box to clip.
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

    function isVisible(el) {
      if (el instanceof SVGElement || el.closest('svg')) return false;
      if (el.closest('[aria-hidden="true"], template')) return false;
      const details = el.closest('details:not([open])');
      if (details && !el.closest('summary')) return false;

      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (isClippedSrOnly(style, rect)) return false;
      // Ignore off-screen skip links / sr-only positioned above or to the far left of document
      if (rect.bottom + window.scrollY <= 0 || rect.right + window.scrollX <= 0) return false;
      if (isHiddenByClippingAncestor(el, rect)) return false;
      return true;
    }

    function isIntentionallyScrollable(style, axis) {
      const val = axis === 'x' ? style.overflowX : style.overflowY;
      return val === 'auto' || val === 'scroll';
    }

    function isInteractiveOrLabel(el) {
      const tag = el.tagName.toLowerCase();
      if (['button', 'a', 'label', 'th', 'dt', 'h1', 'h2', 'h3', 'h4'].includes(tag)) return true;
      const role = el.getAttribute('role') || '';
      return ['button', 'tab', 'menuitem', 'link', 'heading'].includes(role);
    }

    function hasDirectText(el) {
      return Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0);
    }

    function hasVisibleBoxChrome(style) {
      const bg = style.backgroundColor;
      const hasBg = Boolean(bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent');
      const hasBorder =
        parseFloat(style.borderTopWidth) > 0 ||
        parseFloat(style.borderRightWidth) > 0 ||
        parseFloat(style.borderBottomWidth) > 0 ||
        parseFloat(style.borderLeftWidth) > 0;
      return hasBg || hasBorder;
    }

    function clipRectToAncestors(rect, el) {
      let left = rect.left;
      let top = rect.top;
      let right = rect.right;
      let bottom = rect.bottom;
      let cur = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = window.getComputedStyle(cur);
        if (st.display === 'contents') {
          cur = composedParent(cur);
          continue;
        }
        const clipsX = ['hidden', 'clip', 'auto', 'scroll'].includes(st.overflowX);
        const clipsY = ['hidden', 'clip', 'auto', 'scroll'].includes(st.overflowY);
        if (clipsX || clipsY) {
          const cr = cur.getBoundingClientRect();
          if (clipsX) {
            if (cr.left > left) left = cr.left;
            if (cr.right < right) right = cr.right;
          }
          if (clipsY) {
            if (cr.top > top) top = cr.top;
            if (cr.bottom < bottom) bottom = cr.bottom;
          }
          if (right - left <= 1 || bottom - top <= 1) return null;
        }
        cur = composedParent(cur);
      }
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }

    /**
     * Returns true visual hitboxes for an element clipped to ancestor overflow bounds:
     * - Controls/badges with box chrome use element rects (clientRects for inline)
     * - Plain text blocks (<p>, <div>, <li>, etc.) use actual Range text line boxes so
     *   text wrapping cleanly around CSS float:left/right elements never false-positives!
     */
    function getVisualRects(el, style) {
      const tag = el.tagName.toLowerCase();
      const useBox = ['button', 'input', 'select', 'textarea'].includes(tag) || hasVisibleBoxChrome(style);

      let rawRects = [];
      if (useBox) {
        rawRects = style.display === 'inline'
          ? Array.from(el.getClientRects())
          : [el.getBoundingClientRect()];
      } else {
        for (const node of el.childNodes) {
          if (node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0) {
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) {
              if (r.width > 1 && r.height > 1) rawRects.push(r);
            }
          }
        }
        if (rawRects.length === 0) {
          rawRects = style.display === 'inline'
            ? Array.from(el.getClientRects())
            : [el.getBoundingClientRect()];
        }
      }

      const clipped = [];
      for (const r of rawRects) {
        if (r.width <= 1 || r.height <= 1) continue;
        const cr = clipRectToAncestors(r, el);
        if (cr) clipped.push(cr);
      }
      return clipped;
    }

    function hasLineClamp(style) {
      if (parseInt(style.lineClamp, 10) > 0) return true;
      return parseInt(style.webkitLineClamp, 10) > 0 &&
        // Chromium can compute the legacy box display to a flow root.
        ['-webkit-box', '-webkit-inline-box', 'flow-root', 'inline-block'].includes(style.display) &&
        style.webkitBoxOrient === 'vertical';
    }

    // Absolutely or fixed positioned descendants (notification badges, corner
    // ribbons, tooltips) are placed on purpose and are audited as their own
    // candidates. Their offset is not text overflowing the ancestor.
    function isInsidePositionedDescendant(node, root) {
      for (let cur = node.parentElement; cur && cur !== root; cur = cur.parentElement) {
        if (['absolute', 'fixed'].includes(window.getComputedStyle(cur).position)) return true;
      }
      return false;
    }

    // A box whose text lives only in inline-level children (for example
    // <div class="tab"><span>Label</span></div>). Inline children report no
    // scroll size of their own, so the wrapper is where clipping is visible.
    function isInlineTextWrapper(el) {
      if (el.children.length === 0) return false;
      if (el.shadowRoot) return false;
      const ownDisplay = window.getComputedStyle(el).display;
      if (ownDisplay === 'inline' || ownDisplay === 'contents') return false;
      return Array.from(el.children).every((child) => {
        if (SKIP_TAGS.has(child.tagName.toLowerCase())) return true;
        const cs = window.getComputedStyle(child);
        if (['absolute', 'fixed'].includes(cs.position)) return true;
        return cs.display === 'none' || cs.display.startsWith('inline');
      });
    }

    function getTextUnionBounds(el, clamp = null) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const fragments = [];
      let node;
      while ((node = walker.nextNode())) {
        if (!node.textContent || !node.textContent.trim()) continue;
        const parent = node.parentElement;
        if (!parent || parent instanceof SVGElement || parent.closest('svg, [aria-hidden="true"], template')) continue;
        if (isInsidePositionedDescendant(node, el)) continue;
        if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const pst = window.getComputedStyle(parent);
        if (isClippedSrOnly(pst, parent.getBoundingClientRect())) continue;

        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width > 0.5 && r.height > 0.5) fragments.push(r);
        }
      }

      // A Range can include both discarded lines and the original, unellipsized
      // word on the final retained line. Earlier retained lines still overflow
      // normally. Keep the final line when there is no discarded text.
      const midpoint = (r) => (r.top + r.bottom) / 2;
      const cutoff = clamp && fragments.some((r) => midpoint(r) >= clamp.blockEnd)
        ? clamp.blockEnd - clamp.lineHeight
        : Infinity;
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const r of fragments) {
        if (midpoint(r) >= cutoff) continue;
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      }
      if (left === Infinity) return null;
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }

    function roundRect(r) {
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height)
      };
    }

    // Validate ignoreSelector upfront so malformed selectors throw a clear error
    if (ignoreSel) {
      try {
        document.querySelector(ignoreSel);
      } catch {
        throw new Error(`Invalid CSS selector for --ignore-selector: "${ignoreSel}"`);
      }
    }

    if (!document.body) return issues;

    // 1. Page-level horizontal overflow
    const docOverflow = Math.round(document.documentElement.scrollWidth - window.innerWidth);
    if (docOverflow > EPSILON) {
      issues.push({
        probe: 'geometry',
        code: 'PAGE_HORIZONTAL_OVERFLOW',
        severity: 'critical',
        selector: 'html',
        message: `Page overflows viewport horizontally by ${docOverflow}px (scrollWidth=${document.documentElement.scrollWidth}, innerWidth=${window.innerWidth}).`,
        pixelBudget: { maxWidthPx: window.innerWidth, excessPx: docOverflow },
        recommendation: 'Find fixed-width elements or flex children missing min-width: 0 that push the page wider than the viewport.',
        rect: { x: 0, y: 0, width: window.innerWidth, height: Math.min(window.innerHeight, 180) }
      });
    }

    // Traverse light DOM + open Shadow DOM roots (supports Web Components / Lit / Shoelace)
    function collectAllElements(root, out = []) {
      const children = root.querySelectorAll('*');
      for (const el of children) {
        out.push(el);
        if (el.shadowRoot) {
          collectAllElements(el.shadowRoot, out);
        }
      }
      return out;
    }

    // 2. Collect truly visible non-SVG candidate elements (including open Shadow DOM)
    const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'br', 'hr', 'template', 'option', 'optgroup', 'datalist']);
    const FORM_OVERFLOW_SKIP = new Set(['input', 'textarea', 'select', 'canvas', 'video', 'audio', 'iframe']);

    const candidates = collectAllElements(document.body).filter((el) => {
      if (ignoreSel && (el.matches(ignoreSel) || el.closest(ignoreSel))) return false;
      const tag = el.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag)) return false;
      return isVisible(el);
    });

    // 3. Text overflow, truncation, and parent bounds escape
    for (const el of candidates) {
      if (FORM_OVERFLOW_SKIP.has(el.tagName.toLowerCase())) continue;
      const text = (el.innerText || '').trim();
      if (!text) continue;
      const leafOrInteractive = hasDirectText(el) || isInteractiveOrLabel(el);
      const inlineWrapper = !leafOrInteractive && isInlineTextWrapper(el);
      if (!leafOrInteractive && !inlineWrapper) continue;

      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const selector = buildSelector(el);

      const overflowX = Math.round(el.scrollWidth - el.clientWidth);
      const overflowY = Math.round(el.scrollHeight - el.clientHeight);
      const clipsX = ['hidden', 'clip'].includes(style.overflowX);
      const clipsY = ['hidden', 'clip'].includes(style.overflowY);
      const directTextEl = hasDirectText(el);
      const isLineClamped = hasLineClamp(style);

      // Ignore unclipped wrapper anchors/labels whose scrollWidth only reflects an intentional
      // negative inline margin on a child whose own content fits cleanly inside el.clientWidth
      const isNegativeMarginWrapper =
        !clipsX &&
        !directTextEl &&
        el.children.length > 0 &&
        Array.from(el.children).every((c) => {
          const cst = window.getComputedStyle(c);
          const hasNegMargin = parseFloat(cst.marginLeft) < -1 || parseFloat(cst.marginRight) < -1;
          return hasNegMargin && c.scrollWidth <= el.clientWidth + EPSILON;
        });

      const xTolerance = style.fontStyle === 'italic' ? EPSILON + 2 : EPSILON;
      const clamp = isLineClamped && clipsY && overflowY > 3 && style.writingMode === 'horizontal-tb'
        ? {
            blockEnd: rect.bottom - (parseFloat(style.borderBottomWidth) || 0) - (parseFloat(style.paddingBottom) || 0),
            lineHeight: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2
          }
        : null;

      if (overflowX > xTolerance && !isIntentionallyScrollable(style, 'x') && !isNegativeMarginWrapper) {
        // Verify actual text glyphs (via Range) overflow — ignores decorative ::after hit-targets and clipped hero <img>
        const tb = getTextUnionBounds(el, clamp);
        const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
        const contentBoxW = Math.max(0, el.clientWidth - padX);
        const textOverflowsX = Boolean(
          tb && (
            tb.right > rect.right + xTolerance ||
            tb.left < rect.left - xTolerance ||
            tb.width > contentBoxW + xTolerance
          )
        );

        if (textOverflowsX) {
          const isEllipsis = style.textOverflow === 'ellipsis' && clipsX;
          issues.push({
            probe: 'geometry',
            code: isEllipsis ? 'TEXT_TRUNCATED' : 'HORIZONTAL_OVERFLOW',
            severity: 'critical',
            selector,
            textSample: text.slice(0, 60),
            message: `${isEllipsis ? 'Text truncated with ellipsis' : 'Horizontal overflow'} by ${overflowX}px on ${selector}.`,
            pixelBudget: {
              containerWidthPx: Math.round(el.clientWidth),
              contentWidthPx: Math.round(el.scrollWidth),
              excessPx: overflowX
            },
            recommendation: 'Replace fixed width with min-width/max-width, allow wrapping (white-space: normal; overflow-wrap: anywhere), or trim copy to fit containerWidthPx.',
            rect: roundRect(rect)
          });
        }
      }

      if (overflowY > 3 && clipsY && !isLineClamped) {
        const tb = getTextUnionBounds(el);
        const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
        const contentBoxH = Math.max(0, el.clientHeight - padY);
        const textOverflowsY = Boolean(
          tb && (
            tb.bottom > rect.bottom + 3 ||
            tb.top < rect.top - 3 ||
            tb.height > contentBoxH + 3
          )
        );
        if (textOverflowsY) {
          issues.push({
            probe: 'geometry',
            code: 'VERTICAL_OVERFLOW',
            severity: isInteractiveOrLabel(el) ? 'critical' : 'warning',
            selector,
            textSample: text.slice(0, 60),
            message: `Vertical overflow by ${overflowY}px on ${selector}.`,
            pixelBudget: {
              containerHeightPx: Math.round(el.clientHeight),
              contentHeightPx: Math.round(el.scrollHeight),
              excessPx: overflowY
            },
            recommendation: 'Replace fixed height with min-height so wrapped translations are not clipped.',
            rect: roundRect(rect)
          });
        }
      }

      // Parent bounds escape check
      const parent = el.parentElement;
      if (
        !inlineWrapper &&
        parent &&
        parent !== document.body &&
        parent !== document.documentElement &&
        !['absolute', 'fixed'].includes(style.position) &&
        isVisible(parent)
      ) {
        const pStyle = window.getComputedStyle(parent);
        if (!isIntentionallyScrollable(pStyle, 'x') && !['hidden', 'clip'].includes(pStyle.overflowX)) {
          const pRect = parent.getBoundingClientRect();
          const escapeRight = Math.round(rect.right - pRect.right);
          const escapeLeft = Math.round(pRect.left - rect.left);
          const leakPx = Math.max(escapeRight, escapeLeft);
          if (leakPx > 3 && pRect.width > 10) {
            issues.push({
              probe: 'geometry',
              code: 'PARENT_BOUNDS_ESCAPE',
              severity: 'warning',
              selector,
              textSample: text.slice(0, 60),
              message: `Element ${selector} escapes parent ${buildSelector(parent)} bounds horizontally by ${leakPx}px.`,
              pixelBudget: {
                containerWidthPx: Math.round(pRect.width),
                contentWidthPx: Math.round(rect.width),
                excessPx: leakPx
              },
              recommendation: 'Add flex-wrap: wrap, min-width: 0, or overflow-wrap: anywhere on the parent/child.',
              rect: roundRect(rect)
            });
          }
        }
      }
    }

    function getOverlayLayerRoot(el) {
      let cur = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const pos = window.getComputedStyle(cur).position;
        if (pos === 'fixed' || pos === 'sticky') return cur;
        cur = composedParent(cur);
      }
      return null;
    }

    // 4. Cross-parent visual AABB collision detection using O(N log N) 1D Sweep-Line
    // Compares elements only within the same fixed/sticky overlay layer (prevents cookie banners/sticky headers
    // from false-positiving against scrolling page content while still catching collisions INSIDE overlays!)
    const leafBoxes = candidates
      .filter((el) => {
        const st = window.getComputedStyle(el);
        if (st.pointerEvents === 'none') return false;
        const text = (el.innerText || '').trim();
        if (!text) return false;
        return hasDirectText(el) || isInteractiveOrLabel(el);
      })
      .slice(0, 1500)
      .map((el) => {
        const st = window.getComputedStyle(el);
        const rects = getVisualRects(el, st);
        if (rects.length === 0) return null;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const r of rects) {
          if (r.top < minY) minY = r.top;
          if (r.bottom > maxY) maxY = r.bottom;
        }
        return {
          el,
          rects,
          minY,
          maxY,
          layerRoot: getOverlayLayerRoot(el),
          selector: buildSelector(el),
          position: st.position
        };
      })
      .filter(Boolean);

    // Sort by top Y coordinate so sweep-line inner loop breaks as soon as vertical overlap is impossible
    leafBoxes.sort((a, b) => a.minY - b.minY);

    const seenPairs = new Set();
    for (let i = 0; i < leafBoxes.length; i++) {
      const a = leafBoxes[i];
      for (let j = i + 1; j < leafBoxes.length; j++) {
        const b = leafBoxes[j];
        if (b.minY >= a.maxY - 4) break;
        if (a.layerRoot !== b.layerRoot) continue;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;

        let worst = null;
        for (const ra of a.rects) {
          for (const rb of b.rects) {
            if (a.position === 'absolute' || b.position === 'absolute') {
              const minA = Math.min(ra.width * ra.height, rb.width * rb.height);
              if (minA < 400) continue;
            }
            const overlapX = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
            const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            if (overlapX > 4 && overlapY > 4) {
              const minArea = Math.min(ra.width * ra.height, rb.width * rb.height);
              const overlapRatio = minArea > 0 ? (overlapX * overlapY) / minArea : 0;
              if (overlapRatio >= 0.15 && (!worst || overlapRatio > worst.overlapRatio)) {
                worst = { ra, rb, overlapX, overlapY, overlapRatio };
              }
            }
          }
        }

        if (worst) {
          const key = [a.selector, b.selector].sort().join('||');
          if (seenPairs.has(key)) continue;
          seenPairs.add(key);

          const { ra, rb, overlapX, overlapY, overlapRatio } = worst;
          const unionX = Math.min(ra.left, rb.left);
          const unionY = Math.min(ra.top, rb.top);
          const unionR = Math.max(ra.right, rb.right);
          const unionB = Math.max(ra.bottom, rb.bottom);

          issues.push({
            probe: 'geometry',
            code: 'SIBLING_COLLISION',
            severity: 'critical',
            selector: `${a.selector} <-> ${b.selector}`,
            message: `Elements ${a.selector} and ${b.selector} overlap by ${Math.round(overlapX)}x${Math.round(overlapY)}px (${Math.round(overlapRatio * 100)}% of smaller element).`,
            pixelBudget: { requiredGapPx: Math.round(overlapX) },
            recommendation: 'Use flex/grid gap and flex-wrap instead of negative margins, fixed columns, or brittle offsets.',
            rect: {
              x: Math.round(unionX),
              y: Math.round(unionY),
              width: Math.round(unionR - unionX),
              height: Math.round(unionB - unionY)
            }
          });
        }
      }
    }

    return issues;
  }, { ignoreSel: ignoreSelector });
}
