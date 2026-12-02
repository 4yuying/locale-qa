<p align="center">
  <img src="./references/images/locale-qa-logo.png" width="88" height="88" alt="Locale QA 標誌：放大鏡中的地球">
</p>

<h1 align="center">Locale QA</h1>

<p align="center">
  <strong>抓出版面破版與多語系 Bug，你發佈的每一種語言都適用。</strong><br>
  給開發者與程式開發代理（coding agent）的多語系網頁測試工具，提供可重現證據來調查失敗並驗證修復。
</p>

<p align="center">
  <a href="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml/badge.svg?branch=main" alt="main 分支 CI 狀態"></a>
</p>

<p align="center">
  <a href="#快速開始">快速開始</a> ·
  <a href="#檢查範圍與驗證分工">檢查範圍</a> ·
  <a href="./references/showcase.md">影片與展示</a> ·
  <a href="./references/ci-integration.md">自己的專案與 CI</a> ·
  <a href="https://locale-qa.4yuying.tech/zh-TW/#layout-example">網站</a><br>
  <a href="./README.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a>
</p>

Locale QA 是以 Playwright、Chromium 與 Chrome DevTools Protocol（CDP）建置的本機 CLI 測試工具，用於檢查網頁在不同語系下的版面文字顯示、輸入處理、資料保存、使用者流程與無障礙計算結果，並產生可重現的 JSON 報告、終端機摘要與選用的元素裁切圖，方便開發者與 coding agent 定位問題並重跑驗證。

為維持既有安裝與腳本相容，npm 套件名稱、CLI bin 與 skill ID 保留為 `locale-layout-qa`。需要 Node.js 22 以上。

[![Locale QA 封面橫幅，右側並列真實的德文按鈕截斷紅框裁切圖（TEXT_TRUNCATED +108px，exit 1）與開發者修正後的通過畫面（0 critical，exit 0）](./references/images/locale-qa-cover.png)](https://locale-qa.4yuying.tech/zh-TW/#videos)

<p align="center"><sub>▶ <a href="https://locale-qa.4yuying.tech/zh-TW/#videos">在 Locale QA 網站觀看 42 秒介紹影片（含字幕）</a> · <a href="./references/media/locale-qa-intro.mp4">本 repo 的 MP4 檔</a>（GitHub 只提供下載，不會直接播放）· 字幕：<a href="./references/media/locale-qa-intro.en.srt">English</a> · <a href="./references/media/locale-qa-intro.zh-TW.srt">繁體中文</a></sub></p>

## 能重現哪些實際問題

- 翻譯成德文的按鈕文字遭到截斷（`TEXT_TRUNCATED`，超出 108px），同時伴隨標籤重疊、翻譯鍵外洩、舊式 CJK 襯線字型回退與缺少 RTL 方向。[版面示範頁](./demo/broken.html)
- 中文或日文輸入法仍在組字時按 Enter 選字，於合成 IME 測試情境下誤觸提前送出訊息。[IME 示範報告](./references/ime-example-report.json)
- 依語系顯示的金額在編輯、儲存或重新載入後改變數值精度或幣別。[問題案例庫](./references/locale-bug-casebook.md#cases)
- 結帳切換國家後隱藏仍屬必填的欄位，或切換語言後遺失草稿、無障礙名稱仍停在切換前語言。[問題案例庫](./references/locale-bug-casebook.md#cases)
- API 儲存時回傳 HTTP 200，但透過 `api_readback` 讀回後卻遺失補充平面漢字（`𠮷`）與複合 emoji（`👩🏽‍💻`）的一部分。[問題案例庫](./references/locale-bug-casebook.md#cases)

![Locale QA 動態示範：在 broken.html 偵測德文按鈕截斷並輸出 24px 紅框裁切圖與 pixelBudget JSON（exit 1），經開發者或 coding agent 修正 CSS 後於 fixed.html 驗證通過（0 critical，exit 0）](./references/images/locale-qa-layout-evidence.gif)

*Locale QA 負責提供結構化證據與相同條件重跑驗證，不會自動修改原始碼；畫面中的修正係由開發者或 coding agent 套用。*


<p><strong>修正前：<code>demo/broken.html</code>（exit 1）</strong></p>

<p><a href="./references/images/gallery/01-before-defects.png"><img src="./references/images/gallery/01-before-defects.png" alt="broken 示範頁標出四項缺陷：德文按鈕被截斷、徽章重疊、未替換的占位符與外露翻譯鍵、阿拉伯文以由左至右顯示"></a></p>

<p><strong>修正後：<code>demo/fixed.html</code>（exit 0）</strong></p>

<p><a href="./references/images/gallery/03-after-fix-verified.png"><img src="./references/images/gallery/03-after-fix-verified.png" alt="相同 1280×800 viewport 下的 fixed 示範頁：德文標籤完整、徽章有間距、阿拉伯文由右至左，以及 CSS／HTML 修改與重跑結果 0 critical、exit 0"></a></p>

<sub>點圖可看原尺寸。更多案例：<a href="./references/locale-bug-casebook.md">問題案例庫（22 組 broken／fixed）</a> · <a href="./references/showcase.md">素材與展示索引</a>。</sub>

---

## 快速開始

**環境需求：** **Node.js 22 以上**與 `git`（直接從 repository checkout 使用，不假設已發布 npm 套件）。

1. **取得專案並安裝依賴與瀏覽器**：

```bash
git clone https://github.com/4yuying/locale-qa.git
cd locale-qa
npm ci
npx playwright install chromium
```

- 若 `4yuying/locale-qa` 仍為私人專案，請以已授權方式複製（例如 `gh repo clone 4yuying/locale-qa` 或 SSH）。
- 首次執行 `npx playwright install chromium` 會下載一次 Chromium（耗時視網路速度而定）。在 Linux 或 CI 環境請改用 `npx playwright install --with-deps chromium`，並安裝無襯線 CJK 字型（如 `fonts-noto-cjk`）。依賴與瀏覽器就緒後，執行下方 `broken.html` → `fixed.html` 僅需數秒。

2. **在第一個終端機（`locale-qa/` 目錄內）啟動內建示範伺服器**：

```bash
npm run serve:demo
```

請保持第一個終端機開啟。若 `4173` 通訊埠已被占用，可改用 `PORT=4174 npm run serve:demo` 並使用印出的網址。

3. **在第二個終端機（同樣在 `locale-qa/` 目錄內）執行第一個檢查**：

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --crop-dir qa-shots --out qa-report.json
```

`broken.html` 刻意埋入多語系缺陷，預期會以**結束碼 `1`** 結束（代表安裝與偵測正常運作），於執行目錄產出 `qa-report.json` 與 `qa-shots/*.png`。在已安裝 CJK 字型的標準示範環境中會回報 `7 critical, 0 warning(s)` 並存下 `6` 張元素裁切圖；實際數量可能依作業系統與字型而異，請以報告中的 `issues[]`、`gate` 與 `localeCoverage` 為準。

**如何閱讀終端報告**（由上而下）：

- `Gate:` 判定結果與結束碼，並說明原因（發現超過 `--fail-on` 門檻的問題、缺少必要覆蓋，或執行錯誤）以及是否為**部分覆蓋**（partial coverage）。
- `Checks run:` 每個已選模組一行：`passed`（通過）、`failed`（發現缺陷）、`execution_error`（執行錯誤）、`skipped`（跳過）、`not_configured`（未設定）、`unsupported`（不支援）、`manual_required`（需人工驗證）或 `needs_review`（需複查）。只有 `passed` 與 `failed` 是確定結果。
- 每項問題：`[ID][嚴重度] (語系 @ viewport) 規則碼: 說明`，接著 `Next:`（建議修法）與 `Image:`（有 `--crop-dir` 時的裁切圖）。選擇器與 `pixelBudget` 在 JSON 的 `issues[]`。

4. **在相同 viewport 下對修正版重跑，確認通過（結束碼 `0`）**：

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 --out qa-report-fixed.json
```

**常見問題排解：**
- **缺少瀏覽器：** 在 `locale-qa/` 執行 `npx playwright install chromium`（Linux 加上 `--with-deps`）。
- **`4173` 埠被占用：** 在第一個終端機改用 `PORT=4174 npm run serve:demo`，第二個終端機改測 `http://127.0.0.1:4174/...`。
- **`ERR_CONNECTION_REFUSED`：** 確認第一個終端機或自己的測試伺服器已啟動並監聽正確網址。
- **設定錯誤或未捕捉頁面 JS 例外（結束碼 `2`）：** 檢視 `executionErrors` 與 `localeCoverage` 區分參數錯誤、連線失敗、等待就緒逾時或頁面執行期未捕捉例外。

---

## 檢查自己的網站

不需把你的網站放進 `locale-qa/`。先在 `locale-qa/` 完成一次安裝，接著在**你自己的專案目錄**開啟第一個終端機啟動開發／測試伺服器，於第二個終端機（仍在**你自己的專案目錄**）直接呼叫 `scripts/run-qa.js`：

```bash
# 於自己的應用程式專案目錄執行（例如 ~/projects/my-web-app）
node /path/to/locale-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --locales en,de,ja,zh-TW \
  --locale-mode query --locale-param lang \
  --viewports 1280x800,390x844 \
  --crop-dir ./qa-artifacts/crops \
  --out ./qa-artifacts/qa-report.json
```

這個指令不需先修改網站即可執行。若你的網站不是用 `?lang=` 切換語系，請改用其他 `--locale-mode`（`query`、`path`、`cookie`、`storage`），或先只用單一 `--url`、不加 `--locales` 試跑。

- **選用：** `--ready-selector '<CSS>'` 會在頁面探針前最多等待 10 秒，直到第一個可見的符合元素出現。只在翻譯或前端程式非同步載入時使用，且選擇器必須是你網站中**實際存在**的元素（例如 `--ready-selector '[data-i18n-ready]'`）；永遠不會出現的選擇器會讓執行以結束碼 `2` 結束。
- `--out`、`--crop-dir`、`--screenshot-dir`、`--scenario-config` 與 `--ime-config` 會相對於**目前執行目錄**解析；設定檔內的 `"adapter"` 與 `"sourceFiles"` 則相對於該設定檔所在目錄解析。
- 單純 `--url` 執行唯讀頁面探針（`network`、`geometry`、`font-forensics`、`integrity`）並於導覽、等待就緒與探針執行期間收集未捕捉的 `pageerror`；IME 與資料／Unicode／流程／無障礙檢查需搭配 `--ime-config` 或 `--scenario-config`。
- `--checks all` 會執行頁面檢查與所有**已設定**的 IME／情境模組；未設定模組回報 `not_configured`，Gate 行會標示 `partial coverage` 並列出模組名稱（JSON：`gate.coverage: "partial"`、`gate.incompleteChecks`）。除非以 `--require-coverage` 或 JSON 內的 `requiredCoverage` 強制要求，結束碼仍為 `0`。
- `--pseudo-loc` 對每個 viewport 只執行一次偽本地化頁面檢查；與 `--locales` 併用時，語系清單仍會展開合成 IME 工作（報告會在 `checks.locale.detail` 註明）。
- 語系矩陣的套用方式：頁面檢查依「語系 × viewport」執行；合成 IME 依「情境 × 語系 × viewport」執行；Scenario Doctors（data、unicode、journey、a11y）依「情境 × viewport」執行，並使用每個情境自己的 `environment`（`uiLanguage`、`browserLocale`、`browserTimeZone`）。`--locales` **不會**把每個情境複製到每個語系；需要哪些環境，就為每個環境各設定一個情境。
- 完整步驟與可執行的外部情境設定範例請見 [references/ci-integration.md](./references/ci-integration.md) 與 [references/examples/external-app-scenarios.json](./references/examples/external-app-scenarios.json)。

---

## 交給 Coding Agent 使用

透過官方 `skills` CLI 一行安裝 `locale-layout-qa` Agent Skill（支援 Codex、Claude Code、Cursor、Antigravity、GitHub Copilot 等符合 [Agent Skills 規格](https://agentskills.io/specification) 的代理），再於安裝目錄內執行一次依賴安裝：

```bash
npx skills add 4yuying/locale-qa
cd .agents/skills/locale-layout-qa && npm ci && npx playwright install chromium
```

*（Linux 環境請改用 `npx playwright install --with-deps chromium` 並安裝 `fonts-noto-cjk`。）*

**安裝 Skill 後**，回到應用程式根目錄執行（報告與截圖會寫入你的專案）：

```bash
cd /path/to/my-web-app
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --json
```

安裝版 Skill 適用的 Agent 提示詞：

```text
請先閱讀 .agents/skills/locale-layout-qa/SKILL.md，接著在此應用程式根目錄：
1. 確認本機測試伺服器已在 http://127.0.0.1:3000 啟動（若未啟動，使用合成測試資料啟動它）。
2. 執行：node .agents/skills/locale-layout-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --locales en,de,ja,zh-TW --locale-mode query --locale-param lang --viewports 1280x800,390x844 --crop-dir ./qa-artifacts/crops --out ./qa-artifacts/qa-report.json --json
3. 檢查 gate、executionErrors、coverage 與 issues[]，修正根本原因，不可停用規則。
4. 以完全相同的指令重跑，回報最終結束碼、驗證涵蓋範圍與仍須人工確認的項目。
```

安裝版 Skill 只提供 `npm run qa` 與 `npm run serve:demo`；完整回歸測試（`npm test`）需要原始碼 checkout。

若使用 `git clone` 方式，也可直接提供 Agent 兩個路徑：`locale-qa/`（讀取 [`skills/locale-layout-qa/SKILL.md`](./skills/locale-layout-qa/SKILL.md)）與你的專案目錄。

取得純 JSON stdout 時請直接呼叫 `node` 或使用 `npm run --silent qa`（避免一般 `npm run qa` 印出 npm 指令橫幅破壞 JSON 解析）：

```bash
# 跨目錄推薦（純 JSON stdout）：
node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --viewports 1280x800,390x844 --json

# 或在 locale-qa/ 目錄內：
npm run --silent qa -- --url http://127.0.0.1:4173/broken.html --viewports 1280x800 --json
```

使用 clone 版本時的提示詞（將路徑與網址換成你的環境）：

```text
請先閱讀 /path/to/locale-qa/skills/locale-layout-qa/SKILL.md，接著檢查我在 /path/to/my-web-app 的網頁專案：
1. 確認本機測試伺服器已在 http://127.0.0.1:3000 啟動（若未啟動，使用合成測試資料啟動它）。
2. 在 /path/to/my-web-app 目錄內執行 Locale QA 並輸出純 JSON：
   node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --locales en,de,ja,zh-TW --locale-mode query --locale-param lang --viewports 1280x800,390x844 --crop-dir ./qa-artifacts/crops --out ./qa-artifacts/qa-report.json --json
   （若專案有 ./qa/scenarios.json 或 ./qa/ime.json，一併以 --checks all 與 --require-coverage 執行。）
3. 依序檢查 gate、executionErrors、localeCoverage／各模組 coverage 與 issues[]（僅在 DOM 數據不足時檢視 cropPath）。
4. 在 /path/to/my-web-app 完成最小必要修復，不可停用規則或忽略錯誤。
5. 以完全相同的參數重跑驗證，回報最終結束碼、實際驗證涵蓋範圍，以及仍須人工確認的原生項目（原生 IME、螢幕閱讀器、Safari/Firefox）。
```

---

## 檢查範圍與驗證分工

| 層級 | 執行方式 | 驗證重點 |
| --- | --- | --- |
| **1. 直接網址檢查** | `--url <url>`（免設定） | 版面溢出、省略號截斷、元素重疊、CJK 字型檢查、外洩翻譯鍵、未替換插值、RTL 方向與未捕捉 JS `pageerror` |
| **2. 狀態與情境檢查** | `--ime-config` / `--scenario-config` | 合成 IME 組字保護、語系數字／日期／DST、Unicode `api_readback` 讀回、使用者流程與 CDP 無障礙計算樹 |
| **3. Agent 與 CI 門檻** | `--json`、`--crop-dir`、`--require-coverage` | 純 JSON stdout、選擇器與像素預算證據、明確覆蓋率報告，以及穩定結束碼（`0` / `1` / `2`） |

| 類別 | 可驗證項目 | 執行方式 |
| --- | --- | --- |
| 版面與字型 | 水平／垂直溢出、省略號截斷、元素重疊、`<html lang>`、意外 CJK 襯線字型回退、缺字偵測 | 直接網址（`--url`） |
| 翻譯完整性 | 文字／placeholder／按鈕型 `<input value>`／`aria-label` 外洩翻譯鍵、未替換插值（`{name}`、`{{count}}`、`{0}`、`%s`、ICU）、`U+FFFD` 亂碼、RTL 方向 | 直接網址（`--url`） |
| 輸入法（IME） | JS/TS/JSX/TSX 靜態掃描與合成 IME 情境（組字期間誤送出／關閉、草稿改寫、焦點遺失） | `--ime-config` |
| 數字與日期 | 十進位精度、本地化分隔符、幣別、百分比尺度、單位換算、日曆日期、時間點與 DST 切換 | `--scenario-config`（`data`） |
| Unicode 與表單 | API 讀回完整性、grapheme／byte／UTF-16 截斷邊界、正規化、搜尋與去重、單名與國家欄位規則 | `--scenario-config`（`unicode`） |
| 使用者流程 | 切換語言後保留草稿與購物車、切換國家更新必填欄位、嵌入式 iframe 語言同步 | `--scenario-config`（`journey`） |
| 無障礙 | Chromium CDP 計算出的無障礙名稱、描述、角色、狀態、錯誤關聯與切換語言後焦點 | `--scenario-config`（`a11y`） |

![三欄式驗證範圍圖：區分 Locale QA 直接頁面檢查（版面、CDP 字型、翻譯完整性、偽本地化）、需情境設定的檢查（合成 IME、資料、Unicode 讀回、流程、無障礙樹）以及仍須人工確認的項目（原生作業系統 IME、螢幕閱讀器、Safari/Firefox 與外部服務）](./references/images/locale-qa-verification-scope.svg)

*可編輯圖表來源：[locale-qa-verification-scope.mmd](./references/images/locale-qa-verification-scope.mmd)。*

僅傳入 `--url` 會執行唯讀的**頁面檢查**（可搭配 `--locales` 跑多語系矩陣，或 `--pseudo-loc` 測試 +35% 偽本地化膨脹）。**情境檢查**則透過 `--scenario-config`（`--checks data,unicode,journey,a11y`）或 `--ime-config`（`--checks ime`）驗證輸入、送出與資料讀回；加上 `--checks all` 可在同一份報告中整合頁面檢查與所有已設定的情境。

---

## 教學、範例與完整文件

| 資源 | 內容說明 |
| --- | --- |
| **新手入門教學影片（2:30）** | [開啟／下載 MP4](./references/media/locale-qa-tutorial.mp4) · [文字版步驟（英文與繁體中文）](./references/getting-started-tutorial.md) · 字幕：[EN (.srt)](./references/media/locale-qa-tutorial.en.srt) / [繁中 (.srt)](./references/media/locale-qa-tutorial.zh-TW.srt) |
| **視覺展示與素材索引** | [references/showcase.md](./references/showcase.md) — 三階段標註截圖、Unicode 讀回 GIF、流程／範圍圖與完整素材對照表 |
| **問題案例庫（22 組對照）** | [references/locale-bug-casebook.md](./references/locale-bug-casebook.md) — 涵蓋 `data`、`unicode`、`journey`、`a11y` 的故障版與修復版 |
| **情境與 IME 指南** | [情境設定指南](./references/scenario-doctors.md) · [最小設定範例](./references/scenario-example.json) · [外部應用情境範例](./references/examples/external-app-scenarios.json) · [IME Doctor 指南](./references/ime-doctor.md) |
| **自有網站、Agent 與 CI 接入指南** | [references/ci-integration.md](./references/ci-integration.md) · [使用者專案 GitHub Actions 範例](./references/examples/user-ci-locale-qa.yml) |
| **Coding Agent 技能與參數表** | [skills/locale-layout-qa/SKILL.md](./skills/locale-layout-qa/SKILL.md) — 代理閉環修復流程與完整 [CLI 選項對照](./skills/locale-layout-qa/SKILL.md#cli-options--exit-codes) |

---

## 報告、代理與 CI 工作流

![Locale QA 六步驟閉環驗證流程圖：設定目標與檢查、執行 CLI、檢視 exit 1 證據、由開發者或代理修正、重跑確認 exit 0，以及檢視覆蓋率與人工驗證項目](./references/images/locale-qa-workflow.svg)

*可編輯圖表來源：[locale-qa-workflow.mmd](./references/images/locale-qa-workflow.mmd)。*

![Locale QA exit 1 證據畫面：包含全頁紅框截圖、button.btn-de 的 24px 放大裁切圖、顯示 7 項嚴重問題的 CLI 摘要，以及 140px 對照 248px 的 JSON pixelBudget](./references/images/02-evidence-report-crop-annotated.png)

JSON 報告提供規則代碼、選擇器或程式碼行號、像素預算與證據來源（`dom`、`request_payload`、`api_readback`、`browser_storage`、`browser_accessibility` 或 `adapter`）；終端機摘要也會直接印出情境證據來源與預期／觀察值（會遵守 `redact: true` 遮罩設定）。需要純 JSON stdout 給代理讀取時，請用 `node scripts/run-qa.js … --json` 或 `npm run --silent qa -- … --json`。

| 結束碼 | 意義 |
| --- | --- |
| `0` | 沒有阻擋性問題，也沒有缺少必要覆蓋。這**不**代表所有檢查都已執行或網站沒有任何錯誤；請核對 `checks` 與 `gate.coverage`（`complete`／`partial`／`none`）確認實際執行範圍（未設必要覆蓋且無執行檢查時會標示 `not_run`）。 |
| `1` | 有阻擋性問題（達到 `--fail-on` 門檻，預設 `critical`）或缺少必要覆蓋（`--require-coverage` / IME `requiredCoverage`）。 |
| `2` | CLI 參數、設定錯誤、連線／瀏覽器失敗，或導覽／就緒／探針／情境期間發生的未捕捉頁面 JavaScript 例外（`execution_error`；`--fail-on none` 不會壓成成功）。 |

請先檢查 `gate.exitCode`、`gate.reason` 與 `gate.coverage`，再核對各模組的 `checks` 摘要、`executionErrors`、`localeCoverage`、`ime.coverage` 與 `scenarios.coverage`（不能只憑 `criticalCount === 0` 視為全部通過）。data 與 unicode 情境若通過但未斷言任何讀回來源（`api`、`storage` 或 `adapter`），會附上 `evidenceNote` 說明尚未證明資料已保存。預設 `--url` 頁面檢查會在導覽、等待就緒與執行探針的觀察期間收集未捕捉的 `pageerror`（每次執行保留前 5 筆於 `localeCoverage.runs[].pageErrors` 與 `executionErrors`；一般 `console.error()` 不視為執行失敗，且不宣稱捕捉檢查結束後的例外）。HTTP 404/500 只回報 `HTTP_ERROR_STATUS` 並略過內容探針；多語矩陣部分失敗時仍會保留已完成頁面結果並以 `2` 結束。若某個子資源卡住，使 `load` 事件 15 秒內未觸發，頁面探針仍會在已渲染的文件上執行，並記錄 `loadComplete: false` 與警告，覆蓋範圍標示為部分（partial）。

### 問題案例庫範例（`raw-roundtrip`）

案例庫會自動啟停獨立的本機伺服器，以相同斷言對照故障版與修復版：

```bash
npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
```

故障版（結束碼 `1`）中 API 雖回傳 HTTP `200`，但 `api_readback` 遺失了 `𠮷` 與複合 emoji `👩🏽‍💻` 的部分字元；修復版則以結束碼 `0` 通過。

### 隱私與 CI

請一律使用測試帳號與合成測試資料。截圖為選用功能並自動遮罩表單控制項與 `data-private` 區域；JSON 報告會遮罩常見憑證鍵值且支援步驟層級 `redact: true`，但仍可能包含頁面文字或選定欄位值，分享前請先檢視。

- **測試 Locale QA 本身：** 本專案的 [CI workflow](./.github/workflows/ci.yml) 平行執行 `test:demo`、`test:ime` 與 `test:scenarios`，並另以獨立工作檢查 skill bundle 是否同步（`npm run check:skill`）。
- **接入你自己的專案 GitHub Actions：** 複製 [references/examples/user-ci-locale-qa.yml](./references/examples/user-ci-locale-qa.yml) 並參閱 [references/ci-integration.md](./references/ci-integration.md)（鎖定已驗證的 `4yuying/locale-qa` commit SHA、說明私人 repo 讀取權限 token、等待應用就緒、以真實 exit code 與 `--require-coverage` 把關，並於失敗時保留報告與裁切證據）。

---

## 適用範圍與驗證限制

- **僅自動化 Chromium：** 所有自動化探針與情境皆於 Playwright Chromium 執行；Safari（WebKit）、Firefox（Gecko）與行動裝置瀏覽器需另行測試。
- **合成 IME 不等於原生輸入法：** 合成 IME 情境透過腳本分派 DOM 組字事件以驗證網頁端處理邏輯；作業系統原生輸入法與候選字視窗仍需人工驗證（`native: unsupported`）。
- **無障礙樹不等於螢幕閱讀器實測：** `a11y` 驗證 Chromium CDP 計算出的無障礙屬性與焦點；VoiceOver、NVDA、JAWS 的實際朗讀與操作仍需人工測試（`native: manual_required`）。
- **送出內容不等於成功保存：** `request_payload` 與 `HTTP 200` 只證明傳輸本身；驗證資料保存需設定實際讀回來源（如 `api_readback`）。
- **範例驗證範圍：** 內建示範與 22 組案例庫通過只代表該組設定與範例行為符合預期，不代表涵蓋任意正式網站或所有瀏覽器情境。

---

## 參與、回報問題與授權

執行 `npm run qa -- --help` 查看參數，在原始碼 checkout 中執行 `npm test` 執行完整回歸測試。回報問題時請附完整指令、Node.js 與瀏覽器版本、語系設定，以及以測試資料產生的必要報告欄位。本專案採 [MIT 授權](./LICENSE)。
