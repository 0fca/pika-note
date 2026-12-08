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
    window: { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: true }) },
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

test('touch-capable workspaces show tabs and create them for notes in every bucket', async () => {
  const template = parse(readFileSync(new URL('../../components/workspace/WorkspaceLayout.vue', import.meta.url), 'utf8')).descriptor.template.content;
  const tabs = template.match(/<EditorTabs\s+([\s\S]*?)\/>/)[1];
  assert.match(tabs, /v-if="this\.\$store\.getters\.loggedIn === true && isDesktopLayout"/);
  assert.doesNotMatch(tabs, /isTouchScreen/);
  for (const bucketId of ['plain', 'secret']) {
    const { view, commits } = transitionView({});
    view.isTouchScreen = true;
    view.$store.getters.editorTabs = [];
    view.buckets = [{ id: 'plain' }, { id: 'secret' }];
    view.bucketId = bucketId;
    view.noteService = { getNote: async () => ({ id: 'touch-note', bucketId, humanName: 'Touch note', content: 'body' }) };
    view.$route = { params: { id: 'touch-note' } };
    assert.equal(await view.activateNote('touch-note'), true);
    assert.equal(commits.find(payload => payload.type === 'addOrReplaceTab').bucketId, bucketId);
  }
});

test('mobile activation does not create tabs and resizing to desktop creates the active tab', async () => {
  const { view, commits } = transitionView({});
  view.isDesktopLayout = false;
  view.$store.getters.editorTabs = [];
  view.buckets = [{ id: 'plain' }];
  view.bucketId = 'plain';
  view.noteService = { getNote: async () => ({ id: 'mobile-note', bucketId: 'plain', content: 'body' }) };
  view.$route = { params: { id: 'mobile-note' } };
  assert.equal(await view.activateNote('mobile-note'), true);
  assert.equal(commits.some(payload => payload.type === 'addOrReplaceTab'), false);
  view.showEditor = true;
  view.restorePinnedTabs = () => {};
  view.onDesktopLayoutChange({ matches: true });
  assert.equal(view.isDesktopLayout, true);
  assert.equal(commits.find(payload => payload.type === 'addOrReplaceTab').id, 'a');
  view.onDesktopLayoutChange({ matches: false });
  assert.equal(view.isDesktopLayout, false);
});

test('mobile URL boot loads note content without creating or restoring tabs', async () => {
  const { URLBasedBootStrategy } = load('../bootStrategy.js', {
    '@/services/noteContentService': contentApi, '@/services/noteCacheService': cacheApi
  });
  const commits = [];
  let restored = false;
  const strategy = new URLBasedBootStrategy('mobile', {
    store: { getters: { bucketUuid: 'plain', persistedPinnedNoteTabIds: [] }, commit: payload => commits.push(payload) },
    noteService: { getNote: async () => ({ id: 'mobile', bucketId: 'plain', content: 'body' }) },
    buckets: [{ id: 'plain' }], isDesktopLayout: false
  });
  await strategy.execute({ loadNotes() {}, restorePinnedTabs() { restored = true; } });
  assert.equal(commits.some(payload => payload.type === 'addOrReplaceTab'), false);
  assert.equal(restored, false);
  assert.equal(commits.find(payload => payload.type === 'setPrefetchedNote').note.id, 'mobile');
});

test('URL boot creates and restores tabs even when the browser supports touch', async () => {
  const { URLBasedBootStrategy } = load('../bootStrategy.js', {
    '@/services/noteContentService': contentApi,
    '@/services/noteCacheService': cacheApi
  });
  const commits = [];
  let restored;
  const strategy = new URLBasedBootStrategy('touch-boot', {
    store: { getters: { bucketUuid: 'plain', persistedPinnedNoteTabIds: [] }, commit: payload => commits.push(payload) },
    noteService: { getNote: async () => ({ id: 'touch-boot', bucketId: 'plain', humanName: 'Touch boot', content: 'body' }) },
    buckets: [{ id: 'plain' }], isTouchScreen: true
  });
  await strategy.execute({ loadNotes() {}, restorePinnedTabs: id => { restored = id; } });
  assert.equal(commits.find(payload => payload.type === 'addOrReplaceTab').id, 'touch-boot');
  assert.equal(restored, 'touch-boot');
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
