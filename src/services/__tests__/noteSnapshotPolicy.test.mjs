import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const compile = source => babel.transformSync(source, {
  babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
}).code;

function setup() {
  const entries = new Map();
  const localStorage = {
    get length() { return entries.size; },
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
    key: index => [...entries.keys()][index]
  };
  const policyModule = { exports: {} };
  runInNewContext(compile(readFileSync(new URL('../noteSnapshotPolicy.js', import.meta.url), 'utf8')), {
    module: policyModule, exports: policyModule.exports
  });
  const module = { exports: {} };
  runInNewContext(compile(readFileSync(new URL('../noteCacheService.js', import.meta.url), 'utf8')), {
    module, exports: module.exports, localStorage, require: () => policyModule.exports
  });
  const cache = module.exports;
  let config;
  const app = { use() {}, mount() {} };
  const storeModule = { exports: {} };
  runInNewContext(compile(readFileSync(new URL('../../main.js', import.meta.url), 'utf8')), {
    module: storeModule, exports: storeModule.exports, localStorage, console: { log() {} },
    process: { env: { NODE_ENV: 'production' } },
    require: name => name.includes('noteCacheService') ? cache
      : name === 'vue' ? { createApp: () => app }
        : name === 'vue-router' ? { createRouter: () => ({}), createWebHistory() {} }
          : name === 'vuex' ? { createStore: options => { config = options; return {}; } }
            : name === './i18n' ? { initializeLocale() {} } : {}
  });
  const state = config.state();
  const commit = (name, payload = {}) => config.mutations[name](state, payload);
  commit('setBucketEncryption', { buckets: [
    { id: 'plain', encrypted: false }, { id: 'secret', encrypted: true }, { id: 'unknown', encrypted: null }
  ] });
  function open(id, bucketId, pinned = true) {
    commit('updateCurrentBucket', { bucketUuid: bucketId, bucketName: bucketId });
    commit('updateId', { id });
    commit('addOrReplaceTab', { id, bucketId, title: id, pinned });
    cache.cacheNote({ id, content: 'sensitive text' });
  }
  return { cache, entries, localStorage, state, commit, open };
}

for (const closure of ['closeTab', 'clearAllTabs', 'inactivity', 'replacement']) {
  test(`${closure} evicts encrypted/unknown snapshots and keeps eligible unencrypted cachedAt`, () => {
    for (const bucketId of ['secret', 'unknown', 'plain']) {
      const { cache, entries, state, commit, open } = setup();
      open('note', bucketId, closure !== 'replacement');
      const before = entries.get('pika-note:note-cache:note');
      const session = cache.getNoteSession('note');
      commit('setPrefetchedNote', { note: { id: 'note', bucketId, content: 'prefetch' } });
      // Bucket selection happens before its old tabs are closed.
      commit('updateCurrentBucket', { bucketUuid: 'plain', bucketName: 'plain' });
      if (closure === 'inactivity') {
        state.inactivityThreshold = 1;
        commit('incrementInactivityCounter');
      } else if (closure === 'replacement') {
        commit('updateId', { id: 'replacement' });
        commit('addOrReplaceTab', { id: 'replacement', bucketId: 'plain' });
      } else commit(closure, { id: 'note' });
      assert.equal(entries.has('pika-note:note-cache:note'), bucketId === 'plain');
      if (bucketId === 'plain') assert.equal(entries.get('pika-note:note-cache:note'), before);
      assert.notEqual(state.prefetchedNote?.id, 'note');
      cache.cacheNote({ id: 'note', content: 'late result' }, session);
      cache.cacheNote({ id: 'note', content: 'late debounce' });
      if (bucketId === 'plain') assert.equal(entries.get('pika-note:note-cache:note'), before);
      else assert.equal(cache.getCachedNote('note'), null);
      cache.openNoteSession('note', { bucketId });
      cache.cacheNote({ id: 'note', content: 'old request after reopen' }, session);
      if (bucketId !== 'plain') assert.equal(cache.getCachedNote('note'), null);
    }
  });
}

test('pinned switching is not closure; partial content writes preserve per-note metadata', () => {
  const { cache, state, commit, open } = setup();
  open('a', 'secret');
  const session = cache.getNoteSession('a');
  open('b', 'plain');
  commit('updateId', { id: 'a' });
  commit('updateContent', { content: 'edited' });
  assert.equal(cache.getNoteSession('a'), session);
  assert.equal(cache.getCachedNote('a').bucketId, 'secret');
  assert.equal(cache.getCachedNote('a').encrypted, true);
  assert.equal(state.editorTabs.find(tab => tab.id === 'a').encrypted, true);
  commit('closeTab', { id: 'a' });
  assert.equal(cache.getCachedNote('a'), null);
  assert.ok(cache.getCachedNote('b'));
});

test('prefetch and restored tabs use their own bucket metadata rather than current bucket', () => {
  const { cache, state, commit } = setup();
  commit('updateCurrentBucket', { bucketUuid: 'plain', bucketName: 'plain' });
  commit('setPrefetchedNote', { note: { id: 'a', bucketId: 'secret' } });
  commit('updateId', { id: 'a' });
  commit('addOrReplaceTab', { id: 'a', pinned: true });
  commit('restorePinnedTabs', { tabs: [{ id: 'b', bucketId: 'secret' }] });
  cache.cacheNote({ id: 'a', content: 'partial' });
  cache.cacheNote({ id: 'b', content: 'partial' });
  assert.equal(state.editorTabs.find(tab => tab.id === 'b').encrypted, true);
  commit('clearAllTabs');
  assert.equal(cache.getCachedNote('a'), null);
  assert.equal(cache.getCachedNote('b'), null);
});

test('startup conservatively migrates unknown records and preserves plain 24-hour TTL', () => {
  const { cache, localStorage } = setup();
  const record = (id, encrypted, age = 0) => JSON.stringify({
    cachedAt: new Date(Date.now() - age).toISOString(),
    note: { id, content: 'ordinary text', ...(encrypted === undefined ? {} : { encrypted }) }
  });
  for (const [id, encrypted, age] of [
    ['secret', true], ['legacy', undefined], ['unknown', null], ['plain', false],
    ['expired', false, 24 * 60 * 60 * 1000 + 1]
  ]) localStorage.setItem(`pika-note:note-cache:${id}`, record(id, encrypted, age));
  localStorage.setItem('content', 'legacy secret');
  localStorage.setItem('pika-note-sheet-editor-undo-snapshots', 'legacy undo');
  const plain = localStorage.getItem('pika-note:note-cache:plain');
  cache.reconcileNoteCacheAtStartup();
  assert.equal(localStorage.length, 1);
  assert.equal(localStorage.getItem('pika-note:note-cache:plain'), plain);
  cache.clearAllNoteCache();
  assert.equal(localStorage.length, 0);
});

test('masked content stays in RAM only; closing evicts it', () => {
  const { cache, entries, commit, open } = setup();
  open('a', 'plain');
  const session = cache.getNoteSession('a');
  const content = '<span data-pika-mask="1"><input type="password" value="secret"></span>';
  cache.cacheNote({ id: 'a', content }, session);
  assert.equal(entries.has('pika-note:note-cache:a'), false);
  assert.equal(cache.getCachedNote('a').content, content);
  open('b', 'plain');
  assert.equal(cache.getCachedNote('a').content, content);
  commit('closeTab', { id: 'a' });
  assert.equal(cache.getCachedNote('a'), null);
  cache.cacheNote({ id: 'a', content }, session);
  assert.equal(cache.getCachedNote('a'), null);
});

test('encrypted and unknown notes never persist, even while open', () => {
  for (const bucketId of ['secret', 'unknown']) {
    const { cache, entries, open } = setup();
    open('a', bucketId);
    assert.equal(cache.getCachedNote('a').content, 'sensitive text');
    assert.equal(entries.has('pika-note:note-cache:a'), false);
  }
});

test('masked sheet and nested envelopes are excluded from persistent storage', () => {
  const { cache, entries, open } = setup();
  open('a', 'plain');
  const content = JSON.stringify({ content: JSON.stringify({ rows: [{ a: 'secret' }],
    presentation: { version: 1, maskedCells: { row1: ['a'] } } }) });
  cache.cacheNote({ id: 'a', content });
  assert.equal(cache.getCachedNote('a').content, content);
  assert.equal(entries.has('pika-note:note-cache:a'), false);
});

test('metadata policy change purges persistent snapshot but preserves open RAM snapshot', () => {
  const { cache, entries, open } = setup();
  open('a', 'plain');
  cache.setNoteCacheMetadata('a', { encrypted: true });
  assert.equal(entries.has('pika-note:note-cache:a'), false);
  assert.equal(cache.getCachedNote('a').content, 'sensitive text');
});

test('unchanged reuse preserves TTL and expiry does not remove an open RAM snapshot', () => {
  const { cache, entries, open } = setup();
  open('a', 'plain');
  const key = 'pika-note:note-cache:a';
  const record = JSON.parse(entries.get(key));
  record.cachedAt = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString();
  entries.set(key, JSON.stringify(record));
  cache.cacheNote(cache.getCachedNote('a'));
  assert.equal(JSON.parse(entries.get(key)).cachedAt, record.cachedAt);
  record.cachedAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  entries.set(key, JSON.stringify(record));
  cache.clearStaleNoteCache();
  assert.equal(entries.has(key), false);
  assert.equal(cache.getCachedNote('a').content, 'sensitive text');
});
