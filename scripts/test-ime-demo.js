import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { startDemoServer } from './serve-demo.js';

test('IME demo labels synthetic input and exports a masked local trace with manual metadata', async () => {
  const { server, url } = await startDemoServer(0);
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const externalRequests = [];
    page.on('request', (request) => {
      if (new URL(request.url()).origin !== url) externalRequests.push(request.url());
    });
    await page.goto(`${url}/ime.html`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);

    await page.getByRole('button', { name: 'Run synthetic sample' }).click();
    assert.match(await page.locator('#recording-status').textContent(), /Synthetic sample recorded/);
    const start = page.getByRole('row').filter({ hasText: 'compositionstart' });
    assert.equal(await start.locator('td').nth(5).textContent(), 'false');
    assert.equal(await page.locator('#chat-corrected-count').textContent(), '1');
    assert.equal(await page.getByRole('button', { name: 'Download local trace' }).isDisabled(), true);

    // Exercise the manual recorder UI with automation. This is not a native IME run.
    const environment = { os: 'Test OS', browser: 'Playwright Chromium', inputMethod: 'Recorder fixture' };
    await page.locator('#os').fill(environment.os);
    await page.locator('#browser').fill(environment.browser);
    await page.locator('#input-method').fill(environment.inputMethod);
    await page.getByRole('button', { name: 'Start manual run' }).click();
    const showText = page.getByRole('checkbox', { name: /Include text/ });
    assert.equal(await showText.isChecked(), false);
    await showText.check();
    const message = page.locator('#chat-corrected');
    await message.fill('Sample text');
    await page.getByRole('cell', { name: 'Sample text', exact: true }).waitFor();
    await showText.uncheck();
    await message.pressSequentially(' draft');
    await message.press('Enter');
    await page.getByLabel('Manual outcome').selectOption('passed');

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download local trace' }).click();
    const download = await downloading;
    assert.equal(download.suggestedFilename(), 'ime-doctor-chat-corrected-manual.json');
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const trace = JSON.parse(Buffer.concat(chunks));
    assert.equal(trace.fixture, 'chat-corrected');
    assert.deepEqual(trace.environment, environment);
    assert.equal(trace.verification, 'self-reported manual run');
    assert.equal(trace.outcome, 'passed');
    assert.equal(trace.textIncluded, false);
    assert.ok(trace.events.some((event) => event.key === 'masked'));
    assert.ok(trace.events.some((event) => event.type === 'send message' && event.actionCount === 1));
    assert.ok(trace.events.every((event) => /^\d+ code points$/.test(event.value)));
    assert.deepEqual(externalRequests, []);
  } finally {
    await browser?.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
