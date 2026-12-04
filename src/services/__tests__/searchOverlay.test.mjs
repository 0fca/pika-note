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
