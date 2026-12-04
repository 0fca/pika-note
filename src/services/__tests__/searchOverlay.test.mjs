import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as localization from '../../i18n/index.js';

const require = createRequire(import.meta.url);
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');
const file = new URL('../../components/molecules/SearchOverlay.vue', import.meta.url);
const script = parse(readFileSync(file, 'utf8')).descriptor.script.content;
const { code } = babel.transformSync(script, {
  babelrc: false,
  configFile: false,
  plugins: ['@babel/plugin-transform-modules-commonjs']
});
const module = { exports: {} };
runInNewContext(code, {
  module,
  exports: module.exports,
  require: name => name === '@/i18n' ? localization : name === '@/services/chatToolService' ? {} : class {},
  process,
  setTimeout,
  clearTimeout
});
const component = module.exports.default;
const workspaceScript = parse(readFileSync(
  new URL('../../components/workspace/WorkspaceLayout.vue', import.meta.url), 'utf8'
)).descriptor.script.content;
const workspaceModule = { exports: {} };
runInNewContext(babel.transformSync(workspaceScript, {
  babelrc: false,
  configFile: false,
  plugins: ['@babel/plugin-transform-modules-commonjs']
}).code, {
  module: workspaceModule,
  exports: workspaceModule.exports,
  require: () => ({})
});
const workspace = workspaceModule.exports.default;

function state(searchNotes) {
  return {
    ...component.data(),
    query: 'example',
    bucketId: 'bucket',
    noteService: { searchNotes },
    $refs: {}
  };
}

test('search failure is visible and a successful retry clears it', async () => {
  const view = state(async () => { throw new Error('unauthorized'); });
  await component.methods.search.call(view);
  assert.match(view.searchError, /Search failed/);
  assert.equal(view.searched, false);

  view.noteService.searchNotes = async () => [{ id: 'note' }];
  await component.methods.search.call(view);
  assert.equal(view.searchError, '');
  assert.equal(view.searched, true);
  assert.equal(view.results[0].id, 'note');
});

test('a failed stale request cannot show an error after search is cleared', async () => {
  let reject;
  const view = state(() => new Promise((resolve, fail) => { reject = fail; }));
  const pending = component.methods.search.call(view);
  component.methods.clearQuery.call(view);
  reject(new Error('unauthorized'));
  await pending;
  assert.equal(view.searchError, '');
  assert.equal(view.searched, false);
  assert.equal(view.loading, false);
});

test('Ctrl/Cmd+K opens the existing palette even from an editor and suppresses repeated shortcuts', () => {
  let opened = 0;
  let prevented = 0;
  let stopped = 0;
  const view = { $store: { getters: { loggedIn: true } }, openSearch: () => opened++ };
  const event = {
    key: 'k', ctrlKey: true, target: { isContentEditable: true },
    preventDefault() { prevented++; },
    stopImmediatePropagation() { stopped++; }
  };
  for (const extra of [{}, { ctrlKey: false, metaKey: true, key: 'K' }, { repeat: true }]) {
    workspace.methods.handleSearchShortcut.call(view, { ...event, ...extra });
  }
  assert.equal(opened, 2);
  assert.equal(prevented, 3);
  assert.equal(stopped, 3);

  for (const extra of [
    { ctrlKey: false }, { altKey: true }, { shiftKey: true }, { isComposing: true },
    { defaultPrevented: true }, { key: 'p' }
  ]) {
    workspace.methods.handleSearchShortcut.call(view, { ...event, ...extra });
  }
  view.$store.getters.loggedIn = false;
  workspace.methods.handleSearchShortcut.call(view, event);
  assert.equal(opened, 2);
  assert.equal(prevented, 3);
});

test('navbar search closes the mobile drawer and uses the existing palette autofocus', () => {
  let drawerClosed = 0;
  let focused = 0;
  const view = {
    $store: { getters: { loggedIn: true } },
    showSearchOverlay: false,
    closeDrawer() { drawerClosed++; }
  };
  workspace.methods.openSearch.call(view);
  assert.equal(view.showSearchOverlay, true);
  assert.equal(drawerClosed, 1);
  component.watch.visible.call({
    $nextTick: callback => callback(),
    $refs: { searchInput: { focus() { focused++; } } },
    toolsLoaded: true
  }, true);
  assert.equal(focused, 1);
  workspace.methods.closeSearch.call(view);
  view.$store.getters.loggedIn = false;
  workspace.methods.openSearch.call(view);
  assert.equal(view.showSearchOverlay, false);
  assert.equal(drawerClosed, 1);
});
