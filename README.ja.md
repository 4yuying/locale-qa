<p align="center">
  <img src="./references/images/locale-qa-logo.png" width="88" height="88" alt="Locale QA ロゴ：虫眼鏡の中の地球">
</p>

<h1 align="center">Locale QA</h1>

<p align="center">
  <strong>レイアウト崩れと言語のバグを、公開するすべての言語で見つける。</strong><br>
  開発者とコーディングエージェント向けの多言語 Web テスト。再現可能な証拠で不具合を調査し、修正を再検証できます。
</p>

<p align="center">
  <a href="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml/badge.svg?branch=main" alt="main ブランチの CI 状態"></a>
</p>

<p align="center">
  <a href="#クイックスタート">クイックスタート</a> ·
  <a href="#チェック項目と検証範囲">チェック項目</a> ·
  <a href="./references/showcase.md">動画とショーケース</a> ·
  <a href="./references/ci-integration.md">自分のアプリと CI</a> ·
  <a href="https://locale-qa.4yuying.tech/ja/#layout-example">Web サイト</a><br>
  <a href="./README.md">English</a> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ko.md">한국어</a>
</p>

Locale QA は、Playwright・Chromium・Chrome DevTools Protocol（CDP）を使ったローカル CLI テストツールです。言語や地域設定による表示、入力、データ保存、ユーザー操作、アクセシビリティの変化を検証し、不具合の調査と修正後の再確認に使える JSON レポートと任意の切り抜き画像を生成します。

既存のインストールやスクリプトとの互換性のため、npm パッケージ名、CLI 名、スキル ID は `locale-layout-qa` のままです。Node.js 22 以降が必要です。

[![Locale QA カバーバナー：ドイツ語ボタンの切り詰めを示す赤枠切り抜き（TEXT_TRUNCATED +108px, exit 1）および開発者修正後の検証通過画面（0 critical, exit 0）](./references/images/locale-qa-cover.png)](https://locale-qa.4yuying.tech/ja/#videos)

<p align="center"><sub>▶ <a href="https://locale-qa.4yuying.tech/ja/#videos">Locale QA の Web サイトで 42 秒の紹介動画を見る（字幕付き）</a> · <a href="./references/media/locale-qa-intro.mp4">リポジトリ内の MP4</a>（GitHub ではダウンロードのみ）· 字幕：<a href="./references/media/locale-qa-intro.en.srt">English</a> · <a href="./references/media/locale-qa-intro.zh-TW.srt">繁體中文</a></sub></p>

## 再現できる不具合

- ドイツ語に翻訳したボタンのラベルが途中で切れ（`TEXT_TRUNCATED`、+108px）、要素の重なり・翻訳キー露出・意図しない CJK 明朝体フォールバック・RTL 指定漏れが同時に発生する。[レイアウトデモ](./demo/broken.html)
- 合成 IME シナリオで、変換候補を Enter で確定しただけでメッセージが送信される。[IME レポート例](./references/ime-example-report.json)
- ロケール形式で表示された金額を編集・保存・再読み込みすると値が変わる。[不具合事例集](./references/locale-bug-casebook.md#cases)
- 国を切り替えると必須の住所欄が隠れたり、言語切り替え後もアクセシブルな名前が古い言語のまま残ったりする。[不具合事例集](./references/locale-bug-casebook.md#cases)
- API が保存時に HTTP 200 を返しても、`api_readback` で「𠮷」や結合絵文字（`👩🏽‍💻`）の一部が失われる。[不具合事例集](./references/locale-bug-casebook.md#cases)

![Locale QA の動作ループ：broken.html でドイツ語ボタンの切り詰めと 24px 切り抜き・pixelBudget JSON を検出（exit 1）し、開発者またはエージェントによる CSS 修正後に fixed.html で 0 critical（exit 0）を確認する様子](./references/images/locale-qa-layout-evidence.gif)

*Locale QA は構造化された証拠の報告と再検証のみを行い、ソースコードを自動変更しません。上の修正は開発者またはコーディングエージェントが適用したものです。*


<p><strong>修正前：<code>demo/broken.html</code>（exit 1）</strong></p>

<p><a href="./references/images/gallery/01-before-defects.png"><img src="./references/images/gallery/01-before-defects.png" alt="4 つの不具合に番号を付けた broken デモ：切れたドイツ語ボタン、重なったバッジ、未置換のプレースホルダーと露出した翻訳キー、左から右に表示されたアラビア語"></a></p>

<p><strong>修正後：<code>demo/fixed.html</code>（exit 0）</strong></p>

<p><a href="./references/images/gallery/03-after-fix-verified.png"><img src="./references/images/gallery/03-after-fix-verified.png" alt="同じ 1280×800 での fixed デモ：完全なドイツ語ラベル、間隔のあるバッジ、右から左のアラビア語、CSS／HTML の変更、再実行で 0 critical・exit 0"></a></p>

<sub>画像をクリックすると原寸で表示します。ほかの事例：<a href="./references/locale-bug-casebook.md">不具合事例集（broken／fixed 22 組）</a> · <a href="./references/showcase.md">ショーケース</a></sub>

---

## クイックスタート

**要件：** **Node.js 22 以降**と `git`（公開済み npm パッケージを前提とせず、リポジトリのチェックアウトから直接実行します）。

```bash
git clone https://github.com/4yuying/locale-qa.git
cd locale-qa
npm ci
npx playwright install chromium
```

- `4yuying/locale-qa` が非公開の間は、認証済みの方法（例：`gh repo clone 4yuying/locale-qa`）で取得してください。初回の `npx playwright install chromium` は Chromium を 1 回ダウンロードします（所要時間は回線速度に依存）。Linux / CI 環境では `npx playwright install --with-deps chromium` と `fonts-noto-cjk` の導入が必要です。準備完了後の `broken.html` → `fixed.html` 実行自体は数秒で完了します。
- **ターミナル 1**（`locale-qa/` 内）で `npm run serve:demo` を起動します（4173 番が使用中なら `PORT=4174 npm run serve:demo`）。
- **ターミナル 2**（同じ `locale-qa/` 内）で最初のチェックを実行します：

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --crop-dir qa-shots --out qa-report.json
```

`broken.html` には意図的な不具合が含まれており、**終了コード `1`**（正常に検出された証拠）・`qa-report.json`・`qa-shots/` の切り抜き画像が出力されます（CJK フォント導入済み環境では `7 critical, 0 warning(s)`・切り抜き 6 枚ですが、件数は OS や導入フォントで変わり得ます）。同じ画面サイズで修正版デモを再実行し、通過（**終了コード `0`**）を確認します。

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 --out qa-report-fixed.json
```

自分の別リポジトリのアプリを調べるには、アプリ側のディレクトリから `node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --out ./qa-report.json` を実行してください（アプリを事前に変更する必要はありません。`--ready-selector` は任意で、翻訳が非同期に読み込まれる場合に、アプリに実在する要素だけを指定します）。Codex・Claude Code などの Agent Skills 対応エージェントへは `npx skills add 4yuying/locale-qa` でスキルを導入し、`.agents/skills/locale-layout-qa` 内で `npm ci && npx playwright install chromium` を 1 回実行できます。別ディレクトリ実行、コーディングエージェント向けプロンプト（`skills/locale-layout-qa/SKILL.md` と `--json`）、および自身の GitHub Actions への組み込み例は [references/ci-integration.md](./references/ci-integration.md) と [references/examples/user-ci-locale-qa.yml](./references/examples/user-ci-locale-qa.yml) を参照してください。

Skill を導入した場合は、アプリのルートディレクトリに戻って実行します:

```bash
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --json
```

エージェントには「まず `.agents/skills/locale-layout-qa/SKILL.md` を読み、アプリのルートで上記コマンドを実行して gate・coverage・issues[] を確認し、根本原因を修正して同じコマンドで再検証する」と指示してください。導入版 Skill が提供する npm スクリプトは `qa` と `serve:demo` のみで、回帰テスト（`npm test`）にはソースコードの checkout が必要です。

---

## チェック項目と検証範囲

| 層 | 実行方法 | 得られる検証 |
| --- | --- | --- |
| **1. URL 直接チェック** | `--url <url>`（設定不要） | はみ出し、切り詰め、要素重なり、CJK フォント、キー露出、未展開プレースホルダー、RTL 方向、未処理 JS `pageerror` |
| **2. 設定付きシナリオ検証** | `--ime-config` / `--scenario-config` | 合成 IME 変換、数値・日付・DST、Unicode `api_readback` 読み戻し、ユーザーフロー、CDP 計算済みアクセシビリティ |
| **3. エージェント & CI ゲート** | `--json`, `--crop-dir`, `--require-coverage` | 純粋 JSON 標準出力、セレクタ＋ピクセル予算の証拠、明示的なカバレッジ、安定した終了コード（`0` / `1` / `2`） |

| 分野 | 検出・検証の例 | 実行方法 |
| --- | --- | --- |
| レイアウトとフォント | はみ出し、文字の切り詰め、要素の重なり、`<html lang>`、意図しない CJK 明朝体フォールバック、欠落グリフ | URL のみ（`--url`） |
| 翻訳の整合性 | テキスト・placeholder・ボタン型 `<input value>`・`aria-label` のキー露出、未展開プレースホルダー（`{name}`, `{{count}}`, `{0}`, `%s`, ICU）、`U+FFFD` 文字化け、RTL 方向 | URL のみ（`--url`） |
| IME 入力 | JS/TS/JSX/TSX 静的解析と合成 IME シナリオ（変換中の送信・閉鎖、下書き書き換え、フォーカス喪失） | `--ime-config` |
| 数値と日付 | 精度、区切り文字、通貨、百分率スケール、単位変換、暦日、瞬間時刻、DST 切り替え | `--scenario-config`（`data`） |
| Unicode とフォーム | API 読み戻し、書記素／バイト／UTF-16 境界の切り詰め、正規化、検索・重複判定、単一姓名・国別入力規則 | `--scenario-config`（`unicode`） |
| ユーザーフロー | 言語切り替え後の下書き・カート保持、国別の必須項目、埋め込み iframe の言語同期 | `--scenario-config`（`journey`） |
| アクセシビリティ | Chromium CDP の計算済み名前・説明・ロール・状態・エラー関連付け、言語切り替え後のフォーカス | `--scenario-config`（`a11y`） |

![3 列の検証範囲図：URL のみで実行できるページチェック、設定が必要なシナリオチェック、手動確認が必要な項目（OS ネイティブ IME、スクリーンリーダー、Safari/Firefox、外部サービス）を明示](./references/images/locale-qa-verification-scope.svg)

*編集可能な図ソース：[locale-qa-verification-scope.mmd](./references/images/locale-qa-verification-scope.mmd)*

URL のみの指定では読み取り専用の**ページチェック**（複数ロケール行列 `--locales` や +35% 疑似ローカライズ `--pseudo-loc` に対応）が実行されます。入力や保存の検証には `--scenario-config` または `--ime-config` を渡し、`--checks all` で 1 つのレポートに統合できます。ロケール行列の適用範囲：ページチェックは「ロケール × ビューポート」、合成 IME は「シナリオ × ロケール × ビューポート」で実行されます。Scenario Doctors（data・unicode・journey・a11y）は「シナリオ × ビューポート」で、各シナリオの `environment` を使います。`--locales` はシナリオをロケールごとに複製しません。

---

## チュートリアル・ガイド・ショーケース

| リソース | 内容 |
| --- | --- |
| **入門チュートリアル動画（2:30）** | [MP4 を開く／ダウンロード](./references/media/locale-qa-tutorial.mp4) · [テキスト手順（英語／繁體中文）](./references/getting-started-tutorial.md) · 字幕：[EN (.srt)](./references/media/locale-qa-tutorial.en.srt) / [繁中 (.srt)](./references/media/locale-qa-tutorial.zh-TW.srt) |
| **ビジュアルショーケースと素材一覧** | [references/showcase.md](./references/showcase.md) — 注釈付き前後スクリーンショット、Unicode 読み戻し GIF、各種図表 |
| **不具合事例集（22 組）** | [references/locale-bug-casebook.md](./references/locale-bug-casebook.md) — `data`・`unicode`・`journey`・`a11y` の故障版／修正版ペア |
| **シナリオ & IME ガイド** | [シナリオガイド](./references/scenario-doctors.md) · [最小設定例](./references/scenario-example.json) · [IME ガイド](./references/ime-doctor.md) |
| **エージェント向けスキル & CLI 一覧** | [skills/locale-layout-qa/SKILL.md](./skills/locale-layout-qa/SKILL.md) — 修正ループ手順と [CLI オプション一覧](./skills/locale-layout-qa/SKILL.md#cli-options--exit-codes) |

---

## レポート・エージェント・CI

![Locale QA の 6 ステップ検証ワークフロー図：ターゲット設定、CLI 実行、exit 1 の証拠確認、開発者またはエージェントによる修正、再実行による exit 0 確認、カバレッジと手動確認のフォローアップ](./references/images/locale-qa-workflow.svg)

*編集可能な図ソース：[locale-qa-workflow.mmd](./references/images/locale-qa-workflow.mmd)*

![exit 1 時の証拠出力スクリーンショット：全ページ赤枠注釈、button.btn-de の 24px 切り抜き、7 件の重大指摘を示す CLI 要約、140px 対 248px の JSON pixelBudget](./references/images/02-evidence-report-crop-annotated.png)

JSON レポートにはルールコード、要素セレクタやソース位置、ピクセル予算、証拠の取得元（`dom`・`request_payload`・`api_readback`・`browser_storage`・`browser_accessibility`・`adapter`）が記録され、ターミナル要約にもシナリオの証拠取得元と期待値・観測値が表示されます（`redact: true` を尊重）。ターミナル要約は `Gate:`（判定・終了コード・理由・部分カバレッジ）、`Checks run:`（モジュールごとの `passed`／`failed`／`execution_error`／`skipped`／`not_configured`／`unsupported`／`manual_required`／`needs_review`。確定結果は `passed` と `failed` のみ）、各指摘（`Next:` 修正案、`Image:` 切り抜き）の順に表示されます。標準出力を純粋な JSON にするには `node scripts/run-qa.js … --json` または `npm run --silent qa -- … --json` を使います。

| 終了コード | 意味 |
| --- | --- |
| `0` | ブロッキングな指摘も必須カバレッジの不足もない。すべてのチェックが実行された、またはバグが無いという保証ではありません（実際に実行された範囲は `checks` と `gate.coverage`（`complete`／`partial`／`none`）で必ず確認してください。未設定モジュールがあると Gate 行に `partial coverage` と表示されます）。 |
| `1` | ブロッキングな指摘（`--fail-on` しきい値以上）がある、または必須カバレッジが不足している。 |
| `2` | 引数・設定エラー、ネットワーク／ブラウザ障害、またはナビゲーション・待機・プローブ・シナリオ観察中に発生した未処理のページ JavaScript 例外（`execution_error`。`--fail-on none` でも終了コード `2` となり、`console.error()` のみでは失敗しません）。 |

### 不具合事例集の例（`raw-roundtrip`）

```bash
npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
```

故障版（終了コード `1`）では API が HTTP `200` を返したにもかかわらず、`api_readback` で「𠮷」と結合絵文字の一部が欠落し、修正版は同じ検証を終了コード `0` で通過します。[CI ワークフロー](./.github/workflows/ci.yml) は `test:demo`・`test:ime`・`test:scenarios` を独立ジョブで実行します。

---

## 検証範囲と制限事項

- **自動検証は Chromium のみ：** Safari（WebKit）や Firefox（Gecko）での表示・挙動は別途確認してください。
- **合成 IME と OS ネイティブ IME：** 合成イベントは Web 側ハンドラの検証用であり、OS 実機の変換候補 UI とは異なります（`native: unsupported`）。
- **アクセシビリティツリーとスクリーンリーダー：** `a11y` は Chromium CDP の計算値を検証します。VoiceOver・NVDA・JAWS の実際の読み上げは手動確認が必要です（`native: manual_required`）。
- **送信内容と保存結果の区別：** `HTTP 200` や送信ペイロードだけでは永続化を証明できません。保存検証には `api_readback` などの読み戻し設定が必要です。

---

## ヘルプ・コントリビューション・ライセンス

CLI オプションは `npm run qa -- --help`、回帰テストはソースコードの checkout で `npm test` を実行して確認できます。不具合報告時は再現コマンド、ブラウザ、ロケール、テストデータを用いたレポート抜粋を添えてください。[MIT ライセンス](./LICENSE)
