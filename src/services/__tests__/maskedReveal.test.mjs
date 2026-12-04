import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { t } from '../../i18n/index.js';

const source = readFileSync(new URL('../maskedRevealService.js', import.meta.url), 'utf8');
const { createMaskedRevealController } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
);

function fixture(hover = true) {
  let time = 0;
  const changes = [];
  const controller = createMaskedRevealController({
    now: () => time,
    canHover: () => hover,
    onChange: value => changes.push(value)
  });
  const event = (type = 'touch', extra = {}) => ({
    pointerType: type, pointerId: 1, isPrimary: true,
    clientX: 10, clientY: 10, buttons: 0, ...extra
  });
  const advance = (amount = 50) => { time += amount; };
  const tap = (extra = {}) => {
    controller.pointerDown(event('touch', extra));
    advance();
    controller.pointerUp(event('touch', extra));
    advance();
  };
  return { controller, changes, event, advance, tap };
}

test('only hover-capable mouse and hovering pen reveal, with deduplicated changes', () => {
  const { controller, changes, event } = fixture();
  assert.equal(controller.revealed, false);
  controller.pointerEnter(event());
  controller.pointerEnter(event('pen', { buttons: 1 }));
  assert.equal(controller.revealed, false);
  controller.pointerEnter(event('mouse'));
  controller.pointerEnter(event('mouse'));
  controller.pointerLeave(event('mouse'));
  controller.pointerEnter(event('pen'));
  controller.hide();
  controller.hide();
  assert.deepEqual(changes, [true, false, true, false]);
  const noHover = fixture(false);
  noHover.controller.pointerEnter(noHover.event('mouse'));
  assert.equal(noHover.controller.revealed, false);
});

test('single touch stays hidden; each nearby, quick double tap toggles', () => {
  const { controller, changes, tap } = fixture();
  tap();
  assert.equal(controller.revealed, false);
  controller.pointerLeave({ pointerType: 'touch' });
  tap();
  assert.equal(controller.revealed, true);
  tap();
  assert.equal(controller.revealed, true);
  tap();
  assert.deepEqual(changes, [true, false]);
});

test('long press, scroll, cancelled and multiple touches cannot complete a double tap', () => {
  for (const gesture of ['long', 'move', 'cancel', 'multiple', 'release-far']) {
    const { controller, tap, event, advance } = fixture();
    tap();
    controller.pointerDown(event());
    if (gesture === 'long') advance(301);
    if (gesture === 'move') {
      controller.pointerMove(event('touch', { clientX: 40 }));
      controller.pointerMove(event());
    }
    if (gesture === 'cancel') controller.cancelGesture();
    if (gesture === 'multiple') {
      controller.pointerDown(event('touch', { pointerId: 2, isPrimary: false }));
    }
    controller.pointerUp(event('touch', gesture === 'release-far' ? { clientY: 60 } : {}));
    assert.equal(controller.revealed, false, gesture);
    tap();
    assert.equal(controller.revealed, false, `${gesture}: invalid tap was discarded`);
  }
});

test('late and spatially unrelated taps do not pair', () => {
  const { controller, tap, advance } = fixture();
  tap();
  advance(351);
  tap();
  assert.equal(controller.revealed, false);
  tap({ clientX: 80 });
  assert.equal(controller.revealed, false);
  tap({ clientX: 80 });
  assert.equal(controller.revealed, true);
});

test('touch-generated hover is ignored, including explicitly marked synthetic events', () => {
  const { controller, event, tap, advance } = fixture();
  tap();
  controller.pointerEnter(event('mouse'));
  assert.equal(controller.revealed, false);
  advance(1001);
  controller.pointerEnter(event('mouse', { sourceCapabilities: { firesTouchEvents: true } }));
  assert.equal(controller.revealed, false);
  controller.pointerEnter(event('mouse'));
  assert.equal(controller.revealed, true);
});

test('reset, group exit and explicit toggle discard unfinished gestures', () => {
  for (const reset of ['hide', 'pointerLeave', 'toggle']) {
    const { controller, tap, event, changes } = fixture();
    tap();
    if (reset === 'pointerLeave') controller.pointerLeave(event('mouse'));
    else controller[reset]();
    tap();
    assert.equal(controller.revealed, reset === 'toggle');
    if (reset === 'toggle') assert.deepEqual(changes, [true]);
  }
});

test('touches on the explicit reveal control do not also count as double taps', () => {
  const { controller, event, tap } = fixture();
  tap();
  controller.pointerDown(event(), false);
  controller.pointerUp(event());
  controller.toggle();
  tap();
  assert.equal(controller.revealed, true);
});

test('forwarded touch timestamps preserve double taps and reject historical long presses', () => {
  for (const duration of [50, 400]) {
    const { controller, event, advance } = fixture();
    advance(2000);
    controller.pointerDown(event('touch', { timeStamp: 10 }));
    controller.pointerUp(event('touch', { timeStamp: 10 + duration }));
    controller.pointerDown(event('touch', { timeStamp: 100 + duration }));
    controller.pointerUp(event('touch', { timeStamp: 150 + duration }));
    assert.equal(controller.revealed, duration === 50);
  }
});

const require = createRequire(import.meta.url);
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');
function loadComponent(name, globals = {}) {
  const file = new URL(`../../components/atoms/${name}.vue`, import.meta.url);
  const { descriptor, errors } = parse(readFileSync(file, 'utf8'));
  assert.deepEqual(errors, []);
  const { code } = babel.transformSync(descriptor.script.content, {
    babelrc: false,
    configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports,
    require: () => ({ createMaskedRevealController }),
    ...globals
  });
  return module.exports.default;
}

test('checkbox emits native checked state through both controlled events', () => {
  const component = loadComponent('CheckboxAtom');
  const events = [];
  component.methods.onChange.call({ $emit: (...args) => events.push(args) },
    { target: { checked: true } });
  assert.deepEqual(events, [['update:modelValue', true], ['change', true]]);
  assert.equal(component.computed.accessibleLabel.call({ $attrs: {}, label: '', $t: t }), 'Checkbox');
  assert.equal(component.computed.accessibleLabel.call({
    $attrs: { 'aria-labelledby': 'external' }, label: ''
  }), undefined);
});

test('masked input preserves IME composition and emits value independently of reveal', () => {
  const component = loadComponent('MaskedInputAtom');
  const events = [];
  const view = { composing: true, $emit: (...args) => events.push(args) };
  component.methods.onInput.call(view, { target: { value: '中' }, isComposing: true });
  assert.deepEqual(events, []);
  component.methods.onCompositionEnd.call(view, { target: { value: '中文' } });
  component.methods.onCompositionEnd.call(view, { target: { value: '中文' } });
  component.methods.onInput.call(view, { target: { value: '' } });
  assert.deepEqual(events, [['update:modelValue', '中文'], ['update:modelValue', '']]);
});

function clipboardFixture({
  value = 'a秘密🔒z', start = 1, end = 5, readonly = false, disabled = false, globals = {}
} = {}) {
  const component = loadComponent('MaskedInputAtom', globals);
  const events = [];
  const copied = [];
  const input = {
    type: 'password', value, selectionStart: start, selectionEnd: end,
    setRangeText(replacement, from, to, mode) {
      assert.equal(mode, 'start');
      this.value = this.value.slice(0, from) + replacement + this.value.slice(to);
      this.selectionStart = from;
      this.selectionEnd = from;
    }
  };
  const event = {
    target: input,
    clipboardData: { setData: (...args) => copied.push(args) },
    preventDefault() { this.defaultPrevented = true; }
  };
  const view = { readonly, disabled, composing: false, $refs: { input }, $emit: (...args) => events.push(args) };
  for (const [name, method] of Object.entries(component.methods)) view[name] = method.bind(view);
  return { view, event, input, events, copied };
}

function clipboardKey(event, key = 'c', modifiers = {}) {
  return {
    ...event, key, ctrlKey: true, ...modifiers,
    stopPropagation() { this.propagationStopped = true; }
  };
}

test('hidden input copy exports only selected raw characters without changing value or reveal', () => {
  const { view, event, input, copied, events } = clipboardFixture();
  view.onCopy(event);
  assert.deepEqual(copied, [['text/plain', '秘密🔒']]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(input.value, 'a秘密🔒z');
  assert.equal(input.type, 'password');
  assert.deepEqual(events, []);
});

test('editable hidden cut copies raw selection, updates controlled value and collapses caret', () => {
  const { view, event, input, copied, events } = clipboardFixture();
  view.onCut(event);
  assert.deepEqual(copied, [['text/plain', '秘密🔒']]);
  assert.equal(input.value, 'az');
  assert.equal(input.selectionStart, 1);
  assert.equal(input.selectionEnd, 1);
  assert.equal(input.type, 'password');
  assert.deepEqual(events, [['update:modelValue', 'az'], ['change', 'az']]);
});

test('readonly cut can copy but never removes text; disabled clipboard operations do nothing', () => {
  const readonly = clipboardFixture({ readonly: true });
  readonly.view.onCut(readonly.event);
  assert.deepEqual(readonly.copied, [['text/plain', '秘密🔒']]);
  assert.equal(readonly.input.value, 'a秘密🔒z');
  assert.deepEqual(readonly.events, []);
  const disabled = clipboardFixture({ disabled: true });
  disabled.view.onCopy(disabled.event);
  disabled.view.onCut(disabled.event);
  assert.deepEqual(disabled.copied, []);
  assert.equal(disabled.input.value, 'a秘密🔒z');
  assert.equal(disabled.event.defaultPrevented, undefined);
  assert.deepEqual(disabled.events, []);
});

test('collapsed or unavailable selection leaves clipboard and controlled value untouched', () => {
  for (const start of [2, null]) {
    const { view, event, copied, events } = clipboardFixture({ start, end: start });
    view.onCopy(event);
    view.onCut(event);
    assert.deepEqual(copied, []);
    assert.equal(event.defaultPrevented, undefined);
    assert.deepEqual(events, []);
  }
});

test('hidden Ctrl+C keyboard path writes raw selection even without a native copy event', async () => {
  const written = [];
  const { view, event, input, events } = clipboardFixture({
    globals: { navigator: { clipboard: { writeText: async text => written.push(text) } } }
  });
  const key = clipboardKey(event);
  await view.onClipboardKeyDown(key);
  assert.deepEqual(written, ['秘密🔒']);
  assert.equal(key.defaultPrevented, true);
  assert.equal(key.propagationStopped, true);
  assert.equal(input.type, 'password');
  assert.equal(input.value, 'a秘密🔒z');
  assert.deepEqual(events, []);
});

test('hidden Cmd+X waits for clipboard success before applying exactly one controlled cut', async () => {
  let succeed;
  const written = [];
  const { view, event, input, events } = clipboardFixture({
    globals: {
      navigator: {
        clipboard: {
          writeText: text => {
            written.push(text);
            return new Promise(resolve => { succeed = resolve; });
          }
        }
      }
    }
  });
  const pending = view.onClipboardKeyDown(clipboardKey(event, 'x', { ctrlKey: false, metaKey: true }));
  assert.deepEqual(written, ['秘密🔒']);
  assert.equal(input.value, 'a秘密🔒z');
  assert.deepEqual(events, []);
  succeed();
  await pending;
  assert.equal(input.value, 'az');
  assert.equal(input.selectionStart, 1);
  assert.equal(input.selectionEnd, 1);
  assert.deepEqual(events, [['update:modelValue', 'az'], ['change', 'az']]);
});

test('keyboard clipboard respects readonly, disabled, empty selections and failed writes', async () => {
  for (const options of [{ readonly: true }, { disabled: true }, { start: 2, end: 2 }, {}]) {
    const { view, event, input, events } = clipboardFixture(options);
    const written = [];
    view.writeClipboardText = async text => {
      written.push(text);
      return false;
    };
    const key = clipboardKey(event, 'x');
    await view.onClipboardKeyDown(key);
    assert.equal(written.length, options.disabled || options.start === 2 ? 0 : 1);
    assert.equal(input.value, 'a秘密🔒z');
    assert.deepEqual(events, []);
    if (options.disabled || options.start === 2) assert.equal(key.defaultPrevented, undefined);
  }
  const readonly = clipboardFixture({ readonly: true });
  readonly.view.writeClipboardText = async () => true;
  await readonly.view.onClipboardKeyDown(clipboardKey(readonly.event, 'x'));
  assert.equal(readonly.input.value, 'a秘密🔒z');
  assert.deepEqual(readonly.events, []);
});

test('a pending keyboard cut cannot change an edited selection or removed input', async () => {
  for (const invalidate of ['selection', 'value', 'unmount']) {
    const { view, event, input, events } = clipboardFixture();
    let succeed;
    view.writeClipboardText = () => new Promise(resolve => { succeed = resolve; });
    const pending = view.onClipboardKeyDown(clipboardKey(event, 'x'));
    if (invalidate === 'selection') input.selectionStart = 0;
    if (invalidate === 'value') input.value = 'new text';
    if (invalidate === 'unmount') view.$refs.input = null;
    succeed(true);
    await pending;
    assert.deepEqual(events, []);
    assert.equal(input.value, invalidate === 'value' ? 'new text' : 'a秘密🔒z');
  }
});

test('clipboard fallback copies outside the editor and restores focus without exposing text in ARIA', async () => {
  for (const api of ['missing', 'denied']) {
    const textarea = {
      style: {}, attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      select() { this.selected = true; },
      remove() { this.removed = true; }
    };
    const active = {
      isConnected: true, selectionStart: 1, selectionEnd: 5, selectionDirection: 'forward',
      focus(options) { this.focusOptions = options; },
      setSelectionRange(...selection) { this.restoredSelection = selection; }
    };
    const document = {
      activeElement: active,
      body: { appendChild(element) { assert.equal(element, textarea); } },
      createElement(tag) { assert.equal(tag, 'textarea'); return textarea; },
      execCommand(command) {
        assert.equal(command, 'copy');
        assert.equal(textarea.selected, true);
        assert.equal(textarea.value, '秘密🔒');
        return true;
      }
    };
    const navigator = api === 'missing' ? {} : {
      clipboard: { writeText: async () => { throw new Error('denied'); } }
    };
    const { view } = clipboardFixture({ globals: { navigator, document } });
    assert.equal(await view.writeClipboardText('秘密🔒'), true);
    assert.equal(textarea.removed, true);
    assert.deepEqual(textarea.attributes, { 'aria-hidden': 'true' });
    assert.equal(active.focusOptions.preventScroll, true);
    assert.deepEqual(active.restoredSelection, [1, 5, 'forward']);
  }
});

test('masked input lifecycle resets and disposes listeners, preserving internal focus moves', () => {
  const listeners = new Map();
  const environment = name => ({
    addEventListener(type, handler, capture) { listeners.set(`${name}:${type}`, { handler, capture }); },
    removeEventListener(type, handler, capture) {
      const saved = listeners.get(`${name}:${type}`);
      assert.equal(saved.handler, handler);
      assert.equal(saved.capture, capture);
      listeners.delete(`${name}:${type}`);
    }
  });
  const document = { ...environment('document'), hidden: false };
  const window = { ...environment('window'), matchMedia: () => ({ matches: true }) };
  const component = loadComponent('MaskedInputAtom', { document, window });
  const input = { focus: options => { input.options = options; } };
  const inside = {};
  const events = [];
  const view = {
    ...component.data(), disabled: false,
    $emit: (...args) => events.push(args),
    $refs: {
      input,
      group: { contains: target => target === inside },
      toggle: { contains: () => false }
    }
  };
  for (const [name, method] of Object.entries(component.methods)) view[name] = method.bind(view);
  component.mounted.call(view);
  assert.equal(listeners.size, 3);
  assert.equal(listeners.get('document:pointerdown').capture, true);
  view.focus({ preventScroll: true });
  assert.equal(view.revealed, false);
  assert.deepEqual(input.options, { preventScroll: true });
  view.handlePointerDown({ pointerType: 'touch', pointerId: 1, timeStamp: 10 });
  view.handlePointerUp({ pointerType: 'touch', pointerId: 1, timeStamp: 60 });
  assert.equal(view.revealed, false);
  view.handlePointerDown({ pointerType: 'touch', pointerId: 1, timeStamp: 110 });
  view.handlePointerUp({ pointerType: 'touch', pointerId: 1, timeStamp: 160 });
  assert.equal(view.revealed, true);
  view.hide();
  view.toggle();
  view.onFocusOut({ relatedTarget: inside });
  view.onOutsidePointer({ target: inside });
  assert.equal(view.revealed, true);
  view.onFocusOut({ relatedTarget: null });
  assert.equal(view.revealed, false);
  view.toggle();
  view.onOutsidePointer({ target: {} });
  assert.equal(view.revealed, false);
  view.toggle();
  document.hidden = true;
  view.onVisibilityChange();
  assert.equal(view.revealed, false);
  view.toggle();
  listeners.get('window:blur').handler();
  assert.equal(view.revealed, false);
  view.toggle();
  component.watch.disabled.call(view, true);
  assert.equal(view.revealed, false);
  view.disabled = true;
  view.toggle();
  view.onPointerEnter({ pointerType: 'mouse' });
  assert.equal(view.revealed, false);
  view.disabled = false;
  view.toggleReveal();
  view.hide();
  view.revealForPointer({ pointerType: 'touch' });
  assert.equal(view.revealed, false);
  view.revealForPointer({ pointerType: 'pen' });
  assert.equal(view.revealed, false);
  view.toggleReveal();
  component.beforeUnmount.call(view);
  assert.equal(view.revealed, false);
  assert.equal(listeners.size, 0);
  assert.ok(events.every(([name]) => name === 'reveal-change'));
});

test('focus and pointer events after refs clear during removal are safe and stay hidden', () => {
  const document = { removeEventListener() {}, hidden: true };
  const window = { removeEventListener() {} };
  const component = loadComponent('MaskedInputAtom', { document, window });
  const events = [];
  const view = {
    ...component.data(), disabled: false,
    $emit: (...args) => events.push(args),
    $refs: { group: null, input: null, toggle: null }
  };
  for (const [name, method] of Object.entries(component.methods)) view[name] = method.bind(view);
  view.revealController = createMaskedRevealController({
    onChange: value => {
      view.revealed = value;
      view.$emit('reveal-change', value);
    }
  });
  view.toggle();
  view.onFocusOut({ relatedTarget: null });
  assert.equal(view.revealed, false);
  view.toggle();
  view.onOutsidePointer({ target: {} });
  assert.equal(view.revealed, false);
  view.handlePointerDown({ pointerType: 'touch', pointerId: 1 });
  view.toggle();
  component.beforeUnmount.call(view);
  const count = events.length;
  view.onFocusOut({ relatedTarget: null });
  view.onOutsidePointer({ target: {} });
  view.onVisibilityChange();
  view.focus();
  view.handlePointerDown({ pointerType: 'touch', pointerId: 1 });
  view.handlePointerUp({ pointerType: 'touch', pointerId: 1 });
  view.toggleReveal();
  assert.equal(view.revealed, false);
  assert.equal(events.length, count);
});
