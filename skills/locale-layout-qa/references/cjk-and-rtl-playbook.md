# CJK Typography and RTL Defensive CSS Playbook

Load this reference when `locale-layout-qa` reports `UNINTENDED_CJK_SERIF_FALLBACK`, `MISSING_HTML_LANG`, `MISMATCHED_HTML_LANG`, `MISSING_RTL_DIR`, or expansion-induced overflow defects.

## 1. CJK Font Stack Ordering and `lang` Attributes

Browsers share Unicode code points across Japanese, Traditional Chinese, Simplified Chinese, and Korean (Han Unification). Without an accurate `<html lang="...">` attribute, Chromium may pick the wrong regional glyph or fall back to an unintended system serif font (such as `PMingLiU`, `SimSun`, `MS Mincho`, or `Hiragino Mincho ProN`).

Always set `document.documentElement.lang` when switching locales:

- Japanese: `lang="ja"`
- Traditional Chinese (Taiwan / Hong Kong): `lang="zh-Hant"` or `lang="zh-TW"`
- Simplified Chinese: `lang="zh-Hans"` or `lang="zh-CN"`
- Korean: `lang="ko"`

Use locale-scoped sans-serif font stacks and remember `button, input, select, textarea { font-family: inherit; }`:

```css
:root {
  --font-latin: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

:root:lang(ja) {
  font-family: var(--font-latin), "Noto Sans JP", "Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", "Meiryo", sans-serif;
}

:root:lang(zh-Hant),
:root:lang(zh-TW) {
  font-family: var(--font-latin), "Noto Sans TC", "Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif;
}

:root:lang(zh-Hans),
:root:lang(zh-CN) {
  font-family: var(--font-latin), "Noto Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif;
}

button, input, select, textarea {
  font-family: inherit;
}
```

## 2. Defensive CSS Against Text Expansion (German, Russian, French)

European translations routinely expand 30% to 55% longer than concise English labels.

| Fragile Pattern | Defensive Replacement |
| --- | --- |
| `width: 120px; white-space: nowrap;` | `min-width: 120px; width: auto; white-space: normal;` |
| `height: 40px; overflow: hidden;` | `min-height: 40px; padding-block: 0.5rem;` |
| Flex child overflowing container | Add `min-width: 0; overflow-wrap: break-word;` on flex child |
| Horizontal button group colliding | Add `display: flex; flex-wrap: wrap; gap: 0.5rem;` |
| Long German compound words leaking | Add `overflow-wrap: anywhere; hyphens: auto;` |

## 3. RTL Mirroring Checklist (`ar`, `he`, `fa`, `ur`)

1. Toggle `<html dir="rtl">` for RTL locales and `<html dir="ltr">` for LTR locales.
2. Convert physical CSS properties to logical properties:
   - `margin-left` -> `margin-inline-start`
   - `margin-right` -> `margin-inline-end`
   - `padding-left` -> `padding-inline-start`
   - `padding-right` -> `padding-inline-end`
   - `text-align: left` -> `text-align: start`
   - `border-left` -> `border-inline-start`
3. Mirror directional icons (back arrows, chevrons, stepper indicators) with `[dir="rtl"] .icon-directional { transform: scaleX(-1); }`, while keeping non-directional symbols (checkmarks, media play buttons, clocks) unmirrored.
