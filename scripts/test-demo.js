#!/usr/bin/env node
/**
 * Comprehensive End-to-End & Adversarial Regression Test Suite
 * Verifies:
 * 1. Built-in broken.html (catches all critical defects) & fixed.html (0 critical)
 * 2. Adversarial edge cases:
 *    - Intentional serif <blockquote> does NOT false-positive
 *    - macOS Hiragino Mincho ProN in sans-serif stack DOES trigger UNINTENDED_CJK_SERIF_FALLBACK
 *    - Unbroken German word overflowing overflow:visible container DOES trigger HORIZONTAL_OVERFLOW
 *    - Cross-parent element overlap DOES trigger SIBLING_COLLISION
 *    - Domains (docs.github.com) & semver (v2.4.1) do NOT false-positive as LEAKED_I18N_KEY
 *    - Input placeholder leaked key & printf %s/%d DO trigger (while "20% off" does NOT)
 * 3. Multi-locale matrix (--locales + --locale-mode query) & 24px element crops (--crop-dir)
 * 4. Strict CLI validation & exit codes (0, 1, 2) + nested --out directory creation
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { startDemoServer } from './serve-demo.js';
import { runQA } from './run-qa.js';
import { runFontForensicsProbe } from './probes/font-forensics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUN_QA_PATH = path.resolve(__dirname, 'run-qa.js');

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn('node', [RUN_QA_PATH, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'llqa-test-'));
const { server: demoServer, url: demoUrl } = await startDemoServer(0);

// Ephemeral server for adversarial + multi-locale matrix tests
const customServer = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, 'http://127.0.0.1');

  if (reqUrl.pathname === '/adversarial') {
    const latinPadding = Array.from({ length: 95 }, (_, idx) => `<span class="pad-item">Item ${idx}</span>`).join(' ');
    const footerRows = Array.from({ length: 200 }, (_, idx) => `<div class="row-item">Row ${idx}</div>`).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head><meta charset="utf-8"><title>app.dashboard.title</title><style>
  * { box-sizing: border-box; }
  body { font-family: "Inter", system-ui; margin: 0; padding: 20px; }
  blockquote.editorial { font-family: "Songti TC", "PMingLiU", serif; }
  .bad-cjk { font-family: "Inter", "Hiragino Mincho ProN", sans-serif; }
  .narrow-card { width: 120px; border: 1px solid #ccc; }
  .grid { display: flex; width: 200px; }
  .col1 { width: 80px; }
  .col2 { width: 120px; }
  .col1 span { display: inline-block; width: 140px; }
  .scrollable-code { width: 140px; overflow-x: auto; white-space: nowrap; }
  .inline-wrap { width: 220px; line-height: 1.6; }
  .float-box { float: right; width: 120px; height: 80px; background: #e2e8f0; padding: 8px; }
  .float-wrap-p { width: 320px; line-height: 1.5; }
  .sr-only { position: absolute; width: 1px; height: 1px; clip: rect(0px, 0px, 0px, 0px); overflow: hidden; }
  .collapsed-drawer { height: 0; overflow: hidden; }
  .below-fold { margin-top: 1400px; width: 120px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: #2563eb; color: #fff; padding: 8px; }
  .footer-collide { display: flex; margin-top: 16px; }
  .fc-a { padding: 6px 10px; background: #dbeafe; }
  .fc-b { margin-left: -24px; padding: 6px 10px; background: #fee2e2; }
  .stripe-btn { position: relative; padding: 8px 12px; width: 90px; }
  .stripe-btn::after { content: ""; position: absolute; left: 0; top: 0; width: 130px; height: 100%; pointer-events: none; }
  .cookie-banner { position: fixed; top: 10px; left: 10px; z-index: 9999; background: #fff; border: 1px solid #ccc; padding: 8px; display: flex; }
  .cb-btn-a { padding: 4px 8px; background: #dbeafe; }
  .cb-btn-b { margin-left: -20px; padding: 4px 8px; background: #fee2e2; }
  .clipped-bar { height: 40px; overflow: hidden; }
  .clipped-logo { display: inline-block; height: 100px; width: 100px; }
  .clamped-h2 { width: 160px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.4; }
  .clamp-regression { font: bold 24px/32px monospace; }
  .inactive-clamp { display: block; height: 32px; }
  .card-stretch { position: relative; width: 180px; height: 60px; background: #f1f5f9; }
  .stretched-link { position: absolute; inset: 0; }
  .card-ribbon { position: relative; z-index: 1; display: inline-block; padding: 2px 6px; background: #2563eb; color: #fff; }
  .scroll-list { height: 56px; width: 220px; overflow-y: auto; border: 1px solid #cbd5e1; margin-top: 12px; }
  .scroll-row { height: 28px; line-height: 28px; padding: 0 8px; }
  .scroll-collide { display: flex; height: 28px; align-items: center; }
  .sc-a { padding: 2px 6px; background: #dbeafe; }
  .sc-b { margin-left: -18px; padding: 2px 6px; background: #fee2e2; }
  .scroll-trunc { width: 90px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; }
  .tw-sr-only { position: absolute; width: 100px; height: 20px; clip-path: inset(50%); overflow: hidden; }
  .pure-serif { font-family: "Songti TC", "Georgia"; }
  .mixed-sans-serif { font-family: "Inter", "Songti TC"; }
  .legacy-a { font-family: "PMingLiU", sans-serif; }
  .legacy-b { font-family: "SimSun", sans-serif; }
</style></head>
<body>
  <div class="latin-flood">${latinPadding}</div>
  <blockquote id="quote" class="editorial">這是一段刻意使用襯線宋體排版的引言。</blockquote>
  <p id="bad-cjk" class="bad-cjk">日本語のUIが明朝体にフォールバックしてしまう問題</p>
  <div class="narrow-card"><p id="de-word">Donaudampfschifffahrtsgesellschaft</p></div>
  <div class="grid">
    <div class="col1"><span id="left-text">Long overlapping label</span></div>
    <div class="col2"><span id="right-text">Right column text</span></div>
  </div>
  <div style="width: 320px; margin-top: 12px;">
    <aside id="float-aside" class="float-box">Sidebar box</aside>
    <p id="float-p" class="float-wrap-p">This paragraph wraps cleanly around a right-floated sidebar box without colliding with it.</p>
  </div>
  <svg width="100" height="40"><text x="0" y="20">SVG label</text><text x="0" y="20">Overlapping SVG</text></svg>
  <a id="skip-link" class="sr-only" href="#main">Skip to content</a>
  <span id="tw-sr-only" class="tw-sr-only legacy-a">sr.hidden.key {count} 繁體中文隱藏字</span>
  <div class="collapsed-drawer"><span id="drawer-hidden">Hidden collapsed drawer text</span><p id="drawer-hidden-cjk" class="legacy-a">drawer.hidden.key {count} 繁體中文抽屜</p></div>
  <details><summary id="closed-summary">More info</summary><p id="closed-details-body" class="legacy-a">details.hidden.key {x} 繁體中文折疊</p></details>
  <blockquote id="pure-serif-no-generic" class="pure-serif">沒有通用關鍵字的純襯線引言</blockquote>
  <p id="sans-primary-mixed-serif" class="mixed-sans-serif">混合無襯線與宋體的錯誤堆疊</p>
  <div id="unnamed-cjk-group"><p class="legacy-a">第一個未命名段落</p><p class="legacy-b">第二個未命名段落</p></div>
  <div class="scroll-list">
    <div class="scroll-collide"><span id="sc-a" class="sc-a">Tag A</span><span id="sc-b" class="sc-b">Tag B</span></div>
    <div id="scroll-item-2" class="scroll-row">Scroll row 2</div>
    <div id="scroll-item-3" class="scroll-row">Scroll row 3</div>
    <button id="scroll-truncated" class="scroll-trunc">Datenschutzeinstellungen verwalten</button>
  </div>
  <p id="below-scroll">Paragraph directly below scrollable container</p>
  <p id="legit-tokens">Download report.final.pdf, config.prod.json, styles.module.css from shop.example.eu or api.service.cloud (SHA_256 / TLS_1_3).</p>
  <p id="real-leaf-key">errors.not_found.page</p>
  <p id="real-in-key">nav.sign.in</p>
  <p id="positional-ph">Hello {0}, you have {1} messages.</p>
  <input id="submit-leaked" type="submit" value="checkout.submit.label" />
  <input id="button-ph" type="button" value="Pay {amount}" />
  <input id="text-user-val" type="text" value="user.typed.value {raw}" />
  <div id="rtl-isolated"><span dir="rtl" lang="ar">مرحباً بك</span> — Welcome</div>
  <div id="rtl-bdi"><bdi>مرحباً بك</bdi> — Welcome</div>
  <div id="rtl-unisolated-after"><span dir="rtl" lang="ar">مرحباً</span> عالم جديد</div>
  <pre><code><span id="code-token">billing.upgrade.cta {userName}</span></code></pre>
  <div id="code-box" class="scrollable-code">const veryLongUnbrokenCodeIdentifier = 1234567890;</div>
  <p class="inline-wrap">Read our <a id="link-a" href="#terms">Terms of Service and Privacy Policy</a> and <a id="link-b" href="#cookies">Cookie Settings</a>.</p>
  <p id="ver">Release v2.4.1 on docs.github.com by m.s.t using UTF_8 (20% off)</p>
  <input id="email" placeholder="auth.email.placeholder" />
  <p id="printf-msg">Welcome back, %s! You have %d items.</p>
  <p id="icu-msg">Cart: {items, plural, one {# item} other {# items}}</p>
  <p id="mojibake-msg">Broken encoding: \uFFFD\uFFFD</p>
  <!-- U+0378 is unassigned. Private-use characters may have legitimate system glyphs. -->
  <p id="tofu-msg">Missing glyph: \u0378</p>
  <div id="shadow-host"></div>
  <div style="opacity:0"><p id="hidden-copy" class="bad-cjk">locale.hidden.key {count} 日本語</p></div>
  <div id="transparent-shadow" style="opacity:0"></div>
  <div id="clipped-shadow" style="height:8px;overflow:hidden"></div>
  <div style="visibility:hidden">
    <button id="visible-under-hidden" style="visibility:visible;width:120px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden">Save your recently changed notification preferences</button>
  </div>
  <p id="font-marker" data-qa-font-id="app-owned">Application font attribution</p>
  <script>
    const host = document.getElementById('shadow-host');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<style>.sbtn{width:90px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}</style><button id="shadow-btn" class="sbtn">Einstellungen speichern</button><p id="shadow-key">shadow.nav.title</p>';
    const clippedButton = '<button style="position:relative;top:24px;width:90px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Einstellungen speichern</button>';
    const transparent = document.getElementById('transparent-shadow').attachShadow({ mode: 'open' });
    transparent.innerHTML = clippedButton.replace('<button', '<button id="transparent-shadow-btn"') + '<p id="transparent-shadow-key">hidden.widget.copy</p>';
    const clipped = document.getElementById('clipped-shadow').attachShadow({ mode: 'open' });
    clipped.innerHTML = clippedButton.replace('<button', '<button id="clipped-shadow-btn"');
    const marker = document.getElementById('font-marker');
    new MutationObserver(() => {
      if (marker.getAttribute('data-qa-font-id') !== 'app-owned') {
        marker.setAttribute('aria-label', 'frontend.marker.changed');
      }
    }).observe(marker, { attributes: true, attributeFilter: ['data-qa-font-id'] });
  </script>
  <button id="below-fold-btn" class="below-fold">Einstellungen speichern und fortfahren</button>
  <div>${footerRows}</div>
  <div class="footer-collide"><span id="footer-a" class="fc-a">Footer A</span><span id="footer-b" class="fc-b">Footer B</span></div>
  <button id="pseudo-hover-btn" class="stripe-btn">Menu</button>
  <div class="clipped-bar"><a id="clipped-logo" class="clipped-logo" href="#home" aria-label="Home"></a></div>
  <a id="below-bar-link" href="#sub">Sub navigation</a>
  <h2 id="clamped-title" class="clamped-h2">This is an intentionally two-line clamped card heading that should not fail</h2>
  <h2 id="clamp-hidden-overflow" class="clamped-h2 clamp-regression">first<br>second<br>UnbreakableTrailingWordThatOverflows</h2>
  <h2 id="clamp-visible-overflow" class="clamped-h2 clamp-regression">UnbreakableVisibleWordThatOverflows<br>second<br>third</h2>
  <h2 id="clamp-ellipsized-line" class="clamped-h2 clamp-regression">first<br>UnbreakableFinalLineWithMoreText<br>third</h2>
  <h2 id="clamp-untruncated-line" class="clamped-h2 clamp-regression">first<br>UnbreakableFinalLineWithoutMoreText</h2>
  <h2 id="inactive-clamp" class="clamped-h2 clamp-regression inactive-clamp">first<br>second<br>third</h2>
  <div class="card-stretch"><a id="stretch-overlay" class="stretched-link" href="#post" aria-label="Read post"></a><span id="card-ribbon" class="card-ribbon">NEW</span></div>
  <div class="cookie-banner"><p id="cookie-copy">Cookies notice</p><button id="cb-a" class="cb-btn-a">Accept</button><button id="cb-b" class="cb-btn-b">Deny</button></div>
</body></html>`);
    return;
  }

  if (reqUrl.pathname === '/pseudo-icu') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html lang="en"><head><title>Cart</title></head><body><p id="icu-placeholder">Cart: {items, plural, one {One item} other {Many items}}</p><p id="positional-pseudo">Step {0} of {1}</p><p id="formatted-copy">Cart: many items</p></body></html>');
    return;
  }

  if (reqUrl.pathname === '/xml-empty') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end('<?xml version="1.0" encoding="UTF-8"?><root><item>ok</item></root>');
    return;
  }

  if (reqUrl.pathname === '/rtl-direction') {
    const requested = reqUrl.searchParams.get('lang');
    const lang = ['ar', 'ar-Latn', 'az-Arab'].includes(requested) ? requested : 'ar';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="${lang}" dir="rtl"><head><title>Direction checks</title>
      <style>body { direction:ltr; }</style></head><body>
      <p id="mixed-contact">Contact: أحمد</p>
      <p id="mixed-inline"><strong>Contact:</strong> أحمد</p>
      <p id="arabic-digits">١٢٣</p>
      <p id="rtl-copy">123 — مرحبًا بك في تطبيقنا</p>
      <p id="rtl-fixed" dir="auto">123 — مرحبًا بك في تطبيقنا</p>
      </body></html>`);
    return;
  }

  if (reqUrl.pathname === '/matrix' || reqUrl.pathname.startsWith('/i18n/')) {
    const pathLocale = reqUrl.pathname.startsWith('/i18n/') ? reqUrl.pathname.split('/')[2] : null;
    const cookieHeader = req.headers.cookie || '';
    const cookieMatch = cookieHeader.match(/(?:^|;\s*)lang=([^;]+)/);
    const lang = pathLocale || reqUrl.searchParams.get('lang') || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : 'en');
    const isAr = lang === 'ar';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html>
<html lang="${lang}" dir="${isAr ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><title>Matrix</title><style>
  body { font-family: "Noto Sans TC", "PingFang TC", "Hiragino Sans", system-ui, sans-serif; margin: 0; padding: 20px; }
</style></head>
<body>
  <h1 id="heading">${isAr ? 'مرحباً بك' : lang === 'ja' ? 'ワークスペース設定' : 'Workspace Settings'}</h1>
  <script>
    const stored = window.localStorage.getItem('lang');
    if (stored === 'ja') {
      document.documentElement.lang = 'ja';
      document.getElementById('heading').textContent = 'ワークスペース設定';
    }
  </script>
</body></html>`);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});
await new Promise((r) => customServer.listen(0, '127.0.0.1', r));
const customUrl = `http://127.0.0.1:${customServer.address().port}`;

try {
  // 1. Broken demo fixture
  console.log('1) Auditing broken.html (expecting critical defects + crops)...');
  const cropDir = path.join(tmpRoot, 'crops');
  const brokenReport = await runQA({
    url: `${demoUrl}/broken.html`,
    viewports: '1280x800,390x844',
    cropDir,
    maxCrops: 5
  });
  const brokenCodes = new Set(brokenReport.issues.map((i) => i.code));
  console.log(`   -> ${brokenReport.summary.criticalCount} critical, ${brokenReport.summary.cropsSaved} crops saved`);
  console.log(`   -> Defect codes: ${[...brokenCodes].join(', ')}`);

  assert.ok(brokenReport.summary.criticalCount > 0, 'Expected broken.html to have critical issues');
  assert.equal(brokenReport.summary.cropsSaved, 5, 'Expected maxCrops=5 crops saved');
  assert.ok(brokenReport.issues[0].id === 'LLQA-001', 'Expected LLQA-001 defect ID');
  assert.ok(brokenReport.issues[0].cropPath, 'Expected cropPath on cropped defect');
  assert.ok(brokenCodes.has('TEXT_TRUNCATED'), 'Expected TEXT_TRUNCATED');
  assert.ok(brokenCodes.has('SIBLING_COLLISION'), 'Expected SIBLING_COLLISION');
  assert.ok(brokenCodes.has('MISSING_HTML_LANG'), 'Expected MISSING_HTML_LANG');
  assert.ok(brokenCodes.has('UNINTENDED_CJK_SERIF_FALLBACK'), 'Expected UNINTENDED_CJK_SERIF_FALLBACK');
  assert.ok(brokenCodes.has('LEAKED_I18N_KEY'), 'Expected LEAKED_I18N_KEY');
  assert.ok(brokenCodes.has('UNRESOLVED_PLACEHOLDER'), 'Expected UNRESOLVED_PLACEHOLDER');
  assert.ok(brokenCodes.has('MISSING_RTL_DIR'), 'Expected MISSING_RTL_DIR');

  // 2. Fixed demo fixture (+ pseudo-loc)
  console.log('\n2) Auditing fixed.html (normal + --pseudo-loc)...');
  const fixedReport = await runQA({
    url: `${demoUrl}/fixed.html`,
    viewports: '1280x800,390x844',
    locale: 'zh-TW'
  });
  assert.equal(fixedReport.summary.criticalCount, 0, 'Expected fixed.html to have 0 critical issues');

  const pseudoReport = await runQA({
    url: `${demoUrl}/fixed.html`,
    viewports: '1280x800,390x844',
    pseudoLoc: true
  });
  assert.equal(pseudoReport.summary.criticalCount, 0, 'Expected fixed.html to survive +35% pseudo-loc');

  // Pseudo-loc on broken.html must STILL catch unresolved {userName} (placeholders preserved untouched)
  const pseudoBroken = await runQA({
    url: `${demoUrl}/broken.html`,
    viewports: '1280x800',
    pseudoLoc: true
  });
  assert.ok(
    pseudoBroken.issues.some((i) => i.code === 'UNRESOLVED_PLACEHOLDER'),
    'Pseudo-loc must preserve {userName} placeholders so UNRESOLVED_PLACEHOLDER is still detected'
  );
  console.log('   -> fixed.html: 0 critical (normal & pseudo-loc); broken.html pseudo-loc still catches placeholders');

  // 3. Adversarial edge-case verification (including below-the-fold crop & wrapped inline links)
  console.log('\n3) Running adversarial edge-case probe tests...');
  const advCropDir = path.join(tmpRoot, 'adv-crops');
  const advReport = await runQA({
    url: `${customUrl}/adversarial`,
    viewports: '1280x800',
    locale: 'zh-TW',
    cropDir: advCropDir,
    maxCrops: 20
  });
  await fs.writeFile(path.join(tmpRoot, 'adversarial-report.json'), JSON.stringify(advReport, null, 2));
  const advPairs = advReport.issues.map((i) => `${i.code}:${i.selector}`);
  console.log(`   -> Findings: ${advPairs.join(', ')}`);

  // Should NOT false-positive
  assert.ok(!advReport.issues.some((i) => i.selector === '#quote'), 'Intentional serif <blockquote> must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.selector === '#ver'), 'v2.4.1 / docs.github.com / UTF_8 / 20% off must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.selector === '#code-box'), 'Intentionally scrollable overflow-x:auto must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('#link-a') || i.selector.includes('#link-b')), 'Wrapped inline links must NOT false-positive as collision');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('#float-aside') || i.selector.includes('#float-p')), 'CSS float text wrap must NOT false-positive as collision');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('text') && i.selector.includes('svg')), 'SVG internal <text> must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('#skip-link') || i.selector.includes('#drawer-hidden')), 'sr-only and collapsed drawers must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.selector === '#code-token'), 'Syntax-highlighted <span> inside <pre><code> must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.code === 'MISMATCHED_HTML_LANG'), 'BCP-47 zh-Hant-TW must be compatible with zh-TW');
  assert.ok(!advReport.issues.some((i) => i.selector === '#pseudo-hover-btn'), 'Decorative ::after wider than button must NOT false-positive as HORIZONTAL_OVERFLOW');
  assert.ok(!advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#cookie-copy') && i.selector.includes('pad-item')), 'Fixed cookie banner must NOT false-positive against normal document flow');
  assert.ok(!advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#clipped-logo') && i.selector.includes('#below-bar-link')), 'Clipped invisible tail inside overflow:hidden header must NOT false-positive');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('#clamped-title')), 'Wrapping onto intentionally clamped lines must not report overflow or collision');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('#clamp-hidden-overflow')), 'An oversized word on a discarded line must not report overflow or collision');
  assert.ok(advReport.issues.some((i) => i.selector === '#clamp-visible-overflow' && i.code === 'HORIZONTAL_OVERFLOW'), 'A long word on a retained line must still report horizontal overflow');
  assert.ok(!advReport.issues.some((i) => i.selector.includes('#clamp-ellipsized-line')), 'The final line intentionally ellipsized by the clamp must not report horizontal overflow');
  assert.ok(advReport.issues.some((i) => i.selector === '#clamp-untruncated-line' && i.code === 'HORIZONTAL_OVERFLOW'), 'The final line must still report overflow when the clamp discards no lines');
  assert.ok(advReport.issues.some((i) => i.selector === '#inactive-clamp' && i.code === 'VERTICAL_OVERFLOW'), 'An inactive clamp declaration must not hide real vertical clipping');
  assert.ok(!advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#stretch-overlay')), 'Empty stretched-link overlay must NOT false-positive as collision');

  for (const selector of [
    '#hidden-copy', '#transparent-shadow-btn', '#transparent-shadow-key', '#clipped-shadow-btn', '#font-marker',
    '#tw-sr-only', '#drawer-hidden-cjk', '#closed-details-body', '#pure-serif-no-generic',
    '#legit-tokens', '#text-user-val', '#rtl-isolated', '#rtl-bdi'
  ]) {
    assert.ok(!advReport.issues.some((i) => i.selector.includes(selector)), `Unexpected finding on hidden or legitimate content at ${selector}`);
  }
  assert.ok(
    !advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#below-scroll')),
    'Scrolled-out items inside overflow-y:auto must NOT false-positive as SIBLING_COLLISION against outside siblings'
  );

  // MUST catch
  assert.ok(advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#sc-a') && i.selector.includes('#sc-b')), 'Must STILL catch collisions INSIDE visible scrollable container');
  assert.ok(advReport.issues.some((i) => i.code === 'TEXT_TRUNCATED' && i.selector === '#scroll-truncated'), 'Must STILL catch overflow/truncation on items below the fold inside scrollable containers');
  assert.ok(advReport.issues.some((i) => i.code === 'UNINTENDED_CJK_SERIF_FALLBACK' && i.selector === '#sans-primary-mixed-serif'), 'Must catch sans-first mixed CJK serif stack even without generic sans-serif');
  const unnamedCjkFindings = advReport.issues.filter((i) => i.code === 'UNINTENDED_CJK_SERIF_FALLBACK' && i.selector.includes('#unnamed-cjk-group'));
  assert.equal(unnamedCjkFindings.length, 2, 'Both unnamed <p> CJK serif nodes must be reported with distinct selectors');
  assert.equal(new Set(unnamedCjkFindings.map((i) => i.selector)).size, 2, 'Unnamed CJK selectors must be disambiguated');
  assert.ok(advReport.issues.some((i) => i.code === 'LEAKED_I18N_KEY' && i.selector === '#real-leaf-key'), 'Must STILL catch real i18n keys ending in common English words like .page');
  assert.ok(advReport.issues.some((i) => i.code === 'LEAKED_I18N_KEY' && i.selector === '#real-in-key'), 'Must STILL catch real i18n keys ending in .in');
  assert.ok(advReport.issues.some((i) => i.code === 'UNRESOLVED_PLACEHOLDER' && i.selector === '#positional-ph' && i.textSample === '{0}'), 'Must catch positional {0} placeholders');
  assert.ok(advReport.issues.some((i) => i.code === 'LEAKED_I18N_KEY' && i.selector === '#submit-leaked'), 'Must catch leaked i18n key on <input type="submit" value="...">');
  assert.ok(advReport.issues.some((i) => i.code === 'UNRESOLVED_PLACEHOLDER' && i.selector === '#button-ph'), 'Must catch unresolved placeholder on <input type="button" value="...">');
  assert.ok(advReport.issues.some((i) => i.code === 'MISSING_RTL_DIR' && i.selector === '#rtl-unisolated-after'), 'Must catch unisolated RTL text following an isolated RTL span');
  assert.ok(advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#cb-a') && i.selector.includes('#cb-b')), 'Must STILL catch collisions INSIDE the same fixed overlay');
  assert.ok(advReport.issues.some((i) => i.code === 'UNINTENDED_CJK_SERIF_FALLBACK' && i.selector === '#bad-cjk'), 'Must catch Hiragino Mincho ProN even after 95 Latin nodes');
  assert.ok(advReport.issues.some((i) => i.code === 'HORIZONTAL_OVERFLOW' && i.selector === '#de-word'), 'Must catch unclipped German overflow');
  assert.ok(advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#left-text') && i.selector.includes('#right-text')), 'Must catch cross-parent collision');
  assert.ok(advReport.issues.some((i) => i.code === 'SIBLING_COLLISION' && i.selector.includes('#footer-a') && i.selector.includes('#footer-b')), 'Sweep-line must catch footer collision past node #250');
  assert.ok(advReport.issues.some((i) => i.code === 'LEAKED_I18N_KEY' && i.selector === '#email'), 'Must catch leaked i18n key in input placeholder');
  assert.ok(advReport.issues.some((i) => i.code === 'LEAKED_I18N_KEY' && i.selector === 'title'), 'Must catch leaked i18n key in document <title>');
  assert.ok(advReport.issues.some((i) => i.code === 'UNRESOLVED_PLACEHOLDER' && i.selector === '#printf-msg'), 'Must catch printf %s/%d placeholder');
  assert.ok(advReport.issues.some((i) => i.code === 'UNRESOLVED_PLACEHOLDER' && i.selector === '#icu-msg'), 'Must catch leaked ICU MessageFormat plural string');
  assert.ok(advReport.issues.some((i) => i.code === 'ENCODING_CORRUPTION' && i.selector === '#mojibake-msg'), 'Must catch U+FFFD mojibake encoding corruption');
  assert.ok(advReport.issues.some((i) => i.code === 'MISSING_GLYPH_FALLBACK' && i.selector === '#tofu-msg'), 'Must detect the missing glyph for unassigned U+0378');
  assert.ok(!advReport.issues.some((i) => i.code === 'MISSING_GLYPH_FALLBACK' && i.selector === '#quote'), 'Supported CJK text must not be flagged as a missing glyph');
  assert.ok(advReport.issues.some((i) => i.code === 'TEXT_TRUNCATED' && i.selector === '#visible-under-hidden'), 'CSS visibility override must leave the visible child eligible for overflow checks');
  assert.ok(advReport.issues.some((i) => i.code === 'TEXT_TRUNCATED' && i.selector === '#shadow-btn'), 'Must catch truncated button inside open Shadow DOM');
  assert.ok(advReport.issues.some((i) => i.code === 'LEAKED_I18N_KEY' && i.selector === '#shadow-key'), 'Must catch leaked i18n key inside open Shadow DOM');

  // Below-the-fold crop must succeed and cropsSaved must match actual non-null crops
  const belowFold = advReport.issues.find((i) => i.selector === '#below-fold-btn' && i.code === 'TEXT_TRUNCATED');
  assert.ok(belowFold && belowFold.cropPath, 'Below-the-fold defect must capture a valid cropPath');
  const cropStat = await fs.stat(belowFold.cropPath);
  assert.ok(cropStat.size > 500, 'Below-the-fold crop PNG must be non-empty');
  const actualCrops = advReport.issues.filter((i) => Boolean(i.cropPath)).length;
  assert.equal(advReport.summary.cropsSaved, actualCrops, 'cropsSaved must match actual non-null cropPath count');
  console.log(`   -> Adversarial & below-the-fold crop assertions passed! (crop=${cropStat.size} bytes)`);

  const pseudoIcuReport = await runQA({
    url: new URL('/pseudo-icu', customUrl).href,
    viewports: '1280x800',
    pseudoLoc: true
  });
  const icuFindings = pseudoIcuReport.issues.filter((i) => i.code === 'UNRESOLVED_PLACEHOLDER');
  assert.deepEqual(icuFindings.map((i) => i.selector), ['#icu-placeholder', '#positional-pseudo']);
  assert.equal(icuFindings[0].textSample, '{items, plural, one {One item}');
  assert.equal(icuFindings[1].textSample, '{0}');

  // Non-HTML XML document without document.body must complete cleanly without crashing probes
  const xmlReport = await runQA({
    url: new URL('/xml-empty', customUrl).href,
    viewports: '1280x800'
  });
  assert.equal(xmlReport.summary.passed, true, 'XML document without document.body should not crash probes');
  assert.equal(xmlReport.executionErrors, undefined);
  assert.equal(xmlReport.localeCoverage.runs[0].status, 'passed');

  // Check computed CSS direction and the writing system of each locale.
  const directionReport = await runQA({
    url: `${customUrl}/rtl-direction`,
    viewports: '1280x800',
    locales: 'ar,ar-Latn,az-Arab'
  });
  assert.deepEqual(
    directionReport.issues.filter((i) => i.code === 'MISSING_HTML_RTL_DIR').map((i) => i.locale),
    ['ar', 'az-Arab'],
    'Document direction must reflect CSS overrides and explicit BCP 47 scripts'
  );
  assert.deepEqual(
    directionReport.issues.filter((i) => i.code === 'MISSING_RTL_DIR').map((i) => i.selector),
    ['#rtl-copy', '#rtl-copy', '#rtl-copy'],
    'LTR mixed-script copy, Arabic digits, and properly isolated RTL paragraphs must not be flagged'
  );

  // A failed CDP enable operation must close the session and still surface the error.
  let detached = false;
  const failedCdp = {
    async send(method) {
      if (method === 'CSS.enable') throw new Error('CSS domain unavailable');
    },
    async detach() { detached = true; }
  };
  await assert.rejects(() => runFontForensicsProbe({
    async evaluate() { return { htmlLang: 'en' }; },
    context: () => ({ newCDPSession: async () => failedCdp })
  }), /CSS domain unavailable/);
  assert.ok(detached, 'A font probe that fails to initialize CDP must detach the session');

  // 4. Multi-locale matrix (query, path, cookie, storage) & CLI exit codes
  console.log('\n4) Testing multi-locale matrix (query/path/cookie/storage) & strict CLI validation...');
  const nestedOut = path.join(tmpRoot, 'nested/dir/matrix-report.json');
  const rMatrix = await runCli([
    '--url', `${customUrl}/matrix`,
    '--locales', 'en,ja,ar',
    '--locale-mode', 'query',
    '--viewports', '1280x800',
    '--concurrency', '3',
    '--out', nestedOut
  ]);
  assert.equal(rMatrix.code, 0, `Query matrix run should exit 0, got ${rMatrix.code}: ${rMatrix.stdout} ${rMatrix.stderr}`);
  const matrixJson = JSON.parse(await fs.readFile(nestedOut, 'utf8'));
  assert.equal(matrixJson.summary.runsCompleted, 3, 'Expected 3 locale matrix runs');
  assert.deepEqual(matrixJson.matrix.map((m) => m.locale), ['en', 'ja', 'ar'], 'Parallel matrix output must preserve deterministic locale order');

  const rPath = await runCli(['--url', `${customUrl}/i18n/{locale}`, '--locales', 'en,ja,ar', '--locale-mode', 'path', '--viewports', '1280x800']);
  assert.equal(rPath.code, 0, `Path mode should exit 0: ${rPath.stdout}`);

  const rCookie = await runCli(['--url', `${customUrl}/matrix`, '--locales', 'ja,ar', '--locale-mode', 'cookie', '--viewports', '1280x800']);
  assert.equal(rCookie.code, 0, `Cookie mode should exit 0: ${rCookie.stdout}`);

  const rStorage = await runCli(['--url', `${customUrl}/matrix`, '--locales', 'ja', '--locale-mode', 'storage', '--viewports', '1280x800', '--json']);
  assert.equal(rStorage.code, 0, `Storage mode should exit 0: ${rStorage.stdout}`);
  const storageJson = JSON.parse(rStorage.stdout);
  assert.equal(storageJson.summary.passed, true, '--json must emit valid parseable JSON to stdout');

  // --ignore-code suppresses specified defect codes cleanly
  const rIgnoreCode = await runCli([
    '--url', `${demoUrl}/broken.html`,
    '--viewports', '1280x800',
    '--ignore-code', 'TEXT_TRUNCATED,SIBLING_COLLISION,MISSING_HTML_LANG,UNINTENDED_CJK_SERIF_FALLBACK,UNRESOLVED_PLACEHOLDER,LEAKED_I18N_KEY,MISSING_RTL_DIR'
  ]);
  assert.equal(rIgnoreCode.code, 0, '--ignore-code should suppress specified defect codes and exit 0');

  // zh-TW page checked as zh-CN -> critical CJK lang mismatch -> exit 1
  const rCjkMismatch = await runCli(['--url', `${demoUrl}/fixed.html`, '--locale', 'zh-CN', '--viewports', '1280x800']);
  assert.equal(rCjkMismatch.code, 1, 'CJK lang mismatch (zh-TW vs zh-CN) should be critical and exit 1');
  assert.match(rCjkMismatch.stdout, /MISMATCHED_HTML_LANG/);

  // Dangling flag / invalid enum / unknown flag -> exit 2
  const rBad1 = await runCli(['--url']);
  const rBad2 = await runCli(['--url', `${demoUrl}/fixed.html`, '--fail-on', 'bogus']);
  const rBad3 = await runCli(['--url', `${demoUrl}/fixed.html`, '--locale-mode', 'bogus']);
  const rBad4 = await runCli(['--url', 'not-a-valid-url']);
  const rBad5 = await runCli(['--url', `${demoUrl}/fixed.html`, '--concurrency', '0']);
  const rBad6 = await runCli(['--url', `${demoUrl}/fixed.html`, '--ignore-selector', '..invalid>>selector']);
  const rBad7 = await runCli(['--url', 'file:///tmp/test.html', '--locales', 'ja', '--locale-mode', 'storage']);
  const r404 = await runCli(['--url', `${customUrl}/does-not-exist`, '--viewports', '1280x800']);
  assert.equal(rBad1.code, 2, 'Dangling --url should exit 2');
  assert.equal(rBad2.code, 2, 'Invalid --fail-on should exit 2');
  assert.equal(rBad3.code, 2, 'Invalid --locale-mode should exit 2');
  assert.equal(rBad4.code, 2, 'Malformed --url should exit 2');
  assert.equal(rBad5.code, 2, 'Invalid --concurrency should exit 2');
  assert.equal(rBad6.code, 2, 'Malformed --ignore-selector should exit 2');
  assert.equal(rBad7.code, 2, 'file:// with --locale-mode storage should exit 2');
  assert.equal(r404.code, 1, 'HTTP 404 route must fail QA gate with exit 1');
  assert.match(r404.stdout, /HTTP_ERROR_STATUS/);
  console.log('   -> Matrix & CLI exit code assertions passed!');

  console.log('\nALL TESTS PASSED!');
} catch (error) {
  if (process.env.LOCALE_QA_TEST_ARTIFACTS) {
    await fs.cp(tmpRoot, process.env.LOCALE_QA_TEST_ARTIFACTS, { recursive: true });
  }
  throw error;
} finally {
  demoServer.close();
  customServer.close();
  await fs.rm(tmpRoot, { recursive: true, force: true });
}
