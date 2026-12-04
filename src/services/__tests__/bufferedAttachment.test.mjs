import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareBufferedAttachment } from '../bufferedAttachment.mjs';

const actions = { statusUrl: 'https://storage.test/status', downloadUrl: 'https://storage.test/file' };
const json = value => new Response(JSON.stringify(value), { status: 200 });

test('waits for readiness and probes before returning a streaming URL', async () => {
  const calls = [];
  const responses = [
    json({ status: 'pending', ready: false }),
    json({ status: 'ready', ready: true, downloadUrl: 'http://internal.test/file' }),
    new Response('x', { status: 206 })
  ];
  const url = await prepareBufferedAttachment(
    async () => actions,
    async (url, options) => { calls.push({ url, options }); return responses.shift(); },
    undefined, { intervalMs: 0 }
  );
  assert.equal(url, actions.downloadUrl);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options.headers.Range, 'bytes=0-0');
  assert.equal(calls[0].options.credentials, 'include');
});

test('reinitializes when the ready buffer has expired', async () => {
  let initializations = 0;
  const responses = [
    json({ status: 'ready', ready: true, downloadUrl: actions.downloadUrl }),
    new Response(null, { status: 409 }),
    json({ status: 'ready', ready: true, downloadUrl: actions.downloadUrl }),
    new Response('x', { status: 206 })
  ];
  const url = await prepareBufferedAttachment(
    async () => { initializations++; return actions; },
    async () => responses.shift()
  );
  assert.equal(url, actions.downloadUrl);
  assert.equal(initializations, 2);
});

test('reports failed buffers and does not download', async () => {
  await assert.rejects(
    prepareBufferedAttachment(async () => actions, async () => json({ status: 'failed', error: 'buffer failed' })),
    /Attachment buffering failed/
  );
});

test('cancels while waiting for the buffer', async () => {
  const controller = new AbortController();
  const promise = prepareBufferedAttachment(
    async () => actions,
    async () => json({ status: 'pending', ready: false }),
    controller.signal, { intervalMs: 10000 }
  );
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(promise, { name: 'AbortError' });
});

test('times out while a buffer remains pending', async () => {
  await assert.rejects(
    prepareBufferedAttachment(
      async () => actions,
      async () => json({ status: 'pending', ready: false }),
      undefined, { intervalMs: 1, timeoutMs: 5 }
    ),
    /timed out/
  );
});

test('reports permission failures without retrying initialization', async () => {
  let initializations = 0;
  await assert.rejects(
    prepareBufferedAttachment(
      async () => { initializations++; return actions; },
      async () => new Response(null, { status: 403 })
    ),
    /status \(403\)/
  );
  assert.equal(initializations, 1);
});

test('backs off after status rate limiting', async () => {
  const responses = [
    new Response(null, { status: 429 }),
    json({ status: 'ready', ready: true }),
    new Response('x', { status: 206 })
  ];
  assert.equal(await prepareBufferedAttachment(
    async () => actions,
    async () => responses.shift(),
    undefined, { rateLimitDelayMs: 0 }
  ), actions.downloadUrl);
});
