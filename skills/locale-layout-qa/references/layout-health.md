# Layout health rules

The `layout` page probe runs with every bare `--url` audit, after `geometry`, once per locale × viewport. It looks for the visual breakage that shows up right after a site is built, restyled or translated: the page scrolls sideways on a phone, a fixed header hides a button, a photo is stretched, a dark-mode color makes text vanish.

Each finding has `probe: "layout"`, a stable `code`, a `selector`, a `rect` for crops (`--crop-dir`) and annotated screenshots (`--screenshot-dir`), and a `recommendation`. Most also carry a `pixelBudget`. Suppress a rule with `--ignore-code <CODE>` and exclude an area with `--ignore-selector <CSS>`.

| Code | Default severity | What it catches |
| --- | --- | --- |
| `HORIZONTAL_SCROLL_CULPRIT` | critical | The element that makes the page scroll horizontally |
| `INTERACTIVE_OCCLUDED` | critical | A link, button or form control covered by another layer |
| `TEXT_IMAGE_COLLISION` | critical (overlap) / warning (touching) | Text drawn over an image or icon, or touching it with a 0–2px gap |
| `ORPHAN_WRAP` | warning | A heading, header/nav link or button whose last line is a single word |
| `NAV_UNINTENDED_WRAP` | warning | A horizontal header or primary navigation menu that broke onto a second row |
| `CRUSHED_ELEMENT` | warning | A text box squeezed so narrow that words break one or two characters per line |
| `BROKEN_IMAGE` | critical | An `<img>` that failed to load or decode |
| `IMAGE_ASPECT_DISTORTION` | warning | A photo stretched or squashed more than 15% from its natural ratio |
| `SILENT_CLIPPING` | warning | An `overflow: hidden` container that cuts a line of text in half with no ellipsis |
| `INVISIBLE_TEXT` | warning | Text whose color nearly matches its background (contrast below 2.0:1) |

Each rule reports at most 20 findings per page run.

## HORIZONTAL_SCROLL_CULPRIT

Runs only when `document.documentElement.scrollWidth > innerWidth + 1`; `PAGE_HORIZONTAL_OVERFLOW` from the geometry probe says *that* the page overflows, this rule says *which element* does it.

- **Detection:** walks every rendered element and keeps those whose box crosses the right edge of the viewport (the left edge on `dir="rtl"` pages) while their parent box still fits. That is where the overflow starts, so the parents and children of the culprit are not repeated. An element whose own box fits but whose unbreakable text runs past the edge (a long URL, a `<pre>` line) is reported too. Content inside `position: fixed` layers or inside a container with `overflow-x` other than `visible` is ignored, because it does not make the page scroll.
- **Output:** up to 5 culprits, largest first, with `pixelBudget.excessPx` (how far past the viewport) and a hint (fixed width, unbreakable string, or wide box).
- **Fix:** `max-width: 100%`, `min-width: 0` on flex and grid children, `overflow-wrap: anywhere` for long strings, `overflow-x: auto` around tables and code.

## INTERACTIVE_OCCLUDED

- **Detection:** for every visible `a[href]`, `button`, `input`, `select`, `textarea`, `summary`, `[role=button]` and `[role=link]` (disabled and `pointer-events: none` controls are skipped), calls `elementsFromPoint()` at the center of the control's visible area. If the top element is neither the control, its descendant or ancestor, nor its `<label>`, the control is covered. Controls below the fold are scrolled into the middle of the viewport first, so a floating chat button over the last form button is caught; the original scroll position is restored afterwards.
- **Output:** one finding per covering layer, with `occludedBy` (the fixed or sticky layer, when there is one) and `occludedElements` (up to 10 selectors).
- **Fix:** `scroll-padding-top` and top padding for fixed headers, move floating buttons clear of content, or correct the `z-index` and stacking context.

## TEXT_IMAGE_COLLISION

- **Detection:** compares real text line boxes (`Range.getClientRects()`) against visible `<img>` and root `<svg>` elements of at least 24×24px in the same fixed/sticky layer, after clipping both to their scroll and overflow containers. An overlap of more than 2px in both directions is `critical`; a gap of 0–2px with real overlap along the other axis is `warning`.
- **Not reported:** a caption or hero title laid entirely over an image at least four times its size, and badges, tooltips or caption chips that are absolutely positioned with their own background.
- **Fix:** reserve space for the icon (padding on the text side, flex or grid `gap`) instead of absolute offsets or negative margins, so a longer translation cannot run underneath it.

## ORPHAN_WRAP

- **Detection:** for `h1`–`h3`, `header a`, `nav a`, `button` and `[role=button]`, segments the text into words with `Intl.Segmenter` (so CJK is segmented correctly) and groups them into lines by `rect.top`. Reports when there are at least 2 lines, the last line holds one English word (or at most 2 CJK characters), and that line is narrower than 25% of the container.
- **Not reported:** text with an explicit `<br>`, `white-space: nowrap`, vertical writing modes, and a single word that is itself broken across lines.
- **Fix:** `text-wrap: balance` for headings or `text-wrap: pretty`, a smaller font size at that breakpoint, a wider container, or shorter copy.

## NAV_UNINTENDED_WRAP

- **Detection:** in the site header (`header` / `[role=banner]` that is not inside page content) and in primary navigation (`nav` / `[role=navigation]` in the site header or outside `main`, `article`, `section`, `aside`, `details` and `footer`), groups links and buttons by their list item's parent. A group of 3 or more items laid out horizontally (a flex row, or inline / floated items) is reported when an item's `top` is more than half an item height below the first row.
- **Not reported:** vertical menus, footer link lists, tag and resource link groups inside page content.
- **Fix:** collapse into a "More" menu or hamburger at that width, tighten padding and `gap`, or scroll the row horizontally (`flex-wrap: nowrap; overflow-x: auto`).

## CRUSHED_ELEMENT

- **Detection:** a block-level element with at least 3 characters of its own text whose content width is less than `fontSize × 2` and whose text renders on 3 or more lines.
- **Not reported:** short labels (`OK`, counters), inline elements, and vertical writing modes.
- **Fix:** give the element a `min-width`, `flex-shrink: 0` or a `minmax()` grid track, let its siblings shrink with `min-width: 0`, or wrap the row at narrow widths.

## BROKEN_IMAGE and IMAGE_ASPECT_DISTORTION

- **Broken:** a rendered `<img>` with a `src` or `srcset` where `img.complete && img.naturalWidth === 0` and `img.decode()` rejects. Lazy images that have not started loading, 1×1 tracking pixels, and SVGs with no intrinsic size are not reported.
- **Distorted:** a loaded raster image with `object-fit: fill` (the default) whose rendered content-box ratio differs from `naturalWidth / naturalHeight` by more than 15%. SVG sources and `object-fit: cover`, `contain`, `none` and `scale-down` are not reported.
- **Fix:** correct the path (relative paths, letter case, locale-specific asset folders); add `object-fit: cover` or `contain`, or set one dimension with `height: auto` / `aspect-ratio`.

## SILENT_CLIPPING

- **Detection:** a container with `overflow: hidden` or `clip`, no `text-overflow: ellipsis`, no line clamp and no `mask-image` fade, whose `scrollHeight` exceeds `clientHeight + 2` (or the width equivalent), and where a text line box straddles the clip edge, so it is visibly cut. Content that is fully outside the clip box (inactive carousel slides, collapsed drawers) is not reported. A container whose own text is clipped is reported by the geometry probe as `HORIZONTAL_OVERFLOW` or `VERTICAL_OVERFLOW` instead, so the same box is never reported twice.
- **Fix:** replace fixed heights with `min-height` or let the box grow; if truncation is intended, use `text-overflow: ellipsis` or `line-clamp` so readers can tell text is missing.

## INVISIBLE_TEXT

- **Detection:** computes the text color (including its alpha and `-webkit-text-fill-color`) and the effective background by compositing ancestor `background-color` layers, then the WCAG contrast ratio. Below 2.0:1 is reported. Colors are normalized through a canvas, so `oklch()`, `color-mix()` and other modern formats work.
- **Not reported:** text over background images or gradients, inside `absolute` / `fixed` layers without their own opaque background, with `text-shadow`, `-webkit-text-stroke` or `background-clip: text`, under `filter` / `mix-blend-mode`, and disabled controls. These cases cannot be judged from styles alone.
- **Scope:** this is a "the text is gone" check, not a WCAG audit. For full contrast requirements (4.5:1 for body text), use the `a11y` scenario doctor or a dedicated accessibility tool.
- **Fix:** set the text color for every theme and state, especially dark mode and `color-scheme` overrides.
