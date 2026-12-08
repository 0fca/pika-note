import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as localization from '../../i18n/index.js';
import * as editorLabels from '../../i18n/editorLabels.js';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const { parse } = require('@vue/compiler-sfc');
const navigator = { platform: 'Linux', userAgent: 'node' };
const document = {
  createElement: () => ({ classList: {} }),
  documentElement: {},
  addEventListener() {},
  removeEventListener() {}
};
const mediumModule = { exports: {} };
runInNewContext(readFileSync(require.resolve('medium-editor'), 'utf8'), {
  module: mediumModule, exports: mediumModule.exports, document, navigator, window: { navigator }
});
const MediumEditor = mediumModule.exports;

function load(source, dependencies) {
  const { code } = babel.transformSync(source, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports,
    require: name => name === '@/i18n' ? localization
      : name === '@/i18n/editorLabels' ? editorLabels : dependencies[name] || {},
    document,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null },
    MutationObserver: class { observe() {} disconnect() {} }
  });
  return module.exports;
}

const { createTextEditorAtomAdapter } = load(readFileSync(
  new URL('../../components/editor/adapters/textEditorAtomAdapter.js', import.meta.url), 'utf8'
), {
  '@/services/editorAtomContentService': {
    ATOM_SELECTORS: {},
    serializeEditorContent: root => root.innerHTML,
    extractEditorText: root => root.textContent
  }
});

function fixture({ deferTicks = false, cachedNote = null } = {}) {
  const classes = new Set();
  const nextTicks = [];
  const focusCalls = [];
  document.activeElement = null;
  const attributes = new Map([['medium-editor-index', '0']]);
  const root = {
    ownerDocument: document,
    innerHTML: '',
    get textContent() { return this.innerHTML.replace(/<[^>]*>/g, ''); },
    get childNodes() { return this.innerHTML ? [{}] : []; },
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    getAttribute: name => attributes.get(name),
    setAttribute: (name, value) => attributes.set(name, value),
    querySelector: () => null,
    querySelectorAll: () => [],
    focus(options) {
      focusCalls.push({ options, content: this.innerHTML });
      document.activeElement = this;
      this.setAttribute('data-medium-focused', true);
      editor.trigger('focus', { target: this }, this);
    },
    addEventListener() {},
    removeEventListener() {}
  };
  const editor = Object.create(MediumEditor.prototype);
  editor.elements = [root];
  editor.options = {};
  editor.events = new MediumEditor.Events(editor);
  const placeholder = new MediumEditor.extensions.placeholder();
  placeholder.base = editor;
  placeholder.initElement(root);
  editor.subscribe('editableInput', placeholder.handleInput.bind(placeholder));
  editor.events.listeners.focus = true;
  editor.subscribe('focus', placeholder.handleFocus.bind(placeholder));

  const componentSource = parse(readFileSync(
    new URL('../../components/editor/Editor.vue', import.meta.url), 'utf8'
  )).descriptor.script.content;
  const component = load(componentSource, {
    vue: { markRaw: value => value },
    'medium-editor': { __esModule: true, default: function () { return editor; } },
    '@/services/noteService': { __esModule: true, default: class {} },
    '@/services/noteCacheService': {
      cacheNote() {}, getCachedNote: () => cachedNote,
      getNoteSession: () => 1, isNoteSessionActive: () => true
    },
    './extensions/editorAtomExtensions': { createEditorAtomExtensions: () => ({}) },
    './adapters/textEditorAtomAdapter': { createTextEditorAtomAdapter },
    '@/services/noteContentService': {
      resolveNoteType: () => 'note',
      extractNoteTextContent: value => value
    },
    '@/services/editorAtomContentService': {
      parseEditorContent: value => value,
      serializeEditorContent: value => value
    }
  }).default;
  const view = {
    ...component.methods,
    id: '',
    noteType: 'note',
    loadRequestId: 0,
    isUnmounted: false,
    $store: { getters: { editorTabs: cachedNote ? [{ id: cachedNote.id, pinned: true }] : [] }, commit() {} },
    runAutoSaveJob() {},
    updateAtomStatuses() {},
    onTextContentChanged() { assert.fail('Loading content must not mark the note dirty'); },
    handleClickOutsideFab() {},
    $nextTick: callback => deferTicks ? nextTicks.push(callback) : callback()
  };
  return {
    classes, root, view, component, focusCalls,
    flushTicks() {
      while (nextTicks.length) nextTicks.shift()();
    }
  };
}

for (const source of ['server', 'prefetched', 'cached']) {
  test(`${source} note autofocuses after loading without changing its content`, async () => {
    const note = { id: 'existing', content: '<p>Loaded first line</p>', humanName: 'Note' };
    const { classes, root, view, component, focusCalls, flushTicks } = fixture({
      deferTicks: true,
      cachedNote: source === 'cached' ? note : null
    });
    component.mounted.call(view);
    view.id = note.id;
    try {
      // Reproduce a stale placeholder that content-change notifications did not clear.
      view.editor.checkContentChanged = () => {};
      if (source === 'prefetched') {
        view.consumePrefetchedNote = () => note;
        component.methods.applyPrefetchedNote.call(view, note.id);
      } else {
        view.noteService.getNote = () => source === 'cached'
          ? assert.fail('Pinned cached notes must not trigger a GET')
          : Promise.resolve(note);
        await component.methods.loadNote.call(view, note.id);
      }

      assert.equal(classes.has('medium-editor-placeholder'), true);
      assert.equal(focusCalls.length, 0, 'Wait for the loading state to finish rendering');
      flushTicks();
      assert.equal(document.activeElement, root);
      assert.equal(focusCalls.length, 1);
      assert.equal(focusCalls[0].options.preventScroll, true);
      assert.equal(focusCalls[0].content, note.content);
      assert.equal(classes.has('medium-editor-placeholder'), false);
      assert.equal(root.innerHTML, note.content);
      assert.equal(view.isLoadingNote, false);
      assert.equal(view.hasUnsavedChanges, false);
    } finally {
      view.atomAdapter.destroy();
    }
  });
}

test('deferred autofocus does not target a closed, replaced, or still-loading editor', () => {
  for (const change of [
    view => { view.id = ''; },
    view => { view.id = 'different'; },
    view => { view.isUnmounted = true; },
    view => { view.noteType = 'sheet'; },
    view => { view.isLoadingNote = true; }
  ]) {
    const { view, component, focusCalls, flushTicks } = fixture({ deferTicks: true });
    component.mounted.call(view);
    view.id = 'existing';
    try {
      view.focusLoadedNote(view.id);
      change(view);
      flushTicks();
      assert.equal(focusCalls.length, 0);
    } finally {
      view.atomAdapter.destroy();
    }
  }
});

for (const prefetched of [false, true]) {
  test(`loaded ${prefetched ? 'prefetched' : 'server'} content hides the placeholder without focus`, () => {
    const { classes, root, view, component, focusCalls } = fixture();
    component.mounted.call(view);
    view.focusLoadedNote = () => {};
    try {
      assert.equal(classes.has('medium-editor-placeholder'), true);
      const note = { id: 'existing', content: '<p>Loaded first line</p>', humanName: 'Note' };
      view.id = note.id;
      if (prefetched) {
        view.consumePrefetchedNote = () => note;
        component.methods.applyPrefetchedNote.call(view, note.id);
      } else {
        component.methods.applyLoadedNote.call(view, note);
      }
      assert.equal(root.innerHTML, note.content);
      assert.equal(classes.has('medium-editor-placeholder'), false);
      assert.equal(view.hasUnsavedChanges, false);
      assert.equal(focusCalls.length, 0);

      view.atomAdapter.replaceContent('');
      assert.equal(classes.has('medium-editor-placeholder'), true);
    } finally {
      view.atomAdapter.destroy();
    }
  });
}
