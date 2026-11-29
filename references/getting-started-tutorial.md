# Locale QA — Getting-Started Tutorial

Companion written guide for the 2:30 tutorial video ([locale-qa-tutorial.mp4](./media/locale-qa-tutorial.mp4) · [English subtitles](./media/locale-qa-tutorial.en.srt) · [繁體中文字幕](./media/locale-qa-tutorial.zh-TW.srt)).

[English Walkthrough](#english-walkthrough) · [繁體中文文字版步驟](#繁體中文文字版步驟) · [Visual Showcase](./showcase.md)

---

## English Walkthrough

### Prerequisites

- **Node.js 22 or later**
- A local checkout of the `locale-qa` repository
- Note: the npm package name, CLI bin, and skill ID retain the name `locale-layout-qa` for compatibility with existing installations and scripts.

### Step 1 — Install dependencies and Chromium

Run from the repository root:

```bash
npm ci
npx playwright install chromium
npm run qa -- --help
```

### Step 2 — Start the built-in local demo server

In **Terminal 1**, start the loopback demo server (`127.0.0.1:4173`):

```bash
npm run serve:demo
```

If port `4173` is already in use, start on another port such as `PORT=4174 npm run serve:demo` and use the printed URL. Keep this terminal open; it serves `broken.html`, `fixed.html`, and `ime.html`.

### Step 3 — Run your first reproducible page check

In **Terminal 2** (same checkout), run:

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 \
  --crop-dir qa-shots \
  --out qa-report.json
```

![Annotated defective demo page broken.html](./images/01-layout-defect-annotated.png)

**Expected result:**

- **Exit code `1`** — This is **expected** and confirms your installation is working: `broken.html` intentionally includes multilingual layout, CJK font, translation, and RTL defects.
- Terminal output shows `Gate: failed (exit 1) — severity_threshold`, `Summary: 7 critical, 0 warning(s) across 1 run(s) (6 crop(s) saved)`, and `Page coverage: failed (1/1 completed)`.

| Exit code | Meaning |
| --- | --- |
| `0` | Configured gates passed (always check `coverage` for what ran). |
| `1` | Findings reached the `--fail-on` threshold (default: `critical`) or required coverage was missing. |
| `2` | Invalid CLI arguments, configuration error, or execution error. |

### Step 4 — Read a finding and its visual crop

![Annotated CLI summary, red-boxed screenshot, 24px element crop, and JSON pixelBudget](./images/02-evidence-report-crop-annotated.png)

Open `qa-report.json` and inspect `issues[0]` (`LLQA-001`):

```json
{
  "id": "LLQA-001",
  "probe": "geometry",
  "code": "TEXT_TRUNCATED",
  "severity": "critical",
  "selector": "html > body > main.card > button.btn-de",
  "textSample": "Datenschutzeinstellungen verwalten",
  "pixelBudget": {
    "containerWidthPx": 140,
    "contentWidthPx": 248,
    "excessPx": 108
  },
  "recommendation": "Replace fixed width with min-width/max-width, allow wrapping (white-space: normal; overflow-wrap: anywhere), or trim copy to fit containerWidthPx.",
  "cropPath": "qa-shots/auto_1280x800_001_text_truncated-<runId>.png"
}
```

Crop filenames include a per-run ID (`<runId>`) so concurrent runs never overwrite one another. For coding agents, use `node scripts/run-qa.js … --json` (or `npm run --silent qa -- … --json`) to read clean JSON directly from stdout and inspect `cropPath` only when DOM metrics alone are ambiguous.

### Step 5 — Fix the code (developer or coding agent) and re-run

Locale QA reports evidence — it does not modify your source files automatically. After a developer or coding agent updates the CSS (`min-width` + wrapping instead of fixed `width: 140px`, `flex-wrap: wrap; gap: 8px` instead of negative margins), adds `<html lang="zh-TW">`, sets a modern CJK sans-serif stack, adds `dir="rtl" lang="ar"`, and resolves copy, re-run under the **same viewport (`1280x800`)**:

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 \
  --out qa-report-fixed.json
```

![Annotated fixed.html verification passing with 0 critical issues and exit code 0](./images/03-after-fix-verified-annotated.png)

**Expected result:** `Gate: passed (exit 0)`, `Summary: 0 critical, 0 warning(s) across 1 run(s)`, `Page coverage: passed (1/1 completed)`.

### Step 6 — Try configured scenarios (IME Doctor & Bug Casebook)

Read-only page checks run with `--url` alone. Interactive and persistence checks require scenario definitions:

1. **IME Doctor (static source scan + Synthetic IME scenario):**
   ```bash
   npm run qa -- --checks ime \
     --url http://127.0.0.1:4173/ime.html \
     --viewports 1280x800 \
     --ime-config demo/ime-scenarios.json \
     --out qa-report-ime.json
   ```
   Expect exit code `1`: `chat-faulty` sends during composition (`expected 0, observed 1`), while `chat-corrected` passes. Native OS IME verification is explicitly marked `unsupported` (manual verification required).

2. **Bug Casebook (22 faulty/fixed pairs, starts its own loopback server):**
   ```bash
   npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
   npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
   ```
   The broken variant exits `1` and prints `Evidence: api_readback (HTTP 200)` alongside the expected vs. observed values directly in the terminal (`𠮷` and parts of `👩🏽‍💻` are lost on read-back). The fixed variant exits `0`.

Configure scenarios for your own app using:
- [IME Doctor guide](./ime-doctor.md)
- [Scenario Doctors guide](./scenario-doctors.md) & [minimal scenario example](./scenario-example.json)
- [SKILL.md](../SKILL.md) (for coding agents)

### Step 7 — Review coverage and audit your own app

Replace `--url` with your local development or test URL (add `--ready-selector '#app-ready'` if translations load asynchronously):

```bash
npm run qa -- --url http://127.0.0.1:5173 \
  --viewports 1280x800,390x844 \
  --out qa-report.json
```

Exit code `0` means the configured gates passed in Chromium — not that every scenario or OS-level behavior was verified. Always inspect `localeCoverage`, `ime.coverage`, or `scenarios.coverage`, and manually verify native OS IMEs, screen readers (VoiceOver/NVDA/JAWS), and non-Chromium browsers (Safari/Firefox) where applicable.

---

## 繁體中文文字版步驟

### 環境需求

- **Node.js 22 以上**
- 本機已取得 `locale-qa` 專案目錄
- 注意：為維持既有腳本相容，npm 套件名稱、CLI bin 與 skill ID 保留為 `locale-layout-qa`。

### 步驟 1：安裝依賴與 Chromium

於專案根目錄執行：

```bash
npm ci
npx playwright install chromium
npm run qa -- --help
```

### 步驟 2：啟動內建本機示範伺服器

在**第一個終端機**啟動示範伺服器（綁定 `127.0.0.1:4173`）：

```bash
npm run serve:demo
```

若 `4173` 已被占用，可改用 `PORT=4174 npm run serve:demo` 並使用印出的網址。請保持此終端機開啟，內建示範包含 `broken.html`、`fixed.html` 與 `ime.html`。

### 步驟 3：執行第一個可重現的檢查

在**第二個終端機**（同一專案根目錄）執行：

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 \
  --crop-dir qa-shots \
  --out qa-report.json
```

**預期結果：**
- **結束碼 `1`**：這是**正常預期**，代表安裝成功且工具確實抓到了 `broken.html` 刻意埋入的多語系缺陷。
- 終端機顯示 `Gate: failed (exit 1) — severity_threshold`、`Summary: 7 critical, 0 warning(s) across 1 run(s) (6 crop(s) saved)` 與 `Page coverage: failed (1/1 completed)`。
- 結束碼意義：`0` 表示已設定門檻通過、`1` 表示達到問題門檻或缺少必要涵蓋範圍、`2` 表示設定、參數或執行錯誤。

### 步驟 4：讀懂一項實際問題與證據

開啟 `qa-report.json` 檢視 `LLQA-001`（`TEXT_TRUNCATED`）：可看到精確的 `selector`（`html > body > main.card > button.btn-de`）、`pixelBudget`（容器寬度 `140px`、內容需 `248px`、超出 `108px`）、修正建議 `recommendation`，以及附 24px 邊距與唯一執行 ID 的紅框裁切圖 `cropPath`。開發者與 coding agent 可使用 `node scripts/run-qa.js … --json` 先讀純 JSON，必要時再開裁切圖確認。

### 步驟 5：由開發者或 agent 修正後重新驗證

Locale QA 負責提供定位與證據，不會自動修改原始碼。由開發者或 coding agent 調整 CSS（改用 `min-width` 與允許換行、`flex-wrap: wrap; gap: 8px`）、補上 `<html lang="zh-TW">`、改用現代 CJK 無襯線字型、補上 `dir="rtl" lang="ar"` 並修正文案後，以**相同 `1280x800` viewport** 重跑檢查：

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 \
  --out qa-report-fixed.json
```

預期輸出 `Gate: passed (exit 0)`、`0 critical, 0 warning(s)` 且 `Page coverage: passed (1/1 completed)`。

### 步驟 6：進階互動情境（IME Doctor 與問題案例庫）

單純傳入 `--url` 會執行唯讀頁面檢查；互動與儲存驗證需透過情境設定：

- **IME Doctor（靜態原始碼檢查 + 合成 IME 情境 / Synthetic IME scenario）**：
  ```bash
  npm run qa -- --checks ime --url http://127.0.0.1:4173/ime.html --viewports 1280x800 --ime-config demo/ime-scenarios.json --out qa-report-ime.json
  ```
- **問題案例庫（22 組故障／修復對照，自動啟動本機伺服器）**：
  ```bash
  npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
  npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
  ```
  故障版會以結束碼 `1` 結束，終端機會直接印出 `Evidence: api_readback (HTTP 200)` 與預期／觀察值差異；修復版則為結束碼 `0`。

請參閱 [IME Doctor 指南](./ime-doctor.md)、[情境設定指南](./scenario-doctors.md)、[最小設定範例](./scenario-example.json) 與 [SKILL.md](../SKILL.md) 建立自己的情境設定。

### 步驟 7：檢視涵蓋範圍並開始檢查自己的應用

將 `--url` 替換為你的開發或測試網址即可開始使用（翻譯若為非同步載入，可搭配 `--ready-selector '#app-ready'`）。請留意：結束碼 `0` 僅表示在 Chromium 中已設定的檢查通過，不等於所有能力已完成驗證；原生作業系統輸入法、螢幕閱讀器（VoiceOver／NVDA／JAWS）與非 Chromium 瀏覽器（Safari／Firefox）仍須另行人工確認。
