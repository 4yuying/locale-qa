import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runImeStatic } from './probes/ime-static.js';

async function scan(t, files) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'locale-layout-qa-ime-static-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const paths = await Promise.all(Object.entries(files).map(async ([name, code]) => {
    const file = path.join(directory, name);
    if (code !== null) await writeFile(file, code);
    return file;
  }));
  return runImeStatic({ files: paths });
}

test('finds explicit native Enter submission, Escape dismissal, and value rewrites', async (t) => {
  const { results, issues } = await scan(t, { 'unsafe.js': `
const input = document.querySelector('#input');
function submitShortcut(event) {
  if (event.key !== 'Enter') return;
  document.forms[0].requestSubmit();
}
input.addEventListener('keydown', submitShortcut);
input.addEventListener('keydown', event => event.key === 'Escape' && closeDialog());
input.addEventListener('input', event => {
  const draft = event.currentTarget.value;
  input.value = limitText(draft);
});
function limitText(text) { return Array.from(text).slice(0, 5).join(''); }` });

  assert.equal(results[0].mode, 'static');
  assert.equal(results[0].outcome, 'needs-review');
  assert.equal(results[0].handlersInspected, 3);
  assert.equal(results[0].findingCount, 3);
  assert.deepEqual(issues.map((issue) => issue.code), ['IME_ENTER_SUBMIT', 'IME_ESCAPE_DISMISS', 'IME_COMPOSING_VALUE_REWRITE']);
  assert.deepEqual(issues.map((issue) => issue.line), [5, 8, 11]);
  assert.equal(issues[0].column, 3);
  assert.match(issues[0].snippet, /requestSubmit/);
  for (const issue of issues) {
    assert.equal(issue.evidenceMode, 'static');
    assert.equal(issue.outcome, 'needs-review');
    assert.equal(issue.confidence, 'potential-risk');
    assert.equal(issue.severity, 'warning');
    assert.match(issue.file, /unsafe\.js$/);
    assert.ok(issue.recommendation && issue.reproduction);
  }
});

test('detects TSX key handlers and transformations of a connected controlled value', async (t) => {
  const { results, issues } = await scan(t, { 'editor.tsx': `
import { useState as useValue } from 'react';
function Editor() {
  const [draft, setDraft] = useValue('');
  return <div role="dialog" onKeyDownCapture={e => { if (e.key === 'Escape') closeModal(); }}>
    <textarea value={draft} onKeyDown={e => e.key === 'Enter' ? sendMessage() : null}
      onChange={event => setDraft((event.target as HTMLTextAreaElement).value.slice(0, 8))} />
  </div>;
}` });

  assert.equal(results[0].outcome, 'needs-review');
  assert.deepEqual(issues.map((issue) => issue.code), ['IME_ESCAPE_DISMISS', 'IME_ENTER_SUBMIT', 'IME_COMPOSING_VALUE_REWRITE']);
});

test('recognizes event guards, local shared helpers, and same-target composition state', async (t) => {
  const { results, issues } = await scan(t, {
    'safe.js': `
const input = document.querySelector('#input');
function isComposing(e) { return e.isComposing; }
let active = false;
input.addEventListener('compositionstart', () => { active = true; });
input.addEventListener('compositionend', () => { active = false; });
input.addEventListener('keydown', event => {
  if (event.isComposing || event.key !== 'Enter') return;
  sendMessage();
});
input.addEventListener('keydown', event => {
  if (active) return;
  if (event.key === 'Escape') closeDialog();
});
input.addEventListener('input', e => {
  if (!isComposing(e)) input.value = input.value.trim();
});`,
    'safe.tsx': `
import React, { useState } from 'react';
const acceptsKey = (event: KeyboardEvent) => !event.isComposing;
function Editor() {
  const composing = React.useRef(false);
  const [value, setValue] = useState('');
  return <textarea value={value}
    onKeyDown={e => { if (e.key === 'Enter' && acceptsKey(e.nativeEvent)) sendMessage(); }}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={() => { composing.current = false; }}
    onChange={e => {
      if (composing.current) { setValue(e.target.value); return; }
      setValue(e.target.value.slice(0, 8));
    }}
  />;
}`
  });

  assert.deepEqual(issues, []);
  assert.deepEqual(results.map((result) => result.outcome), ['passed', 'passed']);
  assert.deepEqual(results.map((result) => result.handlersInspected), [3, 2]);
});

test('a composition read only protects actions on a branch it actually blocks', async (t) => {
  const { issues } = await scan(t, { 'later.js': `
const input = document.querySelector('#input');
input.addEventListener('keydown', e => {
  if (e.isComposing) logCandidate();
  if (e.key === 'Enter') sendMessage();
  if (e.key === 'Escape' && !e.isComposing) closeDialog();
});` });

  assert.deepEqual(issues.map((issue) => issue.code), ['IME_ENTER_SUBMIT']);
});

test('checks the guard binding at the call site instead of trusting its name', async (t) => {
  const { issues } = await scan(t, { 'shadowed.js': `
const input = document.querySelector('#input');
const isComposing = event => event.isComposing;
input.addEventListener('keydown', event => {
  const isComposing = () => false;
  if (isComposing(event)) return;
  if (event.key === 'Enter' && !event.shiftKey) sendMessage();
});` });

  assert.deepEqual(issues.map((issue) => issue.code), ['IME_ENTER_SUBMIT']);
});

test('leaves external guards and ambiguous JSX event properties for review', async (t) => {
  const { results, issues } = await scan(t, { 'uncertain.jsx': `
import { shouldHandle } from './keyboard';
const first = <input onKeyDown={event => {
  if (!shouldHandle(event)) return;
  if (event.key === 'Enter') submitForm();
}} />;
const second = <input onKeyDown={event => {
  if (event.isComposing) return;
  if (event.key === 'Enter') submitForm();
}} />;
const input = document.querySelector('#input');
input.addEventListener('input', event => { input.value = format(event.target.value); });` });

  assert.deepEqual(issues, []);
  assert.equal(results[0].outcome, 'needs-review');
  assert.equal(results[0].inconclusiveCount, 3);
  assert.equal(results[0].reviews.at(-1).code, 'IME_COMPOSING_VALUE_REWRITE');
  assert.match(results[0].reviews.at(-1).snippet, /format/);
});

test('does not infer issues from permitted search, plain input updates, or unrelated key actions', async (t) => {
  const { results, issues } = await scan(t, { 'other.jsx': `
import { useState } from 'react';
function Search() {
  const [value, setValue] = useState('');
  return <><input value={value} onChange={e => {
    setValue(e.target.value.slice(0));
    search(e.target.value.trim());
  }} /><button onKeyDown={e => { if (e.key === 'Enter') submitForm(); }}>Submit</button></>;
}
const button = document.querySelector('button.submit');
button.addEventListener('keydown', event => {
  if (event.key === 'Enter') submitForm();
});
window.addEventListener('keydown', event => {
  if (event.key === 'Enter') activateCanvas();
  if (event.key === 'Escape') clearOutline();
});` });

  assert.deepEqual(issues, []);
  assert.equal(results[0].outcome, 'passed');
  assert.equal(results[0].handlersInspected, 2);
});

test('exposes skipped, unresolved, unsupported, and execution error coverage', async (t) => {
  const { results, issues } = await scan(t, {
    'none.js': 'export const x = 1;',
    'unknown-handler.jsx': 'import keydown from "./handler"; export default <input onKeyDown={keydown} />;',
    'page.html': '<input>',
    'missing.js': null,
    'invalid.js': 'function ( { '
  });

  assert.deepEqual(issues, []);
  assert.deepEqual(results.map((result) => result.outcome), [
    'skipped', 'needs-review', 'unsupported', 'execution-error', 'execution-error'
  ]);
  assert.equal(results[1].unresolvedHandlers, 1);
  assert.ok(results.every((result) => result.reason));
});
