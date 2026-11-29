# Locale QA

[![CI](https://github.com/4yuying/locale-qa/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/4yuying/locale-qa/actions/workflows/ci.yml?query=branch%3Amain)

**為開發者與程式開發代理（coding agent）打造的多語網站測試工具。**

*測試應用程式在不同語言下的實際表現。*

Locale QA 是以 Playwright、Chromium 與 Chrome DevTools Protocol（CDP）建置的本機 CLI 測試工具，用於檢查網頁在不同語系下的版面文字顯示、輸入處理、資料保存、使用者流程與無障礙計算結果，並產生可重現的 JSON 報告、終端機摘要與選用的元素裁切圖，方便開發者與 coding agent 定位問題並重跑驗證。

[English](./README.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

為維持既有安裝與腳本相容，npm 套件名稱、CLI bin 與 skill ID 保留為 `locale-layout-qa`。需要 Node.js 22 以上。

[![Locale QA 封面橫幅，搭配標語「Test how your app behaves across languages.」，右側並列真實的德文按鈕截斷紅框裁切圖（TEXT_TRUNCATED +108px，exit 1）與開發者修正後的通過畫面（0 critical，exit 0）](./references/images/locale-qa-cover.png)](./references/media/locale-qa-intro.mp4)

> **42 秒產品介紹影片：** [開啟／下載 MP4](./references/media/locale-qa-intro.mp4)（`1280×720`）· 字幕：[English (.srt)](./references/media/locale-qa-intro.en.srt) · [繁體中文 (.srt)](./references/media/locale-qa-intro.zh-TW.srt) · [完整視覺展示與素材索引](./references/showcase.md)

---

## 能重現哪些實際問題

- 翻譯成德文的按鈕文字遭到截斷（`TEXT_TRUNCATED`，超出 108px），同時伴隨標籤重疊、翻譯鍵外洩、舊式 CJK 襯線字型回退與缺少 RTL 方向。[版面示範頁](./demo/broken.html)
- 中文或日文輸入法仍在組字時按 Enter 選字，於合成 IME 測試情境下誤觸提前送出訊息。[IME 示範報告](./references/ime-example-report.json)
- 依語系顯示的金額在編輯、儲存或重新載入後改變數值精度或幣別。[問題案例庫](./references/locale-bug-casebook.md#cases)
- 結帳切換國家後隱藏仍屬必填的欄位，或切換語言後遺失草稿、無障礙名稱仍停在切換前語言。[問題案例庫](./references/locale-bug-casebook.md#cases)
- API 儲存時回傳 HTTP 200，但透過 `api_readback` 讀回後卻遺失補充平面漢字（`𠮷`）與複合 emoji（`👩🏽‍💻`）的一部分。[問題案例庫](./references/locale-bug-casebook.md#cases)

![Locale QA 動態示範：在 broken.html 偵測德文按鈕截斷並輸出 24px 紅框裁切圖與 pixelBudget JSON（exit 1），經開發者或 coding agent 修正 CSS 後於 fixed.html 驗證通過（0 critical，exit 0）](./references/images/locale-qa-layout-evidence.gif)

*Locale QA 負責提供結構化證據與相同條件重跑驗證，不會自動修改原始碼；畫面中的修正係由開發者或 coding agent 套用。*

---

## 快速開始

於專案根目錄使用 **Node.js 22 以上**安裝鎖定依賴、安裝 Chromium，並啟動內建本機示範伺服器：

```bash
npm ci
npx playwright install chromium
npm run serve:demo
```

若 `4173` 通訊埠已被占用，可改用空埠，例如 `PORT=4174 npm run serve:demo`，並使用終端機印出的網址。

保持示範伺服器運作，開啟第二個終端機執行第一個檢查：

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --crop-dir qa-shots --out qa-report.json
```

`broken.html` 刻意埋入多語系缺陷，預期會以**結束碼 `1`** 結束（代表安裝與偵測正常運作），回報 `7 critical, 0 warning(s)`、於 `qa-shots/` 存下 `6` 張元素裁切圖並輸出 `qa-report.json`。

接著在相同 viewport 下對修正版頁面重跑，確認通過（**結束碼 `0`**）：

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 --out qa-report-fixed.json
```

檢查自己的開發或測試頁時，將 `--url` 換成本機測試網址即可。若頁面非同步載入翻譯，可加上 `--ready-selector '#app-ready'`（最多等待 10 秒至第一個可見元素出現）。

---

## 檢查範圍與驗證分工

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
| **情境與 IME 指南** | [情境設定指南](./references/scenario-doctors.md) · [最小設定範例](./references/scenario-example.json) · [IME Doctor 指南](./references/ime-doctor.md) |
| **Coding Agent 技能與參數表** | [SKILL.md](./SKILL.md) — 代理閉環修復流程與完整 [CLI 選項對照](./SKILL.md#cli-options--exit-codes) |

---

## 報告、代理與 CI 工作流

![Locale QA 六步驟閉環驗證流程圖：設定目標與檢查、執行 CLI、檢視 exit 1 證據、由開發者或代理修正、重跑確認 exit 0，以及檢視覆蓋率與人工驗證項目](./references/images/locale-qa-workflow.svg)

*可編輯圖表來源：[locale-qa-workflow.mmd](./references/images/locale-qa-workflow.mmd)。*

![Locale QA exit 1 證據畫面：包含全頁紅框截圖、button.btn-de 的 24px 放大裁切圖、顯示 7 項嚴重問題的 CLI 摘要，以及 140px 對照 248px 的 JSON pixelBudget](./references/images/02-evidence-report-crop-annotated.png)

JSON 報告提供規則代碼、選擇器或程式碼行號、像素預算與證據來源（`dom`、`request_payload`、`api_readback`、`browser_storage`、`browser_accessibility` 或 `adapter`）；終端機摘要也會直接印出情境證據來源與預期／觀察值（會遵守 `redact: true` 遮罩設定）。需要純 JSON stdout 給代理讀取時，請用 `node scripts/run-qa.js … --json` 或 `npm run --silent qa -- … --json`。

| 結束碼 | 意義 |
| --- | --- |
| `0` | 已設定門檻通過；請核對 `coverage` 確認實際執行範圍（未設必要覆蓋且無執行檢查時會標示 `not_run`）。 |
| `1` | 問題達到 `--fail-on` 門檻（預設 `critical`）或缺少必要覆蓋（`--require-coverage` / IME `requiredCoverage`）。 |
| `2` | CLI 參數、設定錯誤、連線／瀏覽器失敗或未捕捉頁面例外（`execution_error`）。 |

請先檢查 `gate.exitCode` 與 `gate.reason`，再核對 `localeCoverage`、`ime.coverage` 與 `scenarios.coverage`（不能只憑 `criticalCount === 0` 視為全部通過）。HTTP 404/500 只回報 `HTTP_ERROR_STATUS` 並略過內容探針；多語矩陣部分失敗時仍會保留已完成頁面結果並以 `2` 結束。

### 問題案例庫範例（`raw-roundtrip`）

案例庫會自動啟停獨立的本機伺服器，以相同斷言對照故障版與修復版：

```bash
npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
```

故障版（結束碼 `1`）中 API 雖回傳 HTTP `200`，但 `api_readback` 遺失了 `𠮷` 與複合 emoji `👩🏽‍💻` 的部分字元；修復版則以結束碼 `0` 通過。

### 隱私與 CI

請一律使用測試帳號與合成測試資料。截圖為選用功能並自動遮罩表單控制項與 `data-private` 區域；JSON 報告會遮罩常見憑證鍵值且支援步驟層級 `redact: true`，但仍可能包含頁面文字或選定欄位值，分享前請先檢視。本專案的 [CI workflow](./.github/workflows/ci.yml) 分別執行 `test:demo`、`test:ime` 與 `test:scenarios`。

---

## 適用範圍與驗證限制

- **僅自動化 Chromium：** 所有自動化探針與情境皆於 Playwright Chromium 執行；Safari（WebKit）、Firefox（Gecko）與行動裝置瀏覽器需另行測試。
- **合成 IME 不等於原生輸入法：** 合成 IME 情境透過腳本分派 DOM 組字事件以驗證網頁端處理邏輯；作業系統原生輸入法與候選字視窗仍需人工驗證（`native: unsupported`）。
- **無障礙樹不等於螢幕閱讀器實測：** `a11y` 驗證 Chromium CDP 計算出的無障礙屬性與焦點；VoiceOver、NVDA、JAWS 的實際朗讀與操作仍需人工測試（`native: manual_required`）。
- **送出內容不等於成功保存：** `request_payload` 與 `HTTP 200` 只證明傳輸本身；驗證資料保存需設定實際讀回來源（如 `api_readback`）。
- **範例驗證範圍：** 內建示範與 22 組案例庫通過只代表該組設定與範例行為符合預期，不代表涵蓋任意正式網站或所有瀏覽器情境。

---

## 參與、回報問題與授權

執行 `npm run qa -- --help` 查看參數，執行 `npm test` 執行完整回歸測試。回報問題時請附完整指令、Node.js 與瀏覽器版本、語系設定，以及以測試資料產生的必要報告欄位。本專案採 [MIT 授權](./LICENSE)。
