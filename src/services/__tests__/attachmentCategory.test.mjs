import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveUploadedAttachment, resolveAttachmentNavigation, waitForIndexedAttachment, waitForIndexing
} from '../attachmentCategory.mjs';
import { loadPendingAttachments, savePendingAttachments } from '../pendingAttachments.mjs';

const receipt = { objectPath: 'upload-reference', displayName: 'report & [notes] #1.txt', size: 5 };
const canonical = 'notes/report &amp; [notes] #1.txt';
const object = { fullName: 'random-list-reference', humanName: receipt.displayName, size: 5 };

function fixture() {
  const calls = [];
  const storage = {
    categories: async () => [{ id: 'b', name: 'Files B' }, { id: 'a', name: 'Files A' }],
    objects: async (bucketId, categoryId, options) => {
      calls.push({ bucketId, categoryId, ...options });
      assert.equal(options.search, undefined);
      return { objects: categoryId === 'b' ? [object] : [], pagination: { hasNextPage: false } };
    },
    objectInfo: async () => ({ name: canonical, size: 5, etag: 'etag' })
  };
  return { storage, calls };
}

test('finds the indexed category by canonical path despite randomized protected references', async () => {
  const { storage, calls } = fixture();
  const result = await resolveUploadedAttachment(storage, 'bucket', receipt);
  assert.equal(result.status, 'found');
  assert.equal(result.attachment.categoryId, 'b');
  assert.equal(result.attachment.objectPath, object.fullName);
  assert.equal(result.attachment.displayName, object.humanName);
  const tag = new RegExp(calls[0].tag);
  assert.ok(tag.test(canonical));
  assert.ok(!tag.test('other/' + canonical));
  assert.ok(!tag.test('notes/report &amp; n #1.txt'));
});

test('uses all pages and never attaches a same-name object with a different canonical path', async () => {
  const { storage } = fixture();
  const pages = [];
  storage.categories = async () => [{ id: 'a' }];
  storage.objects = async (bucket, category, { page }) => {
    pages.push(page);
    return {
      objects: [{ ...object, fullName: page === 1 ? 'unrelated' : object.fullName }],
      pagination: { hasNextPage: page === 1 }
    };
  };
  storage.objectInfo = async (bucket, category, path) => ({
    name: path === 'unrelated' ? 'different/report &amp; [notes] #1.txt' : canonical
  });
  const result = await resolveUploadedAttachment(storage, 'bucket', receipt);
  assert.equal(result.status, 'found');
  assert.deepEqual(pages, [1, 2]);
});

test('chooses a deterministic verified category, preferring a valid selected category', async () => {
  const { storage } = fixture();
  storage.objects = async () => ({ objects: [object], pagination: { hasNextPage: false } });
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt)).attachment.categoryId, 'a');
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt, { preferredCategoryId: 'b' })).attachment.categoryId, 'b');
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt, { preferredCategoryId: 'command-id' })).attachment.categoryId, 'a');
});

test('waits for category indexing, bounds automatic attempts and can retry the same receipt', async () => {
  const { storage } = fixture();
  let scans = 0;
  storage.categories = async () => ++scans < 3 ? [] : [{ id: 'b' }];
  const waits = [];
  const result = await waitForIndexedAttachment(storage, 'bucket', receipt, {
    wait: async delay => waits.push(delay)
  });
  assert.equal(result.status, 'found');
  assert.deepEqual(waits, [1000, 2000]);
  storage.categories = async () => [];
  assert.equal((await waitForIndexedAttachment(storage, 'bucket', receipt, { attempts: 2, wait: async () => {} })).status, 'pending');
  storage.categories = async () => [{ id: 'b' }];
  assert.equal((await waitForIndexedAttachment(storage, 'bucket', receipt)).status, 'found');
});

test('missing objects and replaced object versions remain pending', async () => {
  const { storage } = fixture();
  storage.objectInfo = async () => { throw Object.assign(new Error('not found'), { status: 404 }); };
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt)).status, 'pending');
  storage.objectInfo = async (bucket, category, path) => ({
    name: canonical, etag: path === receipt.objectPath ? 'old' : 'new'
  });
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt)).status, 'pending');
});

test('a stale indexed version cannot confirm category membership for an overwritten upload', async () => {
  const { storage } = fixture();
  storage.objectInfo = async () => ({
    name: canonical, size: 5, lastModified: '2026-12-04T10:00:00Z', etag: 'current'
  });
  storage.objects = async () => ({
    objects: [{ ...object, lastModified: '2026-12-03T10:00:00Z' }],
    pagination: { hasNextPage: false }
  });
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt)).status, 'pending');
});

test('permission failures stop without polling; malformed responses are not pending success', async () => {
  const { storage } = fixture();
  let calls = 0;
  storage.categories = async () => { calls++; throw Object.assign(new Error('denied'), { status: 403 }); };
  await assert.rejects(waitForIndexedAttachment(storage, 'bucket', receipt), /denied/);
  assert.equal(calls, 1);
  storage.categories = async () => [{ id: 'b' }];
  storage.objects = async () => ({ objects: [object] });
  await assert.rejects(resolveUploadedAttachment(storage, 'bucket', receipt), /invalid category lookup data/);
});

test('limits incomplete scans and aborts active requests or backoff', async () => {
  const { storage } = fixture();
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt, { maxRequests: 2 })).status, 'incomplete');
  const controller = new AbortController();
  const waiting = waitForIndexing(10000, controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  await assert.rejects(resolveUploadedAttachment(storage, 'bucket', receipt, { signal: controller.signal }), { name: 'AbortError' });

  storage.categories = (bucket, signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  });
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt, { timeoutMs: 1 })).status, 'incomplete');
  storage.categories = () => new Promise(() => {});
  assert.equal((await resolveUploadedAttachment(storage, 'bucket', receipt, { timeoutMs: 1 })).status, 'incomplete');
});

test('valid saved categories use the navigation fast path without scanning files', async () => {
  const { storage, calls } = fixture();
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', { categoryId: 'b' })).status, 'valid');
  assert.equal(calls.length, 0);
});

test('legacy recovery requires an exact filename and matching available metadata', async () => {
  const { storage } = fixture();
  const attachment = { categoryId: 'command-id', displayName: receipt.displayName, size: 5 };
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', attachment)).status, 'candidate');
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', { ...attachment, size: 8 })).status, 'pending');
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', { ...attachment, displayName: 'report' })).status, 'pending');
});

test('same canonical object in multiple categories is one candidate, different same-name objects are ambiguous', async () => {
  const { storage } = fixture();
  storage.objects = async () => ({ objects: [object], pagination: { hasNextPage: false } });
  const attachment = { displayName: receipt.displayName };
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', attachment)).status, 'candidate');
  storage.objectInfo = async (bucket, category) => ({ name: `${category}/report.txt` });
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', attachment)).status, 'ambiguous');
});

test('a candidate before a lookup limit or stale entry does not establish a unique legacy match', async () => {
  const { storage } = fixture();
  storage.objects = async (bucket, category, { page }) => ({
    objects: [{ ...object, fullName: page === 1 ? object.fullName : 'stale' }],
    pagination: { hasNextPage: true }
  });
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', { displayName: receipt.displayName }, { maxRequests: 4 })).status, 'incomplete');
  storage.categories = async () => [{ id: 'a' }];
  storage.objects = async () => ({
    objects: [object, { ...object, fullName: 'stale' }], pagination: { hasNextPage: false }
  });
  storage.objectInfo = async (bucket, category, path) => {
    if (path === 'stale') throw Object.assign(new Error('not found'), { status: 404 });
    return { name: canonical };
  };
  assert.equal((await resolveAttachmentNavigation(storage, 'bucket', { displayName: receipt.displayName })).status, 'incomplete');
});

test('pending records restore paused and retain only reference metadata scoped to their original note', () => {
  let json;
  const storage = { getItem: () => json, setItem: (key, value) => { json = value; } };
  assert.equal(savePendingAttachments([{
    ...receipt, id: 'pending', noteId: 'original', bucketId: 'bucket',
    phase: 'attaching', file: new Blob(['content']), unexpected: 'do not persist'
  }], storage), true);
  const [restored] = loadPendingAttachments(storage);
  assert.equal(restored.noteId, 'original');
  assert.equal(restored.phase, 'pending');
  assert.equal(restored.objectPath, receipt.objectPath);
  assert.equal(restored.file, undefined);
  assert.equal(restored.unexpected, undefined);
  assert.deepEqual(loadPendingAttachments({ getItem: () => '{bad json' }), []);
  assert.equal(savePendingAttachments([], { setItem: () => { throw new Error('unavailable'); } }), false);
});
