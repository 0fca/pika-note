import test from 'node:test';
import assert from 'node:assert/strict';
import { authFetch } from '../fetchClient.js';

test('refreshes but never replays an attachment POST after a 401', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: calls.length === 1 ? 401 : 200 });
  };
  try {
    const response = await authFetch('https://note.test/attachments', {
      method: 'POST', retryOnUnauthorized: false
    });
    assert.equal(response.status, 401);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].options.retryOnUnauthorized, undefined);
    assert.match(calls[1].url, /\/Security\/Refresh$/);
  } finally {
    globalThis.fetch = original;
  }
});

test('does not refresh or replay a denied attachment POST', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(null, { status: 403 });
  };
  try {
    const response = await authFetch('https://note.test/attachments', {
      method: 'POST', retryOnUnauthorized: false
    });
    assert.equal(response.status, 403);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('does not retry a failed attachment POST', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new TypeError('network failure');
  };
  try {
    await assert.rejects(authFetch('https://note.test/attachments', { method: 'POST' }), /network failure/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
