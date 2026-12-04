import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import * as categoryResolver from '../attachmentCategory.mjs';
import * as localization from '../../i18n/index.js';

const require = createRequire(import.meta.url);
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');

function loadDefault(path, mocks, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const script = path.endsWith('.vue') ? parse(source).descriptor.script.content : source;
  const { code } = babel.transformSync(script, {
    babelrc: false,
    configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports, require: name => name === '@/i18n' ? localization : mocks[name],
    process, setTimeout, clearTimeout, FormData, URLSearchParams, AbortController, crypto: webcrypto, ...globals
  });
  return module.exports.default;
}

const file = new File(['hello'], 'example.txt', { lastModified: 1700000000000 });
const receipt = { cgid: 'upload-command-id', targetPath: 'protected-path' };

function storageWithResponses(responses) {
  const calls = [];
  const service = loadDefault('../storageService.js', {
    '@/services/fetchClient': {
      authFetch: async (url, options) => {
        calls.push({ url, options });
        const [body, status = 200] = responses.shift();
        return Response.json(body, { status });
      }
    }
  });
  return { service, calls };
}

test('uploads to PikaCore with API-issued tokens and returns attachment metadata', async () => {
  const { service, calls } = storageWithResponses([
    [{ requestVerificationToken: 'csrf-token' }],
    [{ token: 'upload-token' }],
    [receipt, 201]
  ]);
  const result = await service.upload('bucket', file);
  assert.equal(result.categoryId, undefined);
  assert.equal(result.objectPath, receipt.targetPath);
  assert.equal(result.displayName, file.name);
  assert.equal(result.size, file.size);
  assert.equal(result.lastModified, new Date(file.lastModified).toISOString());
  assert.match(calls[0].url, /\/Identity\/Gateway\/Token$/);
  assert.equal(calls[1].options.headers.RequestVerificationToken, 'csrf-token');
  assert.equal(calls[2].options.headers.RequestVerificationToken, 'csrf-token');
  assert.equal(calls[2].options.headers['X-Upload-Token'], 'upload-token');
  assert.equal(calls[2].options.body.get('uploads').name, file.name);
  assert.equal(calls[2].options.retryOnUnauthorized, false);
});

test('reports PikaCore upload failures and refuses incomplete success receipts', async () => {
  for (const [body, status, message] of [
    [{ detail: 'File rejected' }, 422, /File rejected \(422\)/],
    [{ detail: 'Accepted without object' }, 201, /did not return an uploaded file/]
  ]) {
    const { service } = storageWithResponses([
      [{ requestVerificationToken: 'csrf-token' }], [{ token: 'upload-token' }], [body, status]
    ]);
    await assert.rejects(service.upload('bucket', file), message);
  }
});

test('a usable upload reference does not require the unrelated command ID', async () => {
  const { service } = storageWithResponses([
    [{ requestVerificationToken: 'csrf-token' }], [{ token: 'upload-token' }], [{ targetPath: 'path' }, 201]
  ]);
  assert.equal((await service.upload('bucket', file)).objectPath, 'path');
});

test('stops before uploading when token authorization fails', async () => {
  const { service, calls } = storageWithResponses([
    [{ requestVerificationToken: 'csrf-token' }],
    [{ detail: 'Access denied' }, 403]
  ]);
  await assert.rejects(service.upload('bucket', file), /Access denied \(403\)/);
  assert.equal(calls.length, 2);
});

test('category lookup requests propagate cancellation and encode the object reference', async () => {
  const { service, calls } = storageWithResponses([[[]], [{ objects: [], pagination: { hasNextPage: false } }], [{ name: 'notes/file.txt' }]]);
  const controller = new AbortController();
  await service.categories('bucket', controller.signal);
  await service.objects('bucket', 'category', { signal: controller.signal, tag: '^notes/file.txt$' });
  await service.objectInfo('bucket', 'category', 'protected/path +?', controller.signal);
  assert.ok(calls.every(call => call.options.signal === controller.signal));
  assert.match(calls[2].url, /\/ObjectInfo\/bucket\/category\/protected%2Fpath%20%2B%3F$/);
  const denied = storageWithResponses([[{ detail: 'not yet available' }, 404]]);
  await assert.rejects(denied.service.objectInfo('bucket', 'category', 'path'), { status: 404 });
});

function bladeState({
  upload, add, list = async () => [], categories = async () => [{ id: 'real-category', name: 'Files' }],
  actions, browserWindow, resolveUpload, resolveNavigation, restored = []
} = {}) {
  const commits = [];
  let saved = restored;
  const storage = {
    upload, categories,
    objects: async () => ({
      objects: [{ fullName: 'indexed-path', humanName: file.name, size: file.size }],
      pagination: { hasNextPage: false }
    }),
    objectInfo: async () => ({ name: `notes/${file.name}`, size: file.size })
  };
  const component = loadDefault('../../components/attachments/AttachmentBlade.vue', {
    '@/components/molecules/ConfirmDialog.vue': {},
    '@/services/storageService': storage,
    '@/services/attachmentService': { add, list, actions },
    '@/services/fetchClient': {},
    '@/services/bufferedAttachment.mjs': {},
    '@/services/attachmentCategory.mjs': {
      ...categoryResolver,
      waitForIndexedAttachment: resolveUpload || ((service, bucket, receipt, options) => categoryResolver.waitForIndexedAttachment(
        service, bucket, receipt, { ...options, attempts: 2, wait: async () => {} }
      )),
      resolveAttachmentNavigation: resolveNavigation || categoryResolver.resolveAttachmentNavigation
    },
    '@/services/pendingAttachments.mjs': {
      loadPendingAttachments: () => saved,
      savePendingAttachments: items => { saved = items; return true; }
    }
  }, { window: browserWindow, URL });
  const view = {
    ...component.data(),
    noteId: 'original-note', bucketId: 'bucket', categoryId: 'browsed-category',
    visible: true,
    $store: { commit: payload => commits.push(payload) },
    loadCategories: async () => {}
  };
  for (const [name, method] of Object.entries(component.methods)) {
    if (!(name in view)) view[name] = method.bind(view);
  }
  return { view, component, commits, saved: () => saved };
}

function uploadEvent() {
  return { target: { files: [file], value: file.name } };
}

test('upload attaches only the confirmed indexed category and refreshes the list and count', async () => {
  const added = [];
  const attachment = { id: 'attachment', displayName: file.name };
  const metadata = { objectPath: receipt.targetPath, displayName: file.name };
  const { view, commits } = bladeState({
    upload: async () => metadata,
    add: async (...args) => added.push(args),
    list: async () => [attachment]
  });
  const event = uploadEvent();
  await view.upload(event);
  assert.equal(added[0][0], 'original-note');
  assert.equal(added[0][1].categoryId, 'real-category');
  assert.equal(added[0][1].objectPath, 'indexed-path');
  assert.equal(added[0][1].displayName, file.name);
  assert.equal(view.attachments[0], attachment);
  assert.equal(commits[0].count, 1);
  assert.equal(commits[0].noteId, 'original-note');
  assert.equal(event.target.value, '');
  assert.equal(view.uploading, false);
  assert.equal(view.pendingUploads.length, 0);
});

test('upload and attachment failures use the shared error state and attachment failure retains Retry', async () => {
  for (const stage of ['upload', 'add']) {
    let addCalls = 0;
    const { view } = bladeState({
      upload: async () => {
        if (stage === 'upload') throw new Error('Storage unavailable');
        return { objectPath: receipt.targetPath, displayName: file.name };
      },
      add: async () => { addCalls++; throw new Error('Attachment rejected'); }
    });
    await view.upload(uploadEvent());
    assert.match(view.error, stage === 'upload' ? /Storage unavailable/ : /File stored on PikaCore.*Attachment rejected/);
    assert.equal(view.uploading, false);
    assert.equal(addCalls, stage === 'upload' ? 0 : 1);
    assert.equal(view.pendingUploads.length, stage === 'upload' ? 0 : 1);
    if (stage === 'add') assert.equal(view.pendingUploads[0].phase, 'failed');
  }
});

test('upload without a bucket shows an error rather than silently returning', async () => {
  const { view } = bladeState();
  view.bucketId = '';
  await view.upload(uploadEvent());
  assert.match(view.error, /Select a bucket/);
});

test('switching notes during upload keeps a retryable receipt on the original note without attaching', async () => {
  let finishUpload;
  const addedTo = [];
  const { view, commits } = bladeState({
    upload: () => new Promise(resolve => { finishUpload = resolve; }),
    add: async noteId => addedTo.push(noteId),
    list: async () => [{ id: 'old-attachment' }]
  });
  const pending = view.upload(uploadEvent());
  view.noteId = 'new-note';
  finishUpload({ objectPath: receipt.targetPath, displayName: file.name });
  await pending;
  assert.deepEqual(addedTo, []);
  assert.equal(view.attachments.length, 0);
  assert.equal(commits.length, 0);
  assert.equal(view.pendingUploads[0].noteId, 'original-note');
});

test('indexing exhaustion stays pending and manual Retry does not upload again', async () => {
  let uploadCalls = 0;
  let indexed = false;
  let addCalls = 0;
  const { view, commits } = bladeState({
    upload: async () => { uploadCalls++; return { objectPath: receipt.targetPath, displayName: file.name }; },
    categories: async () => indexed ? [{ id: 'real-category' }] : [],
    add: async () => { addCalls++; }
  });
  await view.upload(uploadEvent());
  assert.equal(view.pendingUploads[0].phase, 'pending');
  assert.equal(view.activePendingId, '');
  assert.equal(addCalls, 0);
  assert.equal(commits.length, 0);
  indexed = true;
  await view.retryPending(view.pendingUploads[0]);
  assert.equal(addCalls, 1);
  assert.equal(uploadCalls, 1);
  assert.equal(view.pendingUploads.length, 0);
});

test('restored pending uploads stay paused until Retry and are filtered by note and bucket', () => {
  const restored = [{
    id: 'pending', noteId: 'original-note', bucketId: 'bucket', objectPath: 'path', displayName: file.name, phase: 'pending'
  }];
  const { view, component } = bladeState({ restored });
  assert.equal(view.activePendingId, '');
  assert.equal(component.computed.currentPendingUploads.call(view).length, 1);
  view.bucketId = 'other-bucket';
  assert.equal(component.computed.currentPendingUploads.call(view).length, 0);
  view.bucketId = 'bucket';
  view.noteId = 'other-note';
  assert.equal(component.computed.currentPendingUploads.call(view).length, 0);
});

test('closure, note changes and unmount abort lookup and prevent a late attachment write', async () => {
  for (const change of ['close', 'note', 'bucket', 'unmount']) {
    let finish;
    let signal;
    let adds = 0;
    const { view, component } = bladeState({
      resolveUpload: async (service, bucket, pending, options) => {
        signal = options.signal;
        return new Promise(resolve => { finish = resolve; });
      },
      add: async () => { adds++; }
    });
    const pending = { id: 'pending', noteId: view.noteId, bucketId: view.bucketId };
    view.pendingUploads.push(pending);
    const work = view.retryPending(pending);
    if (change === 'close') component.watch.visible.call(view, false);
    if (change === 'note') {
      view.noteId = 'new-note';
      await component.watch.noteId.handler.call(view);
    }
    if (change === 'bucket') {
      view.visible = false;
      component.watch.bucketId.call(view);
    }
    if (change === 'unmount') component.beforeUnmount.call(view);
    assert.equal(signal.aborted, true);
    finish({ status: 'found', attachment: {} });
    await work;
    assert.equal(adds, 0);
    assert.equal(pending.phase, 'pending');
  }
});

test('pausing an in-flight attachment write retains a retryable receipt when its response is uncertain', async () => {
  let finishAdd;
  let signal;
  const { view } = bladeState({
    add: async (noteId, metadata, requestSignal) => {
      signal = requestSignal;
      return new Promise(resolve => { finishAdd = resolve; });
    }
  });
  const pending = {
    id: 'pending', noteId: view.noteId, bucketId: view.bucketId,
    objectPath: 'protected-path', displayName: file.name
  };
  view.pendingUploads.push(pending);
  const work = view.retryPending(pending);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof finishAdd, 'function');
  view.cancelPendingWork();
  assert.equal(signal.aborted, true);
  finishAdd({});
  await work;
  assert.equal(view.pendingUploads.length, 1);
  assert.equal(pending.phase, 'pending');
});

test('duplicate attachment responses do not falsely claim persisted category repair', async () => {
  const { view } = bladeState({
    upload: async () => ({ objectPath: receipt.targetPath, displayName: file.name }),
    add: async () => ({ categoryId: 'old-command-id' }),
    list: async () => [{ id: 'existing', categoryId: 'old-command-id', displayName: file.name }]
  });
  await view.upload(uploadEvent());
  assert.equal(view.attachments[0].categoryId, 'old-command-id');
  assert.equal(view.pendingUploads.length, 0);
  assert.match(view.error, /already attached.*cannot be repaired here/);
});

test('note changes load attachment counts even while the blade is closed', async () => {
  const { view, component, commits } = bladeState({ list: async () => [{ id: 'existing' }] });
  view.visible = false;
  await component.watch.noteId.handler.call(view);
  assert.equal(view.attachments[0].id, 'existing');
  assert.equal(commits.at(-1).count, 1);
});

test('refreshing categories after upload restarts the browser at its first page', async () => {
  const { view, component } = bladeState({ categories: async () => [{ id: 'new-category' }] });
  view.page = 3;
  view.hasNextPage = true;
  view.objects = [{ fullName: 'previous-object' }];
  let observed;
  view.loadObjects = async () => {
    observed = [view.page, view.categoryId, view.hasNextPage, view.objects.length];
  };
  await component.methods.loadCategories.call(view);
  assert.deepEqual(observed, [1, 'new-category', false, 0]);
});

test('Go to filters PikaCore by filename and preserves the existing destination parameters', async () => {
  const tab = { location: {}, opener: {}, close() { this.closed = true; } };
  let opened = 0;
  const { view } = bladeState({
    actions: async () => ({ goToUrl: 'https://core.test/Storage?bucketId=bucket&categoryId=real-category&search=old#browser' }),
    browserWindow: { open: () => { opened++; return tab; } }
  });
  view.categories = [{ id: 'real-category' }];
  const pending = view.goTo({ id: 'attachment', categoryId: 'real-category', displayName: 'report & notes #1.txt' });
  assert.equal(opened, 1);
  await pending;
  const url = new URL(tab.location.href);
  assert.equal(url.searchParams.get('search'), 'report & notes #1.txt');
  assert.equal(url.searchParams.get('bucketId'), 'bucket');
  assert.equal(url.searchParams.get('categoryId'), 'real-category');
  assert.equal(url.hash, '#browser');
  assert.equal(tab.opener, null);
});

test('legacy Go to requires confirmation before substituting the candidate category', async () => {
  const tab = { location: {}, close() { this.closed = true; } };
  const opened = [];
  const { view } = bladeState({
    actions: async () => ({ goToUrl: 'https://core.test/?bucketId=bucket&CategoryId=command-id&tag=keep#files' }),
    browserWindow: { open: (...args) => { opened.push(args); return tab; } }
  });
  await view.goTo({ id: 'old', displayName: file.name, categoryId: 'command-id', size: file.size });
  assert.equal(tab.location.href, undefined);
  assert.equal(opened.length, 0);
  assert.ok(view.navigationRecovery);
  view.confirmNavigation();
  assert.equal(opened.length, 1);
  const url = new URL(opened[0][0]);
  assert.equal(url.searchParams.get('categoryId'), 'real-category');
  assert.equal(url.searchParams.has('CategoryId'), false);
  assert.equal(url.searchParams.get('tag'), 'keep');
  assert.equal(url.searchParams.get('search'), file.name);
  assert.equal(url.hash, '#files');
  assert.equal(tab.closed, undefined);
});

test('ambiguous and incomplete legacy matches never open a blank tab', async () => {
  for (const status of ['ambiguous', 'incomplete', 'pending']) {
    const tab = { location: {}, close() { this.closed = true; } };
    const { view } = bladeState({
      actions: async () => ({ goToUrl: 'https://core.test/?categoryId=command-id' }),
      browserWindow: { open: () => { assert.fail('must not open a tab'); } },
      resolveNavigation: async () => ({ status })
    });
    await view.goTo({ id: 'old', displayName: file.name });
    assert.match(view.error, /could not be identified unambiguously/);
    assert.equal(tab.closed, undefined);
    assert.equal(tab.location.href, undefined);
  }
});

test('cancelling recovery or changing note never opens a tab', async () => {
  const tab = { location: {}, close() { this.closed = true; } };
  const { view } = bladeState({
    actions: async () => ({ goToUrl: 'https://core.test/?categoryId=command-id' }),
    browserWindow: { open: () => { assert.fail('must not open a tab'); } }
  });
  await view.goTo({ id: 'old', displayName: file.name });
  view.noteId = 'different';
  view.confirmNavigation();
  assert.equal(tab.closed, undefined);
  assert.equal(tab.location.href, undefined);
  assert.equal(view.navigationRecovery, null);
});

test('closing the blade during a Go to lookup closes its tab and ignores the late result', async () => {
  let finish;
  const tab = { location: {}, close() { this.closed = true; } };
  const { view } = bladeState({
    actions: () => new Promise(resolve => { finish = resolve; }),
    browserWindow: { open: () => tab }
  });
  view.categories = [{ id: 'real-category' }];
  const lookup = view.goTo({ id: 'old', categoryId: 'real-category', displayName: file.name });
  view.cancelAttachmentWork();
  finish({ goToUrl: 'https://core.test/?categoryId=real-category' });
  await lookup;
  assert.equal(tab.closed, true);
  assert.equal(tab.location.href, undefined);
  assert.equal(view.navigationRecovery, null);
});

test('a blocked confirmation popup keeps recovery available for Retry', async () => {
  let blocked = true;
  const tab = {};
  const { view } = bladeState({
    actions: async () => ({ goToUrl: 'https://core.test/?categoryId=command-id' }),
    browserWindow: { open: () => blocked ? null : tab }
  });
  await view.goTo({ id: 'old', displayName: file.name });
  view.confirmNavigation();
  assert.match(view.error, /allow pop-ups/);
  assert.ok(view.navigationRecovery);
  blocked = false;
  view.confirmNavigation();
  assert.equal(tab.opener, null);
  assert.equal(view.navigationRecovery, null);
});

test('a valid category not yet loaded locally opens only after explicit confirmation', async () => {
  const opened = [];
  const { view } = bladeState({
    actions: async () => ({ goToUrl: 'https://core.test/?categoryId=real-category' }),
    browserWindow: { open: url => { opened.push(url); return {}; } }
  });
  await view.goTo({ id: 'existing', categoryId: 'real-category', displayName: file.name });
  assert.equal(opened.length, 0);
  assert.equal(view.navigationRecovery.verified, true);
  view.confirmNavigation();
  assert.equal(opened.length, 1);
  assert.equal(new URL(opened[0]).searchParams.get('search'), file.name);
});

test('pending storage helpers preserve a record after an uncertain attachment response', async () => {
  let attempts = 0;
  const records = [{
    id: 'pending', noteId: 'original-note', bucketId: 'bucket', objectPath: 'path', displayName: file.name, phase: 'pending'
  }];
  const { view } = bladeState({
    restored: records,
    add: async () => {
      if (++attempts === 1) throw new Error('response lost');
    }
  });
  await view.retryPending(view.pendingUploads[0]);
  assert.equal(view.pendingUploads.length, 1);
  assert.equal(view.pendingUploads[0].phase, 'failed');
  assert.match(view.error, /response lost/);
  await view.retryPending(view.pendingUploads[0]);
  assert.equal(attempts, 2);
  assert.equal(view.pendingUploads.length, 0);
});
