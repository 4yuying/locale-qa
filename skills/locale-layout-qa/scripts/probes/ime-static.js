import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';

const traverse = traverseModule.default ?? traverseModule;
const UNKNOWN = Symbol('unknown');
const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const EVENT_PROPS = new Map([
  ['onKeyDown', 'keydown'], ['onInput', 'input'], ['onChange', 'change'],
  ['onCompositionStart', 'compositionstart'], ['onCompositionEnd', 'compositionend']
]);
const EVENTS = new Set(EVENT_PROPS.values());
const SUBMIT_ACTIONS = new Set(['requestSubmit', 'submit', 'submitForm', 'submitMessage', 'sendMessage', 'sendChat']);
const DISMISS_ACTIONS = new Set(['closeModal', 'closeDialog', 'dismissModal', 'dismissDialog', 'onClose']);
const MODIFIERS = ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'];
const REWRITES = new Set(['slice', 'substring', 'substr', 'trim', 'trimStart', 'trimEnd', 'replace', 'replaceAll',
  'normalize', 'toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase']);
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password']);

const RULES = {
  IME_ENTER_SUBMIT: {
    message: 'Enter can reach a submit action while the keyboard event indicates active composition. Confirming a candidate may submit unfinished text.',
    recommendation: 'Verify the submit counter during candidate confirmation and a separate Enter after commit. Gate the submit action with the component’s composition state, or use normal form submission if it matches the interaction.',
    reproduction: 'Start composing Chinese, Japanese, or Korean text in the field. Press Enter to confirm a candidate, then press Enter again after composition. Compare the action counter at both steps.'
  },
  IME_ESCAPE_DISMISS: {
    message: 'Escape can reach a dismiss action while the keyboard event indicates active composition. Canceling a candidate may also close the interface.',
    recommendation: 'Keep the dismiss action available after composition. Verify the modal or action count when Escape cancels a candidate and when Escape is pressed again.',
    reproduction: 'Start a candidate in the dialog’s input, press Escape to cancel composition, and check that the dialog remains open. Press Escape again to confirm normal dismissal.'
  },
  IME_COMPOSING_VALUE_REWRITE: {
    message: 'This handler rewrites the editable value during composition. The transformation may alter unfinished text or move the caret.',
    recommendation: 'Keep the draft value as entered during composition and apply the intended transformation at the commit boundary. Verify the resulting text, selection, and focus.',
    reproduction: 'Compose text that the transformation would change or truncate. Inspect the intermediate draft and selection, commit the candidate, and check the final text.'
  }
};

function unwrap(nodePath) {
  while (nodePath?.node && (nodePath.isTSAsExpression() || nodePath.isTSSatisfiesExpression() ||
    nodePath.isTSNonNullExpression() || nodePath.isTSTypeAssertion())) {
    nodePath = nodePath.get('expression');
  }
  return nodePath;
}

function memberName(nodePath) {
  if (!nodePath?.isMemberExpression() && !nodePath?.isOptionalMemberExpression()) return undefined;
  const property = nodePath.get('property');
  if (!nodePath.node.computed && property.isIdentifier()) return property.node.name;
  if (nodePath.node.computed && property.isStringLiteral()) return property.node.value;
}

function bindingFor(nodePath) {
  nodePath = unwrap(nodePath);
  if (nodePath?.isIdentifier()) return nodePath.scope.getBinding(nodePath.node.name);
}

function handlerFor(expression) {
  expression = unwrap(expression);
  if (expression?.isArrowFunctionExpression() || expression?.isFunctionExpression()) return expression;
  const binding = bindingFor(expression);
  if (!binding?.constant) return undefined;
  if (binding.path.isFunctionDeclaration()) return binding.path;
  if (binding.path.isVariableDeclarator()) {
    const init = unwrap(binding.path.get('init'));
    if (init.isArrowFunctionExpression() || init.isFunctionExpression()) return init;
  }
}

function jsxAttribute(opening, name) {
  return opening.get('attributes').find((attribute) => attribute.isJSXAttribute() && attribute.node.name.name === name);
}

function jsxExpression(attribute) {
  const value = attribute?.get('value');
  return value?.isJSXExpressionContainer() ? unwrap(value.get('expression')) : value;
}

function jsxTextControl(opening) {
  const tag = opening.node.name.name;
  if (tag === 'textarea') return true;
  if (tag === 'input') {
    const type = jsxAttribute(opening, 'type');
    const value = jsxExpression(type);
    return !type || (value?.isStringLiteral() && TEXT_TYPES.has(value.node.value.toLowerCase()));
  }
  const editable = jsxAttribute(opening, 'contentEditable');
  const value = jsxExpression(editable);
  return Boolean(editable && (!value?.node || value.isBooleanLiteral({ value: true }) ||
    value.isStringLiteral({ value: 'true' }) || value.isStringLiteral({ value: 'plaintext-only' })));
}

function jsxTextContainer(opening) {
  if (jsxTextControl(opening)) return true;
  const tag = opening.node.name.name;
  const role = jsxExpression(jsxAttribute(opening, 'role'));
  if (tag !== 'form' && tag !== 'dialog' && !role?.isStringLiteral({ value: 'dialog' })) return false;
  function containsTextControl(element) {
    if (element.isJSXElement() && jsxTextControl(element.get('openingElement'))) return true;
    if (element.isJSXElement() || element.isJSXFragment()) {
      return element.get('children').some(containsTextControl);
    }
    return false;
  }
  return opening.parentPath.get('children').some(containsTextControl);
}

function nativeButton(receiver) {
  const binding = bindingFor(receiver);
  const init = binding?.constant && binding.path.isVariableDeclarator() ? binding.path.get('init') : receiver;
  if (!init.isCallExpression()) return false;
  const callee = init.get('callee');
  if (memberName(callee) === 'createElement') return init.get('arguments.0')?.isStringLiteral({ value: 'button' });
  const selector = init.get('arguments.0');
  return memberName(callee) === 'querySelector' && selector?.isStringLiteral() &&
    /^button(?:[.#][\w-]+)*$/i.test(selector.node.value);
}

function registrationsFor(ast) {
  const registrations = [];
  const unresolved = [];
  function register(event, expression, target, opening, source) {
    const handler = handlerFor(expression);
    if (handler) registrations.push({ event, handler, target, opening });
    else unresolved.push({ event, source: expression?.node ?? source });
  }

  traverse(ast, {
    JSXOpeningElement(opening) {
      if (!jsxTextContainer(opening)) return;
      for (const attribute of opening.get('attributes')) {
        if (!attribute.isJSXAttribute()) continue;
        const prop = attribute.node.name.name;
        const event = typeof prop === 'string' && EVENT_PROPS.get(prop.replace(/Capture$/, ''));
        if (event) register(event, jsxExpression(attribute), opening.node, opening, attribute.node);
      }
    },
    CallExpression(call) {
      const callee = call.get('callee');
      if (memberName(callee) !== 'addEventListener') return;
      const [event, handler] = call.get('arguments');
      if (!event?.isStringLiteral() || !EVENTS.has(event.node.value)) return;
      if (event.node.value === 'change') return;
      const receiver = callee.get('object');
      if (nativeButton(receiver)) return;
      // Reuse bindings to distinguish identically named receivers in different scopes.
      const target = bindingFor(receiver) ?? receiver.node;
      register(event.node.value, handler, target, undefined, call.node);
    }
  });
  return { registrations, unresolved };
}

function assignmentState(registration, active) {
  const body = registration.handler.get('body');
  const first = body.isBlockStatement() ? body.get('body.0') : body;
  const expression = first?.isExpressionStatement() ? first.get('expression') : first;
  if (!expression?.isAssignmentExpression({ operator: '=' }) ||
    !expression.get('right').isBooleanLiteral({ value: active })) return undefined;
  const left = expression.get('left');
  const reference = memberName(left) === 'current' ? left.get('object') : left;
  const binding = bindingFor(reference);
  if (binding) return { binding, ref: reference !== left, expression };
}

function reactHook(init, name) {
  if (!init?.isCallExpression()) return false;
  const callee = init.get('callee');
  const direct = bindingFor(callee)?.path;
  if (direct?.isImportSpecifier() && direct.node.imported.name === name &&
    direct.parentPath.node.source.value === 'react') return true;
  if (memberName(callee) !== name) return false;
  const react = bindingFor(callee.get('object'))?.path;
  return Boolean((react?.isImportDefaultSpecifier() || react?.isImportNamespaceSpecifier()) &&
    react.parentPath.node.source.value === 'react');
}

function trackedStates(registrations) {
  const states = new Map();
  const endings = registrations.filter((item) => item.event === 'compositionend');
  for (const start of registrations.filter((item) => item.event === 'compositionstart')) {
    const active = assignmentState(start, true);
    if (!active) continue;
    const end = endings.find((item) => item.target === start.target);
    const inactive = end && assignmentState(end, false);
    if (inactive?.binding !== active.binding || inactive.ref !== active.ref) continue;
    const { binding } = active;
    if (!binding.path.isVariableDeclarator()) continue;
    const init = unwrap(binding.path.get('init'));
    const assignments = new Set([active.expression.node, inactive.expression.node]);
    if (active.ref) {
      if (!reactHook(init, 'useRef') || !init.get('arguments.0')?.isBooleanLiteral({ value: false }) || !binding.constant) continue;
      const allWritesKnown = binding.referencePaths.every((ref) => {
        const member = ref.parentPath;
        if (memberName(member) !== 'current' || member.node.object !== ref.node) return false;
        const parent = member.parentPath;
        if (parent.isAssignmentExpression() && parent.node.left === member.node) return assignments.has(parent.node);
        return !parent.isUpdateExpression() && !parent.isUnaryExpression({ operator: 'delete' });
      });
      if (!allWritesKnown) continue;
    } else if (!init.isBooleanLiteral({ value: false }) || binding.kind === 'const' ||
      binding.constantViolations.some((violation) => !assignments.has(violation.node))) {
      continue;
    }
    if (!states.has(start.target)) states.set(start.target, []);
    states.get(start.target).push(active);
  }
  return states;
}

function eventMember(nodePath, binding, name) {
  if (!binding || memberName(nodePath) !== name) return false;
  const object = unwrap(nodePath.get('object'));
  return bindingFor(object) === binding ||
    (memberName(object) === 'nativeEvent' && bindingFor(object.get('object')) === binding);
}

function returnExpression(handler) {
  if (handler.node.async || handler.node.generator) return undefined;
  const body = handler.get('body');
  if (!body.isBlockStatement()) return body;
  const statements = body.get('body');
  if (statements.length === 1 && statements[0].isReturnStatement()) return statements[0].get('argument');
}

function readCondition(expression, context, depth = 0) {
  const expr = unwrap(expression);
  if (!expr?.node || depth >= 12) return UNKNOWN;
  const read = (next) => readCondition(next, context, depth + 1);
  if (expr.isStringLiteral() || expr.isBooleanLiteral()) return expr.node.value;
  if (eventMember(expr, context.event, 'isComposing')) {
    const wrapped = bindingFor(expr.get('object')) !== context.event;
    return wrapped === context.syntheticEvent ? true : UNKNOWN;
  }
  if (eventMember(expr, context.event, 'key')) return context.key;
  if (context.key && MODIFIERS.some((modifier) => eventMember(expr, context.event, modifier))) return false;
  if (context.states.some(({ binding, ref }) => ref
    ? memberName(expr) === 'current' && bindingFor(expr.get('object')) === binding
    : bindingFor(expr) === binding)) return true;
  const alias = bindingFor(expr);
  if (alias?.constant && alias.path.isVariableDeclarator() && alias.path.node.id === alias.identifier) {
    const init = alias.path.get('init');
    if (alias.path.getFunctionParent() === context.functionPath || init.isBooleanLiteral() || init.isStringLiteral()) {
      return read(init);
    }
  }
  if (expr.isUnaryExpression({ operator: '!' })) {
    const inner = read(expr.get('argument'));
    return inner === UNKNOWN ? UNKNOWN : !inner;
  }
  if (expr.isLogicalExpression() && ['&&', '||'].includes(expr.node.operator)) {
    const left = read(expr.get('left'));
    const right = read(expr.get('right'));
    if (expr.node.operator === '&&') {
      if ((left !== UNKNOWN && !left) || (right !== UNKNOWN && !right)) return false;
      if (left !== UNKNOWN && right !== UNKNOWN) return Boolean(right);
    } else {
      if ((left !== UNKNOWN && left) || (right !== UNKNOWN && right)) return true;
      if (left !== UNKNOWN && right !== UNKNOWN) return false;
    }
  }
  if (expr.isBinaryExpression() && ['===', '!==', '==', '!='].includes(expr.node.operator)) {
    const left = read(expr.get('left'));
    const right = read(expr.get('right'));
    if (left !== UNKNOWN && right !== UNKNOWN && typeof left === typeof right) {
      const equal = left === right;
      return expr.node.operator.startsWith('!') ? !equal : equal;
    }
  }
  if (expr.isCallExpression()) {
    const args = expr.get('arguments');
    const helper = handlerFor(expr.get('callee'));
    if (helper && helper.node.params.length === 0) {
      return readCondition(returnExpression(helper), { ...context, functionPath: helper }, depth + 1);
    }
    if (args.length === 1 && context.event) {
      const passesSameEvent = bindingFor(args[0]) === context.event;
      const passesNativeEvent = context.syntheticEvent && memberName(args[0]) === 'nativeEvent' &&
        bindingFor(args[0].get('object')) === context.event;
      const param = helper && bindingFor(helper.get('params.0'));
      if (param && (passesSameEvent || passesNativeEvent)) {
        return readCondition(returnExpression(helper), {
          ...context, event: param, functionPath: helper, syntheticEvent: context.syntheticEvent && passesSameEvent
        }, depth + 1);
      }
    }
  }
  return UNKNOWN;
}

function returnsFromHandler(statement) {
  if (statement?.isBlockStatement()) statement = statement.get('body').at(-1);
  return Boolean(statement?.isReturnStatement() || statement?.isThrowStatement());
}

function conditionsFor(action, handler) {
  const conditions = [];
  for (let current = action; current !== handler; current = current.parentPath) {
    const parent = current.parentPath;
    if (parent.isIfStatement() || parent.isConditionalExpression()) {
      if (current.key === 'consequent') conditions.push([parent.get('test'), true]);
      if (current.key === 'alternate') conditions.push([parent.get('test'), false]);
    }
    if (parent.isLogicalExpression() && current.key === 'right') {
      if (!['&&', '||'].includes(parent.node.operator)) return undefined;
      conditions.push([parent.get('left'), parent.node.operator === '&&']);
    }
    if (parent.isLoop() || parent.isTryStatement() || parent.isSwitchStatement()) return undefined;
    if (parent.isBlockStatement() && current.listKey === 'body') {
      for (const previous of parent.get('body').slice(0, current.key)) {
        if (returnsFromHandler(previous)) return undefined;
        if (previous.isIfStatement()) {
          if (returnsFromHandler(previous.get('consequent'))) conditions.push([previous.get('test'), false]);
          if (returnsFromHandler(previous.get('alternate'))) conditions.push([previous.get('test'), true]);
        }
      }
    }
  }
  return conditions;
}

function canReach(conditions, context) {
  let result = true;
  for (const [condition, expected] of conditions) {
    const actual = readCondition(condition, context);
    if (actual === UNKNOWN) result = UNKNOWN;
    else if (Boolean(actual) !== expected) return false;
  }
  return result;
}

function editedValue(expression, context) {
  const expr = unwrap(expression);
  if (memberName(expr) !== 'value') return false;
  const input = unwrap(expr.get('object'));
  return eventMember(input, context.event, 'target') || eventMember(input, context.event, 'currentTarget') ||
    (!context.opening && bindingFor(input) === context.target);
}

function valueSource(expression, context, depth = 0) {
  const expr = unwrap(expression);
  if (!expr?.node || depth >= 10) return undefined;
  const read = (next) => valueSource(next, context, depth + 1);
  if (editedValue(expr, context)) return 'input';
  const alias = bindingFor(expr);
  if (alias && alias === context.argumentBinding) return context.argumentValue;
  if (alias?.constant && alias.path.isVariableDeclarator() && alias.path.node.id === alias.identifier) {
    return read(alias.path.get('init'));
  }
  if (!expr.isCallExpression()) return undefined;
  const callee = expr.get('callee');
  const method = memberName(callee);
  const args = expr.get('arguments');
  if (method) {
    const object = callee.get('object');
    if (method === 'from' && object.isIdentifier({ name: 'Array' }) && !bindingFor(object) && args.length === 1) {
      return read(args[0]);
    }
    if (method === 'join' && args.length === 1 && args[0].isStringLiteral({ value: '' })) return read(object);
    if (REWRITES.has(method)) {
      const source = read(object);
      if (!source || source === UNKNOWN) return source;
      if (['slice', 'substring', 'substr'].includes(method) &&
        (args.length === 0 || (args.length === 1 && args[0].isNumericLiteral({ value: 0 })))) return source;
      return 'transformed';
    }
    if (read(object)) return UNKNOWN;
  }
  const helper = handlerFor(callee);
  const argumentValues = args.map(read);
  if (helper && args.length === 1) {
    const argumentBinding = bindingFor(helper.get('params.0'));
    const [argumentValue] = argumentValues;
    if (argumentBinding && argumentValue) {
      const returned = valueSource(returnExpression(helper), { ...context, argumentBinding, argumentValue }, depth + 1);
      return returned ?? UNKNOWN;
    }
  }
  if (argumentValues.some(Boolean)) return UNKNOWN;
}

function controlledSetter(opening) {
  if (!opening || !jsxTextControl(opening)) return undefined;
  const value = bindingFor(jsxExpression(jsxAttribute(opening, 'value')));
  if (!value?.path.isVariableDeclarator()) return undefined;
  const ids = value.path.get('id');
  if (!ids.isArrayPattern() || ids.node.elements[0] !== value.identifier || !reactHook(value.path.get('init'), 'useState')) return undefined;
  const setter = bindingFor(ids.get('elements.1'));
  if (setter?.constant) return setter;
}

function analyze(ast, code, file) {
  const issues = new Map();
  const inconclusive = new Map();
  const { registrations, unresolved } = registrationsFor(ast);
  const tracked = trackedStates(registrations);
  function sourceDetails(node) {
    return {
      line: node.loc.start.line, column: node.loc.start.column + 1,
      snippet: code.slice(node.start, node.end).slice(0, 240)
    };
  }
  for (const { handler, event, target, opening } of registrations) {
    if (event.startsWith('composition')) continue;
    const context = {
      event: bindingFor(handler.get('params.0')), states: tracked.get(target) ?? [], target, opening,
      functionPath: handler, syntheticEvent: Boolean(opening)
    };
    const keyboard = event === 'keydown';
    const setter = keyboard ? undefined : controlledSetter(opening);

    function inspect(action, rule, key, unresolvedValue = false) {
      const id = `${rule}:${action.node.start}`;
      const conditions = conditionsFor(action, handler);
      if (conditions && key && canReach(conditions, { ...context, key: '__other_key__' }) !== false) return;
      const matches = conditions ? canReach(conditions, { ...context, key }) : UNKNOWN;
      if (matches === false) return;
      const source = { event, ...(key ? { key } : {}), ...sourceDetails(action.node) };
      if (matches === UNKNOWN || unresolvedValue) {
        inconclusive.set(id, { code: rule, ...source,
          reason: unresolvedValue
            ? 'The transformation could not be established. Verify the intermediate and committed values with a runtime scenario.'
            : 'The effect of a condition or control-flow path could not be established. Verify this action with a runtime scenario.' });
        return;
      }
      issues.set(id, {
        probe: 'ime', code: rule, severity: 'warning', evidenceMode: 'static', outcome: 'needs-review',
        confidence: 'potential-risk', file, ...source, ...RULES[rule]
      });
    }

    function inspectValue(action, source) {
      const value = valueSource(source, context);
      if (value === 'transformed' || value === UNKNOWN) {
        inspect(action, 'IME_COMPOSING_VALUE_REWRITE', undefined, value === UNKNOWN);
      }
    }

    handler.traverse({
      Function(inner) { inner.skip(); },
      AssignmentExpression(assignment) {
        if (!keyboard && !opening && assignment.node.operator === '=' && editedValue(assignment.get('left'), context)) {
          inspectValue(assignment, assignment.get('right'));
        }
      },
      CallExpression(call) {
        const callee = call.get('callee');
        const name = callee.isIdentifier() ? callee.node.name : memberName(callee);
        if (!keyboard) {
          if (setter && bindingFor(callee) === setter) inspectValue(call, call.get('arguments.0'));
          return;
        }
        if (SUBMIT_ACTIONS.has(name)) inspect(call, 'IME_ENTER_SUBMIT', 'Enter');
        if (DISMISS_ACTIONS.has(name) || (name === 'close' && callee.isMemberExpression() &&
          ['dialog', 'modal'].includes(callee.get('object').node.name))) inspect(call, 'IME_ESCAPE_DISMISS', 'Escape');
      }
    });
  }
  const handlersInspected = registrations.filter(({ event }) => !event.startsWith('composition')).length;
  const uncertainActions = [...inconclusive].filter(([id]) => !issues.has(id)).map(([, review]) => review);
  const reviews = [
    ...uncertainActions,
    ...unresolved.map(({ event, source }) => ({ event, ...sourceDetails(source),
      reason: 'The registered handler could not be resolved within this file. Verify it with a runtime scenario.' }))
  ];
  return { issues: [...issues.values()], handlersInspected, uncertainActions: uncertainActions.length,
    unresolvedHandlers: unresolved.length, reviews };
}

export async function runImeStatic({ files }) {
  const results = [];
  const issues = [];
  for (const sourcePath of files) {
    const file = path.relative(process.cwd(), sourcePath) || sourcePath;
    const result = { id: file, mode: 'static', file, environment: { analyzer: 'Babel AST' } };
    const extension = path.extname(file).toLowerCase();
    if (!SOURCE_EXTENSIONS.has(extension)) {
      results.push({ ...result, outcome: 'unsupported', reason: 'Static IME checks support JS, JSX, TS and TSX source files.' });
      continue;
    }
    try {
      const code = await readFile(sourcePath, 'utf8');
      const typescript = ['.ts', '.tsx', '.mts', '.cts'].includes(extension);
      const plugins = typescript ? ['typescript'] : [];
      if (!typescript || extension === '.tsx') plugins.push('jsx');
      const ast = parse(code, { sourceType: 'unambiguous', plugins });
      const scan = analyze(ast, code, file);
      const needsReview = scan.issues.length > 0 || scan.reviews.length > 0;
      issues.push(...scan.issues);
      results.push({
        ...result,
        outcome: needsReview ? 'needs-review' : scan.handlersInspected ? 'passed' : 'skipped',
        handlersInspected: scan.handlersInspected,
        findingCount: scan.issues.length,
        inconclusiveCount: scan.uncertainActions,
        unresolvedHandlers: scan.unresolvedHandlers,
        reviews: scan.reviews,
        reason: needsReview
          ? 'Use a configured browser scenario to verify the reported or unresolved handler paths.'
          : scan.handlersInspected ? 'No supported risk pattern was found.' : 'No supported handler was found.'
      });
    } catch (error) {
      results.push({ ...result, outcome: 'execution-error', reason: error.message });
    }
  }
  return { results, issues };
}
