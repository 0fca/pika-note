import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { messages } from '../../i18n/messages.mjs';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
function load(path, globals) {
  const module = { exports: {} };
  const { code } = babel.transformSync(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  runInNewContext(code, { module, exports: module.exports, process, DOMException,
    setTimeout: callback => setTimeout(callback, 0), ...globals });
  return module.exports;
}
function setup(fetch) {
  const auth = load('../fetchClient.js', { fetch });
  const api = load('../noteAskService.js', { require: name => name === './fetchClient.js' ? auth :
    { i18n: { global: { locale: { value: 'pl' } } } } });
  return { service: new api.default(), askErrorKey: api.askErrorKey };
}
const result = { status: 'found', answer: '<b>Answer</b>', sources: [{ title: 'Source' }], retrievalComplete: false };
const response = (status, data = result) => ({ status, ok: status >= 200 && status < 300, json: async () => data });
test('dedicated request, cookie auth and one refresh retry', async () => {
  const calls = [];
  const { service } = setup(async (url, init) => {
    calls.push({ url, init });
    return response(calls.length === 1 ? 401 : 200);
  });
  const signal = new AbortController().signal;
  const answer = await service.ask('bucket', ' question ', signal);
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /\/notes\/ask$/);
  assert.match(calls[1].url, /\/Security\/Refresh$/);
  assert.equal(calls[2].url, calls[0].url);
  assert.equal(calls[2].init.signal, signal);
  assert.equal(calls[0].init.credentials, 'include');
  assert.equal(calls[0].init.headers['Accept-Language'], 'pl');
  assert.deepEqual(JSON.parse(calls[0].init.body), { bucketId: 'bucket', question: 'question' });
  assert.equal(answer.answer, '<b>Answer</b>');
});
for (const status of [403, 429, 502, 503, 504]) {
  test('failure does not retry POST: ' + status, async () => {
    let calls = 0;
    const { service, askErrorKey } = setup(async () => { calls++; return response(status); });
    await assert.rejects(service.ask('bucket', 'question'), error => {
      assert.equal(error.status, status);
      assert.match(askErrorKey(error), /^search\.ask/);
      return true;
    });
    assert.equal(calls, 1);
  });
}
test('cancel during shared auth refresh prevents resubmission', async () => {
  let finishRefresh, calls = 0;
  const { service } = setup(async () => {
    if (++calls === 1) return response(401);
    return new Promise(resolve => { finishRefresh = resolve; });
  });
  const controller = new AbortController();
  const pending = service.ask('bucket', 'question', controller.signal);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls, 2);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  finishRefresh(response(200));
  await Promise.resolve();
  assert.equal(calls, 2);
});
test('all supported locales have distinct status labels', () => {
  for (const locale of ['en', 'pl', 'uk']) {
    const search = messages[locale].search;
    assert.equal(new Set([search.askFound, search.askNotFound, search.askUncertain]).size, 3);
    assert.ok(search.askIncomplete);
  }
});
