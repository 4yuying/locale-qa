# Locale QA

**為開發者與程式開發代理打造的多語網站測試工具。**

測試應用程式在不同語言下的實際表現。Locale QA 使用 Playwright 和 Chromium 檢查文字顯示，並依你設定的情境驗證輸入、資料保存、使用者流程與無障礙行為。報告可以留給團隊重現問題、驗證修正，或接入 CI。

[English README](./README.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

既有 npm 套件名稱、CLI bin 與 skill ID 保留為 `locale-layout-qa`，以維持相容。

## 能抓到哪些問題

- 中文或日文輸入法還在組字時，按 Enter 選字卻提前送出訊息。 [IME 示範報告](./references/ime-example-report.json)
- 輸入法以外的欄位也可能改寫資料，例如金額切換語系後變值，或姓名儲存後遺失部分 Unicode 字元。
- 結帳切換國家後，還要填寫的地址欄位被隱藏。
- 畫面切換語言後，草稿消失，或控制項的無障礙名稱仍停在切換前的語言。 [問題案例庫](./references/locale-bug-casebook.md)

## 快速開始

從專案根目錄安裝依賴並啟動內建示範頁。

```bash
npm ci
npx playwright install chromium
npm run serve:demo
```

若 4173 已被占用，可改用未占用的通訊埠，例如 `PORT=4174 npm run serve:demo`，並使用終端機印出的網址。

保留示範伺服器，在另一個終端機執行。

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --out qa-report.json
```

示範頁刻意包含版面及在地化問題，預期結束碼為 `1`。終端機會列出 findings，專案根目錄會產生 `qa-report.json`。開始測自己的網站時，把 `--url` 換成開發或測試頁面。若要驗證送出、儲存或切換語言後的結果，請另外加上情境設定。

## 檢查範圍

| 類別 | 可驗證的問題 |
| --- | --- |
| 版面與字型 | 文字溢出或被截斷、元素重疊、意外的中日韓字型回退 |
| 翻譯完整性 | 畫面露出翻譯鍵、未替換的插值、頁面語言標記或 RTL 方向不符 |
| 輸入法 | 組字期間提前送出或取消、草稿遭到截斷、焦點異常 |
| 數字與日期 | 顯示、送出或讀回時改變數值精度、幣別、日期或時區 |
| Unicode 與表單 | 正規化與截斷破壞文字、搜尋或去重不符預期、國際表單欄位規則錯誤 |
| 使用者流程 | 切換語言後遺失草稿或購物車、切換國家後隱藏必填欄位 |
| 無障礙 | Chromium 計算出的名稱、描述或狀態不符預期，或切換語言後焦點位置錯誤 |

**頁面檢查**載入指定網址後檢查版面、字型及翻譯完整性。**情境檢查**依設定執行輸入、表單送出、重新載入或切換語言等步驟。請在測試環境提供目標欄位、操作、完成條件和預期值。若要驗證資料保存，也要指定 API 或其他讀回方式。輸入法檢查使用 `--ime-config`，也能針對設定的原始碼做靜態分析。 [情境設定指南](./references/scenario-doctors.md) · [IME Doctor 指南](./references/ime-doctor.md)

## 報告、代理與 CI

報告依檢查類型提供規則、情境與失敗步驟、元素、執行環境，以及可用的預期值和觀察值；終端機摘要也會直接列出情境證據來源與預期／觀察值（會遵守 `redact: true` 遮罩設定）。情境證據會標示來源，例如 DOM、送出內容、API 讀回或 Chromium 無障礙樹。需要看畫面時，可用 `--crop-dir` 儲存適用的失敗元素裁切圖。

請程式開發代理讀取 [SKILL.md](./SKILL.md)，依目標選擇檢查與情境，再執行 CLI。修正後重跑同一個案例並比較證據。[CI workflow](./.github/workflows/ci.yml) 分別執行 `test:demo`、`test:ime` 與 `test:scenarios`。CI 可用 `--fail-on` 設定嚴重程度門檻，用 `--require-coverage` 要求指定情境模組確實執行。結束碼 `0` 表示未觸發失敗條件，`1` 表示達到問題門檻或缺少必要涵蓋範圍，`2` 表示設定或執行錯誤。

先看 `gate.exitCode` 與 `gate.reason`，再依所選檢查核對 `localeCoverage`、`ime.coverage` 或 `scenarios.coverage`。HTTP 404 或 500 只回報網路問題，略過內容探針。部分頁面無法載入時，仍會保留其他頁面的結果並以 `2` 結束。只選 IME 且未設定任何檢查時，會標示 `not_run`；只有要求必要覆蓋時才會阻擋。翻譯延後載入的應用程式可指定 `--ready-selector '#app-ready'`，頁面檢查最多等待 10 秒。

需要純 JSON stdout 時，直接執行 `node scripts/run-qa.js … --json` 或 `npm run --silent qa -- … --json`。修正後用相同參數重跑，確認對應檢查確實執行，原本的問題也已消失。

## 測試涵蓋範圍

瀏覽器測試使用 Chromium。情境報告會區分通過、未設定、不支援與執行錯誤。送出內容能證明應用程式傳了什麼，資料是否保存則要看讀回結果。合成輸入法事件與 Chromium 無障礙樹可以重現網頁端行為。作業系統的原生輸入法、螢幕閱讀器與其他瀏覽器仍需要另外驗證。

Locale QA 可和既有 Playwright 測試、翻譯框架及無障礙檢測工具一起使用，把多語版面、欄位資料與跨語系流程的判定集中到同一份報告。

## 問題案例庫

以下兩個指令以相同檢查比較金額編輯問題的故障版及修復版。案例庫會自動啟動本機示範伺服器。

```bash
npm run qa -- --casebook broken --case localized-money --out qa-report-broken.json
npm run qa -- --casebook fixed --case localized-money --out qa-report-fixed.json
```

故障版預期以 `1` 結束，修復版預期為 `0`。案例目錄標明哪些案例參考公開 issue、哪些依標準或本專案自製。受公開 issue 啟發的案例以本機示範程式重現同類問題。 [案例目錄與來源](./references/locale-bug-casebook.md)

## 參與與授權

可用 `npm test` 跑專案測試，或用 `npm run qa -- --help` 查看 CLI 參數。回報問題時請附可重現的指令、使用的語言或情境，以及必要的報告欄位。專案採 [MIT 授權](./LICENSE)。
