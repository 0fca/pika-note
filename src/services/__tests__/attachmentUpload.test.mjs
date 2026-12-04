import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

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
    module, exports: module.exports, require: name => mocks[name],
    process, setTimeout, clearTimeout, FormData, URLSearchParams, ...globals
  });
  return module.exports.default;
}

const file = new File(['hello'], 'example.txt', { lastModified: 1700000000000 });
const receipt = { cgid: 'uploaded-category', targetPath: 'protected-path' };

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
  assert.equal(result.categoryId, receipt.cgid);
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
    [{ detail: 'Accepted without object' }, 201, /did not return an uploaded file/],
    [{ cgid: '00000000-0000-0000-0000-000000000000', targetPath: 'path' }, 201, /did not return an uploaded file/]
  ]) {
    const { service } = storageWithResponses([
      [{ requestVerificationToken: 'csrf-token' }], [{ token: 'upload-token' }], [body, status]
    ]);
    await assert.rejects(service.upload('bucket', file), message);
  }
});

test('stops before uploading when token authorization fails', async () => {
  const { service, calls } = storageWithResponses([
    [{ requestVerificationToken: 'csrf-token' }],
    [{ detail: 'Access denied' }, 403]
  ]);
  await assert.rejects(service.upload('bucket', file), /Access denied \(403\)/);
  assert.equal(calls.length, 2);
});

function bladeState({ upload, add, list = async () => [], categories, actions, browserWindow } = {}) {
  const commits = [];
  const component = loadDefault('../../components/attachments/AttachmentBlade.vue', {
    '@/services/storageService': { upload, categories },
    '@/services/attachmentService': { add, list, actions },
    '@/services/fetchClient': {},
    '@/services/bufferedAttachment.mjs': {}
  }, { window: browserWindow, URL });
  const view = {
    ...component.data(),
    noteId: 'original-note', bucketId: 'bucket', categoryId: 'browsed-category',
    visible: false,
    $store: { commit: payload => commits.push(payload) },
    loadCategories: async () => {}
  };
  for (const [name, method] of Object.entries(component.methods)) {
    if (!(name in view)) view[name] = method.bind(view);
  }
  return { view, component, commits };
}

function uploadEvent() {
  return { target: { files: [file], value: file.name } };
}

test('upload automatically attaches the returned object and refreshes the list and count', async () => {
  const added = [];
  const attachment = { id: 'attachment', displayName: file.name };
  const metadata = { categoryId: receipt.cgid, objectPath: receipt.targetPath };
  const { view, commits } = bladeState({
    upload: async () => metadata,
    add: async (...args) => added.push(args),
    list: async () => [attachment]
  });
  const event = uploadEvent();
  await view.upload(event);
  assert.deepEqual(added, [['original-note', metadata]]);
  assert.equal(view.attachments[0], attachment);
  assert.equal(commits[0].count, 1);
  assert.equal(commits[0].noteId, 'original-note');
  assert.equal(event.target.value, '');
  assert.equal(view.uploading, false);
});

test('upload and attachment failures use the shared dismissible error state', async () => {
  for (const stage of ['upload', 'add']) {
    let addCalls = 0;
    const { view } = bladeState({
      upload: async () => {
        if (stage === 'upload') throw new Error('Storage unavailable');
        return { categoryId: receipt.cgid, objectPath: receipt.targetPath };
      },
      add: async () => { addCalls++; throw new Error('Attachment rejected'); }
    });
    await view.upload(uploadEvent());
    assert.match(view.error, stage === 'upload' ? /Storage unavailable/ : /File uploaded to PikaCore.*Attachment rejected/);
    assert.equal(view.uploading, false);
    assert.equal(addCalls, stage === 'upload' ? 0 : 1);
  }
});

test('upload without a bucket shows an error rather than silently returning', async () => {
  const { view } = bladeState();
  view.bucketId = '';
  await view.upload(uploadEvent());
  assert.match(view.error, /Select a bucket/);
});

test('switching notes during upload cannot attach the file to the new note', async () => {
  let finishUpload;
  const addedTo = [];
  const { view, commits } = bladeState({
    upload: () => new Promise(resolve => { finishUpload = resolve; }),
    add: async noteId => addedTo.push(noteId),
    list: async () => [{ id: 'old-attachment' }]
  });
  const pending = view.upload(uploadEvent());
  view.noteId = 'new-note';
  finishUpload({ categoryId: receipt.cgid, objectPath: receipt.targetPath });
  await pending;
  assert.deepEqual(addedTo, ['original-note']);
  assert.equal(view.attachments.length, 0);
  assert.equal(commits.length, 0);
});

test('note changes load attachment counts even while the blade is closed', async () => {
  const { view, component, commits } = bladeState({ list: async () => [{ id: 'existing' }] });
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
  const tab = { location: {}, opener: {} };
  const { view } = bladeState({
    actions: async () => ({ goToUrl: 'https://core.test/Storage?bucket=bucket&category=files&search=old#browser' }),
    browserWindow: { open: () => tab }
  });
  await view.goTo({ id: 'attachment', displayName: 'report & notes #1.txt' });
  const url = new URL(tab.location.href);
  assert.equal(url.searchParams.get('search'), 'report & notes #1.txt');
  assert.equal(url.searchParams.get('bucket'), 'bucket');
  assert.equal(url.searchParams.get('category'), 'files');
  assert.equal(url.hash, '#browser');
  assert.equal(tab.opener, null);
});
