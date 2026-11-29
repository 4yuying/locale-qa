import { setTimeout as delay } from 'node:timers/promises';

async function withTimeout(action, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      action,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Browser interaction exceeded ${timeoutMs}ms.`)), timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Run by Playwright in the audited document. Retain the original node during a
// session so the harness cannot accidentally repair a component replacement.
function installRecorder({ selector, counterSelector, visibilitySelector }) {
  const inputTypes = new Set(['text', 'search', 'tel', 'url']);
  const eventTypes = ['focusin', 'focusout', 'compositionstart', 'compositionupdate',
    'compositionend', 'beforeinput', 'input', 'keydown', 'keyup', 'submit'];
  const nodeIds = new WeakMap();
  const composing = new WeakSet();
  const events = [];
  let nextNodeId = 0;
  let sequence = 0;
  let droppedEvents = 0;
  let iteration = 0;
  let phase = 'initial';
  let original;
  let session;

  function unique(css) {
    const matches = document.querySelectorAll(css);
    if (matches.length > 1) throw new Error(`Selector "${css}" matches ${matches.length} elements. Use a unique selector.`);
    return matches[0] ?? null;
  }

  function isTextControl(node) {
    return node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && inputTypes.has(node.type));
  }

  function isVisible(node) {
    if (!node) return false;
    const { width, height } = node.getBoundingClientRect();
    return width > 0 && height > 0 && getComputedStyle(node).visibility === 'visible';
  }

  function controlState(node) {
    if (!node) return null;
    if (!nodeIds.has(node)) nodeIds.set(node, ++nextNodeId);
    const state = {
      node: nodeIds.get(node),
      focused: node === document.activeElement,
      replaced: node !== original
    };
    if (isTextControl(node)) {
      state.value = node.value;
      state.selection = {
        start: node.selectionStart,
        end: node.selectionEnd,
        direction: node.selectionDirection
      };
    }
    return state;
  }

  function capture(event) {
    const target = event.target;
    const activeInput = document.querySelector(selector);
    if (event.type === 'submit') {
      if (target !== activeInput?.form && target !== original?.form) return;
    } else if (target !== activeInput && target !== original && target !== session?.target) {
      return;
    }
    if (event.type === 'compositionstart') composing.add(target);
    if (event.type === 'compositionend') composing.delete(target);
    sequence += 1;
    if (sequence > 256) {
      droppedEvents += 1;
      return;
    }
    events.push({
      sequence, iteration, phase,
      type: event.type,
      key: event.key ?? null,
      data: event.data ?? null,
      inputType: event.inputType ?? null,
      isComposing: event.isComposing ?? null,
      compositionActive: composing.has(target),
      isTrusted: event.isTrusted,
      input: controlState(event.type === 'submit' ? activeInput : target)
    });
  }

  function observe() {
    const input = controlState(unique(selector));
    const observations = { input, value: input?.value ?? null, focused: input?.focused ?? false };
    if (counterSelector) {
      const counter = unique(counterSelector);
      const text = counter?.textContent.trim() ?? '';
      if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) {
        throw new Error(`Counter "${counterSelector}" must show a nonnegative integer.`);
      }
      observations.actionCount = Number(text);
    }
    if (visibilitySelector) {
      const element = unique(visibilitySelector);
      observations.visibilityTargetPresent = Boolean(element);
      observations.visible = isVisible(element);
    }
    return observations;
  }

  function activeControl() {
    const node = unique(selector);
    return isTextControl(node) && node === document.activeElement && isVisible(node) &&
      !node.matches(':disabled') && !node.readOnly ? node : null;
  }

  function compositionEvent(target, type, data) {
    return target.dispatchEvent(new CompositionEvent(type, {
      data, bubbles: true, composed: true, cancelable: type === 'compositionstart'
    }));
  }

  function compositionInput(target, type, data) {
    target.dispatchEvent(new InputEvent(type, {
      data, inputType: 'insertCompositionText', isComposing: true, bubbles: true, composed: true
    }));
  }

  function keyEvent(target, type, key, isComposing) {
    target.dispatchEvent(new KeyboardEvent(type, {
      key, code: key, isComposing, bubbles: true, composed: true, cancelable: true
    }));
  }

  function setValue(target, value, selection) {
    const prototype = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(target, value);
    target.setSelectionRange(selection.start, selection.end, selection.direction);
  }

  return {
    start() {
      original = unique(selector);
      if (!isTextControl(original)) {
        return { unsupported: 'Expected a top-level text, search, telephone, or URL input or textarea. Password fields and custom editors are unsupported.' };
      }
      for (const type of eventTypes) document.addEventListener(type, capture, true);
      const initial = observe();
      original.focus();
      if (!activeControl()) throw new Error(`Input "${selector}" could not take focus as an editable text control.`);
      return { initial };
    },

    setStage(number, name) {
      iteration = number;
      phase = name;
    },

    canType() {
      return Boolean(activeControl());
    },

    beginComposition(text, key) {
      const target = activeControl();
      session = null;
      if (!target) return { reason: 'The configured input lost focus or became unavailable before composition.' };
      const baseline = controlState(target);
      session = { target, baseline, key, keySent: false, draft: null, updated: false };
      if (!compositionEvent(target, 'compositionstart', '')) {
        return { reason: 'The application canceled compositionstart before the synthetic update.' };
      }
      if (activeControl() !== target) return { reason: 'The input lost focus or was replaced during compositionstart.' };

      // Input Events Level 2 describes update → beforeinput → edit → input.
      compositionEvent(target, 'compositionupdate', text);
      if (activeControl() !== target) return { reason: 'The input lost focus or was replaced during compositionupdate.' };
      compositionInput(target, 'beforeinput', text);
      if (activeControl() !== target) return { reason: 'The input lost focus or was replaced during beforeinput.' };
      const { value, selection } = baseline;
      const draft = value.slice(0, selection.start) + text + value.slice(selection.end);
      const caret = selection.start + text.length;
      setValue(target, draft, { start: caret, end: caret, direction: 'none' });
      session.draft = controlState(target);
      session.updated = true;
      compositionInput(target, 'input', text);

      if (!key) return {};
      if (activeControl() !== target) return { reason: `The input lost focus or was replaced before the composing ${key} key.` };
      keyEvent(target, 'keydown', key, true);
      session.keySent = true;
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        if (activeControl() !== target) return { reason: `The composing ${key} keyup could not reach the original focused input.` };
        keyEvent(target, 'keyup', key, true);
      }
      return {};
    },

    endComposition(text) {
      if (!session) return {};
      const { target, baseline, key, keySent, draft, updated } = session;
      session = null;
      if (!target.isConnected) return { detached: true };
      // Escape cancels our own edit, provided the app has left that edit and
      // its original focused node intact. Preserve application changes.
      if (key === 'Escape' && keySent && activeControl() === target && target.value === draft.value &&
        target.selectionStart === draft.selection.start && target.selectionEnd === draft.selection.end &&
        target.selectionDirection === draft.selection.direction) {
        setValue(target, baseline.value, baseline.selection);
      }
      compositionEvent(target, 'compositionend', updated && key !== 'Escape' ? text : '');
      if (keySent && (key === 'Enter' || key === 'Escape')) {
        if (activeControl() !== target) return { keyupMissed: true };
        // UI Events shows a non-composing keyup after the key that ends composition.
        keyEvent(target, 'keyup', key, false);
      }
      return {};
    },

    observe,

    drain() {
      return { events: events.splice(0), droppedEvents };
    },

    stop() {
      for (const type of eventTypes) document.removeEventListener(type, capture, true);
    }
  };
}

export async function runImeScenario(page, scenario) {
  const { id, type, selector, text, compositionKey, normalKey, expect,
    counterSelector, visibilitySelector, repeat = 1, settleMs = 0, timeoutMs = 3000 } = scenario;
  const result = { id, mode: 'synthetic', expected: expect, actual: [], events: [], notes: [] };
  let recorder;
  let needsReview = false;
  let phase = 'initial';
  const pageErrors = [];
  const onPageError = (error) => {
    if (pageErrors.length < 5) pageErrors.push({ phase, message: error.message });
  };

  function evaluate(fn, argument) {
    return withTimeout(recorder.evaluate(fn, argument), timeoutMs);
  }

  async function drainEvents() {
    const evidence = await evaluate((handle) => handle.drain());
    result.events.push(...evidence.events);
    result.droppedEvents = evidence.droppedEvents;
  }

  async function stage(iteration, name) {
    phase = name;
    await evaluate((handle, args) => handle.setStage(...args), [iteration, name]);
  }

  async function checkpoint(iteration) {
    if (settleMs) await delay(settleMs);
    await drainEvents();
    const observations = await evaluate((handle) => handle.observe());
    const phaseExpectations = expect[phase];
    const expected = Array.isArray(phaseExpectations) ? phaseExpectations[iteration - 1] : phaseExpectations;
    const mismatches = Object.entries(expected ?? {}).flatMap(([property, value]) =>
      value === observations[property] ? [] : [{ property, expected: value, observed: observations[property] }]
    );
    result.actual.push({ iteration, phase, expected: expected ?? null, observations, mismatches });
  }

  function note(iteration, message, incomplete = false) {
    result.notes.push({ iteration, phase, message });
    needsReview ||= incomplete;
  }

  page.on('pageerror', onPageError);
  try {
    await page.waitForFunction((css) => document.querySelector(css) !== null, selector, { timeout: timeoutMs });
    recorder = await withTimeout(page.evaluateHandle(installRecorder, { selector, counterSelector, visibilitySelector }), timeoutMs);
    const start = await evaluate((handle) => handle.start());
    if (start.unsupported) {
      result.outcome = 'unsupported';
      result.reason = start.unsupported;
      return result;
    }
    result.initial = start.initial;

    for (let iteration = 1; iteration <= repeat; iteration += 1) {
      if (type === 'compose') {
        await stage(iteration, 'duringComposition');
        const begin = await evaluate((handle, args) => handle.beginComposition(...args), [text, compositionKey]);
        if (begin.reason) note(iteration, begin.reason, true);
        await checkpoint(iteration);

        await stage(iteration, 'afterComposition');
        const end = await evaluate((handle, value) => handle.endComposition(value), text);
        if (end.detached) {
          const phaseExpectation = expect.afterComposition;
          const expected = Array.isArray(phaseExpectation) ? phaseExpectation[iteration - 1] : phaseExpectation;
          note(iteration, 'The original input detached before compositionend. The harness preserved the replacement and observed its text and focus.',
            expected?.actionCount !== undefined || expected?.visible !== undefined || Boolean(compositionKey));
        }
        if (end.keyupMissed) note(iteration, 'The terminal keyup could not reach the original focused input.', true);
        await checkpoint(iteration);
      } else {
        await stage(iteration, 'afterTyping');
        if (await evaluate((handle) => handle.canType())) {
          await withTimeout(page.keyboard.type(text), timeoutMs);
        } else {
          note(iteration, 'The configured input was unavailable for ordinary typing.', true);
        }
        await checkpoint(iteration);
      }

      if (normalKey) {
        await stage(iteration, 'afterNormalAction');
        if (await evaluate((handle) => handle.canType())) {
          await withTimeout(page.keyboard.press(normalKey), timeoutMs);
        } else {
          note(iteration, `The configured input was unavailable for ordinary ${normalKey}.`, true);
        }
        await checkpoint(iteration);
      }
    }

    if (visibilitySelector && !result.initial.visibilityTargetPresent &&
      !result.actual.some((row) => row.observations.visibilityTargetPresent)) {
      note(null, `The visibility selector "${visibilitySelector}" never matched an element.`, true);
    }
    const failed = result.actual.some((row) => row.mismatches.length > 0);
    result.outcome = failed ? 'failed' : needsReview ? 'needs-review' : 'passed';
  } catch (error) {
    result.outcome = 'execution-error';
    result.reason = `Unable to complete ${phase}: ${error.message}`;
  } finally {
    if (recorder) {
      // A navigation or browser error may destroy the recorder. Previously
      // drained checkpoints still carry their evidence.
      await drainEvents().catch(() => {});
      await evaluate((handle) => handle.stop()).catch(() => {});
      await withTimeout(recorder.dispose(), timeoutMs).catch(() => {});
    }
    page.off('pageerror', onPageError);
    if (pageErrors.length) {
      result.pageErrors = pageErrors;
      if (result.outcome === 'passed' || result.outcome === 'needs-review') {
        result.outcome = 'execution-error';
        result.reason = `The page threw during ${pageErrors[0].phase}: ${pageErrors[0].message}`;
      }
    }
  }
  return result;
}
