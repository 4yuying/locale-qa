# locale-layout-qa

> 結合 **Playwright** 與 **Chrome DevTools Protocol (CDP)** 的多語系 UI 排版 QA 與閉環自動修復 Agent Skill。

[English README](./README.md)

## 為什麼需要 `locale-layout-qa`？

多語系介面經常出現肉眼容易忽略的版面與在地化缺陷：德文按鈕或長單字撐爆容器、繁體中文或日文意外退回細明體／明朝體（`PMingLiU`、`MS Mincho`、`Hiragino Mincho ProN`）、原始 i18n key 外洩到畫面或輸入框 `placeholder`，或是阿拉伯文區塊缺少 `dir="rtl"`。

`locale-layout-qa` 將這些問題轉化為**確定性 JSON 報告（含 `pixelBudget` 與修復建議）**，並支援僅對失敗節點輸出 **24px 裁切圖**（相較整頁截圖約省 ~85% vision token），讓 CI 流程與 Coding Agent 能閉環修復直到 `criticalCount === 0`。

## 三大核心探針（Probes）

1. **幾何與碰撞探針（`scripts/probes/geometry.js`）**
   - 偵測水平 / 垂直文字溢出（含未裁切之長德文單字爆版）與 `ellipsis` 截斷
   - 偵測子元素超出父容器邊界與整頁水平捲軸溢出
   - 偵測跨父層葉節點 AABB 邊界框重疊碰撞（自動排除刻意可捲動容器與 `fixed`/`sticky` 元件）
2. **CDP 字體鑑識（`scripts/probes/font-forensics.js`）**
   - 透過 CDP `CSS.getPlatformFontsForNode` 檢查瀏覽器實際渲染的系統字體
   - 跨平台抓出 sans-serif 介面意外退回 CJK 明體/宋體（`PMingLiU`、`SimSun`、`MS Mincho`、`Hiragino Mincho ProN`、`Noto Serif CJK` 等），同時尊重刻意宣告 `serif` 的排版區塊
   - 嚴格區分繁簡體 `<html lang>`（`zh-TW`/`zh-Hant` vs `zh-CN`/`zh-Hans`）
3. **在地化完整性、RTL 與偽本地化（`scripts/probes/integrity.js`）**
   - 偵測畫面文字、`<input placeholder>` 與 `aria-label` 外洩的原始 i18n key（自動過濾網域、版本號與常見技術常數）
   - 偵測未替換的模板變數（`{userName}`、`{{count}}`、`${var}`、`%s`、`%d`），且不會誤報 `20% off`
   - 檢查 RTL 語系是否正確設定 `dir="rtl"`
   - 內建 `--pseudo-loc`（+35% 文字與表單 placeholder 膨脹）壓測模式

## 安裝與使用

```bash
npm install
npx playwright install chromium

# 多語系矩陣並發檢測 + 24px 失敗元件裁切圖
./scripts/run-qa.js \
  --url "http://localhost:5173" \
  --locales "en,ja,zh-Hant,de,ar" \
  --locale-mode query \
  --concurrency 4 \
  --crop-dir "./qa-crops" \
  --out "./qa-report.json"

# 單回合純 JSON 輸出（方便 Coding Agent 或 jq 直接串接）
./scripts/run-qa.js \
  --url "http://localhost:4173/fixed.html" \
  --pseudo-loc \
  --json

# 執行完整端到端與邊界回歸測試
npm test
```

詳細的閉環修復規範請見 [SKILL.md](./SKILL.md)，CJK 字體堆疊與 RTL 邏輯屬性指南請見 [references/cjk-and-rtl-playbook.md](./references/cjk-and-rtl-playbook.md)。

## IME Doctor 輸入法檢測

IME Doctor 會掃描指定的 JavaScript 或 TypeScript 原始碼，找出可能干擾中文、日文及韓文組字的處理程式。Chromium 測試會依情境設定檢查送出次數、對話框可見性、文字及焦點。若要驗證作業系統的輸入法，請在 [本機示範頁](http://127.0.0.1:4173/ime.html) 手動操作並記錄結果。

先執行 `npm run serve:demo`，再開啟另一個終端機執行下列指令。

```bash
# 只執行 IME Doctor
npm run qa -- --checks ime --url http://127.0.0.1:4173/ime.html \
  --viewports 1280x800 --ime-config demo/ime-scenarios.json --out qa-report-ime.json

# 同時執行版面、字型、翻譯完整性與 IME 檢測
npm run qa -- --checks all --url http://127.0.0.1:4173/fixed.html --locale zh-TW \
  --viewports 1280x800 --ime-config demo/ime-scenarios.json --out qa-report-combined.json
```

範例設定包含刻意有問題的聊天輸入框。兩個指令都會產生報告並回傳結束碼 1。報告的 `ime.coverage` 會分別列出靜態、合成和原生測試的涵蓋情況。詳細設定及手動流程請見 [IME Doctor 指南](./references/ime-doctor.md)。

## 多語資料、表單、流程與無障礙

- **Locale Data Doctor** 比較十進位金額、比例、單位與日期時間在儲存及讀回後的語意。
- **Unicode & Form Doctor** 檢查文字往返、正規化、截短、搜尋紀錄與國際表單。
- **Locale Journey Doctor** 驗證切換語言或地址國家後，草稿、購物車、必填欄位及流程結果。
- **Multilingual A11y Doctor** 讀取 Chromium 計算後的名稱、描述、角色與狀態，並比對焦點及語言。

```bash
npm run qa -- --casebook fixed --require-coverage data,unicode,journey,a11y
npm run qa -- --casebook broken --out qa-report-casebook.json
npm run test:scenarios
```

案例庫內建 22 組故障／修復配對與本機 API。故障版應回傳結束碼 1。使用 `--scenario-config` 接入自己的測試環境，並用 `--checks data,unicode,journey,a11y` 選擇模組。詳細欄位、證據及 CI 用法請見 [情境指南](./references/scenario-doctors.md) 與 [案例目錄](./references/locale-bug-casebook.md)。

## 授權

MIT
