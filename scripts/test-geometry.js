/**
 * Geometry precision set. Each element's expected verdict is fixed in EXPECTED
 * below, from the layout it was written to show. The detector never sees it.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { runQA } from './run-qa.js';

const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Geometry</title><style>
  body { font: 16px/1.4 sans-serif; margin: 16px; width: 360px; }
  .gap { margin: 12px 0; }
</style></head><body>
  <!-- Defects -->
  <div id="inline-clip" class="gap" style="width:80px;overflow:hidden;white-space:nowrap"><span>Einstellungen verwalten</span></div>
  <div id="inline-ellipsis" class="gap" style="width:70px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"><span>Kontoeinstellungen</span></div>
  <div id="inline-spill" class="gap" style="width:60px;white-space:nowrap"><strong>Zahlungsinformationen</strong></div>
  <div id="inline-height-clip" class="gap" style="width:200px;height:22px;overflow:hidden"><em>Bitte bestätigen Sie Ihre E-Mail-Adresse, bevor Sie fortfahren</em></div>

  <!-- Legitimate layouts -->
  <ul id="nav" class="gap" style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0">
    <li><a href="#">Startseite</a></li><li><a href="#">Produkte und Dienstleistungen</a></li><li><a href="#">Kontakt</a></li>
  </ul>
  <p id="links" class="gap"><a href="#">Allgemeine Geschäftsbedingungen</a> <a href="#">Datenschutzerklärung</a></p>
  <div id="clamp" class="gap" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;width:200px"><span>Ein sehr langer Produkttitel, der absichtlich nach zwei Zeilen abgeschnitten wird, damit alle Karten gleich hoch bleiben</span></div>
  <div id="chips" class="gap" style="width:200px;overflow-x:auto;white-space:nowrap"><span>Erster Filter</span> <span>Zweiter Filter</span> <span>Dritter Filter</span></div>
  <div id="hidden-wrapper" hidden style="width:40px;white-space:nowrap"><span>Ausgeblendeter langer Text</span></div>
  <div id="sr-wrapper" class="gap" style="position:relative"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Nur für Screenreader bestimmter Text</span><span>Sichtbar</span></div>
  <button id="cart" class="gap" style="position:relative;padding:4px 10px">Warenkorb<span id="cart-badge" style="position:absolute;top:-8px;right:-10px;background:#b91c1c;color:#fff;border-radius:8px;padding:0 4px;font-size:10px">12</span></button>
  <button id="bell" class="gap" style="position:relative;width:40px;height:40px">!<span style="position:absolute;top:-6px;right:-6px;background:#b91c1c;color:#fff;border-radius:9px;padding:0 5px;font-size:11px">3</span></button>
  <div id="fits" class="gap" style="width:max-content;overflow:hidden;white-space:nowrap"><span>Passt genau</span></div>
</body></html>`;

const EXPECTED = {
  defects: {
    '#inline-clip': ['HORIZONTAL_OVERFLOW'],
    '#inline-ellipsis': ['TEXT_TRUNCATED'],
    '#inline-spill': ['HORIZONTAL_OVERFLOW'],
    '#inline-height-clip': ['VERTICAL_OVERFLOW']
  },
  legitimate: ['#nav', '#links', '#clamp', '#chips', '#hidden-wrapper', '#sr-wrapper', '#cart', '#cart-badge', '#bell', '#fits']
};

const touches = (issue, id) => issue.selector === id || issue.selector.split(/ <-> | > /).includes(id) ||
  issue.selector.startsWith(`${id} `);

test('geometry detects clipped inline-wrapped labels without flagging intentional layouts', async (t) => {
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/`;

  for (const viewports of ['1280x800', '390x844']) {
    const report = await runQA({ url, viewports, checks: 'locale', locale: 'de', waitMs: 0 });
    assert.equal(report.localeCoverage.status === 'execution_error', false, JSON.stringify(report.executionErrors));
    const geometry = report.issues.filter(({ probe }) => probe === 'geometry');

    const missed = [];
    for (const [id, codes] of Object.entries(EXPECTED.defects)) {
      for (const code of codes) {
        if (!geometry.some((issue) => issue.code === code && touches(issue, id))) missed.push(`${id} ${code}`);
      }
    }
    const falsePositives = geometry.filter((issue) => EXPECTED.legitimate.some((id) => touches(issue, id)));

    assert.deepEqual(missed, [], `${viewports}: missed defects`);
    assert.deepEqual(falsePositives.map(({ code, selector }) => `${code} ${selector}`), [], `${viewports}: false positives`);
  }
});
