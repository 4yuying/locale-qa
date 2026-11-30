const chatFaulty = document.getElementById('chat-faulty');
const chatCorrected = document.getElementById('chat-corrected');
const escapeFaulty = document.getElementById('escape-faulty');
const escapeCorrected = document.getElementById('escape-corrected');
const transformFaulty = document.getElementById('transform-faulty');
const transformCorrected = document.getElementById('transform-corrected');
const searchLive = document.getElementById('search-live');
const searchDelayed = document.getElementById('search-delayed');
const traceRegion = document.querySelector('.trace');
const showText = document.getElementById('show-text');
const eventRows = document.getElementById('event-rows');
const scenario = document.getElementById('scenario');
const recordingStatus = document.getElementById('recording-status');
const manualOutcome = document.getElementById('manual-outcome');
const downloadTrace = document.getElementById('download-trace');

function counterFor(field) {
  return field.dataset.counter ? document.getElementById(field.dataset.counter) : null;
}

function recordAction(field, action) {
  const counter = counterFor(field);
  counter.textContent = Number(counter.textContent) + 1;
  field.dispatchEvent(new CustomEvent('ime-demo-action', { bubbles: true, detail: action }));
}

function sendMessage(field) {
  recordAction(field, 'send message');
}

chatFaulty.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendMessage(event.currentTarget);
  }
});

chatCorrected.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendMessage(event.currentTarget);
  }
});

for (const field of [chatFaulty, chatCorrected]) {
  document.getElementById(`${field.id}-send`).addEventListener('click', () => sendMessage(field));
}

function closeDialog(field) {
  field.closest('[role="dialog"]').hidden = true;
  recordAction(field, 'close panel');
  document.getElementById(`${field.id}-open`).focus();
}

escapeFaulty.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeDialog(event.currentTarget);
});

escapeCorrected.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Escape') closeDialog(event.currentTarget);
});

for (const field of [escapeFaulty, escapeCorrected]) {
  document.getElementById(`${field.id}-open`).addEventListener('click', () => {
    field.closest('[role="dialog"]').hidden = false;
    field.focus();
  });
}

function limitText(value) {
  return Array.from(value).slice(0, 3).join('');
}

transformFaulty.addEventListener('input', (event) => {
  const before = event.target.value;
  event.target.value = limitText(event.target.value);
  if (event.target.value !== before) recordLimit(event.target);
});

function recordLimit(field) {
  field.dispatchEvent(new CustomEvent('ime-demo-action', { bubbles: true, detail: 'limit applied' }));
}

function limitCommittedText(field) {
  const limited = limitText(field.value);
  if (limited === field.value) return;
  field.value = limited;
  recordLimit(field);
}

transformCorrected.addEventListener('input', (event) => {
  if (event.isComposing) return;
  limitCommittedText(event.currentTarget);
});

transformCorrected.addEventListener('compositionend', (event) => {
  limitCommittedText(event.currentTarget);
});

let lastCommittedQuery = '';
function searchCommittedValue(field) {
  if (field.value === lastCommittedQuery) return;
  lastCommittedQuery = field.value;
  recordAction(field, 'search');
}

searchLive.addEventListener('input', (event) => recordAction(event.currentTarget, 'search'));
searchDelayed.addEventListener('input', (event) => {
  if (!event.isComposing) searchCommittedValue(event.currentTarget);
});
searchDelayed.addEventListener('compositionend', (event) => searchCommittedValue(event.currentTarget));

function replaceCommittedInput(field) {
  if (Number(counterFor(field).textContent) > 0) return;
  const wasFocused = field === document.activeElement;
  const { selectionStart, selectionEnd, selectionDirection } = field;
  const replacement = field.cloneNode();
  replacement.value = field.value;
  field.replaceWith(replacement);
  if (wasFocused) replacement.focus({ preventScroll: true });
  replacement.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  recordAction(replacement, 'replace input');
}

document.addEventListener('input', (event) => {
  if (event.target.id === 'replace-safe' && !event.isComposing) replaceCommittedInput(event.target);
});
document.addEventListener('compositionend', (event) => {
  if (event.target.id === 'replace-safe') replaceCommittedInput(event.target);
});

const events = [];
const composingFields = new Set();
const traceLimit = 120;
let run = null;
let sequence = 0;
let renderPending = false;

function renderTrace() {
  const rows = [];
  for (const event of events) {
    const row = document.createElement('tr');
    const cells = [event.sequence, event.field, event.type, event.key, event.composing,
      event.trusted, event.value, event.actionCount];
    for (const value of cells) {
      const cell = document.createElement('td');
      cell.textContent = value ?? '—';
      row.append(cell);
    }
    rows.push(row);
  }
  if (rows.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 8;
    cell.textContent = 'No events yet.';
    row.append(cell);
    rows.push(row);
  }
  eventRows.replaceChildren(...rows);
  traceRegion.scrollTop = traceRegion.scrollHeight;
}

function recordEvent(event) {
  const field = event.target;
  if (!field.matches?.('[data-ime-fixture]') || (run && run.fixture !== field.id)) return;

  if (event.type === 'compositionstart') composingFields.add(field.id);
  if (event.type === 'compositionend') composingFields.delete(field.id);

  const mask = !showText.checked;
  const count = counterFor(field);
  const printableKey = event.key && Array.from(event.key).length === 1;
  events.push({
    sequence: ++sequence,
    field: field.id,
    type: event.type === 'ime-demo-action' ? event.detail : event.type,
    key: mask && printableKey ? 'masked' : event.key || null,
    composing: event.isComposing ?? composingFields.has(field.id),
    trusted: event.isTrusted,
    inputType: event.inputType || null,
    imeProcessedKey: event instanceof KeyboardEvent && event.keyCode === 229,
    value: mask ? `${Array.from(field.value).length} code points` : field.value,
    actionCount: count ? Number(count.textContent) : null,
    focused: field === document.activeElement,
    selection: [field.selectionStart, field.selectionEnd]
  });
  if (events.length > traceLimit) events.shift();

  if (!renderPending) {
    renderPending = true;
    requestAnimationFrame(() => {
      renderTrace();
      renderPending = false;
    });
  }
}

const eventTypes = ['focusin', 'focusout', 'keydown', 'keyup', 'compositionstart', 'compositionupdate',
  'compositionend', 'beforeinput', 'input', 'ime-demo-action'];
for (const type of eventTypes) document.addEventListener(type, recordEvent, true);

function clearTrace() {
  events.length = 0;
  sequence = 0;
  renderTrace();
}

document.getElementById('clear-trace').addEventListener('click', clearTrace);
showText.addEventListener('change', () => {
  if (!showText.checked) clearTrace();
});

function startRun(mode, environment = null) {
  const field = document.getElementById(scenario.value);
  const dialog = field.closest('[role="dialog"]');
  if (dialog) dialog.hidden = false;
  const counter = counterFor(field);
  if (counter) counter.textContent = '0';
  field.value = '';
  if (field === searchDelayed) lastCommittedQuery = '';

  clearTrace();
  composingFields.clear();
  run = { mode, fixture: field.id, environment, startedAt: new Date().toISOString() };
  manualOutcome.value = 'inconclusive';
  manualOutcome.disabled = mode !== 'native';
  downloadTrace.disabled = mode !== 'native';
  field.focus();
  return field;
}

document.getElementById('manual-setup').addEventListener('submit', (event) => {
  event.preventDefault();
  const environment = {
    os: document.getElementById('os').value.trim(),
    browser: document.getElementById('browser').value.trim(),
    inputMethod: document.getElementById('input-method').value.trim()
  };
  if (Object.values(environment).some((value) => value === '')) {
    recordingStatus.textContent = 'Enter the operating system, browser, and input method to start.';
    return;
  }
  startRun('native', environment);
  recordingStatus.textContent = `Manual run recording: ${scenario.selectedOptions[0].textContent}.`;
});

function dispatchCompositionEvent(field, type, data) {
  field.dispatchEvent(new CompositionEvent(type, { bubbles: true, composed: true, data }));
}

function dispatchKey(field, type, key, isComposing) {
  field.dispatchEvent(new KeyboardEvent(type, { bubbles: true, composed: true, cancelable: true, key, isComposing }));
}

document.getElementById('run-synthetic').addEventListener('click', () => {
  const field = startRun('synthetic');
  const text = '日本語入力';
  const key = field.id.startsWith('chat-') ? 'Enter' : field.id.startsWith('escape-') ? 'Escape' : null;
  const input = { bubbles: true, composed: true, data: text, inputType: 'insertCompositionText', isComposing: true };

  dispatchCompositionEvent(field, 'compositionstart', '');
  dispatchCompositionEvent(field, 'compositionupdate', text);
  field.dispatchEvent(new InputEvent('beforeinput', input));
  field.value = text;
  field.dispatchEvent(new InputEvent('input', input));
  if (key) dispatchKey(field, 'keydown', key, true);
  if (key === 'Escape' && document.activeElement === field) field.value = '';
  dispatchCompositionEvent(field, 'compositionend', key === 'Escape' ? '' : text);
  if (key) dispatchKey(field, 'keyup', key, false);
  if (key === 'Enter') {
    dispatchKey(field, 'keydown', key, false);
    dispatchKey(field, 'keyup', key, false);
  }

  recordingStatus.textContent = `Synthetic sample recorded: ${scenario.selectedOptions[0].textContent}.`;
  document.getElementById('recorder-title').scrollIntoView({ block: 'start' });
});

downloadTrace.addEventListener('click', () => {
  if (run?.mode !== 'native') return;
  const trace = {
    ...run,
    verification: 'self-reported manual run',
    outcome: manualOutcome.value,
    textIncluded: showText.checked,
    events
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(trace, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `ime-doctor-${run.fixture}-manual.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
