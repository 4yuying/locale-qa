# Locale QA — Visual Showcase & Media Index

This gallery organizes Locale QA's product videos, looping demos, annotated screenshots, explanatory diagrams, and bilingual subtitles. All visual examples come from real local executions against the repository's built-in demos (`demo/broken.html`, `demo/fixed.html`, `demo/ime.html`) and the Bug Casebook (`raw-roundtrip`).

> **Evidence boundary:** Locale QA reports structured findings, pixel budgets, and evidence sources — it does **not** edit your source files automatically. Fixes shown below represent changes applied by a developer or coding agent and then re-verified with the same CLI command. Synthetic IME scenarios and Chromium's computed accessibility tree verify browser behavior; native OS input methods, screen readers, and non-Chromium browsers require separate manual checks.

---

## Videos & Subtitles

GitHub does not play repository video files: an MP4 link opens a file page with **View raw**, which downloads the file. To watch in the browser with subtitles, use the [video section of the Locale QA website](https://locale-qa.4yuying.tech/?lang=en#videos), which plays the same two videos with English and 繁體中文 caption tracks. Each video also has its MP4 in this repository, `.srt` subtitles, and a written walkthrough.

### 1. Product Intro Video (42s, 720p silent-first)

[![Locale QA product cover. Click to watch the 42-second intro video on the Locale QA website.](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-cover.png)](https://locale-qa.4yuying.tech/?lang=en#videos)

- **Watch (with subtitles):** [Locale QA website](https://locale-qa.4yuying.tech/?lang=en#videos) · **Download MP4:** [locale-qa-intro.mp4](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-intro.mp4) (`1280×720`, 42s)
- **Subtitles:** [English (.srt)](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-intro.en.srt) · [繁體中文 (.srt)](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-intro.zh-TW.srt)
- **Covers:** Layout truncation & element crops (`broken.html` → `fixed.html`), synthetic IME composition check (`demo/ime.html`), and Unicode `api_readback` verification (`raw-roundtrip`).

### 2. Getting-Started Tutorial Video (2:30, 720p)

- **Watch (with subtitles):** [Locale QA website](https://locale-qa.4yuying.tech/?lang=en#videos) · **Download MP4:** [locale-qa-tutorial.mp4](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.mp4) (`1280×720`, 2:30)
- **Subtitles:** [English (.srt)](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.en.srt) · [繁體中文 (.srt)](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.zh-TW.srt)
- **Written Walkthrough (EN & 繁體中文):** [Getting-Started Tutorial Steps](./getting-started-tutorial.md)

---

## Looping Demos (GIF)

### Case A — Translated Layout Defect → Evidence → Verified Fix

![Looping animation of Locale QA detecting a clipped German button on broken.html with a 24px element crop and pixelBudget JSON (exit 1), then confirming 0 critical findings (exit 0) on fixed.html after a developer or coding agent applies the CSS fix](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-layout-evidence.gif)

*Reproduced with `npm run qa -- --url http://127.0.0.1:4173/broken.html --viewports 1280x800 --crop-dir qa-shots --out qa-report.json` (exit `1`) and re-verified on `fixed.html` (exit `0`).*

### Case C — Unicode Round-Trip: HTTP 200 Save vs. Corrupted `api_readback`

![Looping animation of Locale QA's raw-roundtrip Unicode casebook showing mixed-script text with 𠮷 and 👩🏽‍💻 returning HTTP 200 on save, losing both characters on API read-back after reload (UNICODE_TEXT_ROUNDTRIP, exit 1), and passing intact in the fixed variant (exit 0)](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-unicode-roundtrip.gif)

*Reproduced with `npm run qa -- --casebook broken --case raw-roundtrip` (exit `1`, `api_readback` HTTP 200 drops `𠮷` and parts of `👩🏽‍💻`) and `npm run qa -- --casebook fixed --case raw-roundtrip` (exit `0`). See the [Bug Casebook](./locale-bug-casebook.md) for all 22 pairs.*

---

## Annotated Walkthrough Screenshots

### 1. Defective Multilingual Page (`demo/broken.html`)

![Annotated screenshot of Locale QA's broken.html demo at 1280×800 highlighting four defects: a clipped German button labeled 'Datenschutzein...', colliding 'Pro Plan' and '20% Off' badges, unresolved placeholders and a leaked i18n key, and left-aligned Arabic text missing dir='rtl'](https://github.com/4yuying/locale-qa/blob/main/references/images/01-layout-defect-annotated.png)

### 2. Actionable Evidence: CLI Summary, Annotated Screenshot, 24px Crop & JSON `pixelBudget`

![Annotated view of Locale QA's exit-1 output showing the red-boxed full-page failure screenshot, a magnified 24px element crop of button.btn-de, CLI summary with 7 critical findings, and the JSON pixelBudget showing 140px container width versus 248px content width](https://github.com/4yuying/locale-qa/blob/main/references/images/02-evidence-report-crop-annotated.png)

*Raw standalone element crop example: [truncated-german-button.png](https://github.com/4yuying/locale-qa/blob/main/references/images/truncated-german-button.png).*

### 3. Re-Verified After Developer / Coding Agent Fix (`demo/fixed.html`)

![Annotated screenshot of demo/fixed.html at the same 1280×800 viewport showing the full German label 'Datenschutzeinstellungen verwalten', spaced badges, right-to-left Arabic text, the CSS and HTML changes applied by a developer or coding agent, and CLI output passing with 0 critical issues and exit code 0](https://github.com/4yuying/locale-qa/blob/main/references/images/03-after-fix-verified-annotated.png)

---

## Gallery Cards

Four summary cards (`1270×760`) built from the same real captures. They read well at small sizes, so they suit link previews, slides, and listings.

| | |
| --- | --- |
| [![Card 1: the broken demo page with four numbered multilingual defects and a description of each](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/01-before-defects.png)](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/01-before-defects.png) | [![Card 2: annotated --screenshot-dir output, a 24px element crop, the recorded CLI summary with exit 1, and the JSON fields for finding LLQA-001](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/02-evidence-crop-json.png)](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/02-evidence-crop-json.png) |
| **1. Before:** defects on `demo/broken.html` | **2. Evidence:** screenshot, crop, CLI and JSON |
| [![Card 3: the fixed demo at the same viewport with the CSS and HTML changes and a re-run reporting 0 critical findings and exit 0](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/03-after-fix-verified.png)](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/03-after-fix-verified.png) | [![Card 4: three columns separating direct page checks, configured scenario checks, and checks that still need a person, such as native IME, screen readers and non-Chromium browsers](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/04-scope-and-capabilities.png)](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/04-scope-and-capabilities.png) |
| **3. After:** same command, exit `0` | **4. Scope:** automatic, configured, and manual checks |

---

## Architecture & Scope Diagrams

### Closed-Loop Verification Workflow

![Six-step workflow diagram illustrating Locale QA: configure target URL or scenario JSON, run Playwright and Chromium CLI checks, inspect exit-1 evidence, apply fixes via developer or coding agent, re-run to confirm exit 0, and review coverage plus manual OS verification](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-workflow.svg)

*Editable sources: [locale-qa-workflow.svg](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-workflow.svg) · [locale-qa-workflow.mmd](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-workflow.mmd).*

### Capabilities & Verification Boundaries

![Three-column capability matrix distinguishing Locale QA direct page checks (layout, CDP fonts, translation integrity, pseudo-localization), configured scenario checks (synthetic IME, data, Unicode read-back, journeys, computed accessibility), and checks requiring manual verification (native OS IME, screen readers, Safari/Firefox, live delivery)](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-verification-scope.svg)

*Editable sources: [locale-qa-verification-scope.svg](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-verification-scope.svg) · [locale-qa-verification-scope.mmd](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-verification-scope.mmd).*

---

## Repository Asset Table

| Asset | Purpose | Format & Location |
| --- | --- | --- |
| Logo | README header and small avatars | [references/images/locale-qa-logo.png](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-logo.png) (`240×240`) |
| Gallery cards (01–04) | Before, evidence, after, and scope summary cards | [01](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/01-before-defects.png) · [02](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/02-evidence-crop-json.png) · [03](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/03-after-fix-verified.png) · [04](https://github.com/4yuying/locale-qa/blob/main/references/images/gallery/04-scope-and-capabilities.png) (`1270×760`) |
| Product cover / poster | README hero banner & intro video poster | [references/images/locale-qa-cover.png](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-cover.png) (`1440×810`) |
| GitHub social preview | Repository Open Graph share card (`2:1`) | [references/images/locale-qa-social-preview.png](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-social-preview.png) (`1280×640`) |
| Layout defect → fix GIF | Primary README looping showcase | [references/images/locale-qa-layout-evidence.gif](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-layout-evidence.gif) (`960×540`) |
| Unicode round-trip GIF | Casebook & showcase API read-back demo | [references/images/locale-qa-unicode-roundtrip.gif](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-unicode-roundtrip.gif) (`960×540`) |
| Annotated screenshots (01–03) | Defect, evidence/crop, and post-fix walkthrough | [01](https://github.com/4yuying/locale-qa/blob/main/references/images/01-layout-defect-annotated.png) · [02](https://github.com/4yuying/locale-qa/blob/main/references/images/02-evidence-report-crop-annotated.png) · [03](https://github.com/4yuying/locale-qa/blob/main/references/images/03-after-fix-verified-annotated.png) |
| Raw element crop | Minimal single-finding crop reference | [references/images/truncated-german-button.png](https://github.com/4yuying/locale-qa/blob/main/references/images/truncated-german-button.png) |
| Workflow diagram | Closed-loop QA process (SVG + Mermaid) | [SVG](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-workflow.svg) · [MMD](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-workflow.mmd) |
| Verification scope diagram | Direct vs. scenario vs. manual matrix (SVG + Mermaid) | [SVG](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-verification-scope.svg) · [MMD](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-verification-scope.mmd) |
| Product intro video | 42s silent-first overview + EN/繁中 SRT | [MP4](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-intro.mp4) · [EN SRT](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-intro.en.srt) · [繁中 SRT](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-intro.zh-TW.srt) |
| Getting-started tutorial | 2:30 walkthrough + EN/繁中 SRT + text steps | [MP4](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.mp4) · [EN SRT](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.en.srt) · [繁中 SRT](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.zh-TW.srt) · [Steps](./getting-started-tutorial.md) |

### Kept out of the repository

The media production project (Remotion source, capture scripts, raw browser recordings, `1080p` video masters, `1200×630` and `1600×900` cover variants, PNG exports of the diagrams, and unannotated screenshots) stays outside version control so a normal clone stays small. The repository keeps the compressed `720p` videos, the annotated images, and the editable `.mmd` diagram sources above. Every visual on this page was captured from the commands it names; re-run those commands to check the current behavior.
