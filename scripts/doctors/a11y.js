import { bounded } from '../evidence.js';

const AX_PROPERTIES = new Set(['name', 'description', 'role', 'state', 'ignored']);
const AX_STATES = new Set([
  'busy', 'checked', 'disabled', 'editable', 'expanded', 'focusable', 'focused', 'hidden',
  'invalid', 'modal', 'multiline', 'multiselectable', 'pressed', 'readonly', 'required', 'selected'
]);
const AX_RELATIONS = new Set(['describedby', 'errormessage', 'labelledby']);

export class UnsupportedAccessibilityError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsupportedAccessibilityError';
    this.code = 'AX_UNSUPPORTED';
  }
}

function readState(node) {
  const state = { describedby: [], errormessage: [], labelledby: [] };
  for (const { name, value } of node.properties ?? []) {
    if (AX_RELATIONS.has(name)) {
      state[name] = (value.relatedNodes ?? []).map((related) => related.idref).filter(Boolean);
    }
    if (!AX_STATES.has(name)) continue;
    // Chromium can expose ARIA booleans as tokens. Keep semantic tokens, such
    // as an invalid value of "grammar" or a partially checked state of "mixed".
    const computed = value.value;
    if (computed === 'true' || computed === 'false') {
      state[name] = computed === 'true';
    } else if (['boolean', 'string', 'number'].includes(typeof computed)) {
      state[name] = computed;
    }
  }
  return state;
}

export async function readAccessibility(page, selector, property, timeout = 10000) {
  if (!AX_PROPERTIES.has(property)) {
    throw new Error(`Unsupported accessibility property "${property}".`);
  }
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    throw new UnsupportedAccessibilityError('Computed accessibility evidence requires Chromium CDP.');
  }
  const session = await bounded(page.context().newCDPSession(page), 'Accessibility CDP session', timeout);
  try {
    return await bounded((async () => {
      const { root } = await session.send('DOM.getDocument', { depth: 0 });
      const { nodeIds } = await session.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
      if (nodeIds.length !== 1) {
        throw new Error(`Accessibility selector "${selector}" matched ${nodeIds.length} elements. Expected one in the main document.`);
      }
      const { node: dom } = await session.send('DOM.describeNode', { nodeId: nodeIds[0] });
      const { nodes } = await session.send('Accessibility.getPartialAXTree', {
        backendNodeId: dom.backendNodeId,
        fetchRelatives: false
      });
      const node = nodes.find(({ backendDOMNodeId }) => backendDOMNodeId === dom.backendNodeId);
      if (!node) throw new Error(`Chromium returned no accessibility node for "${selector}".`);
      if (property === 'ignored') return node.ignored;
      if (property === 'state') return readState(node);
      return node.ignored ? null : node[property]?.value ?? '';
    })(), 'Accessibility query', timeout);
  } catch (error) {
    if (/Accessibility\.getPartialAXTree.*(?:not found|not supported|wasn't found)/i.test(error.message)) {
      throw new UnsupportedAccessibilityError('Computed accessibility evidence is unavailable on this Chromium connection.');
    }
    throw error;
  } finally {
    await session.detach().catch(() => {});
  }
}
