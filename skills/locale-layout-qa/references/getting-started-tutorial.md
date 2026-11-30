# Locale QA — Getting-Started Tutorial

Companion written guide for the 2:30 tutorial video ([watch with subtitles on the website](https://locale-qa.4yuying.tech/?lang=en#videos) · [MP4](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.mp4) · [English subtitles](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.en.srt) · [繁體中文字幕](https://github.com/4yuying/locale-qa/blob/main/references/media/locale-qa-tutorial.zh-TW.srt)).

[English Walkthrough](#english-walkthrough) · [繁體中文文字版步驟](#繁體中文文字版步驟) · [Visual Showcase](./showcase.md)

---

## English Walkthrough

### Prerequisites

- **Node.js 22 or later** and `git` (Locale QA runs from a repository checkout; do not assume a published npm package)
- Note: the npm package name, CLI bin, and skill ID retain the name `locale-layout-qa` for compatibility with existing installations and scripts.

### Step 1 — Clone, install dependencies, and install Chromium

Clone the repository, enter `locale-qa/`, and install locked dependencies plus Chromium:

```bash
git clone https://github.com/4yuying/locale-qa.git
cd locale-qa
npm ci
npx playwright install chromium
npm run qa -- --help
```

- While `4yuying/locale-qa` is private, clone with authenticated GitHub access (for example `gh repo clone 4yuying/locale-qa`).
- First-time `npx playwright install chromium` downloads Chromium once (duration depends on network speed). On Linux or CI runners, run `npx playwright install --with-deps chromium` and install CJK sans-serif fonts (`fonts-noto-cjk`). Once dependencies and Chromium are ready, running the `broken.html` → `fixed.html` demo checks below takes only a few seconds.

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

![Annotated defective demo page broken.html](https://github.com/4yuying/locale-qa/blob/main/references/images/01-layout-defect-annotated.png)

**Expected result:**

- **Exit code `1`** — This is **expected** and confirms your installation is working: `broken.html` intentionally includes multilingual layout, CJK font, translation, and RTL defects.
- Outputs are written to `qa-report.json` and `qa-shots/*.png` in the directory where you ran the command (`locale-qa/`).
- In the reference demo environment with CJK fonts installed, terminal output shows `Gate: failed (exit 1) — severity_threshold`, `Summary: 7 critical, 0 warning(s) across 1 run(s) (6 crop(s) saved)`, and `Page coverage: failed (1/1 completed)`. Exact issue counts can vary across operating systems and installed system fonts, so always inspect `issues[]`, `gate`, and `localeCoverage`.

| Exit code | Meaning |
| --- | --- |
| `0` | Configured gates passed (always check `coverage` for what ran). |
| `1` | Findings reached the `--fail-on` threshold (default: `critical`) or required coverage was missing. |
| `2` | Invalid CLI arguments, configuration error, browser/network failure, or uncaught page JavaScript error observed during navigation, readiness, probes, IME, or scenario steps (`execution_error`). |

### Step 4 — Read a finding and its visual crop

![Annotated CLI summary, red-boxed screenshot, 24px element crop, and JSON pixelBudget](https://github.com/4yuying/locale-qa/blob/main/references/images/02-evidence-report-crop-annotated.png)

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

![Annotated fixed.html verification passing with 0 critical issues and exit code 0](https://github.com/4yuying/locale-qa/blob/main/references/images/03-after-fix-verified-annotated.png)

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
- [skills/locale-layout-qa/SKILL.md](../SKILL.md) (for coding agents)

### Step 7 — Audit your own app, connect a coding agent, or add CI

Keep `locale-qa/` installed once and run `scripts/run-qa.js` directly from **your own application directory**. You do not need to change your app first:

```bash
# Run from your application directory while your local dev server runs in another terminal
node /path/to/locale-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --viewports 1280x800,390x844 \
  --out ./qa-report.json
```

`--ready-selector '<CSS>'` is optional. Add it only if translations load asynchronously, and only with a selector that already exists in your app once it is ready.

Exit code `0` means no blocking findings and no missing required coverage in Chromium — not that every check ran, every scenario or OS-level behavior was verified, or that no bugs exist. Exit `1` means blocking findings or missing required coverage; exit `2` means a configuration or execution error. Always inspect `localeCoverage`, `ime.coverage`, or `scenarios.coverage`, and manually verify native OS IMEs, screen readers (VoiceOver/NVDA/JAWS), and non-Chromium browsers (Safari/Firefox) where applicable.

For separate-repo config resolution, coding-agent prompts, and a copyable GitHub Actions workflow, see [references/ci-integration.md](./ci-integration.md) and [references/examples/user-ci-locale-qa.yml](./examples/user-ci-locale-qa.yml).

---

## 繁體中文文字版步驟

### 環境需求

- **Node.js 22 以上**與 `git`（直接從 repository checkout 使用，不假設已發布 npm 套件）
- 注意：為維持既有腳本相容，npm 套件名稱、CLI bin 與 skill ID 保留為 `locale-layout-qa`。

### 步驟 1：取得專案、安裝依賴與 Chromium

複製專案、進入 `locale-qa/` 目錄並安裝鎖定依賴與 Chromium：

```bash
git clone https://github.com/4yuying/locale-qa.git
cd locale-qa
npm ci
npx playwright install chromium
npm run qa -- --help
```

- 若 `4yuying/locale-qa` 仍為私人專案，請使用已授權方式複製（例如 `gh repo clone 4yuying/locale-qa`）。
- 首次執行 `npx playwright install chromium` 會下載一次 Chromium（耗時視網路速度而定）。在 Linux 或 CI 環境請執行 `npx playwright install --with-deps chromium` 並安裝無襯線 CJK 字型（如 `fonts-noto-cjk`）。依賴與瀏覽器就緒後，執行下方 `broken.html` → `fixed.html` 示範檢查僅需數秒。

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
- 報告與裁切圖會儲存在執行指令的目前目錄下（`locale-qa/qa-report.json` 與 `locale-qa/qa-shots/*.png`）。
- 在已安裝 CJK 字型的標準示範環境中，終端機顯示 `Gate: failed (exit 1) — severity_threshold`、`Summary: 7 critical, 0 warning(s) across 1 run(s) (6 crop(s) saved)` 與 `Page coverage: failed (1/1 completed)`；實際數量可能依作業系統與已安裝字型略有差異，請核對 `issues[]`、`gate` 與 `localeCoverage`。
- 結束碼意義：`0` 表示已設定門檻通過、`1` 表示達到問題門檻或缺少必要涵蓋範圍、`2` 表示設定、參數、連線或觀察期間的未捕捉頁面 JavaScript 例外（`execution_error`）。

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

請參閱 [IME Doctor 指南](./ime-doctor.md)、[情境設定指南](./scenario-doctors.md)、[最小設定範例](./scenario-example.json) 與 [skills/locale-layout-qa/SKILL.md](../SKILL.md) 建立自己的情境設定。

### 步驟 7：檢查自己的網站、交給 Coding Agent 與接入 CI

將 `locale-qa/` 安裝好一次後，直接在**你自己的專案目錄**執行 `node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --viewports 1280x800,390x844 --out ./qa-report.json`（不需先修改網站；`--ready-selector` 為選用，只在翻譯非同期載入時指定網站中實際存在的元素）。請留意：結束碼 `0` 僅表示在 Chromium 中已設定的檢查通過，不等於所有能力已完成驗證；原生作業系統輸入法、螢幕閱讀器（VoiceOver／NVDA／JAWS）與非 Chromium 瀏覽器（Safari／Firefox）仍須另行人工確認。

跨專案路徑解析、Coding Agent 提示詞與 GitHub Actions 接入範例，請參閱 [references/ci-integration.md](./ci-integration.md) 與 [references/examples/user-ci-locale-qa.yml](./examples/user-ci-locale-qa.yml)。
