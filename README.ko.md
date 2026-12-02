<p align="center">
  <img src="./references/images/locale-qa-logo.png" width="88" height="88" alt="Locale QA 로고: 돋보기 속 지구본">
</p>

<h1 align="center">Locale QA</h1>

<p align="center">
  <strong>깨진 레이아웃과 언어 버그를, 배포하는 모든 언어에서 잡으세요.</strong><br>
  개발자와 코딩 에이전트를 위한 다국어 웹 테스트로, 재현 가능한 증거를 통해 결함을 조사하고 수정을 검증합니다.
</p>

<p align="center">
  <a href="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/4yuying/locale-qa/actions/workflows/ci.yml/badge.svg?branch=main" alt="main 브랜치 CI 상태"></a>
</p>

<p align="center">
  <a href="#빠른-시작">빠른 시작</a> ·
  <a href="#검사-항목-및-검증-범위">검사 항목</a> ·
  <a href="./references/showcase.md">영상 및 쇼케이스</a> ·
  <a href="./references/ci-integration.md">내 앱과 CI</a> ·
  <a href="https://locale-qa.4yuying.tech/ko/#layout-example">웹사이트</a><br>
  <a href="./README.md">English</a> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ja.md">日本語</a>
</p>

Locale QA는 Playwright, Chromium, Chrome DevTools Protocol(CDP) 기반의 로컬 CLI 테스트 도구입니다. 언어와 지역 설정에 따른 텍스트 표시, 입력, 데이터 저장, 사용자 흐름, 접근성 동작을 검사하고 재현 가능한 JSON 보고서와 선택적 요소 캡처를 생성해 개발자와 코딩 에이전트가 원인을 파악하고 수정 결과를 다시 검증할 수 있도록 돕습니다.

기존 설치와 스크립트 호환성을 위해 npm 패키지 이름, CLI 명령 이름, 스킬 ID는 `locale-layout-qa`를 유지합니다. Node.js 22 이상이 필요합니다.

[![Locale QA 커버 배너: 독일어 버튼 잘림을 보여 주는 빨간 테두리 캡처(TEXT_TRUNCATED +108px, exit 1) 및 개발자 수정 후 통과 화면(0 critical, exit 0)](./references/images/locale-qa-cover.png)](https://locale-qa.4yuying.tech/ko/#videos)

<p align="center"><sub>▶ <a href="https://locale-qa.4yuying.tech/ko/#videos">Locale QA 웹사이트에서 42초 소개 영상 보기(자막 포함)</a> · <a href="./references/media/locale-qa-intro.mp4">저장소의 MP4 파일</a>(GitHub에서는 다운로드만 가능) · 자막: <a href="./references/media/locale-qa-intro.en.srt">English</a> · <a href="./references/media/locale-qa-intro.zh-TW.srt">繁體中文</a></sub></p>

## 재현할 수 있는 문제

- 독일어로 번역된 버튼 라벨이 잘리고(`TEXT_TRUNCATED`, +108px), 배지 겹침·번역 키 노출·의도치 않은 CJK 세리프 글꼴 대체·RTL 방향 누락이 함께 발생합니다. [레이아웃 데모](./demo/broken.html)
- 합성 IME 시나리오에서 조합 중 Enter로 후보를 확정했을 때 메시지가 조기 전송됩니다. [IME 보고서 예제](./references/ime-example-report.json)
- 지역 형식으로 표시된 금액을 편집·저장·새로고침하면 값이 바뀝니다. [결함 사례집](./references/locale-bug-casebook.md#cases)
- 국가를 바꾸면 필수 주소 필드가 숨겨지거나, 언어를 바꿔도 접근 가능한 이름이 이전 언어로 남습니다. [결함 사례집](./references/locale-bug-casebook.md#cases)
- API가 저장 시 HTTP 200을 반환해도 `api_readback`에서 보충 평면 한자(`𠮷`)와 결합 이모지(`👩🏽‍💻`) 일부가 사라집니다. [결함 사례집](./references/locale-bug-casebook.md#cases)

![Locale QA 반복 데모: broken.html에서 잘린 독일어 버튼과 24px 요소 캡처·pixelBudget JSON을 검출하고(exit 1), 개발자 또는 에이전트가 CSS를 수정한 뒤 fixed.html에서 0 critical(exit 0)을 확인하는 과정](./references/images/locale-qa-layout-evidence.gif)

*Locale QA는 구조화된 증거를 보고하고 동일 조건으로 재검증하며 소스 코드를 자동 수정하지 않습니다. 위 화면의 수정은 개발자 또는 코딩 에이전트가 적용한 변경입니다.*


<p><strong>수정 전: <code>demo/broken.html</code> (exit 1)</strong></p>

<p><a href="./references/images/gallery/01-before-defects.png"><img src="./references/images/gallery/01-before-defects.png" alt="번호가 붙은 결함 4개가 있는 broken 데모: 잘린 독일어 버튼, 겹친 배지, 치환되지 않은 플레이스홀더와 노출된 번역 키, 왼쪽에서 오른쪽으로 표시된 아랍어"></a></p>

<p><strong>수정 후: <code>demo/fixed.html</code> (exit 0)</strong></p>

<p><a href="./references/images/gallery/03-after-fix-verified.png"><img src="./references/images/gallery/03-after-fix-verified.png" alt="같은 1280×800 뷰포트의 fixed 데모: 전체 독일어 레이블, 간격이 있는 배지, 오른쪽에서 왼쪽으로 표시된 아랍어, CSS/HTML 변경과 재실행 결과 0 critical, exit 0"></a></p>

<sub>이미지를 클릭하면 원본 크기로 볼 수 있습니다. 더 많은 사례: <a href="./references/locale-bug-casebook.md">결함 사례집(broken/fixed 22쌍)</a> · <a href="./references/showcase.md">쇼케이스</a></sub>

---

## 빠른 시작

**사전 요구 사항:** **Node.js 22 이상**과 `git`(게시된 npm 패키지를 가정하지 않고 저장소 체크아웃에서 직접 실행합니다).

```bash
git clone https://github.com/4yuying/locale-qa.git
cd locale-qa
npm ci
npx playwright install chromium
```

- `4yuying/locale-qa`가 비공개인 동안에는 인증된 방법(예: `gh repo clone 4yuying/locale-qa`)으로 클론하세요. 최초 `npx playwright install chromium` 실행 시 Chromium을 한 번 다운로드하며 소요 시간은 네트워크 속도에 따라 다릅니다. Linux / CI 환경에서는 `npx playwright install --with-deps chromium`과 `fonts-noto-cjk` 설치가 필요합니다. 설치가 끝나면 `broken.html` → `fixed.html` 첫 실행은 몇 초 만에 완료됩니다.
- **터미널 1**(`locale-qa/` 내부)에서 `npm run serve:demo`를 실행합니다(4173 포트가 사용 중이면 `PORT=4174 npm run serve:demo`).
- **터미널 2**(같은 `locale-qa/` 내부)에서 첫 검사를 실행합니다:

```bash
npm run qa -- --url http://127.0.0.1:4173/broken.html \
  --viewports 1280x800 --crop-dir qa-shots --out qa-report.json
```

`broken.html`에는 의도적인 다국어 결함이 포함되어 있어 **종료 코드 `1`**(정상 검출 의미), `qa-report.json`, `qa-shots/` 요소 캡처가 출력됩니다(CJK 글꼴이 설치된 기준 환경에서는 `7 critical, 0 warning(s)`과 캡처 6장이 보고되며 OS/글꼴에 따라 건수가 달라질 수 있습니다). 같은 뷰포트로 수정된 데모를 다시 실행해 통과(**종료 코드 `0`**)를 확인하세요.

```bash
npm run qa -- --url http://127.0.0.1:4173/fixed.html \
  --viewports 1280x800 --out qa-report-fixed.json
```

별도 프로젝트 디렉터리의 내 앱을 검사하려면 앱 루트에서 `node /path/to/locale-qa/scripts/run-qa.js --url http://127.0.0.1:3000 --out ./qa-report.json`을 실행하세요(앱을 미리 수정할 필요는 없습니다. `--ready-selector`는 선택 사항이며, 번역이 비동기로 로드될 때 앱에 실제로 존재하는 요소만 지정하세요). Codex·Claude Code 등 Agent Skills 호환 에이전트에는 `npx skills add 4yuying/locale-qa`로 스킬을 설치한 뒤 `.agents/skills/locale-layout-qa`에서 `npm ci && npx playwright install chromium`을 한 번 실행할 수 있습니다. 별도 프로젝트 연동, 코딩 에이전트 프롬프트(`skills/locale-layout-qa/SKILL.md` 및 `--json`), 사용자 저장소 GitHub Actions 예제는 [references/ci-integration.md](./references/ci-integration.md)와 [references/examples/user-ci-locale-qa.yml](./references/examples/user-ci-locale-qa.yml)을 참고하세요.

스킬을 설치했다면 애플리케이션 루트 디렉터리로 돌아가 실행하세요:

```bash
node .agents/skills/locale-layout-qa/scripts/run-qa.js \
  --url http://127.0.0.1:3000 \
  --json
```

에이전트에게는 "먼저 `.agents/skills/locale-layout-qa/SKILL.md`를 읽고, 앱 루트에서 위 명령을 실행해 gate·coverage·issues[]를 확인한 뒤 근본 원인을 수정하고 같은 명령으로 재검증하라"고 지시하세요. 설치된 스킬이 제공하는 npm 스크립트는 `qa`와 `serve:demo`뿐이며, 회귀 테스트(`npm test`)는 소스 코드 checkout에서 실행해야 합니다.

---

## 검사 항목 및 검증 범위

| 계층 | 실행 방식 | 검증 범위 |
| --- | --- | --- |
| **1. URL 직접 검사** | `--url <url>` (설정 불필요) | 레이아웃 넘침, 말줄임 잘림, 요소 겹침, CJK 글꼴, 번역 키 노출, 미치환 변수, RTL 방향, 미처리 JS `pageerror` |
| **2. 시나리오 상태 검사** | `--ime-config` / `--scenario-config` | 합성 IME 조합, 지역 숫자/날짜/DST, 유니코드 `api_readback` 재조회, 사용자 흐름, CDP 계산 접근성 |
| **3. 에이전트 & CI 게이트** | `--json`, `--crop-dir`, `--require-coverage` | 순수 JSON stdout, 선택자·픽셀 예산 증거, 명시적 커버리지 보고, 일관된 종료 코드(`0` / `1` / `2`) |

| 검사 영역 | 예시 | 실행 방식 |
| --- | --- | --- |
| 레이아웃과 글꼴 | 가로/세로 넘침, 말줄임 잘림, 요소 겹침, `<html lang>`, 의도치 않은 CJK 세리프 대체, 누락 글리프 | URL 직접 실행 (`--url`) |
| 번역 무결성 | 텍스트·placeholder·버튼형 `<input value>`·`aria-label` 키 노출, 미치환 변수(`{name}`, `{{count}}`, `{0}`, `%s`, ICU), `U+FFFD` 깨짐, RTL 방향 | URL 직접 실행 (`--url`) |
| IME 입력 | JS/TS/JSX/TSX 정적 분석 및 합성 IME 시나리오(조합 중 전송/닫힘, 초안 변조, 포커스 상실) | `--ime-config` |
| 숫자와 날짜 | 십진 정밀도, 지역 구분 기호, 통화, 백분율 스케일, 단위 변환, 달력 날짜, 시점(instant), DST 전환 | `--scenario-config` (`data`) |
| 유니코드와 폼 | API 재조회(round-trip), 그래핌/바이트/UTF-16 절단 경계, 정규화, 검색/중복 판정, 단일 이름·국가별 폼 규칙 | `--scenario-config` (`unicode`) |
| 사용자 흐름 | 언어 전환 시 초안/장바구니 유지, 국가별 필수 입력란, 임베드 iframe 언어 동기화 | `--scenario-config` (`journey`) |
| 접근성 | Chromium CDP 계산 이름·설명·역할·상태·오류 연결 및 언어 전환 후 포커스 | `--scenario-config` (`a11y`) |

![3열 검증 범위 다이어그램: URL만으로 실행되는 페이지 검사, 시나리오 설정이 필요한 검사, 수동 확인이 필요한 항목(OS 네이티브 IME, 스크린 리더, Safari/Firefox, 외부 서비스)을 구분](./references/images/locale-qa-verification-scope.svg)

*편집 가능한 다이어그램 소스: [locale-qa-verification-scope.mmd](./references/images/locale-qa-verification-scope.mmd)*

URL만 전달하면 읽기 전용 **페이지 검사**(`--locales` 행렬 검사 및 `--pseudo-loc` +35% 가상 현지화 지원)가 실행됩니다. 입력·제출·저장 검증은 `--scenario-config` 또는 `--ime-config`를 사용하고, `--checks all`로 모든 결과를 한 보고서에 묶을 수 있습니다. 로케일 행렬 적용 범위: 페이지 검사는 '로케일 × 뷰포트', 합성 IME는 '시나리오 × 로케일 × 뷰포트'로 실행됩니다. Scenario Doctors(data·unicode·journey·a11y)는 '시나리오 × 뷰포트'로 실행되며 각 시나리오의 `environment`를 사용합니다. `--locales`는 시나리오를 로케일마다 복제하지 않습니다.

---

## 튜토리얼, 가이드 및 쇼케이스

| 자료 | 내용 |
| --- | --- |
| **시작하기 튜토리얼 영상 (2:30)** | [MP4 열기 / 다운로드](./references/media/locale-qa-tutorial.mp4) · [텍스트 가이드 (EN & 繁體中文)](./references/getting-started-tutorial.md) · 자막: [EN (.srt)](./references/media/locale-qa-tutorial.en.srt) / [繁中 (.srt)](./references/media/locale-qa-tutorial.zh-TW.srt) |
| **비주얼 쇼케이스 및 자료 목록** | [references/showcase.md](./references/showcase.md) — 주석 스크린샷 3종, 유니코드 재조회 GIF, 다이어그램 및 자산 표 |
| **결함 사례집 (22쌍)** | [references/locale-bug-casebook.md](./references/locale-bug-casebook.md) — `data`, `unicode`, `journey`, `a11y` 결함/수정 대조 사례 |
| **시나리오 및 IME 가이드** | [시나리오 가이드](./references/scenario-doctors.md) · [최소 설정 예제](./references/scenario-example.json) · [IME 가이드](./references/ime-doctor.md) |
| **코딩 에이전트 스킬 및 CLI 옵션** | [skills/locale-layout-qa/SKILL.md](./skills/locale-layout-qa/SKILL.md) — 수정 루프 절차 및 전체 [CLI 옵션 표](./skills/locale-layout-qa/SKILL.md#cli-options--exit-codes) |

---

## 보고서, 코딩 에이전트 및 CI

![Locale QA 6단계 폐루프 검증 워크플로 다이어그램: 대상 설정, CLI 실행, exit 1 증거 확인, 개발자 또는 에이전트 수정, 동일 조건 재실행으로 exit 0 확인, 커버리지 및 수동 검증 점검](./references/images/locale-qa-workflow.svg)

*편집 가능한 다이어그램 소스: [locale-qa-workflow.mmd](./references/images/locale-qa-workflow.mmd)*

![exit 1 증거 화면: 전체 페이지 빨간 테두리 캡처, button.btn-de 24px 확대 캡처, 7건의 치명적 결함을 보여 주는 CLI 요약, 140px 대 248px JSON pixelBudget](./references/images/02-evidence-report-crop-annotated.png)

JSON 보고서에는 규칙 코드, 선택자 또는 소스 위치, 픽셀 예산, 증거 출처(`dom`, `request_payload`, `api_readback`, `browser_storage`, `browser_accessibility`, `adapter`)가 기록되며 터미널 요약에도 시나리오 증거 출처와 기대값·관측값이 표시됩니다(`redact: true` 마스킹 유지). 터미널 요약은 `Gate:`(판정·종료 코드·사유·부분 커버리지), `Checks run:`(모듈별 `passed`/`failed`/`execution_error`/`skipped`/`not_configured`/`unsupported`/`manual_required`/`needs_review`; 확정 결과는 `passed`와 `failed`뿐), 각 결과(`Next:` 수정 제안, `Image:` 캡처) 순으로 표시됩니다. 표준 출력에 JSON만 필요하면 `node scripts/run-qa.js … --json` 또는 `npm run --silent qa -- … --json`을 사용하세요.

| 종료 코드 | 의미 |
| --- | --- |
| `0` | 차단 수준의 발견 사항이나 누락된 필수 커버리지가 없습니다. 모든 검사가 실행되었거나 버그가 없다는 보장은 아닙니다(실제 실행 범위는 `checks`와 `gate.coverage`(`complete`/`partial`/`none`)에서 반드시 확인하세요. 설정되지 않은 모듈이 있으면 Gate 줄에 `partial coverage`가 표시됩니다). |
| `1` | 차단 수준의 발견 사항(`--fail-on` 기준 이상)이 있거나 필수 커버리지가 누락되었습니다. |
| `2` | 인수·설정 오류, 브라우저/네트워크 실패 또는 탐색·준비·프로브·시나리오 관찰 중 발생한 처리되지 않은 페이지 JavaScript 예외(`execution_error`. `--fail-on none`으로도 숨겨지지 않으며 일반 `console.error()`만으로는 실패하지 않습니다). |

### 결함 사례집 예제 (`raw-roundtrip`)

```bash
npm run qa -- --casebook broken --case raw-roundtrip --out qa-report-broken.json
npm run qa -- --casebook fixed --case raw-roundtrip --out qa-report-fixed.json
```

결함 버전(종료 코드 `1`)에서는 API가 HTTP `200`을 반환해도 `api_readback`에서 `𠮷`과 결합 이모지 일부가 사라지며, 수정 버전은 같은 검사를 종료 코드 `0`으로 통과합니다. [CI 워크플로](./.github/workflows/ci.yml)는 `test:demo`, `test:ime`, `test:scenarios`를 독립 작업으로 실행합니다.

---

## 검증 범위 및 한계

- **자동 브라우저는 Chromium 전용:** Safari(WebKit), Firefox(Gecko) 및 모바일 브라우저는 별도로 확인해야 합니다.
- **합성 IME와 네이티브 OS IME:** 합성 이벤트는 웹 핸들러 검증용이며 실제 OS 입력기 후보 창 동작을 대체하지 않습니다(`native: unsupported`).
- **접근성 트리와 스크린 리더:** `a11y`는 Chromium CDP 계산 정보를 검증하며 VoiceOver, NVDA, JAWS의 실제 음성 안내는 수동 확인이 필요합니다(`native: manual_required`).
- **전송 데이터와 저장 결과 구분:** `HTTP 200`이나 요청 본문만으로는 영구 저장을 증명할 수 없으므로 `api_readback` 같은 재조회 출처가 필요합니다.

---

## 기여, 이슈 제보 및 라이선스

CLI 옵션은 `npm run qa -- --help`, 전체 회귀 테스트는 소스 코드 checkout에서 `npm test`로 실행하세요. 문제를 제보할 때는 재현 명령, 브라우저 및 로캘, 테스트 데이터가 포함된 보고서 발췌를 첨부해 주세요. [MIT 라이선스](./LICENSE)
