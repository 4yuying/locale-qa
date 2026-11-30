import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Screenshots are opt-in. Mask form values and explicitly private regions.
export function screenshotOptions(page, timeout = 30000) {
  return {
    timeout,
    mask: page.frames().map((frame) => frame.locator('input,textarea,select,[contenteditable],[data-private]'))
  };
}

export function formatBrowserError(error) {
  const firstLine = String(error?.message ?? error).split('\n')[0].trim();
  if (/ERR_CONNECTION_REFUSED/i.test(firstLine)) {
    return `${firstLine} Check that the target server is running (for the built-in demo, run "npm run serve:demo" in another terminal).`;
  }
  if (/ERR_NAME_NOT_RESOLVED/i.test(firstLine)) {
    return `${firstLine} Check that the target hostname is reachable from this machine.`;
  }
  return firstLine;
}

export function describePageError(error) {
  const rawName = typeof error?.name === 'string' ? error.name.trim() : '';
  const name = rawName || 'Error';
  const rawMessage = formatBrowserError(error);
  const prefixed = rawName && !rawMessage.startsWith(`${rawName}:`) ? `${rawName}: ${rawMessage}` : rawMessage;
  const message = prefixed.slice(0, 500);
  const stackLines = typeof error?.stack === 'string' ? error.stack.split('\n') : [];
  const firstFrame = stackLines.find((line) => /^\s*at\s+/.test(line))?.trim() ?? null;
  const location = firstFrame ? firstFrame.slice(0, 300) : null;
  return { name, message, ...(location ? { location } : {}) };
}

export async function bounded(operation, label, timeout = 30000) {
  const timer = new AbortController();
  try {
    return await Promise.race([
      operation,
      delay(timeout, undefined, { signal: timer.signal }).then(() => {
        throw new Error(`${label} exceeded ${timeout} ms.`);
      })
    ]);
  } finally {
    timer.abort();
  }
}

function clampDocumentClip(rect, docBounds, padding = 24) {
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const docX = rect.x + docBounds.scrollX;
  const docY = rect.y + docBounds.scrollY;
  const x = Math.max(0, Math.floor(docX - padding));
  const y = Math.max(0, Math.floor(docY - padding));
  const maxRight = Math.min(docBounds.width, Math.ceil(docX + rect.width + padding));
  const maxBottom = Math.min(docBounds.height, Math.ceil(docY + rect.height + padding));
  const width = Math.max(1, maxRight - x);
  const height = Math.max(1, maxBottom - y);
  if (x >= docBounds.width || y >= docBounds.height) return null;
  return { x, y, width, height, docX, docY };
}

export async function captureDefectCrop(page, issue, viewport, cropDir, localIndex, runId, imageOptions = screenshotOptions(page)) {
  const docBounds = await page.evaluate(() => ({
    width: Math.max(document.documentElement.scrollWidth, window.innerWidth),
    height: Math.max(document.documentElement.scrollHeight, window.innerHeight),
    scrollX: window.scrollX,
    scrollY: window.scrollY
  }));

  const clipInfo = clampDocumentClip(issue.rect, docBounds, 24);
  if (!clipInfo) return null;

  const safeLocale = (issue.locale || 'auto').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safeLocale}_${viewport.label}_${String(localIndex).padStart(3, '0')}_${issue.code.toLowerCase()}-${runId}.png`;
  const fullPath = path.join(cropDir, fileName);

  await page.evaluate(({ item, docX, docY }) => {
    const prev = document.getElementById('__llqa_crop_box');
    if (prev) prev.remove();
    const box = document.createElement('div');
    box.id = '__llqa_crop_box';
    Object.assign(box.style, {
      position: 'absolute',
      left: `${docX}px`,
      top: `${docY}px`,
      width: `${Math.max(item.rect.width, 8)}px`,
      height: `${Math.max(item.rect.height, 8)}px`,
      outline: item.severity === 'critical' ? '2px solid #ef4444' : '2px dashed #f59e0b',
      backgroundColor: item.severity === 'critical' ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)',
      pointerEvents: 'none',
      zIndex: '2147483647',
      boxSizing: 'border-box'
    });
    document.body.appendChild(box);
  }, { item: issue, docX: clipInfo.docX, docY: clipInfo.docY });

  try {
    await page.screenshot({
      ...imageOptions,
      path: fullPath,
      fullPage: true,
      clip: { x: clipInfo.x, y: clipInfo.y, width: clipInfo.width, height: clipInfo.height }
    });
  } finally {
    await page.evaluate(() => {
      const prev = document.getElementById('__llqa_crop_box');
      if (prev) prev.remove();
    });
  }
  return fullPath;
}

export async function annotateIssuesOnPage(page, issues) {
  await page.evaluate((items) => {
    for (const item of items) {
      if (!item.rect || item.rect.width <= 0 || item.rect.height <= 0) continue;
      const color = item.severity === 'critical' ? '#ef4444' : '#f59e0b';
      const box = document.createElement('div');
      box.className = '__llqa_overlay';
      box.style.position = 'absolute';
      box.style.left = `${item.rect.x + window.scrollX}px`;
      box.style.top = `${item.rect.y + window.scrollY}px`;
      box.style.width = `${Math.max(item.rect.width, 12)}px`;
      box.style.height = `${Math.max(item.rect.height, 12)}px`;
      box.style.outline = item.severity === 'critical' ? `2px solid ${color}` : `2px dashed ${color}`;
      box.style.outlineOffset = '1px';
      box.style.background = item.severity === 'critical' ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)';
      box.style.zIndex = '2147483647';
      box.style.pointerEvents = 'none';
      box.style.boxSizing = 'border-box';
      box.title = `${item.code}: ${item.message}`;

      const tag = document.createElement('span');
      tag.textContent = item.code;
      Object.assign(tag.style, {
        position: 'absolute',
        top: '-15px',
        right: '-2px',
        padding: '1px 5px',
        fontSize: '10px',
        lineHeight: '12px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontWeight: '700',
        color: '#ffffff',
        background: color,
        borderRadius: '3px',
        whiteSpace: 'nowrap'
      });
      box.appendChild(tag);
      document.body.appendChild(box);
    }
  }, issues);
}
