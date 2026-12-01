/**
 * Layout health precision set. Each element's expected verdict is fixed in
 * EXPECTED below, from the layout it was written to show. The detector never sees it.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { test } from 'node:test';
import { runQA } from './run-qa.js';

// Minimal solid-color PNG so image tests need no binary fixtures.
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x3b)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

const SVG_NO_SIZE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')}`;

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Layout</title><style>
  * { box-sizing: border-box; }
  body { font: 16px/1.4 sans-serif; margin: 0; padding: 80px 16px 16px; }
  .gap { margin: 16px 0; }
  .mono { font: 20px/1.2 monospace; margin: 0; }
  #site-header { position: fixed; top: 0; left: 0; right: 0; height: 64px; background: #fff; border-bottom: 1px solid #ccc; z-index: 10; }
</style></head><body>
  <div id="site-header"><span>Brand</span></div>
  <button id="hero-cta" style="position:absolute;top:20px;left:120px">Start free trial</button>

  <!-- Defects -->
  <div id="wide-banner" class="gap" style="width:600px;background:#eef"><p id="banner-copy">Fixed-width promo banner</p></div>
  <p id="long-url" class="gap">https://example.com/an/extremely/long/unbreakable/path/that/never/wraps/anywhere</p>

  <button id="icon-label" class="gap" style="position:relative;width:160px;padding:8px;text-align:left;white-space:nowrap;overflow:visible">Einstellungen speichern<img id="icon-abs" src="/photo-1x1.png" alt="" style="position:absolute;right:8px;top:6px;width:24px;height:24px"></button>
  <div class="gap" style="display:flex;align-items:center"><img id="touch-icon" src="/photo-1x1.png" alt="" style="width:32px;height:32px"><span id="touch-text">Profile</span></div>

  <h2 id="orphan-title" class="mono" style="width:240px">Manage our settings now</h2>
  <h3 id="orphan-cjk" style="width:160px;font-size:16px;line-height:1.4;margin:16px 0">繁體中文標題換行測試案例</h3>

  <header id="nav-header" class="gap"><nav><ul id="main-nav" style="display:flex;flex-wrap:wrap;gap:12px;width:300px;list-style:none;margin:0;padding:0">
    <li><a href="#">Products</a></li><li><a href="#">Solutions</a></li><li><a href="#">Pricing</a></li>
    <li><a href="#">Customers</a></li><li><a href="#">Resources</a></li><li><a href="#">Contact</a></li>
  </ul></nav></header>

  <div class="gap" style="display:flex;width:300px"><div id="crushed" style="min-width:0;overflow-wrap:anywhere">Settings</div><div style="flex:0 0 292px">Sidebar content that takes all the room</div></div>

  <img id="broken-img" class="gap" src="/missing.png" alt="Team photo" width="120" height="80" style="display:block">
  <img id="stretched" class="gap" src="/photo-2x1.png" alt="Stretched" style="display:block;width:100px;height:100px">

  <div id="clip-card" class="gap" style="height:50px;overflow:hidden;width:240px"><p style="margin:0;line-height:20px">Line one of the card text that keeps going and going until it wraps onto a third line.</p></div>

  <div class="gap" style="background:#111;padding:8px"><p id="dark-on-dark" style="margin:0;color:#1a1a1a">Dark mode text nobody can read</p></div>

  <!-- Legitimate layouts -->
  <div id="scroll-table" class="gap" style="overflow-x:auto"><table style="width:800px"><tr><td>Wide table in a scroll container</td></tr></table></div>
  <div id="hero" class="gap" style="position:relative;width:300px;height:160px"><img src="/photo-2x1.png" alt="" style="width:300px;height:160px;object-fit:cover;display:block"><h2 id="hero-caption" style="position:absolute;left:16px;bottom:8px;margin:0;color:#fff">Summer sale</h2></div>
  <div id="avatar" class="gap" style="position:relative;width:48px;height:48px"><img src="/photo-1x1.png" alt="" style="width:48px;height:48px"><span id="avatar-badge" style="position:absolute;top:-6px;right:-6px;background:#b91c1c;color:#fff;border-radius:9px;padding:0 5px;font-size:11px">3</span></div>
  <div class="gap" style="display:flex;gap:8px;align-items:center"><img id="spaced-icon" src="/photo-1x1.png" alt="" style="width:32px;height:32px"><span id="spaced-text">Account</span></div>
  <h2 id="balanced-title" class="mono" style="width:240px">Manage your workspace settings</h2>
  <h2 id="two-line-break" class="mono" style="width:240px">Welcome back<br>Clark</h2>
  <nav id="side-nav" class="gap"><ul style="list-style:none;margin:0;padding:0"><li><a href="#">Dashboard</a></li><li><a href="#">Reports</a></li><li><a href="#">Settings</a></li></ul></nav>
  <footer><nav id="footer-nav"><ul style="display:flex;flex-wrap:wrap;gap:12px;width:200px;list-style:none;margin:0;padding:0"><li><a href="#">Privacy</a></li><li><a href="#">Terms</a></li><li><a href="#">Cookies</a></li><li><a href="#">Imprint</a></li></ul></nav></footer>
  <section><header><ul id="section-tags" style="display:flex;flex-wrap:wrap;gap:12px;width:200px;list-style:none;margin:0;padding:0"><li><a href="#">Alpha</a></li><li><a href="#">Bravo</a></li><li><a href="#">Charlie</a></li><li><a href="#">Delta</a></li></ul></header></section>
  <details open><summary>Resources</summary><nav><ul id="resource-links" style="display:flex;flex-wrap:wrap;gap:12px;width:200px;list-style:none;margin:0;padding:0"><li><a href="#">Guide</a></li><li><a href="#">Examples</a></li><li><a href="#">Reference</a></li><li><a href="#">Changelog</a></li></ul></nav></details>
  <span id="ok-badge" class="gap" style="display:inline-block;width:24px">OK</span>
  <img id="covered-img" class="gap" src="/photo-2x1.png" alt="Cover" style="display:block;width:100px;height:100px;object-fit:cover">
  <img id="right-ratio" class="gap" src="/photo-2x1.png" alt="Right" style="display:block;width:100px;height:50px">
  <img id="svg-no-size" class="gap" src="${SVG_NO_SIZE}" alt="" style="display:block;width:40px;height:40px">
  <img id="tracking-pixel" src="/missing-pixel.gif" alt="" width="1" height="1">
  <div id="ellipsis-card" class="gap" style="height:40px;overflow:hidden;width:240px;text-overflow:ellipsis"><p style="margin:0;line-height:20px">Ellipsis container text that keeps going and going until it wraps a lot.</p></div>
  <div id="carousel" class="gap" style="display:flex;overflow:hidden;width:240px"><div style="flex:0 0 240px">Slide one</div><div style="flex:0 0 240px">Slide two</div></div>
  <div class="gap" style="background:#111;padding:8px"><p id="light-on-dark" style="margin:0;color:#f8fafc">Readable dark mode text</p></div>
  <div class="gap" style="background:linear-gradient(#000,#000);padding:8px"><p id="on-gradient" style="margin:0;color:#111">Text on a gradient is not judged</p></div>
  <button id="visible-cta" class="gap">Contact sales</button>
  <div style="text-align:right"><button id="submit-end" style="width:56px">Send</button></div>
  <button id="chat-fab" style="position:fixed;right:16px;bottom:16px;width:56px;height:56px;border-radius:28px;z-index:20">Chat</button>
</body></html>`;

const EXPECTED = {
  defects: {
    '#wide-banner': ['HORIZONTAL_SCROLL_CULPRIT'],
    '#long-url': ['HORIZONTAL_SCROLL_CULPRIT'],
    '#hero-cta': ['INTERACTIVE_OCCLUDED'],
    '#submit-end': ['INTERACTIVE_OCCLUDED'],
    '#icon-label': ['TEXT_IMAGE_COLLISION'],
    '#touch-text': ['TEXT_IMAGE_COLLISION'],
    '#orphan-title': ['ORPHAN_WRAP'],
    '#orphan-cjk': ['ORPHAN_WRAP'],
    '#main-nav': ['NAV_UNINTENDED_WRAP'],
    '#crushed': ['CRUSHED_ELEMENT'],
    '#broken-img': ['BROKEN_IMAGE'],
    '#stretched': ['IMAGE_ASPECT_DISTORTION'],
    '#clip-card': ['SILENT_CLIPPING'],
    '#dark-on-dark': ['INVISIBLE_TEXT']
  },
  severities: {
    '#icon-label TEXT_IMAGE_COLLISION': 'critical',
    '#touch-text TEXT_IMAGE_COLLISION': 'warning'
  },
  legitimate: [
    '#banner-copy', '#scroll-table', '#hero', '#hero-caption', '#avatar', '#avatar-badge', '#spaced-icon', '#spaced-text',
    '#balanced-title', '#two-line-break', '#side-nav', '#footer-nav', '#section-tags', '#resource-links','#ok-badge', '#covered-img', '#right-ratio',
    '#svg-no-size', '#tracking-pixel', '#ellipsis-card', '#carousel', '#light-on-dark', '#on-gradient', '#visible-cta', '#chat-fab'
  ]
};

const touches = (issue, id) => issue.selector === id || issue.selector.split(/ <-> | > | \(/).includes(id) ||
  issue.selector.startsWith(`${id} `);

async function serve(t) {
  const images = { '/photo-1x1.png': png(10, 10), '/photo-2x1.png': png(20, 10) };
  const server = http.createServer((request, response) => {
    if (images[request.url]) {
      response.setHeader('Content-Type', 'image/png');
      response.end(images[request.url]);
    } else if (request.url === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(PAGE);
    } else {
      response.statusCode = 404;
      response.end('Not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/`;
}

test('layout probe catches each new rule without flagging intentional layouts', async (t) => {
  const url = await serve(t);
  const report = await runQA({ url, viewports: '390x844', checks: 'locale', locale: 'en', waitMs: 0 });
  assert.equal(report.localeCoverage.status === 'execution_error', false, JSON.stringify(report.executionErrors));
  assert.ok(['passed', 'failed'].includes(report.localeCoverage.runs[0].probes.layout), 'layout probe must run');
  const layout = report.issues.filter(({ probe }) => probe === 'layout');

  const missed = [];
  for (const [id, codes] of Object.entries(EXPECTED.defects)) {
    for (const code of codes) {
      if (!layout.some((issue) => issue.code === code && touches(issue, id))) missed.push(`${id} ${code}`);
    }
  }
  for (const [key, severity] of Object.entries(EXPECTED.severities)) {
    const [id, code] = key.split(' ');
    const issue = layout.find((item) => item.code === code && touches(item, id));
    assert.equal(issue?.severity, severity, `${key} severity`);
  }
  const falsePositives = layout.filter((issue) => EXPECTED.legitimate.some((id) => touches(issue, id)));

  assert.deepEqual(missed, [], `missed defects; got ${layout.map(({ code, selector }) => `${code} ${selector}`).join('; ')}`);
  assert.deepEqual(falsePositives.map(({ code, selector }) => `${code} ${selector}`), [], 'false positives');

  const occludedBy = Object.fromEntries(layout.filter(({ code }) => code === 'INTERACTIVE_OCCLUDED')
    .flatMap(({ occludedElements, occludedBy: by }) => occludedElements.map((selector) => [selector, by])));
  assert.equal(occludedBy['#hero-cta'], '#site-header', 'occlusion names the covering fixed header');
  assert.equal(occludedBy['#submit-end'], '#chat-fab', 'controls below the fold are checked after scrolling to them');
  const culprit = layout.find(({ code, selector }) => code === 'HORIZONTAL_SCROLL_CULPRIT' && selector === '#wide-banner');
  assert.ok(culprit.pixelBudget.excessPx > 200, 'culprit reports how far it extends past the viewport');
});

test('layout probe stays quiet at desktop width and honours --ignore-code and --ignore-selector', async (t) => {
  const url = await serve(t);
  const desktop = await runQA({ url, viewports: '1280x800', checks: 'locale', locale: 'en', waitMs: 0 });
  const codes = new Set(desktop.issues.filter(({ probe }) => probe === 'layout').map(({ code }) => code));
  assert.ok(!codes.has('HORIZONTAL_SCROLL_CULPRIT'), 'no page overflow at 1280px');

  const ignored = await runQA({
    url, viewports: '390x844', checks: 'locale', locale: 'en', waitMs: 0,
    ignoreCodes: 'INTERACTIVE_OCCLUDED,BROKEN_IMAGE', ignoreSelector: '#wide-banner, #long-url'
  });
  const layout = ignored.issues.filter(({ probe }) => probe === 'layout');
  assert.ok(!layout.some(({ code }) => ['INTERACTIVE_OCCLUDED', 'BROKEN_IMAGE'].includes(code)), '--ignore-code suppresses layout codes');
  assert.ok(!layout.some(({ selector }) => selector.includes('#wide-banner') || selector.includes('#long-url')), '--ignore-selector excludes layout candidates');
});
