#!/usr/bin/env node
/**
 * Renders pixel-perfect Launch Kit PNG assets using Playwright + Chromium.
 * Outputs:
 *   - ph-slide-1-before-after.png (1270x760)
 *   - ph-slide-2-token-savings.png (1270x760)
 *   - ph-slide-3-cdp-font-forensics.png (1270x760)
 *   - ph-slide-4-workflow-and-ci.png (1270x760)
 *   - github-social-preview.png (1280x640)
 *   - product-hunt-icon.png (240x240)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const OUT_DIR = path.resolve('locale-layout-qa-launch-kit/assets');

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans JP", "Noto Sans TC", "PingFang TC", sans-serif;
    background: radial-gradient(circle at 12% 15%, #172554 0%, #090d1a 55%, #060913 100%);
    color: #f8fafc;
    overflow: hidden;
  }
  .slide {
    width: 1270px;
    height: 760px;
    padding: 44px 52px;
    display: flex;
    flex-direction: column;
    gap: 28px;
  }
  .top-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 16px;
    border-radius: 999px;
    background: rgba(30, 41, 59, 0.85);
    border: 1px solid rgba(148, 163, 184, 0.25);
    font-size: 14px;
    font-weight: 600;
    color: #e2e8f0;
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: #22c55e; }
  .kicker {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: #94a3b8;
    text-transform: uppercase;
  }
  .header-block h1 {
    font-size: 40px;
    line-height: 1.15;
    font-weight: 800;
    letter-spacing: -0.02em;
    margin-bottom: 10px;
  }
  .header-block p {
    font-size: 18px;
    color: #94a3b8;
    line-height: 1.45;
  }
  .red { color: #f87171; }
  .green { color: #4ade80; }
  .blue { color: #60a5fa; }
  .grid-2 {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 24px;
    min-height: 0;
  }
  .panel {
    background: rgba(15, 23, 42, 0.78);
    border: 1px solid rgba(148, 163, 184, 0.2);
    border-radius: 18px;
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .panel-red { border-color: rgba(248, 113, 113, 0.45); }
  .panel-green { border-color: rgba(74, 222, 128, 0.45); }
  .panel-blue { border-color: rgba(96, 165, 250, 0.45); }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  .badge-red {
    padding: 4px 12px; border-radius: 999px;
    background: rgba(239, 68, 68, 0.16); color: #fca5a5;
    border: 1px solid rgba(239, 68, 68, 0.4);
  }
  .badge-green {
    padding: 4px 12px; border-radius: 999px;
    background: rgba(34, 197, 94, 0.16); color: #86efac;
    border: 1px solid rgba(34, 197, 94, 0.4);
  }
  .subcard {
    background: rgba(30, 41, 59, 0.6);
    border: 1px solid rgba(148, 163, 184, 0.16);
    border-radius: 12px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .subcard-meta {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-family: ui-monospace, monospace;
    color: #94a3b8;
  }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  pre {
    background: #070b14;
    border: 1px solid rgba(148, 163, 184, 0.18);
    border-radius: 12px;
    padding: 16px 18px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13.5px;
    line-height: 1.55;
    color: #cbd5e1;
    overflow: hidden;
  }
`;

const SLIDES = [
  {
    file: 'ph-slide-1-before-after.png',
    width: 1270,
    height: 760,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${BASE_CSS}
      .row-between { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .btn-broken { width: 148px; white-space: nowrap; overflow: hidden; padding: 8px 12px; border-radius: 8px; background: #2563eb; color: #fff; font-size: 13px; border: 2px solid #ef4444; }
      .btn-fixed { padding: 8px 14px; border-radius: 8px; background: #2563eb; color: #fff; font-size: 13px; font-weight: 600; white-space: nowrap; }
      .chips { display: flex; gap: 8px; }
      .chip { padding: 4px 10px; border-radius: 999px; background: #1e293b; border: 1px solid #475569; font-size: 12px; color: #cbd5e1; }
      .chip-collide { margin-left: -26px; border: 1.5px solid #ef4444; background: rgba(239,68,68,0.18); }
      .serif-box { font-family: Georgia, "Songti TC", "Times New Roman", serif; padding: 6px 10px; border: 1.5px solid #ef4444; border-radius: 6px; font-size: 15px; }
      .sans-box { padding: 6px 10px; background: rgba(34,197,94,0.08); border-radius: 6px; font-size: 15px; font-weight: 500; }
      .leaked { display: inline-block; font-family: ui-monospace, monospace; font-size: 12px; color: #fbbf24; border: 1px dashed #ef4444; padding: 3px 8px; border-radius: 6px; width: fit-content; }
      .rtl-broken { padding: 8px 10px; border: 1.5px solid #ef4444; border-radius: 6px; text-align: left; font-size: 14px; }
      .rtl-fixed { padding: 8px 10px; background: rgba(34,197,94,0.08); border-radius: 6px; text-align: right; direction: rtl; font-size: 14px; }
    </style></head><body>
      <div class="slide">
        <div class="top-row">
          <span class="pill"><span class="dot"></span>Locale QA</span>
          <span class="kicker">Playwright + CDP + Agent Skill</span>
        </div>
        <div class="header-block">
          <h1>Your i18n JSON checks pass. <span class="red">Your UI still breaks.</span></h1>
          <p>Playwright and Chrome DevTools Protocol probes report overflow, collisions, CJK font fallback, and RTL defects.</p>
        </div>
        <div class="grid-2">
          <div class="panel panel-red">
            <div class="panel-head"><span class="badge-red">FAIL · exit code 1 · criticalCount: 14</span><span style="color:#94a3b8">broken-demo</span></div>
            <div class="subcard">
              <div class="subcard-meta"><span>de · 1280×800</span><span class="red">text-overflow-x (+48px) · collision</span></div>
              <div class="row-between">
                <span style="font-size:15px;font-weight:600">Arbeitsbereich-Einstellungen</span>
                <div class="btn-broken">Einstellungen speicher</div>
              </div>
              <div class="chips"><span class="chip">Kodierung erkennen</span><span class="chip chip-collide">Strenge Schriftprüfung</span></div>
            </div>
            <div class="subcard">
              <div class="subcard-meta"><span>ja · &lt;html lang="en"&gt;</span><span class="red">font-fallback-serif · leaked-key</span></div>
              <div class="serif-box">ワークスペース設定と出力環境 — 変更内容を保存する</div>
              <span class="leaked">billing.plan.upgrade_cta</span>
            </div>
            <div class="subcard">
              <div class="subcard-meta"><span>ar · dir="(unset)"</span><span class="red">rtl-missing</span></div>
              <div class="rtl-broken">إعدادات مساحة العمل متعددة اللغات — حفظ جميع التغييرات</div>
            </div>
          </div>
          <div class="panel panel-green">
            <div class="panel-head"><span class="badge-green">PASS · exit code 0 · criticalCount: 0</span><span style="color:#94a3b8">after CSS-first agent fix</span></div>
            <div class="subcard">
              <div class="subcard-meta"><span>de · 1280×800</span><span class="green">0px overflow · flex-wrap + gap</span></div>
              <div class="row-between">
                <span style="font-size:15px;font-weight:600">Arbeitsbereich-Einstellungen</span>
                <div class="btn-fixed">Einstellungen speichern</div>
              </div>
              <div class="chips"><span class="chip">Kodierung automatisch erkennen</span><span class="chip">Strenge Schriftprüfung</span></div>
            </div>
            <div class="subcard">
              <div class="subcard-meta"><span>ja · &lt;html lang="ja"&gt;</span><span class="green">Noto Sans CJK JP · 0 leaked keys</span></div>
              <div class="sans-box">ワークスペース設定と出力環境 — 変更内容を保存する</div>
              <span style="font-size:13px;color:#4ade80">プロプランにアップグレード</span>
            </div>
            <div class="subcard">
              <div class="subcard-meta"><span>ar · &lt;html dir="rtl"&gt;</span><span class="green">CSS Logical Properties verified</span></div>
              <div class="rtl-fixed">إعدادات مساحة العمل متعددة اللغات — حفظ جميع التغييرات</div>
            </div>
          </div>
        </div>
      </div>
    </body></html>`
  },
  {
    file: 'ph-slide-2-token-savings.png',
    width: 1270,
    height: 760,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${BASE_CSS}
      .shot-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
      .shot { height: 68px; border-radius: 8px; background: rgba(30,41,59,0.7); border: 1px solid rgba(148,163,184,0.22); padding: 8px; font-size: 11px; color: #94a3b8; font-family: ui-monospace, monospace; }
      .list { display: flex; flex-direction: column; gap: 10px; font-size: 15px; color: #cbd5e1; margin-top: 4px; }
      .stat-box { margin-top: auto; padding: 16px 20px; border-radius: 12px; display: flex; flex-direction: column; gap: 4px; }
      .stat-red { background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.35); }
      .stat-green { background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.35); }
      .stat-num { font-size: 28px; font-weight: 800; font-family: ui-monospace, monospace; }
      .crop-row { display: flex; align-items: center; gap: 16px; background: rgba(30,41,59,0.55); border: 1px solid rgba(148,163,184,0.2); border-radius: 12px; padding: 12px 16px; }
      .crop-preview { padding: 8px 12px; border: 1.5px dashed #64748b; border-radius: 8px; }
      .crop-btn { background: #2563eb; color: #fff; padding: 6px 10px; border-radius: 6px; font-size: 13px; border: 2px solid #ef4444; }
    </style></head><body>
      <div class="slide">
        <div class="top-row">
          <span class="pill"><span class="dot"></span>Locale QA</span>
          <span class="kicker">Token-Efficient Defect Bundles</span>
        </div>
        <div class="header-block">
          <h1>Stop burning vision tokens on <span class="blue">full-page screenshots.</span></h1>
          <p>Deterministic probes measure exact pixels first and only crop failing elements with 24px padding.</p>
        </div>
        <div class="grid-2">
          <div class="panel panel-red">
            <h2 style="font-size:20px" class="red">Naive VLM Screenshot Diffing</h2>
            <p style="font-size:14px;color:#94a3b8">5 locales × 2 viewports = 10 full-page PNGs sent every turn</p>
            <div class="shot-grid">
              <div class="shot">en-desk</div><div class="shot">en-mob</div><div class="shot">ja-desk</div><div class="shot">ja-mob</div><div class="shot">zh-desk</div>
              <div class="shot">zh-mob</div><div class="shot">de-desk</div><div class="shot">de-mob</div><div class="shot">ar-desk</div><div class="shot">ar-mob</div>
            </div>
            <div class="list">
              <div><span class="red">✕</span> Blind to 3px button clipping &amp; hidden scroll overflow</div>
              <div><span class="red">✕</span> Cannot verify which OS font actually rendered CJK kanji</div>
              <div><span class="red">✕</span> Non-deterministic pass/fail in CI pipelines</div>
            </div>
            <div class="stat-box stat-red">
              <div class="stat-num red">Full-page images</div>
              <div style="font-size:13px;color:#94a3b8">Repeats on every retry loop across all locales</div>
            </div>
          </div>
          <div class="panel panel-blue">
            <h2 style="font-size:20px" class="green">Locale QA Reports and Crops</h2>
            <p style="font-size:14px;color:#94a3b8">Structured JSON with CSS selectors, pixelBudget &amp; on-demand crops</p>
            <pre>{
  "code": "TEXT_TRUNCATED",
  "severity": "critical",
  "selector": ".btn-de",
  "pixelBudget": {
    "containerWidthPx": 140,
    "contentWidthPx": 238,
    "excessPx": 98
  },
  "recommendation": "Replace fixed width with min-width"
}</pre>
            <div class="crop-row">
              <div class="crop-preview"><div class="crop-btn">Einstellungen speic</div></div>
              <div style="font-size:13px;color:#cbd5e1;line-height:1.45">
                <strong>Annotated failure screenshot</strong><br/>Agent opens images only when DOM metrics are ambiguous.
              </div>
            </div>
            <div class="stat-box stat-green">
              <div class="stat-num green">Cropped element evidence</div>
              <div style="font-size:13px;color:#94a3b8">JSON report · Exit code 0 / 1 / 2</div>
            </div>
          </div>
        </div>
      </div>
    </body></html>`
  },
  {
    file: 'ph-slide-3-cdp-font-forensics.png',
    width: 1270,
    height: 760,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${BASE_CSS}
      .sample-card { padding: 20px 22px; border-radius: 14px; background: rgba(15,23,42,0.8); display: flex; flex-direction: column; gap: 10px; }
      .sample-red { border: 1.5px solid rgba(248,113,113,0.5); }
      .sample-green { border: 1.5px solid rgba(74,222,128,0.5); }
      .serif-jp { font-family: Georgia, "Songti TC", "Times New Roman", serif; font-size: 28px; }
      .sans-jp { font-size: 28px; font-weight: 700; }
      .callout { margin-top: auto; padding: 14px 16px; border-radius: 12px; background: rgba(34,197,94,0.08); border: 1px solid rgba(74,222,128,0.35); font-size: 13.5px; line-height: 1.5; color: #cbd5e1; }
    </style></head><body>
      <div class="slide">
        <div class="top-row">
          <span class="pill"><span class="dot"></span>Locale QA</span>
          <span class="kicker">CDP Font Forensics · CJK Specialist</span>
        </div>
        <div class="header-block">
          <h1>Catch silent CJK serif fallback with <span class="blue">CSS.getPlatformFontsForNode</span></h1>
          <p>Ask Chromium's rendering engine which OS font actually painted every kanji — not just what CSS declared.</p>
        </div>
        <div class="grid-2">
          <div style="display:flex;flex-direction:column;gap:20px">
            <div class="sample-card sample-red">
              <div class="panel-head"><span class="red">✕ UNINTENDED SERIF FALLBACK</span><span style="color:#94a3b8">&lt;html lang="en"&gt;</span></div>
              <div class="serif-jp">ワークスペース設定</div>
              <div style="font-family:Georgia,serif;font-size:16px;color:#94a3b8">儲存所有變更設定・多言語レイアウト検証</div>
              <div class="mono" style="font-size:12.5px;color:#fca5a5;padding-top:8px;border-top:1px solid rgba(148,163,184,0.15)">Rendered OS font: MS Mincho / PMingLiU / SimSun</div>
            </div>
            <div class="sample-card sample-green">
              <div class="panel-head"><span class="green">✓ VERIFIED CJK SANS-SERIF</span><span style="color:#94a3b8">&lt;html lang="ja"&gt; / "zh-TW"</span></div>
              <div class="sans-jp">ワークスペース設定</div>
              <div style="font-size:16px;color:#cbd5e1">儲存所有變更設定・多言語レイアウト検証</div>
              <div class="mono" style="font-size:12.5px;color:#86efac;padding-top:8px;border-top:1px solid rgba(148,163,184,0.15)">Example rendered font: Noto Sans CJK JP / TC</div>
            </div>
          </div>
          <div class="panel panel-blue">
            <div class="panel-head"><span class="pill" style="font-size:12px;padding:4px 12px;color:#93c5fd">CHROME DEVTOOLS PROTOCOL TELEMETRY</span></div>
            <pre>{
  "probe": "font-forensics",
  "code": "UNINTENDED_CJK_SERIF_FALLBACK",
  "severity": "critical",
  "selector": ".cjk-block",
  "metrics": {
    "computedFontFamily": "\"Inter\", sans-serif",
    "renderedFonts": [
      { "familyName": "PMingLiU", "glyphCount": 24 }
    ]
  }
}</pre>
            <div class="callout">
              <strong>Built-in Auto-Repair Protocol:</strong> Sets <span class="mono">&lt;html lang&gt;</span> dynamically (distinguishing <span class="mono">zh-TW</span> vs <span class="mono">zh-CN</span>) and enforces CJK sans-serif font stacks.
            </div>
          </div>
        </div>
      </div>
    </body></html>`
  },
  {
    file: 'ph-slide-4-workflow-and-ci.png',
    width: 1270,
    height: 760,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${BASE_CSS}
      .ci-box { background: rgba(6, 20, 18, 0.7); border: 1px solid rgba(74, 222, 128, 0.4); border-radius: 14px; padding: 14px 18px; display: flex; flex-direction: column; gap: 10px; font-family: ui-monospace, monospace; font-size: 13.5px; }
      .ci-row { display: flex; justify-content: space-between; padding-bottom: 8px; border-bottom: 1px solid rgba(148,163,184,0.12); }
      .ci-row:last-child { border-bottom: none; padding-bottom: 0; }
      .step-card { background: rgba(30,41,59,0.7); border-radius: 10px; padding: 12px 16px; border-left: 4px solid #60a5fa; font-size: 14px; color: #e2e8f0; }
      .agent-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; }
      .agent-pill { padding: 6px 12px; border-radius: 8px; background: rgba(30,41,59,0.85); border: 1px solid rgba(148,163,184,0.25); font-size: 13px; color: #cbd5e1; }
    </style></head><body>
      <div class="slide">
        <div class="top-row">
          <span class="pill"><span class="dot"></span>Locale QA</span>
          <span class="kicker">Agent guide and GitHub Actions CI</span>
        </div>
        <div class="header-block">
          <h1>Use Locale QA with <span class="green">a coding agent or CI.</span></h1>
          <p>Run the browser checks from the CLI. See <span class="mono">SKILL.md</span> for the agent workflow.</p>
        </div>
        <div class="grid-2">
          <div class="panel">
            <h2 style="font-size:19px">Local quick start</h2>
            <pre># Clone &amp; install Chromium once
$ git clone https://github.com/4yuying/locale-qa
$ cd locale-qa &amp;&amp; npm ci
$ npx playwright install chromium

# Run the built-in broken vs fixed demo test
$ npm run test:demo
<span class="green">✓ PASS: broken.html (14 critical) → fixed.html (0 critical)</span></pre>
            <div class="kicker" style="margin-top:8px">CLI workflow</div>
            <div class="agent-pills">
              <span class="agent-pill">Claude Code</span>
              <span class="agent-pill">OpenAI Codex</span>
              <span class="agent-pill">Cursor</span>
              <span class="agent-pill">Gemini CLI</span>
              <span class="agent-pill">GitHub Actions</span>
            </div>
          </div>
          <div class="panel">
            <h2 style="font-size:19px">GitHub Actions CI Quality Gate</h2>
            <div class="ci-box">
              <div class="ci-row"><span class="green">✓ Install Chromium</span><span style="color:#94a3b8">Setup</span></div>
              <div class="ci-row"><span class="green">✓ Geometry, CDP Font &amp; RTL Probes</span><span style="color:#94a3b8">Page checks</span></div>
              <div class="ci-row"><span class="green">✓ Pseudo-L10n (+35% expansion)</span><span style="color:#94a3b8">Text expansion</span></div>
              <div class="ci-row"><span class="green">✓ Gate Passed (0 critical defects)</span><span class="green">EXIT 0</span></div>
            </div>
            <h3 style="font-size:16px;margin-top:6px">Strict Agent Repair Priority</h3>
            <div class="step-card" style="border-left-color:#60a5fa">1. Defensive CSS first — logical properties, min-width: 0, flex-wrap</div>
            <div class="step-card" style="border-left-color:#4ade80">2. Locale &amp; Font Stack — &lt;html lang/dir&gt; + CJK sans-serif stack</div>
            <div class="step-card" style="border-left-color:#fbbf24">3. Copy Trim Last — only when container pixels are truly fixed</div>
          </div>
        </div>
      </div>
    </body></html>`
  },
  {
    file: 'github-social-preview.png',
    width: 1280,
    height: 640,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${BASE_CSS}
      .gh-wrap {
        width: 1280px; height: 640px; padding: 54px 64px;
        display: grid; grid-template-columns: 1.05fr 1fr; gap: 48px; align-items: center;
      }
      .left { display: flex; flex-direction: column; gap: 20px; }
      .left h1 { font-size: 56px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.08; }
      .left p { font-size: 20px; color: #94a3b8; line-height: 1.45; }
      .tags { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
      .tag { padding: 7px 14px; border-radius: 999px; background: rgba(30,41,59,0.85); border: 1px solid rgba(96,165,250,0.3); font-size: 13.5px; color: #93c5fd; font-weight: 600; }
      .right { display: flex; flex-direction: column; gap: 20px; }
      .card-gh { padding: 22px 24px; border-radius: 16px; background: rgba(15,23,42,0.85); display: flex; flex-direction: column; gap: 12px; }
      .row-between { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
      .btn-b { width: 150px; white-space: nowrap; overflow: hidden; padding: 9px 12px; border-radius: 8px; background: #2563eb; color: #fff; font-size: 14px; border: 2px solid #ef4444; }
      .btn-f { padding: 9px 16px; border-radius: 8px; background: #2563eb; color: #fff; font-size: 14px; font-weight: 600; white-space: nowrap; }
    </style></head><body>
      <div class="gh-wrap">
        <div class="left">
          <div style="display:flex;align-items:center;gap:12px">
            <span class="pill"><span class="dot"></span>4yuying / locale-qa</span>
            <span class="kicker">MIT</span>
          </div>
          <h1>Locale QA</h1>
          <p>Multilingual web testing for developers and coding agents.</p>
          <div class="tags">
            <span class="tag">AABB Collision</span>
            <span class="tag">CDP Font Forensics</span>
            <span class="tag">RTL &amp; Pseudo-L10n</span>
            <span class="tag">Element Crops</span>
          </div>
        </div>
        <div class="right">
          <div class="card-gh panel-red">
            <div class="panel-head"><span class="red">✕ BEFORE · criticalCount: 14</span><span style="color:#94a3b8">de / ja / ar</span></div>
            <div class="row-between">
              <span style="font-family:Georgia,serif;font-size:22px">ワークスペース設定</span>
              <div class="btn-b">Einstellungen speiche</div>
            </div>
            <div class="mono" style="font-size:12.5px;color:#fbbf24">font-fallback-serif (MS Mincho) · text-overflow-x · rtl-missing</div>
          </div>
          <div class="card-gh panel-green">
            <div class="panel-head"><span class="green">✓ AFTER · criticalCount: 0</span><span class="green">EXIT 0</span></div>
            <div class="row-between">
              <span style="font-size:22px;font-weight:700">ワークスペース設定</span>
              <div class="btn-f">Einstellungen speichern</div>
            </div>
            <div class="mono" style="font-size:12.5px;color:#86efac">Noto Sans CJK · CSS Logical Properties · dir="rtl" verified</div>
          </div>
        </div>
      </div>
    </body></html>`
  },
  {
    file: 'product-hunt-icon.png',
    width: 240,
    height: 240,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: 240px; height: 240px;
        background: linear-gradient(135deg, #1d4ed8 0%, #0f172a 55%, #065f46 100%);
        display: flex; align-items: center; justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Noto Sans JP", sans-serif;
      }
      .inner {
        width: 204px; height: 204px; border-radius: 44px;
        background: #0b1120; border: 3px solid rgba(96, 165, 250, 0.55);
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
      }
      .glyphs { display: flex; align-items: baseline; gap: 10px; line-height: 1; }
      .latin { font-size: 62px; font-weight: 800; color: #60a5fa; }
      .kana { font-size: 56px; font-weight: 800; color: #f8fafc; }
      .badge {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 6px 16px; border-radius: 999px;
        background: rgba(34, 197, 94, 0.16); border: 2px solid #22c55e;
        color: #4ade80; font-family: ui-monospace, monospace; font-size: 16px; font-weight: 800;
      }
    </style></head><body>
      <div class="inner">
        <div class="glyphs"><span class="latin">A</span><span class="kana">あ</span></div>
        <div class="badge">QA ✓ 0</div>
      </div>
    </body></html>`
  }
];

await fs.mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
try {
  for (const slide of SLIDES) {
    const page = await browser.newPage({ viewport: { width: slide.width, height: slide.height }, deviceScaleFactor: 1 });
    await page.setContent(slide.html, { waitUntil: 'load' });
    if (slide.file !== 'product-hunt-icon.png') {
      await page.evaluate(() => {
        const label = document.createElement('span');
        label.textContent = 'Illustration · sample data';
        label.style.cssText = 'position:fixed;right:16px;bottom:12px;z-index:10;background:#111827;color:white;padding:4px 8px;font:600 12px system-ui';
        document.body.appendChild(label);
      });
    }
    await page.evaluate(() => document.fonts?.ready);
    const outPath = path.join(OUT_DIR, slide.file);
    await page.screenshot({ path: outPath });
    await page.close();
    console.log(`Rendered ${slide.file} (${slide.width}x${slide.height})`);
  }
} finally {
  await browser.close();
}
