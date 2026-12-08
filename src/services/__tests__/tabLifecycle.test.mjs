import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const { parse } = require('@vue/compiler-sfc');
const compile = source => babel.transformSync(source, {
  babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
}).code;

function load(path, imports = {}) {
  let source = readFileSync(new URL(path, import.meta.url), 'utf8');
  if (path.endsWith('.vue')) source = parse(source).descriptor.script.content;
  const module = { exports: {} };
  runInNewContext(compile(source), {
    module, exports: module.exports,
    require: name => imports[name] || {},
    localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, removeEventListener() {} },
    window: { addEventListener() {}, removeEventListener() {} },
    setTimeout, clearTimeout, clearInterval, console
  });
  return module.exports.default || module.exports;
}

const cache = new Map();
let clears = [];
const cacheApi = {
  getCachedNote: id => cache.get(id) || null,
  getNoteSession: () => 1,
  clearNoteCache: id => { clears.push(id); cache.delete(id); }
};
const contentApi = { resolveNoteType: note => note.noteType || 'note' };
const workspace = load('../../components/workspace/WorkspaceLayout.vue', {
  '@/services/noteCacheService': cacheApi,
  '@/services/noteContentService': contentApi,
  '@/services/mobileDetectService': { isTouchScreen: () => false },
  '@/services/toastService': { toastService: { error() {} } }
});

function transitionView(editor) {
  const commits = [];
  const view = {
    ...workspace.data(),
    loggedIn: true,
    $refs: { editor },
    $store: { getters: { id: 'a', lastTimeoutClearedAt: 0 }, commit: payload => commits.push(payload) },
    $t: key => key
  };
  Object.assign(view, workspace.methods);
  return { view, commits };
}

async function decision(view, choice) {
  for (let index = 0; index < 10 && !view.unsavedDecision; index += 1) await Promise.resolve();
  assert.equal(typeof view.unsavedDecision, 'function');
  view.resolveUnsavedDecision(choice);
}

for (const choice of ['cancel', 'discard', 'save']) {
  test(`dirty navigation ${choice} decides before mutating note state`, async () => {
    clears = [];
    let saves = 0;
    let actions = 0;
    const editor = {
      hasUnsavedChanges: true,
      async flushPendingEdits() {},
      suspendAutoSave() {},
      async save() { saves += 1; return true; }
    };
    const { view } = transitionView(editor);
    const pending = view.runEditorTransition(() => { actions += 1; });
    assert.equal(actions, 0);
    await decision(view, choice);
    assert.equal(await pending, choice !== 'cancel');
    assert.equal(actions, choice === 'cancel' ? 0 : 1);
    assert.equal(saves, choice === 'save' ? 1 : 0);
    assert.deepEqual(clears, choice === 'discard' ? ['a'] : []);
    assert.equal(editor.navigationPending, false);
  });
}

test('failed save prevents navigation; concurrent transition intents do not open extra dialogs', async () => {
  let actions = 0;
  const { view } = transitionView({ hasUnsavedChanges: true, save: async () => false });
  const pending = view.runEditorTransition(() => { actions += 1; });
  assert.equal(await view.runEditorTransition(() => { actions += 1; }), false);
  await decision(view, 'save');
  assert.equal(await pending, false);
  assert.equal(actions, 0);
});

test('pending sheet input is flushed before dirty detection', async () => {
  let actions = 0;
  const editor = {
    hasUnsavedChanges: false,
    async flushPendingEdits() { this.hasUnsavedChanges = true; }
  };
  const { view } = transitionView(editor);
  const pending = view.runEditorTransition(() => { actions += 1; });
  await decision(view, 'cancel');
  await pending;
  assert.equal(actions, 0);
});

test('edits during a target fetch cancel activation without changing tabs or buffers', async () => {
  const editor = { editRevision: 1 };
  const { view, commits } = transitionView(editor);
  view.$store.getters.editorTabs = [];
  view.buckets = [{ id: 'plain' }];
  let resolve;
  view.noteService = { getNote: () => new Promise(done => { resolve = done; }) };
  const pending = view.activateNote('b');
  editor.editRevision += 1;
  resolve({ id: 'b', bucketId: 'plain', content: 'fresh' });
  assert.equal(await pending, false);
  assert.deepEqual(commits, []);
});

test('guarded internal draft navigation and finalization are not blocked by route-record changes', async () => {
  for (const [id, path, target] of [
    ['', '/editor', undefined],
    ['new-id', '/editor/new-id', 'new-id'],
    ['', '/', undefined]
  ]) {
    const view = { transitionBusy: true, $store: { getters: { id } } };
    assert.equal(await workspace.beforeRouteLeave.call(view, { path, params: { id: target } }), true);
    assert.equal(await workspace.beforeRouteUpdate.call(view, { path, params: { id: target } }), true);
  }
  const view = { transitionBusy: true, $store: { getters: { id: 'a' } } };
  assert.equal(await workspace.beforeRouteLeave.call(view, { path: '/about', params: {} }), false);
  assert.equal(await workspace.beforeRouteUpdate.call(view, { path: '/editor/b', params: { id: 'b' } }), false);
});

test('tab controls emit intent without selecting or closing in Vuex', () => {
  const tabs = load('../../components/editor/EditorTabs.vue');
  const events = [];
  const view = { activeTabId: 'a', $emit: (...event) => events.push(event) };
  tabs.methods.selectTab.call(view, 'b');
  tabs.methods.closeTab.call(view, 'a');
  assert.deepEqual(events, [['tab-selected', 'b'], ['tab-close', 'a']]);
});

test('pinned URL boot uses valid authorized-bucket snapshot; unpinned boot fetches once', async () => {
  const { URLBasedBootStrategy } = load('../bootStrategy.js', {
    '@/services/noteContentService': contentApi,
    '@/services/noteCacheService': cacheApi
  });
  cache.set('note', { id: 'note', bucketId: 'plain', humanName: 'cached', content: 'body' });
  for (const [pinned, bucketId, expected] of [[true, 'plain', 0], [false, 'plain', 1], [true, 'other', 1]]) {
    let gets = 0;
    const commits = [];
    const strategy = new URLBasedBootStrategy('note', {
      store: {
        getters: { persistedPinnedNoteTabIds: pinned ? ['note'] : [], bucketUuid: 'plain' },
        commit: payload => commits.push(payload)
      },
      noteService: { async getNote() { gets += 1; return { id: 'note', bucketId: 'plain', content: 'fresh' }; } },
      buckets: [{ id: bucketId }], isTouchScreen: false
    });
    await strategy.execute({ loadNotes() {} });
    assert.equal(gets, expected);
    assert.equal(commits.find(payload => payload.type === 'setPrefetchedNote').note.content, expected ? 'fresh' : 'body');
  }
});

for (const file of ['Editor.vue', 'SheetEditor.vue']) {
  test(`${file} uses pinned snapshots without GET and fetches unpinned without cached pre-display`, async () => {
    const component = load(`../../components/editor/${file}`, {
      '@/services/noteCacheService': { ...cacheApi, isNoteSessionActive: () => true },
      '@/i18n': { t: key => key }
    });
    for (const pinned of [true, false]) {
      let gets = 0;
      const applied = [];
      cache.set('note', { id: 'note', content: 'cached' });
      const view = {
        id: 'note', editor: {}, loadRequestId: 0,
        $store: { getters: { editorTabs: [{ id: 'note', pinned }] }, commit() {} },
        applyLoadedNote: note => applied.push(note.content),
        noteService: { async getNote() { gets += 1; return { id: 'note', content: 'fresh' }; } },
        $nextTick: callback => callback(),
        focusLoadedNote() {}
      };
      await component.methods.loadNote.call(view, 'note');
      assert.equal(gets, pinned ? 0 : 1);
      assert.deepEqual(applied, [pinned ? 'cached' : 'fresh']);
    }
  });
}
