import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const { createVersionMetadata } = require('../../../build/versionMetadata');
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');
const source = readFileSync(new URL('../appUpdateService.js', import.meta.url), 'utf8');
const { createAppUpdateService } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const file = 'build-version.0123456789abcdef0123.json';

function component(relativePath) {
  const script = parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8')).descriptor.script.content;
  const { code } = babel.transformSync(script, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, { module, exports: module.exports, require: () => ({}), process });
  return module.exports.default;
}

function harness({ current = 'old', remote = 'new', attempt = '', url = 'https://note.test/editor/123?filter=mine#here', failure = false } = {}) {
  const updates = [];
  const requests = [];
  const navigations = [];
  const storage = new Map(attempt ? [['pika-update-attempt', attempt]] : []);
  const listeners = new Map();
  const intervals = new Map();
  const timeouts = new Map();
  const browser = {
    location: { href: url, origin: new URL(url).origin, assign: href => navigations.push(href) },
    history: { state: { test: true }, replaceState(state, unused, href) { browser.location.href = href; } },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    setTimeout: fn => { timeouts.set(fn, fn); return fn; }, clearTimeout: id => timeouts.delete(id),
    setInterval: (fn, delay) => { intervals.set(fn, delay); return fn; }, clearInterval: id => intervals.delete(id),
    addEventListener: (name, fn) => listeners.set(`window:${name}`, fn),
    removeEventListener: name => listeners.delete(`window:${name}`)
  };
  const documentObject = {
    visibilityState: 'visible',
    addEventListener: (name, fn) => listeners.set(`document:${name}`, fn),
    removeEventListener: name => listeners.delete(`document:${name}`)
  };
  const state = { remote, pointer: file, failure };
  const service = createAppUpdateService({
    currentBuildId: current, browser, documentObject, baseUrl: '/',
    onUpdate: update => updates.push(update),
    fetcher: async (url, options) => {
      requests.push({ url: new URL(url), options });
      if (state.failure) throw new Error('offline');
      return { ok: true, json: async () => url.includes(`/${file}`) ? { buildId: state.remote } : { file: state.pointer } };
    }
  });
  return { service, updates, requests, navigations, storage, listeners, intervals, timeouts, browser, documentObject, state };
}

test('build numbers produce deterministic safe filenames, local builds regenerate', () => {
  const first = createVersionMetadata({ BUILD_NUMBER: 'CI/1234' });
  assert.equal(first.buildId, 'CI/1234');
  assert.match(first.file, /^build-version\.[a-f0-9]{20}\.json$/);
  assert.deepEqual(first, createVersionMetadata({ BUILD_NUMBER: 'CI/1234' }));
  assert.notEqual(first.file, createVersionMetadata({ BUILD_NUMBER: 'CI/1235' }).file);
  assert.equal(createVersionMetadata({ MAJOR: '1', MINOR: '2', BUILD: '3' }).buildId, '1.2.3');
  assert.notEqual(createVersionMetadata({}).file, createVersionMetadata({}).file);
});

test('checks both discovery and renamed manifest without caches and compares exact identity', async () => {
  const h = harness();
  await h.service.check(true);
  assert.deepEqual(h.updates, [{ buildId: 'new', manualRefresh: false }]);
  assert.equal(h.requests.length, 2);
  for (const { url, options } of h.requests) {
    assert.ok(url.searchParams.get('_'));
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers['Cache-Control'], 'no-cache');
  }
  h.state.remote = 'old';
  await h.service.check(true);
  assert.equal(h.updates.at(-1), null);
});

test('Later suppresses the same build, not a subsequent deployment', async () => {
  const h = harness();
  await h.service.check(true);
  h.service.defer();
  await h.service.check(true);
  assert.equal(h.updates.length, 2);
  h.state.remote = 'newer';
  await h.service.check(true);
  assert.equal(h.updates.at(-1).buildId, 'newer');
});

test('update uses standalone uncached screen and preserves route/query/hash', async () => {
  const h = harness();
  await h.service.check(true);
  h.service.update();
  const target = new URL(h.navigations[0]);
  assert.equal(target.pathname, '/updating.html');
  assert.equal(target.searchParams.get('return'), h.browser.location.href);
  assert.equal(target.searchParams.get('target'), 'new');
  assert.ok(target.searchParams.get('_'));
  assert.equal(h.storage.get('pika-update-attempt'), 'new');
});

test('still-outdated bundle after reload asks for manual refresh without auto-navigation loops', async () => {
  for (const options of [{ attempt: 'new' }, { url: 'https://note.test/editor/123?_pikaUpdate=new&_pikaReload=random&filter=mine#here' }]) {
    const h = harness(options);
    await h.service.check(true);
    assert.equal(h.updates[0].manualRefresh, true);
    assert.equal(h.navigations.length, 0);
    assert.equal(h.storage.has('pika-update-attempt'), false);
    assert.equal(new URL(h.browser.location.href).searchParams.has('_pikaUpdate'), false);
  }
  const updated = harness({ current: 'new', attempt: 'new' });
  await updated.service.check(true);
  assert.deepEqual(updated.updates, [null]);
});

test('offline and unsafe/malformed discovery responses do not block editing', async () => {
  const h = harness({ failure: true });
  await h.service.check(true);
  h.state.failure = false;
  for (const pointer of ['https://other.test/version.json', '../version.json', null, 'index.html']) {
    h.state.pointer = pointer;
    await h.service.check(true);
  }
  assert.equal(h.updates.length, 0);
  h.state.pointer = file;
  await h.service.check(true);
  assert.equal(h.updates.length, 1);
});

test('startup, focus, visibility and periodic checks are throttled and disposed', async () => {
  const h = harness();
  h.service.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.requests.length, 2);
  assert.equal([...h.intervals.values()][0], 300000);
  h.listeners.get('window:focus')();
  h.listeners.get('document:visibilitychange')();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.requests.length, 2);
  h.service.stop();
  assert.equal(h.listeners.size, 0);
  assert.equal(h.intervals.size, 0);
  await h.service.check(true);
  assert.equal(h.requests.length, 2);
});

test('standalone updating page navigates after paint and rejects off-origin return URLs', () => {
  const html = readFileSync(new URL('../../../public/updating.html', import.meta.url), 'utf8');
  const script = /<script>([\s\S]+?)<\/script>/.exec(html)[1];
  for (const returnPath of ['/editor/note?find=abc#here', 'https://malicious.test/', '/updating.html']) {
    const navigations = [];
    const elements = { 'return-link': {}, fallback: {} };
    const location = new URL(`https://note.test/updating.html?target=new&return=${encodeURIComponent(returnPath)}`);
    location.replace = url => navigations.push(new URL(url));
    runInNewContext(script, {
      URL, URLSearchParams, location, Date,
      document: { getElementById: id => elements[id] },
      requestAnimationFrame: callback => callback(),
      setTimeout: (callback, ms) => { if (ms === 400) callback(); }
    });

    assert.equal(navigations.length, 1);
    assert.equal(navigations[0].origin, 'https://note.test');
    assert.equal(navigations[0].searchParams.get('_pikaUpdate'), 'new');
    assert.ok(navigations[0].searchParams.get('_pikaReload'));
    assert.equal(navigations[0].pathname, returnPath.startsWith('/editor') ? '/editor/note' : '/');
  }
});

test('update action guards unsaved edits and in-flight saves even if invoked directly', () => {
  const app = component('../../App.vue');
  let navigated = 0;
  const view = {
    $store: { state: { editorHasUnsavedChanges: true }, getters: { isSaving: false } },
    updateService: { update: () => { navigated++; } }
  };
  app.methods.applyAppUpdate.call(view);
  view.$store.state.editorHasUnsavedChanges = false;
  view.$store.getters.isSaving = true;
  app.methods.applyAppUpdate.call(view);
  assert.equal(navigated, 0);
  view.$store.getters.isSaving = false;
  app.methods.applyAppUpdate.call(view);
  assert.equal(navigated, 1);
});

test('pending sheet input is protected before delayed grid commits, but filtering is not dirty', () => {
  const sheet = component('../../components/editor/SheetEditor.vue');
  const view = {
    hasUnsavedChanges: false, isLoadingNote: false, editRevision: 0,
    markEdited: sheet.methods.markEdited
  };
  sheet.methods.markPendingCellEdit.call(view, { target: { matches: () => true } });
  assert.equal(view.hasUnsavedChanges, true);
  view.hasUnsavedChanges = false;
  sheet.methods.markPendingCellEdit.call(view, { target: { matches: () => false } });
  assert.equal(view.hasUnsavedChanges, false);
  view.isLoadingNote = true;
  sheet.methods.markPendingCellEdit.call(view, { target: { matches: () => true } });
  assert.equal(view.hasUnsavedChanges, false);
});
