import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const { parse } = require('@vue/compiler-sfc');
const { reactive, watch, nextTick } = require('vue');
const compiled = new Map();

function load(path, imports = {}) {
  if (!compiled.has(path)) {
    let source = readFileSync(new URL(path, import.meta.url), 'utf8');
    if (path.endsWith('.vue')) source = parse(source).descriptor.script.content;
    compiled.set(path, babel.transformSync(source, {
      babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
    }).code);
  }
  const module = { exports: {} };
  runInNewContext(compiled.get(path), {
    module, exports: module.exports,
    require: name => imports[name] || {},
    localStorage: { getItem: () => null }, setTimeout, clearTimeout
  });
  return module.exports.default || module.exports;
}

const masks = load('../sheetMaskService.js');
const content = load('../noteContentService.js', { './sheetMaskService': masks });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
};

function fixture(filename, { draft = false } = {}) {
  const sessions = new Map(draft ? [] : [['existing', 1]]);
  const notifications = [], requests = [], routes = [], events = [], cachedNotes = [];
  const started = deferred(), response = deferred();
  const options = load(`../../components/editor/${filename}`, {
    '@/i18n': { t: key => key },
    '@/services/noteContentService': content,
    '@/services/sheetMaskService': masks,
    '@/services/noteCacheService': {
      cacheNote: note => cachedNotes.push(note),
      getNoteSession: id => sessions.get(id) || null,
      isNoteSessionActive: (id, session) => Boolean(session) && sessions.get(id) === session
    },
    '@/services/toastService': { toastService: Object.fromEntries(
      ['warning', 'error', 'success'].map(kind => [kind, message => notifications.push({ kind, message })])
    ) }
  });
  const sheet = filename === 'SheetEditor.vue';
  const getters = reactive({
    id: draft ? '' : 'existing',
    activeTabId: draft ? '__new_note__' : 'existing',
    bucketUuid: 'bucket',
    noteType: sheet ? 'sheet' : 'note',
    name: 'Title',
    content: '<p>Original text</p>',
    lastTimeoutClearedAt: 0,
    autoSaveJobId: null,
    isSaving: false,
    editorHasUnsavedChanges: true
  });
  const store = {
    getters,
    commit(payload, value) {
      const { type, ...data } = typeof payload === 'string' ? { type: payload, value } : payload;
      if (type === 'updateId') {
        getters.id = data.id;
        getters.content = '';
        getters.isSaving = false;
        getters.editorHasUnsavedChanges = false;
        sessions.set(data.id, 2);
      } else if (type === 'finalizeNewNoteTab') getters.activeTabId = data.id;
      else if (type === 'updateIsSaving') getters.isSaving = data.isSaving;
      else if (type === 'setEditorHasUnsavedChanges') getters.editorHasUnsavedChanges = data.value;
      else if (type === 'updateContent') getters.content = data.content;
      else if (type === 'updateName') getters.name = data.name;
      else if (type === 'updateLastSavedAt') getters.lastSavedAt = data.lastSavedAt;
    }
  };
  let text = 'Original text';
  const view = reactive({
    ...options.data.call({ $store: store }),
    $store: store,
    $refs: {},
    $route: { params: { id: getters.id } },
    $nextTick: nextTick,
    $emit: name => events.push(name),
    editor: {},
    atomAdapter: {
      serialize: () => `<p>${text}</p>`,
      text: () => text
    },
    noteService: Object.fromEntries(['saveNote', 'addNote'].map(name => [name, (...args) => {
      requests.push({ name, args });
      started.resolve();
      return response.promise;
    }])),
    autoSaveEnabled: false,
    noteTitle: 'Title',
    hasUnsavedChanges: true,
    sheetColumns: [{ field: 'column_1', label: 'Column 1' }],
    sheetRows: masks.ensureSheetRowIds([{ column_1: 'Original text' }]),
    maskedCells: {}
  });
  Object.defineProperties(view, {
    id: { get: () => getters.id },
    bucketId: { get: () => getters.bucketUuid },
    noteType: { get: () => getters.noteType },
    isReadOnlySheet: { get: () => false }
  });
  for (const [name, method] of Object.entries(options.methods)) view[name] = method.bind(view);
  view.$router = {
    async replace(route) {
      routes.push(route);
      view.$route.params.id = route.split('/').pop();
      await nextTick();
    }
  };
  let reloads = 0;
  view.loadNote = () => { reloads += 1; };
  const stops = ['id', 'noteTitle', 'hasUnsavedChanges'].map(name => {
    const config = options.watch[name];
    return watch(() => view[name], (typeof config === 'function' ? config : config.handler).bind(view),
      typeof config === 'function' ? {} : { flush: config.flush });
  });
  return {
    view, getters, requests, notifications, response, started: started.promise, routes, events, cachedNotes,
    reloads: () => reloads,
    editContent(value, notify = true) {
      if (sheet) view.sheetRows[0].column_1 = value;
      else {
        text = value;
        getters.content = `<p>${value}</p>`;
      }
      if (notify) view.markEdited();
    },
    dispose() { stops.forEach(stop => stop()); view.suspendAutoSave(); }
  };
}

test('Editor.vue: title-only saves refresh the pinned snapshot title and saved timestamp', async t => {
  const state = fixture('Editor.vue');
  t.after(state.dispose);
  state.view.noteTitle = 'Renamed note';
  const pending = state.view.save();
  await state.started;
  state.response.resolve({ ok: true });
  assert.equal(await pending, true);
  const cached = state.cachedNotes.at(-1);
  assert.equal(cached.id, 'existing');
  assert.equal(cached.bucketId, 'bucket');
  assert.equal(cached.noteType, 'note');
  assert.equal(cached.humanName, 'Renamed note');
  assert.equal(cached.content, '<p>Original text</p>');
  assert.equal(cached.timestamp, state.getters.lastSavedAt);
  assert.ok(Number.isFinite(Date.parse(cached.timestamp)));
});

test('Editor.vue: accepted saves refresh snapshots from newer local edits, not submitted content', async t => {
  const state = fixture('Editor.vue');
  t.after(state.dispose);
  const pending = state.view.save();
  await state.started;
  state.view.noteTitle = 'Newer local title';
  state.editContent('Newer local content');
  state.response.resolve({ ok: true });
  assert.equal(await pending, false);
  assert.equal(state.view.hasUnsavedChanges, true);
  const cached = state.cachedNotes.at(-1);
  assert.equal(cached.humanName, 'Newer local title');
  assert.equal(cached.content, '<p>Newer local content</p>');
  assert.equal(cached.timestamp, state.getters.lastSavedAt);
  assert.equal(state.requests[0].args[1], 'Title');
  assert.equal(state.requests[0].args[2], '<p>Original text</p>');
});

for (const filename of ['Editor.vue', 'SheetEditor.vue']) {
  test(`${filename}: manual saves share one request and resolve true only after acceptance`, async t => {
    const state = fixture(filename);
    t.after(state.dispose);
    const pending = state.view.save();
    assert.equal(state.view.save(), pending);
    assert.equal(state.view.savePromise, pending);
    assert.equal(state.getters.isSaving, true);
    await state.started;
    assert.equal(state.view.save(), pending);
    assert.equal(state.requests.length, 1);
    assert.equal(state.view.hasUnsavedChanges, true);
    state.response.resolve({ ok: true });
    assert.equal(await pending, true);
    assert.equal(state.view.hasUnsavedChanges, false);
    assert.equal(state.getters.editorHasUnsavedChanges, false);
    assert.equal(state.getters.isSaving, false);
    assert.equal(state.view.savePromise, null);
    assert.deepEqual(state.events, ['note-saved']);
  });

  test(`${filename}: invalid title and empty content return false without requesting`, async t => {
    for (const invalid of ['title', 'content']) {
      const state = fixture(filename);
      t.after(state.dispose);
      if (invalid === 'title') state.view.noteTitle = ' ';
      else state.editContent('');
      state.response.resolve({ ok: false, status: 500 });
      assert.equal(await state.view.save(), false);
      assert.equal(state.requests.length, 0);
      assert.equal(state.view.hasUnsavedChanges, true);
      assert.equal(state.getters.isSaving, false);
      assert.equal(state.notifications[0].kind, 'warning');
    }
  });

  test(`${filename}: rejected and unsuccessful responses return false and preserve dirty state`, async t => {
    for (const failure of ['http', 'network']) {
      const state = fixture(filename);
      t.after(state.dispose);
      const pending = state.view.save();
      await state.started;
      if (failure === 'http') state.response.resolve({ ok: false, status: 500 });
      else state.response.reject(new Error('offline'));
      assert.equal(await pending, false);
      assert.equal(state.view.hasUnsavedChanges, true);
      assert.equal(state.getters.isSaving, false);
      assert.equal(state.notifications[0].kind, 'error');
    }
  });

  test(`${filename}: newer title and content revisions cannot be cleared by an older save`, async t => {
    for (const changed of ['title', 'content']) {
      const state = fixture(filename);
      t.after(state.dispose);
      const pending = state.view.save();
      await state.started;
      if (changed === 'title') state.view.noteTitle = 'Newer title';
      else state.editContent('Newer content', false);
      state.response.resolve({ ok: true });
      assert.equal(await pending, false);
      assert.equal(state.view.hasUnsavedChanges, true);
      assert.equal(state.getters.editorHasUnsavedChanges, true);
      if (changed === 'title') assert.equal(state.view.noteTitle, 'Newer title');
      else if (filename === 'Editor.vue') assert.equal(state.view.atomAdapter.text(), 'Newer content');
      else assert.equal(state.view.sheetRows[0].column_1, 'Newer content');
    }
  });

  test(`${filename}: its finalized draft keeps local edits and never reloads itself`, async t => {
    for (const editDuringSave of [false, true]) {
      const state = fixture(filename, { draft: true });
      t.after(state.dispose);
      const pending = state.view.save();
      await state.started;
      if (editDuringSave) state.editContent('Newer draft content');
      state.response.resolve({ ok: true, json: async () => ({ payload: { id: 'created' } }) });
      assert.equal(await pending, !editDuringSave);
      assert.equal(state.requests[0].name, 'addNote');
      assert.equal(state.view.id, 'created');
      assert.equal(state.view.finalizedDraftId, 'created');
      assert.equal(state.getters.activeTabId, 'created');
      assert.equal(state.reloads(), 0);
      assert.deepEqual(state.routes, ['/editor/created']);
      assert.equal(state.view.hasUnsavedChanges, editDuringSave);
      assert.equal(state.getters.editorHasUnsavedChanges, editDuringSave);
      assert.equal(state.getters.isSaving, false);
      if (editDuringSave) assert.ok(state.getters.content.includes('Newer draft content'));
    }
  });

  test(`${filename}: beforeunload warns during an in-flight save even when dirty is false`, async t => {
    const state = fixture(filename);
    t.after(state.dispose);
    const pending = state.view.save();
    await state.started;
    state.view.hasUnsavedChanges = false;
    const event = { preventDefault() { this.prevented = true; } };
    state.view.handleBeforeUnload(event);
    assert.equal(event.prevented, true);
    assert.equal(event.returnValue, '');
    state.response.resolve({ ok: true });
    assert.equal(await pending, true);
    const clean = { preventDefault() { assert.fail('A clean editor must not block unloading'); } };
    state.view.handleBeforeUnload(clean);
    assert.equal(clean.returnValue, undefined);
  });
}
